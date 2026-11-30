# นำเข้าทะเบียนพนักงาน (Employee Directory)

ระบบนำเข้ารายชื่อจะบันทึกลง `public.employee_directory` โดยตรง **ไม่สร้างบัญชี Supabase Auth และไม่เรียก Edge Function `invite-employee`** จึงไม่จำเป็นต้องมีอีเมลหรือบัญชี Login

## คอลัมน์ CSV
- `first_name` (จำเป็น): ชื่อ
- `last_name` (ไม่บังคับ): นามสกุล
- `department` (ไม่บังคับ): ชื่อแผนก หากระบุ ต้องตรงกับชื่อแผนกในระบบ
- `position` (ไม่บังคับ): ตำแหน่ง

ไม่ต้องมีคอลัมน์ `role` เพราะบทบาท Login เป็นข้อมูลของบัญชีผู้ใช้ ไม่ใช่ข้อมูลทะเบียนพนักงาน

## ติดตั้งฐานข้อมูล
1. เปิด Supabase Dashboard > SQL Editor
2. รันไฟล์ `src/supabase/migrations/20261110_employee_directory.sql`
3. ตรวจสอบว่ามีตาราง `public.employee_directory`
4. เปิดหน้า Admin และนำเข้า CSV ได้

ตารางกำหนดสิทธิ์ RLS ให้ผู้ใช้ที่มี `user_roles.role = 'admin'` เท่านั้นที่อ่าน/เพิ่ม/แก้ไข/ลบทะเบียนพนักงานได้

> หมายเหตุ: Migration นี้เพิ่มตารางใหม่ ไม่ย้ายหรือลบข้อมูลใน `profiles` / `auth.users` ที่เป็นบัญชี Login เดิม


## แก้ปัญหา Could not find the table public.employee_directory
หากนำเข้าแล้วขึ้นข้อความนี้ ให้เปิด Supabase Dashboard > SQL Editor แล้ววาง/รันไฟล์ `FIX_EMPLOYEE_DIRECTORY.sql` ที่อยู่ระดับบนสุดของ ZIP จากนั้นรอประมาณ 10-30 วินาทีแล้วลองนำเข้าอีกครั้ง หากยังไม่พบตาราง ให้ตรวจสอบว่าโปรเจกต์ Supabase ใน Dashboard เป็นโปรเจกต์เดียวกับค่า `VITE_SUPABASE_URL` ของเว็บที่ Deploy อยู่
