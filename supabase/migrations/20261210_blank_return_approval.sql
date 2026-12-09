-- ใบคืนของเปล่า: ต้องผ่านผู้อนุมัติ (หัวหน้าแผนก) ก่อน แล้วจึงส่งต่อให้คลัง (store_head/admin) ตรวจรับ
-- ต่อยอดจาก 20261209_blank_return_slips.sql (ต้องรันไฟล์นั้นก่อน)
--
-- ขั้นตอนใหม่:
--   สร้างใบ -> pending_approval (รอผู้อนุมัติ)
--     -> ผู้อนุมัติ "อนุมัติ"      -> pending (รอคลังตรวจรับ)  -> received (รับคืน) / rejected (คลังไม่รับ)
--     -> ผู้อนุมัติ "ไม่อนุมัติ"   -> approval_rejected (ไม่ส่งต่อคลัง ไม่เพิ่มสต็อก)
--   ผู้สร้างยกเลิกได้ตอนอยู่ใน pending_approval หรือ pending -> cancelled
--   คลังรับ/ไม่รับได้เฉพาะใบที่สถานะ pending (ผ่านผู้อนุมัติแล้ว) เหมือนเดิม จึงข้ามขั้นอนุมัติไม่ได้
--
-- ผู้อนุมัติ = admin หรือผู้ที่มีบทบาท approver / department_approver ในแผนกเดียวกับใบคืน
--   (แผนกหลักใน profiles.department_id หรือแผนกใน employee_department_access)
--   ผู้อนุมัติที่ไม่ใช่ admin อนุมัติใบที่ตัวเองสร้างไม่ได้
-- ใบที่สร้างไว้ก่อนรันไฟล์นี้และอยู่สถานะ pending จะคงสถานะเดิม (ไม่ย้อนกลับไปขออนุมัติ)
-- ทดสอบบน staging ก่อนรันบน production

alter table public.blank_return_slips
  add column if not exists department_id uuid,
  add column if not exists approval_by uuid,
  add column if not exists approval_at timestamptz,
  add column if not exists approval_note text;

alter table public.blank_return_slips drop constraint if exists blank_return_slips_status_check;
alter table public.blank_return_slips
  add constraint blank_return_slips_status_check
  check (status in ('pending_approval', 'approval_rejected', 'pending', 'received', 'rejected', 'cancelled'));
alter table public.blank_return_slips alter column status set default 'pending_approval';

create index if not exists blank_return_slips_dept_status_idx
  on public.blank_return_slips (department_id, status, created_at);

-- ---------- ผู้มีสิทธิ์อนุมัติใบคืนของแผนกนี้ ----------
create or replace function public.blank_return_can_approve(p_department_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1 from public.user_roles ur
     where ur.user_id = auth.uid() and ur.role::text = 'admin'
  ) or (
    p_department_id is not null
    and exists (
      select 1 from public.user_roles ur
       where ur.user_id = auth.uid() and ur.role::text in ('approver', 'department_approver')
    )
    and (
      exists (select 1 from public.profiles p
               where p.user_id = auth.uid() and p.department_id = p_department_id)
      or exists (select 1 from public.employee_department_access a
                  where a.user_id = auth.uid() and a.department_id = p_department_id)
    )
  );
$$;
revoke all on function public.blank_return_can_approve(uuid) from public, anon;
grant execute on function public.blank_return_can_approve(uuid) to authenticated;

-- ---------- อ่านได้: ผู้สร้าง / คลัง / ผู้อนุมัติของแผนกนั้น ----------
drop policy if exists blank_return_slips_select on public.blank_return_slips;
create policy blank_return_slips_select on public.blank_return_slips
  for select to authenticated
  using (
    created_by = auth.uid()
    -- คลังเห็นเฉพาะใบที่ผ่านผู้อนุมัติแล้ว (ไม่เห็นใบที่ยังรออนุมัติ/ไม่ผ่านอนุมัติ)
    or (public.blank_return_is_staff() and status not in ('pending_approval', 'approval_rejected'))
    or public.blank_return_can_approve(department_id)
  );

drop policy if exists blank_return_slip_items_select on public.blank_return_slip_items;
create policy blank_return_slip_items_select on public.blank_return_slip_items
  for select to authenticated
  using (exists (
    select 1 from public.blank_return_slips s
     where s.id = slip_id
       and (
         s.created_by = auth.uid()
         or (public.blank_return_is_staff() and s.status not in ('pending_approval', 'approval_rejected'))
         or public.blank_return_can_approve(s.department_id)
       )
  ));

-- ---------- สร้างใบคืนของเปล่า (เริ่มที่รอผู้อนุมัติ) ----------
drop function if exists public.create_blank_return(text, jsonb, text, text, text);

create or replace function public.create_blank_return(
  p_reason text,
  p_items jsonb,
  p_job_name text default null,
  p_job_no text default null,
  p_customer_name text default null,
  p_department_id uuid default null
)
returns table(out_slip_id uuid, out_slip_no text)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_active boolean := false;
  v_profile_dept uuid;
  v_dept uuid;
  v_reason text := nullif(pg_catalog.btrim(p_reason), '');
  v_item jsonb;
  v_n integer := 0;
  v_slip_id uuid;
  v_slip_no text;
  v_now timestamptz := pg_catalog.now();
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบก่อนสร้างใบคืนของ';
  end if;

  select p.is_active, p.department_id into v_active, v_profile_dept
    from public.profiles p where p.user_id = v_user_id;
  if not found or v_active is distinct from true then
    raise exception 'บัญชีผู้ใช้งานไม่พร้อมใช้งาน';
  end if;

  -- แผนกที่จะส่งให้ผู้อนุมัติ: ที่เลือกมา (ต้องเป็นแผนกที่ผู้สร้างมีสิทธิ์) หรือแผนกหลักของผู้สร้าง
  v_dept := coalesce(p_department_id, v_profile_dept);
  if v_dept is null then
    raise exception 'ไม่พบแผนกของผู้สร้างใบคืนของ กรุณาติดต่อผู้ดูแลระบบ';
  end if;
  if v_dept is distinct from v_profile_dept
     and not exists (select 1 from public.employee_department_access a
                      where a.user_id = v_user_id and a.department_id = v_dept) then
    raise exception 'ไม่มีสิทธิ์สร้างใบคืนของในแผนกที่เลือก';
  end if;
  if not exists (select 1 from public.departments d where d.id = v_dept and d.is_active) then
    raise exception 'แผนกที่เลือกไม่พร้อมใช้งาน';
  end if;

  if v_reason is null then
    raise exception 'กรุณาระบุเหตุผลในการคืนของ';
  end if;

  if p_items is null
     or pg_catalog.jsonb_typeof(p_items) <> 'array'
     or pg_catalog.jsonb_array_length(p_items) < 1
     or pg_catalog.jsonb_array_length(p_items) > 100 then
    raise exception 'กรุณาระบุรายการคืนอย่างน้อย 1 รายการ (ไม่เกิน 100 รายการ)';
  end if;

  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_items) as e(value)
     group by e.value->>'part_id' having count(*) > 1
  ) then
    raise exception 'มีสินค้าซ้ำในรายการคืน กรุณารวมเป็นแถวเดียว';
  end if;

  for v_item in select e.value from pg_catalog.jsonb_array_elements(p_items) as e(value)
  loop
    v_n := v_n + 1;
    if pg_catalog.jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item->>'part_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(v_item->>'quantity', '') !~ '^[0-9]+([.][0-9]{1,2})?$' then
      raise exception 'ข้อมูลรายการคืนแถวที่ % ไม่ถูกต้อง', v_n;
    end if;
    if (v_item->>'quantity')::numeric <= 0 then
      raise exception 'จำนวนคืนแถวที่ % ต้องมากกว่า 0', v_n;
    end if;
    if not exists (select 1 from public.parts pt where pt.id = (v_item->>'part_id')::uuid) then
      raise exception 'ไม่พบสินค้าแถวที่ % ในระบบ', v_n;
    end if;
  end loop;

  v_slip_no := 'BRT-' ||
    pg_catalog.to_char(v_now at time zone 'Asia/Bangkok', 'YYYYMMDD-HH24MISS') ||
    '-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.blank_return_slips (slip_no, created_by, reason, job_name, job_no, customer_name, department_id, status)
  values (v_slip_no, v_user_id, v_reason,
          nullif(pg_catalog.btrim(p_job_name), ''),
          nullif(pg_catalog.btrim(p_job_no), ''),
          nullif(pg_catalog.btrim(p_customer_name), ''),
          v_dept, 'pending_approval')
  returning id into v_slip_id;

  insert into public.blank_return_slip_items (slip_id, part_id, quantity, note)
  select v_slip_id, (e.value->>'part_id')::uuid, (e.value->>'quantity')::numeric,
         nullif(pg_catalog.btrim(e.value->>'note'), '')
    from pg_catalog.jsonb_array_elements(p_items) as e(value);

  insert into public.audit_logs (actor_id, action, table_name, record_id, details)
  values (v_user_id, 'create_blank_return', 'blank_return_slips', v_slip_id::text,
          pg_catalog.jsonb_build_object('slip_no', v_slip_no, 'reason', v_reason, 'department_id', v_dept, 'items', p_items));

  return query select v_slip_id, v_slip_no;
end;
$function$;

revoke all on function public.create_blank_return(text, jsonb, text, text, text, uuid) from public, anon;
grant execute on function public.create_blank_return(text, jsonb, text, text, text, uuid) to authenticated;

-- ---------- ผู้อนุมัติพิจารณา: approved -> ส่งต่อคลัง / rejected -> จบที่ approval_rejected ----------
create or replace function public.decide_blank_return_approval(
  p_slip_id uuid,
  p_action text,
  p_comment text default null
)
returns table(out_slip_no text, out_status text)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_slip public.blank_return_slips%rowtype;
  v_comment text := nullif(pg_catalog.btrim(p_comment), '');
  v_new text;
  v_is_admin boolean;
begin
  if v_user_id is null then raise exception 'กรุณาเข้าสู่ระบบ'; end if;
  if p_action not in ('approved', 'rejected') then
    raise exception 'การดำเนินการไม่ถูกต้อง';
  end if;
  if p_action = 'rejected' and v_comment is null then
    raise exception 'กรุณาระบุเหตุผลที่ไม่อนุมัติ';
  end if;

  select s.* into v_slip from public.blank_return_slips s where s.id = p_slip_id for update;
  if not found then raise exception 'ไม่พบใบคืนของ'; end if;
  if v_slip.status <> 'pending_approval' then
    raise exception 'ใบนี้ไม่ได้อยู่ในสถานะรอผู้อนุมัติ (สถานะ: %)', v_slip.status;
  end if;
  if not public.blank_return_can_approve(v_slip.department_id) then
    raise exception 'เฉพาะผู้อนุมัติของแผนกนี้และ Admin เท่านั้นที่พิจารณาใบคืนของได้';
  end if;

  select exists (select 1 from public.user_roles ur where ur.user_id = v_user_id and ur.role::text = 'admin')
    into v_is_admin;
  if v_slip.created_by = v_user_id and not v_is_admin then
    raise exception 'ไม่สามารถอนุมัติใบคืนของที่ตัวเองสร้างได้';
  end if;

  v_new := case when p_action = 'approved' then 'pending' else 'approval_rejected' end;

  update public.blank_return_slips
     set status = v_new, approval_by = v_user_id, approval_at = pg_catalog.now(), approval_note = v_comment
   where id = p_slip_id;

  insert into public.audit_logs (actor_id, action, table_name, record_id, details)
  values (v_user_id, 'decide_blank_return_approval', 'blank_return_slips', p_slip_id::text,
          pg_catalog.jsonb_build_object('slip_no', v_slip.slip_no, 'action', p_action, 'comment', v_comment));

  return query select v_slip.slip_no, v_new;
end;
$function$;

revoke all on function public.decide_blank_return_approval(uuid, text, text) from public, anon;
grant execute on function public.decide_blank_return_approval(uuid, text, text) to authenticated;

-- ---------- ผู้สร้างยกเลิกใบ (ตอนรอผู้อนุมัติ หรือรอคลังตรวจรับ) ----------
create or replace function public.cancel_blank_return(p_slip_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_slip public.blank_return_slips%rowtype;
begin
  if v_user_id is null then raise exception 'กรุณาเข้าสู่ระบบ'; end if;

  select s.* into v_slip from public.blank_return_slips s where s.id = p_slip_id for update;
  if not found then raise exception 'ไม่พบใบคืนของ'; end if;
  if v_slip.created_by <> v_user_id and not public.blank_return_is_staff() then
    raise exception 'ยกเลิกได้เฉพาะผู้สร้างใบหรือผู้ดูแล';
  end if;
  if v_slip.status not in ('pending_approval', 'pending') then
    raise exception 'ใบนี้ยกเลิกไม่ได้แล้ว (สถานะ: %)', v_slip.status;
  end if;

  update public.blank_return_slips
     set status = 'cancelled', decided_by = v_user_id, decided_at = pg_catalog.now()
   where id = p_slip_id;

  insert into public.audit_logs (actor_id, action, table_name, record_id, details)
  values (v_user_id, 'cancel_blank_return', 'blank_return_slips', p_slip_id::text,
          pg_catalog.jsonb_build_object('slip_no', v_slip.slip_no));
end;
$function$;

revoke all on function public.cancel_blank_return(uuid) from public, anon;
grant execute on function public.cancel_blank_return(uuid) to authenticated;

-- receive_blank_return / reject_blank_return (คลัง) ไม่ต้องแก้: ทั้งคู่รับเฉพาะ status = 'pending'
-- ซึ่งตอนนี้หมายถึง "ผู้อนุมัติอนุมัติแล้ว" เท่านั้น
