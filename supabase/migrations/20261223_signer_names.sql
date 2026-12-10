-- ชื่อผู้ลงนามในใบเบิก/ใบคืนของ: บางบทบาทอ่านตาราง profiles ของคนอื่นไม่ได้ (RLS) ชื่อผู้อนุมัติ/ผู้จ่ายของจึงขึ้นเป็น "ผู้ใช้ xxxx..."
-- ฟังก์ชันนี้คืนเฉพาะ ชื่อ-ตำแหน่ง (ไม่คืนอีเมล/ข้อมูลอื่น) ให้ผู้ใช้ที่ล็อกอินแล้ว เพื่อใช้แสดงในเอกสารเท่านั้น
-- ทดสอบบน staging ก่อนรันบน production

create or replace function public.signer_names(p_ids uuid[])
returns table (user_id uuid, full_name text, "position" text)
language sql
stable
security definer
set search_path to ''
as $function$
  select p.user_id, p.full_name, p."position"
    from public.profiles p
   where auth.uid() is not null
     and p.user_id = any (p_ids[1:200]);
$function$;

revoke all on function public.signer_names(uuid[]) from public, anon;
grant execute on function public.signer_names(uuid[]) to authenticated;
