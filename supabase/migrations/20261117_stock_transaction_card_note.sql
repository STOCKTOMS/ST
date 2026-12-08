-- ให้แก้ไขช่อง "หมายเหตุ" ในสต็อคการ์ดได้ทุกแถว
-- เก็บข้อความที่แก้ไขไว้ใน stock_transactions.card_note (ว่าง = ใช้ค่าที่ระบบคำนวณให้ตามเดิม)
-- ไม่แตะคอลัมน์ note เดิม จำนวน หรือยอดคงเหลือ — แก้ได้เฉพาะ admin / store_head ผ่านฟังก์ชันนี้

alter table public.stock_transactions
  add column if not exists card_note text;

create or replace function public.set_stock_transaction_note(p_id uuid, p_note text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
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

  if v_note is not null and pg_catalog.char_length(v_note) > 500 then
    raise exception 'ข้อความยาวเกิน 500 ตัวอักษร';
  end if;

  update public.stock_transactions set card_note = v_note where id = p_id;
  if not found then
    raise exception 'ไม่พบรายการความเคลื่อนไหวนี้';
  end if;

  return v_note;
end;
$$;

revoke all on function public.set_stock_transaction_note(uuid, text) from public, anon;
grant execute on function public.set_stock_transaction_note(uuid, text) to authenticated;
