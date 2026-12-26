-- ประวัติการแก้ไขผู้ใช้ (เก็บเฉพาะช่องที่ระบุ ไม่เก็บรหัสผ่าน/ลายเซ็น)
create table if not exists public.user_change_log (
  id bigint generated always as identity primary key,
  changed_at timestamptz not null default now(),
  actor_id uuid,
  table_name text not null,
  action text not null,
  target_name text,
  changes jsonb not null default '{}'::jsonb
);
create index if not exists user_change_log_at on public.user_change_log (changed_at desc);

alter table public.user_change_log enable row level security;
drop policy if exists user_change_log_admin_select on public.user_change_log;
create policy user_change_log_admin_select
  on public.user_change_log for select to authenticated
  using (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role = 'admin'));
revoke insert, update, delete on public.user_change_log from anon, authenticated;

create or replace function public.log_user_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  n jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  r jsonb;
  diff jsonb := '{}'::jsonb;
  k text;
  who text;
begin
  -- การบันทึกประวัติพลาดต้องไม่ทำให้การแก้ข้อมูลจริงล้มเหลว
  begin
    r := case when tg_op = 'DELETE' then o else n end;
    foreach k in array array['employee_code','full_name','username','department_id','position','role','is_active'] loop
      if coalesce(o -> k, 'null'::jsonb) <> coalesce(n -> k, 'null'::jsonb) then
        diff := diff || jsonb_build_object(k, jsonb_build_array(o -> k, n -> k));
      end if;
    end loop;
    if diff = '{}'::jsonb then return null; end if;
    who := r ->> 'full_name';
    if who is null and r ->> 'user_id' is not null then
      select p.full_name into who from public.profiles p where p.user_id = (r ->> 'user_id')::uuid;
    end if;
    if who is null and r ->> 'directory_id' is not null then
      select d.full_name into who from public.employee_directory d where d.id = (r ->> 'directory_id')::uuid;
    end if;
    insert into public.user_change_log (actor_id, table_name, action, target_name, changes)
    values (auth.uid(), tg_table_name, tg_op, who, diff);
  exception when others then
    raise warning 'log_user_change: %', sqlerrm;
  end;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles','employee_directory','user_roles',
    'employee_department_access','employee_directory_department_access'] loop
    execute format('drop trigger if exists trg_user_change_log on public.%I', t);
    execute format('create trigger trg_user_change_log after insert or update or delete on public.%I for each row execute function public.log_user_change()', t);
  end loop;
end $$;
