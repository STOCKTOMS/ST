-- employee_directory.role
-- หน้า Admin (AdminUsers.jsx) และตัวนำเข้า CSV (App.jsx) อ่าน/เขียนคอลัมน์ role
-- ใช้กำหนดบทบาท (requester / approver / store_head / admin) เพื่อจัดสายบังคับบัญชา
-- แต่ 20261110_employee_directory.sql เดิมไม่ได้สร้างคอลัมน์นี้
-- ใช้ "add column if not exists" จึงรันซ้ำได้ และไม่กระทบฐานที่มีคอลัมน์นี้อยู่แล้ว
alter table public.employee_directory
  add column if not exists role text not null default 'requester';

notify pgrst, 'reload schema';
