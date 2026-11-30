# เปลี่ยนระบบเข้าสู่ระบบเป็น Username + Password

## สิ่งที่เปลี่ยน
- หน้า Login รับ Username แทนอีเมล
- Edge Function `login-with-username` ค้นหา username ใน `profiles` แล้วตรวจรหัสผ่านกับ Supabase Auth ฝั่งเซิร์ฟเวอร์ โดยไม่ส่งอีเมล Auth กลับไปยัง Browser
- หน้า Admin เพิ่มช่อง Username และบันทึกลง `profiles` หรือ `employee_directory` ตามประเภทผู้ใช้
- หน้าจอและขั้นตอนเพิ่ม/แก้ไขพนักงานใช้ Username แทน ไม่แสดงหรือขออีเมล
- การลืมรหัสผ่านให้ติดต่อ Admin เพื่อให้ Admin ตั้งรหัสผ่านใหม่จากหน้าจัดการผู้ใช้

## ขั้นตอนติดตั้ง (จำเป็น)
1. สำรองฐานข้อมูลก่อนเปลี่ยนระบบ
2. เปิด Supabase SQL Editor แล้วรัน `USERNAME_LOGIN_MIGRATION.sql` และ `USERNAME_TEMP_PASSWORD_MIGRATION.sql` (ถ้ารันไว้แล้วไม่ต้องรันซ้ำ)
3. Deploy Edge Functions `login-with-username`, `invite-employee` และ `admin-manage-user` จากโฟลเดอร์ `supabase/functions`
   - ตั้งค่า `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` ใน Edge Function Secrets (ค่า 3 ตัวนี้ต้องเป็นค่าของโปรเจกต์ใหม่)
4. ตั้ง `login-with-username` เป็น `verify_jwt = false` เพราะผู้ใช้ยังไม่ได้ Login ตอนเรียกใช้งาน ส่วน `invite-employee` และ `admin-manage-user` ให้ตรวจ JWT ตามปกติ
5. Deploy frontend เวอร์ชันนี้
6. ไปที่ Admin > ข้อมูลผู้ใช้งาน แล้วตรวจสอบ/กำหนด Username ให้ผู้ใช้แต่ละคนก่อนเริ่มใช้
7. ทดสอบด้วยบัญชี Admin และบัญชีพนักงานอย่างน้อย 1 บัญชี รวมถึงทดสอบออกจากระบบและ Login ใหม่

## ข้อควรทราบ
- Supabase Auth ยังเก็บ credential ภายในตามกลไกของ Supabase; ผู้ใช้ปลายทางกรอกเพียง Username และ Password เท่านั้น ตัวระบุ Auth ภายในจะไม่แสดงในหน้า Login
- การเพิ่มพนักงานใหม่ต้องกำหนด Username และรหัสผ่านเริ่มต้น ระบบจะสร้างบัญชี Auth ให้ทันทีโดยไม่ส่งอีเมล
- บัญชีเดิมยังใช้ Username ที่บันทึกใน `profiles` และตัวระบุ Auth เดิมภายในได้ โดยไม่ต้องเปลี่ยนรหัสผ่าน
- ไม่ควรเปิดเผย Service Role Key ใน frontend หรือไฟล์ `.env` ที่ขึ้นต้นด้วย `VITE_`


## รหัสผ่านชั่วคราวและบังคับเปลี่ยนเมื่อ Login ครั้งแรก
- บัญชีใหม่ที่สร้างผ่านหน้าเพิ่มพนักงานจะถูกตั้ง `must_change_password = true` และระบบจะบังคับให้เปลี่ยนรหัสผ่านหลัง Login ครั้งแรก
- Admin ยังสามารถตั้งรหัสผ่านใหม่ให้บัญชีเดิมได้จากหน้าจัดการผู้ใช้
- รหัสผ่านจะแสดงให้ Admin ในหน้าจอขณะตั้งค่าเท่านั้น ควรส่งให้พนักงานผ่านช่องทางส่วนตัว และไม่ควรใช้รหัสผ่านเดียวกันหลายคน
