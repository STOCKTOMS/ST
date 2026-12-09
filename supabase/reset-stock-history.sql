-- =====================================================================
-- ล้างประวัติสต็อคการ์ดทั้งหมด + ตั้งยอดคงเหลือทุกรายการเป็น 0   (ฉบับ commit จริง)
-- รันทั้งไฟล์ใน Supabase > SQL Editor
--
-- ⚠ ลบถาวร ทุกคลัง ทุกสินค้า — แต่สคริปต์สำรองตารางไว้ในฐานข้อมูลก่อนลบ
-- ทุกอย่างอยู่ในทรานแซกชันเดียว: ถ้ามี error (เช่นติด foreign key / trigger ห้ามลบ)
-- จะไม่มีอะไรถูกลบเลย และ SQL Editor จะแสดงข้อความ error สีแดง → ส่งข้อความนั้นมาให้ดูได้
-- =====================================================================

begin;

-- 1) สำรองไว้ในฐานข้อมูล (ถ้ามีอยู่แล้วจะไม่ทับของเดิม) และปิดการเข้าถึงจากหน้าเว็บ
create table if not exists public.stock_transactions_backup_20261209 as table public.stock_transactions;
create table if not exists public.stock_balances_backup_20261209 as table public.stock_balances;
alter table public.stock_transactions_backup_20261209 enable row level security;
alter table public.stock_balances_backup_20261209 enable row level security;
revoke all on public.stock_transactions_backup_20261209 from anon, authenticated;
revoke all on public.stock_balances_backup_20261209 from anon, authenticated;

-- 2) ลบประวัติความเคลื่อนไหวทั้งหมด (สต็อคการ์ดจะไม่มีรายการ)
delete from public.stock_transactions;

-- 3) ตั้งยอดคงเหลือทุกแถว (ทุกคลัง/ตำแหน่งจัดเก็บ) เป็น 0 — ไม่แตะ quantity_reserved
update public.stock_balances set quantity_on_hand = 0 where quantity_on_hand <> 0;

-- 4) (ไม่บังคับ) ลบ "บรรทัดเพิ่มเติม" ที่เพิ่มเองด้านล่างสต็อคการ์ดด้วย — เอา -- ออกถ้าต้องการ
-- delete from public.stock_card_extra_rows;

commit;

-- ตรวจผลหลัง commit: ทั้งสองค่าต้องเป็น 0
select
  (select count(*) from public.stock_transactions)                          as remaining_tx,
  (select count(*) from public.stock_balances where quantity_on_hand <> 0)  as nonzero_balances;


-- ---------------------------------------------------------------------
-- กู้คืนภายหลัง (ถ้าต้องการย้อนกลับ) — รันเมื่อจำเป็นเท่านั้น
-- ---------------------------------------------------------------------
-- begin;
--   delete from public.stock_transactions;
--   insert into public.stock_transactions select * from public.stock_transactions_backup_20261209;
--   delete from public.stock_balances;
--   insert into public.stock_balances select * from public.stock_balances_backup_20261209;
-- commit;
