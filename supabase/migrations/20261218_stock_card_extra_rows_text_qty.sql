-- บรรทัดเพิ่มเติมในสต็อคการ์ด: ช่อง รับเข้า / จ่ายออก / คงเหลือ เปลี่ยนเป็นข้อความ (ใส่ตัวเลขหรือข้อความก็ได้)
-- ต้องรัน 20261214_stock_card_extra_rows_all_columns.sql มาก่อน — ข้อมูลตัวเลขเดิมจะถูกแปลงเป็นข้อความอัตโนมัติ

alter table public.stock_card_extra_rows drop constraint if exists stock_card_extra_rows_all_cols_check;

alter table public.stock_card_extra_rows
  alter column qty_in type text using qty_in::text,
  alter column qty_out type text using qty_out::text,
  alter column balance type text using balance::text;

alter table public.stock_card_extra_rows
  add constraint stock_card_extra_rows_all_cols_check check (
    char_length(coalesce(qty_in, '')) <= 100
    and char_length(coalesce(qty_out, '')) <= 100
    and char_length(coalesce(balance, '')) <= 100
    and char_length(coalesce(performer_name, '')) <= 200
  );
