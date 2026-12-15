-- 20261229: ปิดสิทธิ์เรียก record_receive_details จาก anon/PUBLIC (ปิดช่องที่ระบุใน docs/known-gaps.md ข้อ 1)
-- ไม่เดาชื่อตารางหรือ signature: วนหาทุก overload ของฟังก์ชันที่มีอยู่จริงใน schema public
-- ถ้าไม่มีฟังก์ชันนี้ในฐานข้อมูล จะข้ามพร้อม NOTICE รันซ้ำได้ (idempotent)
do $$
declare
  r record;
  found boolean := false;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'record_receive_details'
  loop
    found := true;
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated', r.sig);
    raise notice 'revoked public/anon, granted authenticated: %', r.sig;
  end loop;
  if not found then
    raise notice 'record_receive_details not found in public schema - skipped';
  end if;
end
$$;
