# Supabase migrations

ในโฟลเดอร์นี้มี migration เพียงบางส่วน (9 ไฟล์) เช่น ทะเบียนพนักงาน, username login, ลายเซ็น, `count_rows_by_status`, `issue_stock_request`, `20261113_security_hardening` (ตาราง `login_failures`, `line_delivery_failures` และ trigger ล้าง `must_change_password`), `20261114_line_link_failures` (ตัวนับรหัสผูกบัญชี LINE ผิด)

**ยังไม่มีในแพ็กเกจ:** ตารางพื้นฐาน, นโยบาย RLS, trigger และ RPC ส่วนใหญ่ที่หน้าเว็บเรียก (เช่น `create_stock_request`, `decide_stock_request`, `adjust_stock`, `receive_stock_return`, `line_decide_request`) รวมถึง Database Webhook ที่ตาราง `user_notifications` ที่ใช้เรียก `line-push`

ก่อนแก้ Schema, RLS, Trigger, RPC หรือ Function ที่พึ่งพา Database ให้ดึง schema จาก Supabase project ที่ใช้งานจริง (`supabase db dump --schema public > supabase/schema.sql`) มาเก็บก่อน ห้ามสร้าง migration จากการคาดเดาชื่อตารางหรือ policy

หลังเพิ่ม migration แล้วให้ตรวจสอบบน Development/Staging และสำรองข้อมูลก่อนนำไปรัน Production
