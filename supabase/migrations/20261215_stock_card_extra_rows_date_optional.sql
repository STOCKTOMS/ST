-- บรรทัดเพิ่มเติมในสต็อคการ์ด: ไม่บังคับวันที่ (เว้นว่างได้)
-- ต้องรัน 20261116_stock_card_extra_rows.sql มาก่อน
alter table public.stock_card_extra_rows alter column row_date drop not null;
alter table public.stock_card_extra_rows alter column row_date drop default;
