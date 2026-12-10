-- แก้ไขแถว "นับสต็อกประจำงวด" ในสต็อคการ์ดได้ทุกช่อง (วันที่ / รายการ / เลขที่อ้างอิง / รับเข้า / จ่ายออก / คงเหลือ / หมายเหตุ)
-- เก็บเป็นค่าที่ใช้แสดงในสต็อคการ์ดเท่านั้น — ไม่แตะ quantity / ยอดคงเหลือจริง / คอลัมน์ note เดิม
-- ช่อง รายการ ใช้ list_label (20261115) และ หมายเหตุ ใช้ card_note (20261117) — ต้องรัน 2 ไฟล์นั้นมาก่อน
-- ค่าว่าง = กลับไปใช้ค่าอัตโนมัติ (รับเข้า/จ่ายออก/หมายเหตุ = N/A, คงเหลือ = ยอดหลังนับ)

alter table public.stock_transactions
  add column if not exists card_date date,
  add column if not exists card_ref text,
  add column if not exists card_qty_in text,
  add column if not exists card_qty_out text,
  add column if not exists card_balance text;

create or replace function public.set_stock_card_count_row(
  p_id uuid,
  p_row_date date,
  p_label text,
  p_ref text,
  p_qty_in text,
  p_qty_out text,
  p_balance text,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_label text := nullif(pg_catalog.btrim(coalesce(p_label, '')), '');
  v_ref text := nullif(pg_catalog.btrim(coalesce(p_ref, '')), '');
  v_in text := nullif(pg_catalog.btrim(coalesce(p_qty_in, '')), '');
  v_out text := nullif(pg_catalog.btrim(coalesce(p_qty_out, '')), '');
  v_bal text := nullif(pg_catalog.btrim(coalesce(p_balance, '')), '');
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

  if pg_catalog.char_length(coalesce(v_label, '')) > 300 then raise exception 'ช่องรายการยาวเกิน 300 ตัวอักษร'; end if;
  if pg_catalog.char_length(coalesce(v_ref, '')) > 100 then raise exception 'ช่องเลขที่อ้างอิงยาวเกิน 100 ตัวอักษร'; end if;
  if pg_catalog.char_length(coalesce(v_in, '')) > 100
     or pg_catalog.char_length(coalesce(v_out, '')) > 100
     or pg_catalog.char_length(coalesce(v_bal, '')) > 100 then
    raise exception 'ช่องรับเข้า/จ่ายออก/คงเหลือยาวเกิน 100 ตัวอักษร';
  end if;
  if pg_catalog.char_length(coalesce(v_note, '')) > 500 then raise exception 'ช่องหมายเหตุยาวเกิน 500 ตัวอักษร'; end if;

  update public.stock_transactions
     set card_date = p_row_date,
         list_label = v_label,
         card_ref = v_ref,
         card_qty_in = v_in,
         card_qty_out = v_out,
         card_balance = v_bal,
         card_note = v_note
   where id = p_id;
  if not found then
    raise exception 'ไม่พบรายการความเคลื่อนไหวนี้';
  end if;
end;
$$;

revoke all on function public.set_stock_card_count_row(uuid, date, text, text, text, text, text, text) from public, anon;
grant execute on function public.set_stock_card_count_row(uuid, date, text, text, text, text, text, text) to authenticated;
