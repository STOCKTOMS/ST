-- Employee directory is independent from Supabase Auth accounts.
-- Run this migration in Supabase SQL Editor before importing employee records.
create table if not exists public.employee_directory (
  id uuid primary key default gen_random_uuid(),
  employee_code text unique,
  first_name text not null,
  last_name text,
  full_name text not null,
  email text,
  department_id uuid references public.departments(id) on delete set null,
  position text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists employee_directory_full_name_idx
  on public.employee_directory (full_name);
create index if not exists employee_directory_department_idx
  on public.employee_directory (department_id);
create index if not exists employee_directory_active_idx
  on public.employee_directory (is_active);

alter table public.employee_directory enable row level security;

drop policy if exists employee_directory_admin_select on public.employee_directory;
create policy employee_directory_admin_select
  on public.employee_directory for select to authenticated
  using (exists (
    select 1 from public.user_roles r
    where r.user_id = auth.uid() and r.role = 'admin'
  ));

drop policy if exists employee_directory_admin_insert on public.employee_directory;
create policy employee_directory_admin_insert
  on public.employee_directory for insert to authenticated
  with check (exists (
    select 1 from public.user_roles r
    where r.user_id = auth.uid() and r.role = 'admin'
  ));

drop policy if exists employee_directory_admin_update on public.employee_directory;
create policy employee_directory_admin_update
  on public.employee_directory for update to authenticated
  using (exists (
    select 1 from public.user_roles r
    where r.user_id = auth.uid() and r.role = 'admin'
  ))
  with check (exists (
    select 1 from public.user_roles r
    where r.user_id = auth.uid() and r.role = 'admin'
  ));

drop policy if exists employee_directory_admin_delete on public.employee_directory;
create policy employee_directory_admin_delete
  on public.employee_directory for delete to authenticated
  using (exists (
    select 1 from public.user_roles r
    where r.user_id = auth.uid() and r.role = 'admin'
  ));

comment on table public.employee_directory is
  'ทะเบียนพนักงาน ไม่ผูกกับ auth.users; email, last_name, position และ department_id เป็น optional';


-- Refresh PostgREST schema cache so the app can see the new table.
NOTIFY pgrst, 'reload schema';
