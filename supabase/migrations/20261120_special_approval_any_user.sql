-- อนุมัติกรณีพิเศษ: เลือกผู้อนุมัติได้ทุกคน (ไม่จำกัดบทบาท)
-- รันต่อจาก 20261119_special_approval.sql
--   - รายชื่อผู้อนุมัติ = ผู้ใช้ที่บัญชียังใช้งานอยู่ทุกคน (ตัดผู้ขอเบิกของใบนั้นออกเมื่อส่ง p_request_id)
--   - set_special_approval ไม่ตรวจบทบาทผู้อนุมัติอีก ยังคงตรวจว่าบัญชีใช้งานอยู่และไม่ใช่ผู้ขอเบิก
--   - ผู้ตั้งค่ายังจำกัดเฉพาะ Admin / หัวหน้าสโตร์ และยังบันทึก audit_logs เหมือนเดิม
-- หมายเหตุ: ต้องแก้ decide_stock_request ให้เรียก can_special_approve() ด้วย (ดูท้ายไฟล์ 20261119)
--          ผู้ที่ไม่มีบทบาทผู้อนุมัติจึงจะกดอนุมัติได้จริง

drop function if exists public.list_special_approver_candidates();

create or replace function public.list_special_approver_candidates(p_request_id uuid default null)
returns table (user_id uuid, full_name text, "position" text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_requester uuid;
begin
  if not exists (
    select 1 from public.user_roles ur
     where ur.user_id = auth.uid() and ur.role::text in ('admin', 'store_head')
  ) then
    raise exception 'เฉพาะ Admin หรือหัวหน้าสโตร์เท่านั้น';
  end if;

  if p_request_id is not null then
    select r.requester_id into v_requester from public.stock_requests r where r.id = p_request_id;
  end if;

  return query
    select p.user_id, p.full_name, p."position"
      from public.profiles p
     where p.is_active is true
       and p.user_id is distinct from v_requester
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
    select 1 from public.profiles p
     where p.user_id = p_approver_id and p.is_active is true
  ) then
    raise exception 'ผู้ที่เลือกไม่มีในระบบหรือบัญชีไม่พร้อมใช้งาน';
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

revoke all on function public.list_special_approver_candidates(uuid) from public, anon;
revoke all on function public.set_special_approval(uuid, uuid, text) from public, anon;
grant execute on function public.list_special_approver_candidates(uuid) to authenticated;
grant execute on function public.set_special_approval(uuid, uuid, text) to authenticated;
