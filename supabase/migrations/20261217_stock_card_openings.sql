-- ยอดยกมาของสต็อคการ์ด (แก้ไขได้) — ใช้เพื่อแสดง/พิมพ์สต็อคการ์ดเท่านั้น
-- ไม่เปลี่ยนยอดคงเหลือจริงใน stock_balances และไม่สร้างรายการใน stock_transactions
-- ถ้ามีค่านี้ สต็อคการ์ดจะคำนวณยอดคงเหลือหลังแต่ละแถวต่อจากยอดยกมานี้
-- ดูได้ทุกคนที่ล็อกอิน / แก้ไขได้เฉพาะ admin และ store_head

create table if not exists public.stock_card_openings (
  part_id uuid primary key references public.parts(id) on delete cascade,
  opening_qty numeric not null check (opening_qty >= 0),
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);

alter table public.stock_card_openings enable row level security;

drop policy if exists stock_card_openings_select on public.stock_card_openings;
drop policy if exists stock_card_openings_insert on public.stock_card_openings;
drop policy if exists stock_card_openings_update on public.stock_card_openings;
drop policy if exists stock_card_openings_delete on public.stock_card_openings;

create policy stock_card_openings_select on public.stock_card_openings for select to authenticated
  using (true);
create policy stock_card_openings_insert on public.stock_card_openings for insert to authenticated
  with check (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role::text in ('admin', 'store_head')));
create policy stock_card_openings_update on public.stock_card_openings for update to authenticated
  using (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role::text in ('admin', 'store_head')))
  with check (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role::text in ('admin', 'store_head')));
create policy stock_card_openings_delete on public.stock_card_openings for delete to authenticated
  using (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role::text in ('admin', 'store_head')));

revoke all on public.stock_card_openings from anon;
grant select, insert, update, delete on public.stock_card_openings to authenticated;
