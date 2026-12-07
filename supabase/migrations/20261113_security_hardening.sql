-- 20261113: ความปลอดภัย + การตรวจสอบย้อนหลัง
-- รันใน Supabase SQL Editor "ก่อน" deploy Edge Functions และหน้าเว็บรุ่นนี้
-- ทุกคำสั่งรันซ้ำได้ (idempotent)

-- 1) จำกัดจำนวนครั้งที่ลองรหัสผ่านผิด (ใช้โดย Edge Function login-with-username)
--    เก็บเฉพาะครั้งที่ล้มเหลว; Edge Function ล้างแถวเก่ากว่า 1 วันเอง
create table if not exists public.login_failures (
  id bigint generated always as identity primary key,
  username text not null,
  ip text not null default 'unknown',
  attempted_at timestamptz not null default now()
);
create index if not exists login_failures_username_time_idx on public.login_failures (username, attempted_at desc);
create index if not exists login_failures_ip_time_idx on public.login_failures (ip, attempted_at desc);
alter table public.login_failures enable row level security;
-- ไม่สร้าง policy ใดๆ: เฉพาะ service role (Edge Function) เข้าถึงได้ ผู้ใช้เว็บอ่าน/เขียนไม่ได้
revoke all on public.login_failures from anon, authenticated;

-- 2) บันทึกข้อความ LINE ที่ส่งไม่สำเร็จ (โควตาเต็ม / LINE ตอบ error) ใช้โดย Edge Function line-push
create table if not exists public.line_delivery_failures (
  id bigint generated always as identity primary key,
  notification_id text,
  user_id uuid,
  target_page text,
  reason text not null,   -- quota_hard_limit | quota_soft_limit | push_failed
  detail text,
  created_at timestamptz not null default now()
);
create index if not exists line_delivery_failures_created_idx on public.line_delivery_failures (created_at desc);
alter table public.line_delivery_failures enable row level security;
revoke all on public.line_delivery_failures from anon, authenticated;
grant select on public.line_delivery_failures to authenticated;
drop policy if exists "admins read line_delivery_failures" on public.line_delivery_failures;
create policy "admins read line_delivery_failures" on public.line_delivery_failures
  for select to authenticated
  using (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role = 'admin'));

-- 3) ล้างธง must_change_password อัตโนมัติเมื่อผู้ใช้เปลี่ยนรหัสผ่านจริง
--    (เดิมไม่มีโค้ดใดล้างธงนี้เลย) ผูกกับการเปลี่ยน encrypted_password ใน auth.users
--    หมายเหตุ: ตอน Admin รีเซ็ตรหัสให้ผู้ใช้ ธงจะถูกล้างก่อน แล้วหน้า AdminUsers ตั้งเป็น true ทีหลัง (ลำดับถูกต้องอยู่แล้ว)
create or replace function public.handle_password_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.encrypted_password is distinct from old.encrypted_password then
    update public.profiles set must_change_password = false where user_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function public.handle_password_changed() from public, anon, authenticated;

drop trigger if exists on_auth_user_password_changed on auth.users;
create trigger on_auth_user_password_changed
  after update of encrypted_password on auth.users
  for each row execute function public.handle_password_changed();
