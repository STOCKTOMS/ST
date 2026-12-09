-- ใบคืนของเปล่า: เพิ่ม foreign key department_id -> departments(id)
-- สาเหตุ: 20261210 เพิ่มคอลัมน์ department_id โดยไม่มี FK ทำให้ query ที่ embed "department:departments(name)" (PostgREST) ล้มเหลว
--   หน้า "อนุมัติใบคืนของ" จึงได้รายการว่าง และ export PDF/Excel ใบคืนเปล่าล้ม
-- โค้ดหน้าเว็บแก้ให้ไม่พึ่ง embed แล้ว (ดึงชื่อแผนกแยก) ไฟล์นี้ทำให้โครงสร้างถูกต้องและให้ embed ใช้ได้
-- ถ้ามีใบเก่าที่ department_id ไม่ตรงกับแผนกใดจะเพิ่ม FK ไม่ได้ ให้ตรวจก่อน:
--   select id, slip_no, department_id from public.blank_return_slips s
--    where department_id is not null and not exists (select 1 from public.departments d where d.id = s.department_id);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'blank_return_slips_department_id_fkey'
  ) then
    alter table public.blank_return_slips
      add constraint blank_return_slips_department_id_fkey
      foreign key (department_id) references public.departments(id);
  end if;
end $$;

notify pgrst, 'reload schema';
