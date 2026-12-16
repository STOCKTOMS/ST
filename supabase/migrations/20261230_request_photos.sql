-- แนบรูปถ่ายในใบเบิก (ใช้กับ src/components/request/PhotoAttach.jsx)
-- ไม่บังคับ: ต้องรันก่อนตั้ง VITE_PHOTO_ATTACH=1  ทดสอบบน Staging ก่อน  รันซ้ำได้
-- ไม่ผูก foreign key กับ stock_requests เพราะไม่ทราบชนิดของ id ในฐานจริง ref_id เก็บเป็น text

create table if not exists public.request_photos (
  id           bigint generated always as identity primary key,
  ref_type     text not null check (ref_type in ('stock_request', 'return_request')),
  ref_id       text not null,
  storage_path text not null unique,
  created_by   uuid not null default auth.uid(),
  created_at   timestamptz not null default now()
);

-- ถ้ามีตาราง request_photos อยู่แล้ว (เช่นจาก upgrade pack เดิม) คำสั่ง create ด้านบนจะถูกข้าม
-- จึงต้องตรวจว่ามีคอลัมน์ที่หน้าเว็บใช้ (ref_type, ref_id, storage_path) และเติม created_by ให้ถ้ายังไม่มี
do $$
declare
  missing text;
begin
  select string_agg(c, ', ') into missing
  from unnest(array['ref_type', 'ref_id', 'storage_path']) as c
  where not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'request_photos' and column_name = c
  );
  if missing is not null then
    raise exception 'ตาราง request_photos ที่มีอยู่ไม่มีคอลัมน์: % — ตรวจโครงสร้างตารางก่อน (ดู docs/changelog.md REV.20)', missing;
  end if;
end $$;

-- แถวเก่าที่มีอยู่แล้วจะได้ created_by เป็น null (ผู้อัปโหลดเดิมไม่ทราบ) ยังดูได้ผ่านนโยบายของ admin/คลัง/ผู้อนุมัติ
alter table public.request_photos add column if not exists created_by uuid default auth.uid();

create index if not exists request_photos_ref_idx on public.request_photos (ref_type, ref_id);

alter table public.request_photos enable row level security;

drop policy if exists request_photos_insert_own on public.request_photos;
create policy request_photos_insert_own on public.request_photos
  for insert to authenticated
  with check (created_by = auth.uid() and storage_path like auth.uid()::text || '/%');

-- ดูได้: เจ้าของรูป, admin, หัวหน้าคลัง, ผู้อนุมัติ (ตามชื่อ role ที่ใช้ใน App.jsx)
drop policy if exists request_photos_select on public.request_photos;
create policy request_photos_select on public.request_photos
  for select to authenticated
  using (
    created_by = auth.uid()
    or exists (
      select 1 from public.user_roles r
      where r.user_id = auth.uid()
        and r.role in ('admin', 'store_head', 'approver', 'department_approver')
    )
  );

-- Storage bucket (private) ขนาดไม่เกิน 5 MB ต่อรูป เฉพาะ JPEG
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('request-photos', 'request-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists request_photos_obj_insert on storage.objects;
create policy request_photos_obj_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'request-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists request_photos_obj_select on storage.objects;
create policy request_photos_obj_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'request-photos'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (
        select 1 from public.user_roles r
        where r.user_id = auth.uid()
          and r.role in ('admin', 'store_head', 'approver', 'department_approver')
      )
    )
  );

-- ลบได้เฉพาะรูปของตัวเองที่ยังไม่ผูกกับเอกสาร
drop policy if exists request_photos_obj_delete on storage.objects;
create policy request_photos_obj_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'request-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not exists (select 1 from public.request_photos p where p.storage_path = name)
  );
