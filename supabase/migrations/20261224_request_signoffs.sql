-- ลายเซ็นผู้อนุมัติใบเบิก: บางบทบาท (ผู้อนุมัติจ่ายของและรับคืน) อ่านตาราง approval_actions ตรง ๆ ไม่ได้ (RLS)
-- ฟังก์ชันนี้คืนประวัติการลงนามอนุมัติของใบเบิกหนึ่งใบ (ลายเซ็นที่เก็บไว้ตอนอนุมัติ + ชื่อ/ตำแหน่ง) ให้เฉพาะ
--   admin / store_head / ผู้อนุมัติ (approver, department_approver) / เจ้าของใบเบิก
-- ทดสอบบน staging ก่อนรันบน production

create or replace function public.request_signoffs(p_request_id uuid)
returns table (
  id uuid, approver_id uuid, action text, step_no integer, comment text,
  acted_at timestamptz, signature_data text, full_name text, "position" text
)
language sql
stable
security definer
set search_path to ''
as $function$
  select a.id, a.approver_id, a.action::text, a.step_no, a.comment,
         a.acted_at, a.signature_data, p.full_name, p."position"
    from public.approval_actions a
    left join public.profiles p on p.user_id = a.approver_id
   where a.request_id = p_request_id
     and auth.uid() is not null
     and (
       exists (
         select 1 from public.user_roles ur
          where ur.user_id = auth.uid()
            and ur.role::text in ('admin', 'store_head', 'approver', 'department_approver')
       )
       or exists (
         select 1 from public.stock_requests r
          where r.id = p_request_id and r.requester_id = auth.uid()
       )
     )
   order by a.step_no, a.acted_at;
$function$;

revoke all on function public.request_signoffs(uuid) from public, anon;
grant execute on function public.request_signoffs(uuid) to authenticated;
