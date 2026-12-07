-- 20261114: ตัวนับการใส่รหัสผูกบัญชี LINE ผิด (ใช้โดย Edge Function line-webhook)
-- รันใน Supabase SQL Editor "ก่อน" deploy line-webhook เวอร์ชันนี้ ทุกคำสั่งรันซ้ำได้ (idempotent)
-- ถ้ายังไม่รัน line-webhook จะถอยไปใช้ตัวนับในหน่วยความจำเหมือนเดิม (ไม่พัง แต่ไม่แน่นหนา)
create table if not exists public.line_link_failures (
  id bigint generated always as identity primary key,
  line_user_id text not null,
  attempted_at timestamptz not null default now()
);
create index if not exists line_link_failures_user_time_idx
  on public.line_link_failures (line_user_id, attempted_at desc);
alter table public.line_link_failures enable row level security;
-- ไม่สร้าง policy ใดๆ: เฉพาะ service role (Edge Function) เข้าถึงได้ ผู้ใช้เว็บอ่าน/เขียนไม่ได้
revoke all on public.line_link_failures from anon, authenticated;
