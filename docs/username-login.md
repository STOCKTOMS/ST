# เข้าสู่ระบบด้วย Username + Password

## สิ่งที่เปลี่ยน
- หน้า Login รับ Username แทนอีเมล
- Edge Function `login-with-username` ค้นหา username ใน `profiles` แล้วตรวจรหัสผ่านกับ Supabase Auth ฝั่งเซิร์ฟเวอร์ โดยไม่ส่งอีเมล Auth กลับไปยัง Browser และคืนค่าสถานะ "ต้องเปลี่ยนรหัสผ่านครั้งแรก" ให้หน้าเว็บด้วย
- หน้า Admin เพิ่มช่อง Username และบันทึกลง `profiles` หรือ `employee_directory` ตามประเภทผู้ใช้
- การเพิ่มพนักงานใหม่ต้องกรอก Username, ชื่อ, แผนก, บทบาท และรหัสผ่านเริ่มต้น (8–72 ตัวอักษร) ระบบสร้างบัญชี Auth ให้ทันทีโดยใช้ตัวระบุภายในที่สร้างอัตโนมัติ **ไม่ส่งอีเมล**
- หน้าจอ Admin (ตัวแก้ไขผู้ใช้ รายชื่อผู้ใช้ ทะเบียนพนักงาน ข้อความกิจกรรม) ไม่แสดงและไม่ขออีเมลอีกแล้ว
- การแก้ Username อัปเดต `profiles.username` และ `employee_directory.username` ที่ตรงกัน ตรวจความไม่ซ้ำข้ามทั้งสองตาราง (บังคับด้วย unique index) และไม่แก้ตัวระบุ Auth ภายในของบัญชีเดิม
- ลืมรหัสผ่าน: ให้ติดต่อ Admin เพื่อตั้งรหัสผ่านใหม่จากหน้าจัดการผู้ใช้

## ขั้นตอนติดตั้ง (จำเป็น)
1. สำรองฐานข้อมูลก่อนเปลี่ยนระบบ
2. รัน migration ใน Supabase SQL Editor (ถ้ารันไว้แล้วไม่ต้องรันซ้ำ):
   `20261111_username_login.sql` และ `20261111b_username_temp_password.sql`
   (ลำดับทั้งหมดดู [supabase/migrations/README.md](../supabase/migrations/README.md))
3. Deploy Edge Functions จาก `supabase/functions/`:
   ```bash
   supabase functions deploy login-with-username --no-verify-jwt
   supabase functions deploy invite-employee
   supabase functions deploy admin-manage-user
   ```
   - `login-with-username` ต้อง **ไม่ตรวจ JWT** (`--no-verify-jwt`) เพราะผู้ใช้ยังไม่ได้ Login ตอนเรียกใช้
   - `invite-employee` และ `admin-manage-user` ตรวจ JWT ตามปกติ
   - ต้องมีค่า `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` ใน Edge Function Secrets ซึ่งต้องเป็นค่าของโปรเจกต์ใหม่ (โดยทั่วไป Supabase ใส่ให้อัตโนมัติ ให้ตรวจสอบว่าถูกโปรเจกต์)
4. Deploy frontend เวอร์ชันนี้
5. ไปที่ Admin > ข้อมูลผู้ใช้งาน แล้วตรวจสอบ/กำหนด Username ให้ผู้ใช้แต่ละคนก่อนเริ่มใช้
   (บัญชีเดิมถูกตั้ง Username ให้อัตโนมัติจากรหัสพนักงานถ้าไม่ซ้ำ ไม่เช่นนั้นเป็น `user_<รหัสสั้น>`)
6. ทดสอบด้วยบัญชี Admin และบัญชีพนักงานอย่างน้อย 1 บัญชี รวมถึงทดสอบออกจากระบบและ Login ใหม่

## รหัสผ่านชั่วคราวและบังคับเปลี่ยนเมื่อ Login ครั้งแรก
- บัญชีใหม่ที่สร้างผ่านหน้าเพิ่มพนักงานถูกตั้ง `must_change_password = true` และระบบบังคับให้เปลี่ยนรหัสผ่านหลัง Login ครั้งแรก (หน้า `SetPassword`)
- Admin ตั้งรหัสผ่านใหม่ให้บัญชีเดิมได้จากหน้าจัดการผู้ใช้
- รหัสผ่านแสดงให้ Admin ในหน้าจอขณะตั้งค่าเท่านั้น ควรส่งให้พนักงานผ่านช่องทางส่วนตัว และไม่ควรใช้รหัสผ่านเดียวกันหลายคน

## รายการทดสอบหลัง deploy
- เพิ่มพนักงานใหม่ด้วย Username ที่ไม่ซ้ำและรหัสผ่าน 8–72 ตัว
- เข้าสู่ระบบด้วย Username และรหัสผ่านที่กำหนด
- ตรวจว่าบัญชีใหม่ถูกบังคับให้เปลี่ยนรหัสผ่านครั้งแรก
- ลองเพิ่ม Username ซ้ำทั้งกับบัญชี Login และทะเบียนพนักงาน (ต้องถูกปฏิเสธ)
- แก้ Username ของบัญชีเดิมแล้วทดสอบ Login อีกครั้ง

## ข้อควรทราบ
- Supabase Auth ยังเก็บ credential ภายในตามกลไกของ Supabase ผู้ใช้ปลายทางกรอกเพียง Username และ Password ตัวระบุ Auth ภายในไม่แสดงในหน้า Login
- ตัวระบุ Auth (อีเมลภายใน) ของบัญชีเดิมถูกเก็บไว้เพื่อความเข้ากันได้ **ห้ามลบหรือเปลี่ยนแบบกลุ่ม**
- ห้ามเปิดเผย Service Role Key ใน frontend หรือไฟล์ `.env` ที่ขึ้นต้นด้วย `VITE_`
- `login-with-username` ยังไม่มีการจำกัดจำนวนครั้งที่ลองรหัสผิด (ดู [known-gaps.md](known-gaps.md))
