-- ดัชนี (index) เพิ่มความเร็วคิวรีหลักของหน้าเว็บ
-- ปลอดภัยที่จะรันซ้ำ: สร้างเฉพาะดัชนีที่ยังไม่มี และข้ามให้เองถ้าตารางหรือคอลัมน์ไม่มีอยู่จริง
-- (โครงสร้างตารางหลักไม่อยู่ใน repo จึงตรวจก่อนสร้างทุกครั้ง)
-- ก่อนรัน แนะนำดู Supabase > Advisors > Performance ว่ามีดัชนีเหล่านี้อยู่แล้วหรือไม่
-- ถ้าตารางมีข้อมูลมาก การสร้างดัชนีจะล็อกการเขียนช่วงสั้น ๆ ให้รันนอกเวลาทำงาน

create or replace function pg_temp.ensure_index(
  p_name text,
  p_table text,
  p_columns text[],
  p_definition text
) returns void
language plpgsql
as $$
declare
  col text;
begin
  if to_regclass('public.' || p_table) is null then
    raise notice 'ข้าม %: ไม่พบตาราง %', p_name, p_table;
    return;
  end if;
  foreach col in array p_columns loop
    if not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = p_table and column_name = col
    ) then
      raise notice 'ข้าม %: ตาราง % ไม่มีคอลัมน์ %', p_name, p_table, col;
      return;
    end if;
  end loop;
  execute format('create index if not exists %I on public.%I %s', p_name, p_table, p_definition);
end;
$$;

-- ยอดคงเหลือ: ดึงตามสินค้า / ตามคลัง (หน้าสต็อคการ์ด, สินค้าใกล้หมด, นับสต็อก)
select pg_temp.ensure_index('stock_balances_part_idx', 'stock_balances', array['part_id'], '(part_id)');
select pg_temp.ensure_index('stock_balances_warehouse_part_idx', 'stock_balances', array['warehouse_id','part_id'], '(warehouse_id, part_id)');

-- ประวัติเคลื่อนไหว: ดึงตามสินค้าเรียงเวลา (สต็อคการ์ด) และตามช่วงเวลา (พยากรณ์, ส่งออก Excel)
select pg_temp.ensure_index('stock_transactions_part_created_idx', 'stock_transactions', array['part_id','created_at'], '(part_id, created_at)');
select pg_temp.ensure_index('stock_transactions_created_idx', 'stock_transactions', array['created_at'], '(created_at)');

-- ใบเบิก / ใบคืนของ: นับและกรองตามสถานะ เรียงตามวันที่แก้ไข (Dashboard, ป้ายเมนู, หน้าอนุมัติ)
select pg_temp.ensure_index('stock_requests_status_updated_idx', 'stock_requests', array['status','updated_at'], '(status, updated_at desc)');
select pg_temp.ensure_index('stock_requests_created_idx', 'stock_requests', array['created_at'], '(created_at desc)');
select pg_temp.ensure_index('stock_return_requests_status_updated_idx', 'stock_return_requests', array['status','updated_at'], '(status, updated_at desc)');
select pg_temp.ensure_index('stock_return_requests_created_idx', 'stock_return_requests', array['created_at'], '(created_at desc)');

-- รายการสินค้าที่เปิดใช้งาน เรียงตามรหัส (โหลดรายการสินค้าทั้งหมด)
select pg_temp.ensure_index('parts_active_code_idx', 'parts', array['is_active','part_code'], '(part_code, id) where is_active');

-- แจ้งเตือนของผู้ใช้ (Realtime + ประวัติแจ้งเตือน)
select pg_temp.ensure_index('user_notifications_user_created_idx', 'user_notifications', array['user_id','created_at'], '(user_id, created_at desc)');

analyze;
