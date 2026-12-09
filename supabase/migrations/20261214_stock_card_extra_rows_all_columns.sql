-- บรรทัดเพิ่มเติมด้านล่างสต็อคการ์ด: เพิ่มช่อง รับเข้า / จ่ายออก / คงเหลือ / ผู้ทำรายการ
-- ใช้ใส่ข้อมูลประวัติย้อนหลัง — เป็นข้อความ/ตัวเลขสำหรับแสดงเท่านั้น
-- ไม่เปลี่ยนยอดคงเหลือจริงใน stock_balances และไม่สร้างความเคลื่อนไหวใน stock_transactions
-- ต้องรัน 20261116_stock_card_extra_rows.sql มาก่อน

alter table public.stock_card_extra_rows
  add column if not exists qty_in numeric,
  add column if not exists qty_out numeric,
  add column if not exists balance numeric,
  add column if not exists performer_name text;

alter table public.stock_card_extra_rows drop constraint if exists stock_card_extra_rows_all_cols_check;
alter table public.stock_card_extra_rows
  add constraint stock_card_extra_rows_all_cols_check check (
    coalesce(qty_in, 0) >= 0
    and coalesce(qty_out, 0) >= 0
    and coalesce(balance, 0) >= 0
    and char_length(coalesce(performer_name, '')) <= 200
  );
