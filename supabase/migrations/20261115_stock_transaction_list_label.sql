-- ให้แก้ไขช่อง "รายการ" ในสต็อคการ์ดได้ทุกแถว
-- เก็บข้อความที่แก้ไขไว้ใน stock_transactions.list_label (ว่าง = ใช้ค่าที่ระบบคำนวณให้ตามเดิม)
-- แก้ได้เฉพาะ admin / store_head ผ่านฟังก์ชันนี้เท่านั้น และแก้ได้แค่ช่องนี้ ไม่แตะจำนวน/ยอดคงเหลือ

alter table public.stock_transactions
  add column if not exists list_label text;

create or replace function public.set_stock_transaction_label(p_id uuid, p_label text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_label text := nullif(pg_catalog.btrim(coalesce(p_label, '')), '');
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบ';
  end if;

  if not exists (
    select 1 from public.user_roles ur
     where ur.user_id = v_user_id and ur.role::text in ('admin', 'store_head')
  ) then
    raise exception 'เฉพาะ Admin หรือหัวหน้าสโตร์เท่านั้นที่แก้ไขได้';
  end if;

  if v_label is not null and pg_catalog.char_length(v_label) > 300 then
    raise exception 'ข้อความยาวเกิน 300 ตัวอักษร';
  end if;

  update public.stock_transactions set list_label = v_label where id = p_id;
  if not found then
    raise exception 'ไม่พบรายการความเคลื่อนไหวนี้';
  end if;

  return v_label;
end;
$$;

revoke all on function public.set_stock_transaction_label(uuid, text) from public, anon;
grant execute on function public.set_stock_transaction_label(uuid, text) to authenticated;
