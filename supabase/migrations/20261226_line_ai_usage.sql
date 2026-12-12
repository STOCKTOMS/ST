-- 20261226: ตัวนับการถามผู้ช่วย AI ใน LINE ต่อคนต่อวัน (ใช้โดย Edge Function line-webhook)
-- รันใน Supabase SQL Editor "ก่อน" deploy line-webhook เวอร์ชันที่มี AI ทุกคำสั่งรันซ้ำได้ (idempotent)
-- ถ้ายังไม่รัน line-webhook จะถอยไปใช้ตัวนับในหน่วยความจำ (ไม่พัง แต่ไม่แน่นหนา)
create table if not exists public.line_ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  created_at timestamptz not null default now()
);
create index if not exists line_ai_usage_user_time_idx
  on public.line_ai_usage (user_id, created_at desc);
alter table public.line_ai_usage enable row level security;
-- ไม่สร้าง policy ใดๆ: เฉพาะ service role (Edge Function) เข้าถึงได้ ผู้ใช้เว็บอ่าน/เขียนไม่ได้
revoke all on public.line_ai_usage from anon, authenticated;
