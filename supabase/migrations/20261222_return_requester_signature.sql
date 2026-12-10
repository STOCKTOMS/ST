-- ใบคืนของ: เก็บสำเนาลายเซ็นผู้คืน (ผู้ทำใบคืน) ไว้ที่ใบคืนตอนสร้างใบ เพื่อให้ PDF/Excel ใบคืนมีลายเซ็นผู้คืนเสมอ
-- (เดิมอ่านลายเซ็นปัจจุบันของผู้คืนตอนพิมพ์ ซึ่งผู้ใช้อื่นอ่านไม่ได้ตามสิทธิ์ RLS จึงออกมาว่าง)
-- + เติมย้อนหลังให้ใบเก่า: ลายเซ็นผู้คืน และผู้รับคืน (ช่อง "ผู้จ่ายของ") ของใบที่รับคืนแล้ว
-- ใช้ trigger จึงไม่ต้องแก้ฟังก์ชันเดิม / ทดสอบบน staging ก่อนรันบน production

-- เผื่อยังไม่ได้รัน 20261122_return_slip_signatures.sql: เพิ่มคอลัมน์ที่ต้องใช้ให้ครบก่อน (รันซ้ำได้ ไม่ทับของเดิม)
alter table public.stock_return_requests
  add column if not exists requester_signature_data text,
  add column if not exists approval_signature_data text,
  add column if not exists responded_by uuid,
  add column if not exists responded_signature_data text;

create or replace function public.trg_snapshot_return_requester_signature()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid;
begin
  if new.requester_signature_data is null then
    v_uid := coalesce(nullif(to_jsonb(new)->>'requester_id', '')::uuid, auth.uid());
    if v_uid is not null then
      select us.signature_data into new.requester_signature_data
        from public.user_signatures us where us.user_id = v_uid;
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_snapshot_return_requester_signature on public.stock_return_requests;
create trigger trg_snapshot_return_requester_signature
  before insert on public.stock_return_requests
  for each row execute function public.trg_snapshot_return_requester_signature();

-- ใบเก่า: ลายเซ็นผู้คืน = ลายเซ็นปัจจุบันของผู้คืน ถ้าไม่มีใช้สำเนาในใบเบิก
update public.stock_return_requests r
   set requester_signature_data = coalesce(
     (select us.signature_data from public.user_signatures us
       where us.user_id = coalesce(nullif(to_jsonb(r)->>'requester_id', '')::uuid, req.requester_id)),
     req.requester_signature_data)
  from public.stock_requests req
 where req.id = r.request_id and r.requester_signature_data is null;

-- ใบเก่าที่รับคืนแล้วแต่ไม่มีผู้รับคืน: หาจากรายการสต็อก (return) ที่หมายเหตุมีเลขที่ใบคืนของ
update public.stock_return_requests r
   set responded_by = x.performed_by
  from (
    select distinct on (rr.id) rr.id, st.performed_by
      from public.stock_return_requests rr
      join public.stock_transactions st
        on lower(st.transaction_type) = 'return'
       and st.performed_by is not null
       and st.note like '%' || rr.return_request_no || '%'
     where rr.status = 'received' and rr.responded_by is null and rr.return_request_no is not null
     order by rr.id, st.created_at
  ) x
 where r.id = x.id;

update public.stock_return_requests r
   set responded_signature_data = (select us.signature_data from public.user_signatures us where us.user_id = r.responded_by)
 where r.responded_by is not null and r.responded_signature_data is null;