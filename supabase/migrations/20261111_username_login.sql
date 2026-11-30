-- TOMS STOCK: Username login migration
-- Run this in Supabase SQL Editor before deploying the frontend and Edge Function.

begin;

alter table public.profiles add column if not exists username text;
alter table public.employee_directory add column if not exists username text;

-- Backfill existing accounts from employee_code when unique; otherwise use a stable user-id based username.
with candidates as (
  select p.user_id,
         lower(regexp_replace(coalesce(nullif(trim(p.employee_code), ''), 'user_' || substr(replace(p.user_id::text, '-', ''), 1, 12)), '[^a-zA-Z0-9._-]', '', 'g')) as candidate,
         count(*) over (partition by lower(regexp_replace(coalesce(nullif(trim(p.employee_code), ''), 'user_' || substr(replace(p.user_id::text, '-', ''), 1, 12)), '[^a-zA-Z0-9._-]', '', 'g'))) as candidate_count
  from public.profiles p
  where p.username is null or trim(p.username) = ''
)
update public.profiles p
set username = case when c.candidate_count = 1 and length(c.candidate) between 3 and 40 then c.candidate
                    else 'user_' || substr(replace(p.user_id::text, '-', ''), 1, 12) end
from candidates c
where p.user_id = c.user_id;

-- Seed directory usernames from employee codes for staff who do not have a login account yet.
with directory_candidates as (
  select id,
         lower(regexp_replace(trim(employee_code), '[^a-zA-Z0-9._-]', '', 'g')) as candidate,
         count(*) over (partition by lower(regexp_replace(trim(employee_code), '[^a-zA-Z0-9._-]', '', 'g'))) as candidate_count
  from public.employee_directory
  where (username is null or trim(username) = '') and employee_code is not null
)
update public.employee_directory d
set username = case
  when c.candidate_count = 1 and length(c.candidate) between 3 and 40 then c.candidate
  else 'emp_' || substr(replace(d.id::text, '-', ''), 1, 12)
end
from directory_candidates c
where d.id = c.id;

create unique index if not exists profiles_username_unique_idx
  on public.profiles (lower(username)) where username is not null and trim(username) <> '';
create unique index if not exists employee_directory_username_unique_idx
  on public.employee_directory (lower(username)) where username is not null and trim(username) <> '';

create or replace function public.sync_directory_username_to_profile()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.username is null or trim(new.username) = '') and new.employee_code is not null then
    select d.username into new.username
    from public.employee_directory d
    where d.employee_code = new.employee_code
    limit 1;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_sync_directory_username on public.profiles;
create trigger profiles_sync_directory_username
before insert on public.profiles
for each row execute function public.sync_directory_username_to_profile();

commit;

-- Refresh PostgREST schema cache after adding the username columns.
notify pgrst, 'reload schema';
