-- Admin can manage signatures for both Auth users and employees without a login account.
-- Auth-user signatures continue to be stored in public.user_signatures.
-- Directory-only employee signatures are stored separately by employee_directory.id.

create table if not exists public.employee_directory_signatures (
  employee_directory_id uuid primary key references public.employee_directory(id) on delete cascade,
  signature_data text not null,
  updated_at timestamptz not null default now(),
  constraint employee_directory_signatures_data_length
    check (length(signature_data) <= 300000)
);

alter table public.employee_directory_signatures enable row level security;

drop policy if exists employee_directory_signatures_admin_select on public.employee_directory_signatures;
create policy employee_directory_signatures_admin_select
  on public.employee_directory_signatures for select to authenticated
  using (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role = 'admin'));

drop policy if exists employee_directory_signatures_admin_insert on public.employee_directory_signatures;
create policy employee_directory_signatures_admin_insert
  on public.employee_directory_signatures for insert to authenticated
  with check (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role = 'admin'));

drop policy if exists employee_directory_signatures_admin_update on public.employee_directory_signatures;
create policy employee_directory_signatures_admin_update
  on public.employee_directory_signatures for update to authenticated
  using (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role = 'admin'))
  with check (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role = 'admin'));

drop policy if exists employee_directory_signatures_admin_delete on public.employee_directory_signatures;
create policy employee_directory_signatures_admin_delete
  on public.employee_directory_signatures for delete to authenticated
  using (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role = 'admin'));

-- Preserve admin management for users who already have an Auth account.
drop policy if exists user_signatures_admin_insert on public.user_signatures;
create policy user_signatures_admin_insert on public.user_signatures for insert to authenticated
  with check (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role = 'admin'));
drop policy if exists user_signatures_admin_update on public.user_signatures;
create policy user_signatures_admin_update on public.user_signatures for update to authenticated
  using (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role = 'admin'))
  with check (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role = 'admin'));

notify pgrst, 'reload schema';

grant select, insert, update, delete on public.employee_directory_signatures to authenticated;
