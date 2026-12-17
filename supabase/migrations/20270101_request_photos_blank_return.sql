-- แนบรูปในใบคืนของเปล่า (blank_return) และฉบับร่างใบคืนของ (return_draft)
-- ต้องรัน 20261230_request_photos.sql ก่อน  รันซ้ำได้  ทดสอบบน Staging ก่อน
--
-- ref_type ใหม่:
--   blank_return : ref_id = blank_return_slips.id (uuid เก็บเป็น text เพราะ request_photos.ref_id เป็น text)
--   return_draft : ref_id = stock_return_drafts.id  รูปของฉบับร่าง เมื่อส่งฉบับร่างเป็นใบคืนจริง หน้าเว็บจะย้ายเป็น return_request
-- ไม่ผูก foreign key ด้วยเหตุผลเดียวกับ 20261230 (ref_id หลายตาราง/หลายชนิด)

do $$
begin
  if to_regclass('public.request_photos') is null then
    raise exception 'ไม่พบตาราง request_photos — รัน 20261230_request_photos.sql ก่อน';
  end if;
end $$;

-- 1) ขยาย check constraint ของ ref_type (ชื่อ constraint อาจต่างกันถ้าตารางมาจาก upgrade pack จึงหาจากนิยาม)
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.request_photos'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%ref_type%'
  loop
    execute format('alter table public.request_photos drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.request_photos
  add constraint request_photos_ref_type_check
  check (ref_type in ('stock_request', 'return_request', 'blank_return', 'return_draft'));

-- 2) ย้ายรูปจากฉบับร่างเป็นใบคืนจริง: เจ้าของรูปเปลี่ยนได้เฉพาะ return_draft -> return_request
--    (เปลี่ยนได้เฉพาะ ref_type/ref_id ในทางปฏิบัติ เพราะหน้าเว็บส่งสองคอลัมน์นี้เท่านั้น
--     คอลัมน์อื่นถูกจำกัดด้วย with check ที่ไม่ให้ย้ายออกนอกเจ้าของ)
drop policy if exists request_photos_move_draft on public.request_photos;
create policy request_photos_move_draft on public.request_photos
  for update to authenticated
  using (created_by = auth.uid() and ref_type = 'return_draft')
  with check (created_by = auth.uid() and ref_type = 'return_request');

-- 3) ลบรูปออกจากฉบับร่างได้ (เฉพาะของตัวเองและเฉพาะที่ยังเป็น return_draft)
--    หลังลบแถวนี้ นโยบายลบไฟล์ใน storage (request_photos_obj_delete) จึงอนุญาตให้ลบไฟล์ได้
drop policy if exists request_photos_delete_draft on public.request_photos;
create policy request_photos_delete_draft on public.request_photos
  for delete to authenticated
  using (created_by = auth.uid() and ref_type = 'return_draft');

-- นโยบาย select/insert เดิมครอบคลุมชนิดใหม่แล้ว:
--   insert: ผู้ใช้ผูกรูปของตัวเองเท่านั้น (created_by = auth.uid())
--   select: เจ้าของรูป หรือ admin / store_head / approver / department_approver
-- ถ้าตรวจ schema จริงแล้วผู้อนุมัติของแผนกใช้ชื่อ role อื่น ให้ปรับรายชื่อ role ใน 20261230 ด้วย
