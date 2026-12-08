-- บรรทัดเพิ่มเติมด้านล่างสต็อคการ์ด (ข้อความอย่างเดียว ไม่กระทบจำนวน/ยอดคงเหลือ)
-- สิทธิ์: admin / store_head เท่านั้น
-- หมายเหตุ: ถือว่า parts.id เป็น uuid — ตรวจชนิดข้อมูลบน Supabase จริงก่อนรัน

create table if not exists public.stock_card_extra_rows (
  id uuid primary key default gen_random_uuid(),
  part_id uuid not null references public.parts(id) on delete cascade,
  row_date timestamptz not null default now(),
  list_label text,
  reference_no text,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint stock_card_extra_rows_len check (
    char_length(coalesce(list_label, '')) <= 300
    and char_length(coalesce(reference_no, '')) <= 100
    and char_length(coalesce(note, '')) <= 500
  )
);

create index if not exists stock_card_extra_rows_part_idx
  on public.stock_card_extra_rows (part_id, row_date);

alter table public.stock_card_extra_rows enable row level security;

drop policy if exists stock_card_extra_rows_select on public.stock_card_extra_rows;
drop policy if exists stock_card_extra_rows_insert on public.stock_card_extra_rows;
drop policy if exists stock_card_extra_rows_update on public.stock_card_extra_rows;
drop policy if exists stock_card_extra_rows_delete on public.stock_card_extra_rows;

create policy stock_card_extra_rows_select on public.stock_card_extra_rows for select to authenticated
  using (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role::text in ('admin', 'store_head')));
create policy stock_card_extra_rows_insert on public.stock_card_extra_rows for insert to authenticated
  with check (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role::text in ('admin', 'store_head')));
create policy stock_card_extra_rows_update on public.stock_card_extra_rows for update to authenticated
  using (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role::text in ('admin', 'store_head')))
  with check (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role::text in ('admin', 'store_head')));
create policy stock_card_extra_rows_delete on public.stock_card_extra_rows for delete to authenticated
  using (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role::text in ('admin', 'store_head')));

revoke all on public.stock_card_extra_rows from anon;
grant select, insert, update, delete on public.stock_card_extra_rows to authenticated;
