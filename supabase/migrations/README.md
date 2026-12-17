# Supabase migrations

ในโฟลเดอร์นี้มี migration เพียงบางส่วน (9 ไฟล์) เช่น ทะเบียนพนักงาน, username login, ลายเซ็น, `count_rows_by_status`, `issue_stock_request`, `20261113_security_hardening` (ตาราง `login_failures`, `line_delivery_failures` และ trigger ล้าง `must_change_password`), `20261114_line_link_failures` (ตัวนับรหัสผูกบัญชี LINE ผิด)

**ยังไม่มีในแพ็กเกจ:** ตารางพื้นฐาน, นโยบาย RLS, trigger และ RPC ส่วนใหญ่ที่หน้าเว็บเรียก (เช่น `create_stock_request`, `decide_stock_request`, `adjust_stock`, `receive_stock_return`, `line_decide_request`) รวมถึง Database Webhook ที่ตาราง `user_notifications` ที่ใช้เรียก `line-push`

ก่อนแก้ Schema, RLS, Trigger, RPC หรือ Function ที่พึ่งพา Database ให้ดึง schema จาก Supabase project ที่ใช้งานจริง (`supabase db dump --schema public > supabase/schema.sql`) มาเก็บก่อน ห้ามสร้าง migration จากการคาดเดาชื่อตารางหรือ policy

หลังเพิ่ม migration แล้วให้ตรวจสอบบน Development/Staging และสำรองข้อมูลก่อนนำไปรัน Production

**เพิ่ม 14 ธ.ค. 2026:** `20261227_stock_alert_summary.sql` (ฟังก์ชัน `get_stock_alert_summary` นับสินค้าหมดสต็อกฝั่งฐานข้อมูล) ไม่บังคับ — ถ้ายังไม่รัน หน้าเว็บใช้วิธีเดิม แต่การรันจะทำให้ Dashboard และป้ายเมนูโหลดเร็วขึ้นมาก ใช้เฉพาะคอลัมน์ที่โค้ดหน้าเว็บอ้างถึงอยู่แล้ว (`parts`: id, part_code, part_name, unit, min_stock, is_active, "ประเภทหลัก"; `stock_balances`: part_id, quantity_on_hand) ทดสอบบน Staging ก่อนรันจริง

**เพิ่ม 15 ธ.ค. 2026:** `20261229_revoke_record_receive_details.sql` (ถอนสิทธิ์ `anon`/`PUBLIC` ของ `record_receive_details` ทุก overload แล้วให้เฉพาะ `authenticated` ไม่เดาชื่อตาราง ข้ามเองถ้าไม่มีฟังก์ชัน รันซ้ำได้) ควรรัน

**เพิ่ม 15 ธ.ค. 2026:** `20261228_performance_indexes.sql` (ดัชนีเร่งคิวรีของ `stock_balances`, `stock_transactions`, `stock_requests`, `stock_return_requests`, `parts`, `user_notifications`) ไม่บังคับ ไม่เปลี่ยนข้อมูลหรือพฤติกรรมของระบบ — สคริปต์ตรวจก่อนว่าตารางและคอลัมน์มีอยู่จริงจึงสร้าง ถ้าไม่มีจะข้ามพร้อมข้อความ NOTICE และใช้ `create index if not exists` จึงรันซ้ำได้ ดูใน Supabase > Advisors > Performance ก่อนว่ามีดัชนีเหล่านี้อยู่แล้วหรือไม่ และรันนอกเวลาทำงานถ้าตารางใหญ่

**เพิ่ม 17 ธ.ค. 2026:** `20261231_copy_directory_signatures.sql` (คัดลอกลายเซ็นในทะเบียนพนักงานไปบัญชีที่จับคู่ด้วย `employee_code` แล้ว ไม่ทับของเดิม รันซ้ำได้ ต้องมีตาราง `employee_directory_signatures` จาก `20261111c` ก่อน)

- `20270101_request_photos_blank_return.sql` — แนบรูปในใบคืนของเปล่า/ฉบับร่างใบคืนของ (ต้องรัน `20261230_request_photos.sql` ก่อน รันซ้ำได้)
