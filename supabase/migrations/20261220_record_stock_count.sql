-- บันทึกผล "นับสต็อกประจำงวด" ของรายการที่ยอดนับได้ตรงกับระบบ (ส่วนต่าง = 0 เช่น ระบบ 0 นับได้ 0)
-- เพิ่มแถวใน stock_transactions (quantity_delta = 0) เพื่อให้ขึ้นในสต็อคการ์ด — ไม่เปลี่ยน stock_balances
-- รายการที่ยอดต่างจากระบบยังปรับผ่าน adjust_stock เหมือนเดิม
-- admin / store_head เท่านั้น · p_idempotency_key ซ้ำ = ไม่บันทึกซ้ำ

create or replace function public.record_stock_count(
  p_part_id uuid,
  p_warehouse_id uuid,
  p_reference_no text,
  p_note text,
  p_idempotency_key text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_key text := nullif(pg_catalog.btrim(coalesce(p_idempotency_key, '')), '');
  v_id uuid;
  v_on_hand numeric;
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบ';
  end if;

  if not exists (
    select 1 from public.user_roles ur
     where ur.user_id = v_user_id and ur.role::text in ('admin', 'store_head')
  ) then
    raise exception 'เฉพาะ Admin หรือหัวหน้าสโตร์เท่านั้นที่บันทึกผลนับได้';
  end if;

  if v_key is not null then
    select st.id into v_id from public.stock_transactions st where st.idempotency_key = v_key limit 1;
    if v_id is not null then
      return v_id; -- เคยบันทึกแล้ว
    end if;
  end if;

  -- ชนิดรายการ: ใช้ 'adjust' (ถ้าฐานข้อมูลใช้ 'adjustment' จะลองค่านั้นแทน)
  begin
    insert into public.stock_transactions (
      part_id, warehouse_id, transaction_type, quantity_delta, reference_no, performed_by, note, idempotency_key
    ) values (
      p_part_id, p_warehouse_id, 'adjust', 0, nullif(pg_catalog.btrim(coalesce(p_reference_no, '')), ''), v_user_id, p_note, v_key
    ) returning id into v_id;
  exception when check_violation or invalid_text_representation then
    insert into public.stock_transactions (
      part_id, warehouse_id, transaction_type, quantity_delta, reference_no, performed_by, note, idempotency_key
    ) values (
      p_part_id, p_warehouse_id, 'adjustment', 0, nullif(pg_catalog.btrim(coalesce(p_reference_no, '')), ''), v_user_id, p_note, v_key
    ) returning id into v_id;
  end;

  -- ถ้าตารางเก็บยอดคงเหลือหลังรายการไว้ ให้ใส่ยอดปัจจุบัน (ยอดไม่เปลี่ยน)
  select coalesce(sum(sb.quantity_on_hand), 0) into v_on_hand
    from public.stock_balances sb
   where sb.part_id = p_part_id and sb.warehouse_id = p_warehouse_id;

  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'stock_transactions' and column_name = 'balance_after') then
    execute 'update public.stock_transactions set balance_after = $1 where id = $2' using v_on_hand, v_id;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'stock_transactions' and column_name = 'quantity_after') then
    execute 'update public.stock_transactions set quantity_after = $1 where id = $2' using v_on_hand, v_id;
  end if;

  return v_id;
end;
$$;

revoke all on function public.record_stock_count(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.record_stock_count(uuid, uuid, text, text, text) to authenticated;
