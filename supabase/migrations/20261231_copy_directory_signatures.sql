-- คัดลอกลายเซ็นในทะเบียนพนักงาน (employee_directory_signatures) ไปเป็นลายเซ็นของบัญชีที่จับคู่กันแล้ว (user_signatures)
-- ใช้กับบัญชีที่สร้างไว้ก่อนที่ Edge Function admin-manage-user (create_login) จะคัดลอกลายเซ็นให้อัตโนมัติ
--
-- กติกา (ตรงกับที่หน้าเว็บจับคู่ใน mergePeople): จับคู่ด้วย employee_code เท่านั้น และต้องตรงกับทะเบียนแค่แถวเดียว
--   - ไม่ทับลายเซ็นที่บัญชีมีอยู่แล้ว (on conflict do nothing)
--   - ข้ามลายเซ็นที่ไม่ใช่รูปภาพ (data:image/png|jpeg|webp;base64,)
-- รันซ้ำได้ ปลอดภัย (รันใน Supabase SQL Editor ครั้งเดียว) ทดสอบบน staging ก่อนรันบน production
-- ตรวจก่อนรันได้ด้วย select ด้านล่าง (ปรับเป็น select ตัวนับ) ว่าจะคัดลอกกี่บัญชี

insert into public.user_signatures (user_id, signature_data, updated_at)
select p.user_id, s.signature_data, now()
  from public.profiles p
  join public.employee_directory d
    on lower(btrim(d.employee_code)) = lower(btrim(p.employee_code))
  join public.employee_directory_signatures s
    on s.employee_directory_id = d.id
 where nullif(btrim(p.employee_code), '') is not null
   and s.signature_data ~ '^data:image/(png|jpeg|webp);base64,'
   and (
     select count(*) from public.employee_directory d2
      where lower(btrim(d2.employee_code)) = lower(btrim(p.employee_code))
   ) = 1
on conflict (user_id) do nothing;
