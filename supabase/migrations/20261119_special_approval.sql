-- อนุมัติกรณีพิเศษเป็นรายใบ
-- Admin / หัวหน้าสโตร์ กำหนดผู้อนุมัติ 1 คน + เหตุผล ให้ใบเบิกที่ยังรออนุมัติ
-- ผู้ที่ถูกกำหนดจะเห็นและอนุมัติใบนั้นได้แม้ไม่อยู่ในสายอนุมัติปกติ
--
-- สำคัญ: ฟังก์ชัน decide_stock_request ไม่อยู่ในแพ็กเกจนี้ จึงยังไม่ได้แก้ให้เรียก can_special_approve()
-- ต้องเพิ่มเงื่อนไขนั้นในฟังก์ชัน (ดูตัวอย่างท้ายไฟล์) ไม่เช่นนั้นผู้อนุมัติพิเศษจะเห็นใบแต่กดอนุมัติไม่ผ่าน
-- ตรวจชนิดข้อมูลบน Supabase จริงก่อนรัน และลองบน Development/Staging ก่อนขึ้น Production

alter table public.stock_requests
  add column if not exists special_approval boolean not null default false,
  add column if not exists special_approver_id uuid,
  add column if not exists special_approval_reason text,
  add column if not exists special_approval_by uuid,
  add column if not exists special_approval_at timestamptz;

-- ตรวจสิทธิ์: ผู้ที่ถูกกำหนดเป็นผู้อนุมัติพิเศษของใบนี้ (ใบยังรออนุมัติ และไม่ใช่ผู้ขอเบิกเอง)
create or replace function public.can_special_approve(p_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.stock_requests r
     where r.id = p_request_id
       and r.special_approval is true
       and r.special_approver_id = auth.uid()
       and r.requester_id is distinct from auth.uid()
       and r.status::text in ('pending_department', 'pending_final')
  );
$$;

-- รายชื่อผู้ที่เลือกเป็นผู้อนุมัติพิเศษได้ (ผู้ใช้งานที่มีบทบาทผู้อนุมัติ)
create or replace function public.list_special_approver_candidates()
returns table (user_id uuid, full_name text, "position" text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.user_roles ur
     where ur.user_id = auth.uid() and ur.role::text in ('admin', 'store_head')
  ) then
    raise exception 'เฉพาะ Admin หรือหัวหน้าสโตร์เท่านั้น';
  end if;

  return query
    select distinct p.user_id, p.full_name, p."position"
      from public.profiles p
      join public.user_roles ur on ur.user_id = p.user_id
     where ur.role::text in ('approver', 'department_approver')
       and p.is_active is true
     order by p.full_name;
end;
$$;

create or replace function public.set_special_approval(p_request_id uuid, p_approver_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_reason text := nullif(pg_catalog.btrim(coalesce(p_reason, '')), '');
  v_request public.stock_requests%rowtype;
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบ';
  end if;
  if not exists (
    select 1 from public.user_roles ur
     where ur.user_id = v_user_id and ur.role::text in ('admin', 'store_head')
  ) then
    raise exception 'เฉพาะ Admin หรือหัวหน้าสโตร์เท่านั้นที่กำหนดอนุมัติกรณีพิเศษได้';
  end if;
  if v_reason is null or pg_catalog.char_length(v_reason) < 5 then
    raise exception 'กรุณาระบุเหตุผลอย่างน้อย 5 ตัวอักษร';
  end if;
  if pg_catalog.char_length(v_reason) > 500 then
    raise exception 'เหตุผลยาวเกิน 500 ตัวอักษร';
  end if;

  select * into v_request from public.stock_requests where id = p_request_id for update;
  if not found then
    raise exception 'ไม่พบใบเบิก';
  end if;
  if v_request.status::text not in ('pending_department', 'pending_final') then
    raise exception 'กำหนดได้เฉพาะใบเบิกที่ยังรออนุมัติ';
  end if;
  if p_approver_id is null or p_approver_id = v_request.requester_id then
    raise exception 'ผู้อนุมัติพิเศษต้องไม่ใช่ผู้ขอเบิก';
  end if;
  if not exists (
    select 1 from public.user_roles ur
      join public.profiles p on p.user_id = ur.user_id
     where ur.user_id = p_approver_id
       and ur.role::text in ('approver', 'department_approver')
       and p.is_active is true
  ) then
    raise exception 'ผู้ที่เลือกไม่มีบทบาทผู้อนุมัติหรือบัญชีไม่พร้อมใช้งาน';
  end if;

  update public.stock_requests
     set special_approval = true,
         special_approver_id = p_approver_id,
         special_approval_reason = v_reason,
         special_approval_by = v_user_id,
         special_approval_at = pg_catalog.now()
   where id = p_request_id;

  insert into public.audit_logs (actor_id, action, table_name, record_id, details)
  values (
    v_user_id, 'set_special_approval', 'stock_requests', p_request_id::text,
    pg_catalog.jsonb_build_object(
      'request_no', v_request.request_no,
      'approver_id', p_approver_id,
      'reason', v_reason
    )
  );
end;
$$;

create or replace function public.clear_special_approval(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_request public.stock_requests%rowtype;
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบ';
  end if;
  if not exists (
    select 1 from public.user_roles ur
     where ur.user_id = v_user_id and ur.role::text in ('admin', 'store_head')
  ) then
    raise exception 'เฉพาะ Admin หรือหัวหน้าสโตร์เท่านั้น';
  end if;

  select * into v_request from public.stock_requests where id = p_request_id for update;
  if not found then
    raise exception 'ไม่พบใบเบิก';
  end if;

  update public.stock_requests
     set special_approval = false,
         special_approver_id = null,
         special_approval_reason = null,
         special_approval_by = null,
         special_approval_at = null
   where id = p_request_id;

  insert into public.audit_logs (actor_id, action, table_name, record_id, details)
  values (
    v_user_id, 'clear_special_approval', 'stock_requests', p_request_id::text,
    pg_catalog.jsonb_build_object('request_no', v_request.request_no, 'previous_approver_id', v_request.special_approver_id)
  );
end;
$$;

-- ให้ผู้อนุมัติพิเศษอ่านใบเบิกที่ถูกกำหนดให้ตัวเองได้ (policy แบบเพิ่ม ไม่แทนที่ policy เดิม)
drop policy if exists special_approver_read_requests on public.stock_requests;
create policy special_approver_read_requests on public.stock_requests for select to authenticated
  using (special_approval is true and special_approver_id = auth.uid());

drop policy if exists special_approver_read_items on public.stock_request_items;
create policy special_approver_read_items on public.stock_request_items for select to authenticated
  using (exists (
    select 1 from public.stock_requests r
     where r.id = stock_request_items.request_id
       and r.special_approval is true and r.special_approver_id = auth.uid()
  ));

drop policy if exists special_approver_read_actions on public.approval_actions;
create policy special_approver_read_actions on public.approval_actions for select to authenticated
  using (exists (
    select 1 from public.stock_requests r
     where r.id = approval_actions.request_id
       and r.special_approval is true and r.special_approver_id = auth.uid()
  ));

revoke all on function public.can_special_approve(uuid) from public, anon;
revoke all on function public.list_special_approver_candidates() from public, anon;
revoke all on function public.set_special_approval(uuid, uuid, text) from public, anon;
revoke all on function public.clear_special_approval(uuid) from public, anon;
grant execute on function public.can_special_approve(uuid) to authenticated;
grant execute on function public.list_special_approver_candidates() to authenticated;
grant execute on function public.set_special_approval(uuid, uuid, text) to authenticated;
grant execute on function public.clear_special_approval(uuid) to authenticated;

-- ขั้นตอนสุดท้าย (ต้องทำเองหรือส่งซอร์ส decide_stock_request มาให้ผมแก้):
-- ในฟังก์ชัน decide_stock_request ตรงที่ตรวจว่าผู้เรียกมีสิทธิ์อนุมัติใบนี้หรือไม่ ให้เพิ่มทางผ่านว่า
--   ... or public.can_special_approve(p_request_id)
-- และเมื่ออนุมัติด้วยทางนี้ ให้บันทึกเหตุผล/ป้ายกรณีพิเศษลงประวัติการอนุมัติ (approval_actions.comment ได้)
