-- Temporary-password first-login enforcement for TOMS STOCK
begin;
alter table public.profiles add column if not exists must_change_password boolean not null default false;
notify pgrst, 'reload schema';
commit;
