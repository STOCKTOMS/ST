-- ลายเซ็นผู้อนุมัติ/ผู้คืน/ผู้รับคืน ในใบคืนของ (PDF/Excel): บางบทบาทอ่านลายเซ็นของผู้อื่นตรง ๆ ไม่ได้ตาม RLS
-- (ตาราง user_signatures, profiles, approval_actions) ผลคือ
--   - ผู้รับของ/คืนของ (requester)
--   - ผู้อนุมัติจ่ายของและรับคืน (store_head)
-- เปิดใบคืนของแล้วไม่เห็นลายเซ็นผู้อนุมัติ
--
-- ฟังก์ชันสองตัวนี้ (security definer) คืนเฉพาะ "ชื่อ-ตำแหน่ง-ลายเซ็น" ของผู้ลงนามในใบคืนใบเดียว
-- และตรวจสิทธิ์ภายในฟังก์ชัน: admin / store_head / approver / department_approver / เจ้าของใบ เท่านั้น
-- ลำดับการหาลายเซ็น: สำเนาที่เก็บไว้ที่ใบ → (ผู้อนุมัติ) ลายเซ็นที่เก็บไว้ตอนอนุมัติใบเบิก → ลายเซ็นปัจจุบันของผู้ใช้
-- ถ้าใบคืนไม่มี approval_by (เช่นไม่ได้ผ่านขั้นอนุมัติใบคืน) จะใช้ผู้อนุมัติใบเบิกคนสุดท้ายแทน
-- ทดสอบบน staging ก่อนรันบน production (รันซ้ำได้)

-- 1) ใบคืนของ (อ้างอิงใบเบิก)
create or replace function public.return_slip_signoffs(p_return_request_id uuid)
returns table (slot text, signer_id uuid, full_name text, "position" text, signature_data text)
language sql
stable
security definer
set search_path to ''
as $function$
  with r as (
    select s.*
      from public.stock_return_requests s
     where s.id = p_return_request_id
       and auth.uid() is not null
       and (
         exists (
           select 1 from public.user_roles ur
            where ur.user_id = auth.uid()
              and ur.role::text in ('admin', 'store_head', 'approver', 'department_approver')
         )
         or s.requester_id = auth.uid()
         or exists (
           select 1 from public.stock_requests q0
            where q0.id = s.request_id and q0.requester_id = auth.uid()
         )
       )
  ),
  q as (
    select q1.requester_id, q1.requester_signature_data
      from public.stock_requests q1
      join r on q1.id = r.request_id
  ),
  ra as (
    select a.approver_id, a.signature_data
      from public.approval_actions a
      join r on a.request_id = r.request_id
     where a.action::text = 'approved'
     order by a.step_no desc nulls last, a.acted_at desc nulls last
     limit 1
  ),
  picked as (
    -- ผู้คืน
    select 'returner'::text as slot,
           coalesce(r.requester_id, (select q.requester_id from q)) as uid,
           coalesce(
             r.requester_signature_data,
             (select q.requester_signature_data from q where q.requester_id = coalesce(r.requester_id, q.requester_id))
           ) as snap
      from r
    union all
    -- ผู้อนุมัติ
    select 'approver'::text,
           coalesce(r.approval_by, (select ra.approver_id from ra)),
           coalesce(
             case when r.approval_by is not null then r.approval_signature_data end,
             (select ra.signature_data from ra where ra.approver_id = coalesce(r.approval_by, ra.approver_id))
           )
      from r
    union all
    -- ผู้รับคืน (คลัง) เฉพาะใบที่รับคืนแล้ว
    select 'receiver'::text, r.responded_by, r.responded_signature_data
      from r
     where r.status = 'received'
  )
  select pk.slot,
         pk.uid,
         p.full_name,
         p."position",
         coalesce(nullif(pk.snap, ''), us.signature_data)
    from picked pk
    left join public.profiles p on p.user_id = pk.uid
    left join public.user_signatures us on us.user_id = pk.uid
   where pk.uid is not null;
$function$;

revoke all on function public.return_slip_signoffs(uuid) from public, anon;
grant execute on function public.return_slip_signoffs(uuid) to authenticated;

-- 2) ใบคืนของเปล่า (ไม่อ้างอิงใบเบิก)
create or replace function public.blank_return_slip_signoffs(p_slip_id uuid)
returns table (slot text, signer_id uuid, full_name text, "position" text, signature_data text)
language sql
stable
security definer
set search_path to ''
as $function$
  with s as (
    select b.*
      from public.blank_return_slips b
     where b.id = p_slip_id
       and auth.uid() is not null
       and (
         exists (
           select 1 from public.user_roles ur
            where ur.user_id = auth.uid()
              and ur.role::text in ('admin', 'store_head', 'approver', 'department_approver')
         )
         or b.created_by = auth.uid()
       )
  ),
  picked as (
    select 'returner'::text as slot, s.created_by as uid, null::text as snap from s
    union all
    select 'approver'::text, s.approval_by, s.approval_signature_data from s
    union all
    select 'receiver'::text, coalesce(s.responded_by, s.decided_by), s.responded_signature_data
      from s
     where s.status = 'received'
  )
  select pk.slot,
         pk.uid,
         p.full_name,
         p."position",
         coalesce(nullif(pk.snap, ''), us.signature_data)
    from picked pk
    left join public.profiles p on p.user_id = pk.uid
    left join public.user_signatures us on us.user_id = pk.uid
   where pk.uid is not null;
$function$;

revoke all on function public.blank_return_slip_signoffs(uuid) from public, anon;
grant execute on function public.blank_return_slip_signoffs(uuid) to authenticated;
