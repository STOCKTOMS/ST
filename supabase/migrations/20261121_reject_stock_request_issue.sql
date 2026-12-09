-- reject_stock_request_issue: คลัง/หัวหน้าสโตร์ "ไม่อนุมัติจ่ายของ" ใบเบิกที่อนุมัติแล้วแต่ยังไม่ได้จ่าย
-- - ต้องระบุเหตุผล, ไม่ตัดสต็อก, ปล่อยยอดจอง (stock_balances.quantity_reserved) ของใบเบิกนี้
-- - ปฏิเสธไม่ได้ถ้ามีการจ่ายไปแล้วบางส่วน (ให้ใช้กระบวนการรับคืนแทน)
-- - เปลี่ยนสถานะเป็น 'rejected' และเก็บเหตุผล/ผู้ทำรายการ/เวลา ไว้ที่คอลัมน์ใหม่ของ stock_requests
-- ผมเขียนตามโครงสร้างที่เห็นใน issue_stock_request แต่ยังไม่ได้เห็น schema จริง
-- ตรวจชนิดข้อมูลของ stock_requests.status และทดสอบบน staging ก่อนรันบน production

alter table public.stock_requests
  add column if not exists issue_reject_reason text,
  add column if not exists issue_rejected_by uuid,
  add column if not exists issue_rejected_at timestamptz;

create or replace function public.reject_stock_request_issue(
  p_request_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_profile_active boolean := false;
  v_request public.stock_requests%rowtype;
  v_reason text := nullif(pg_catalog.btrim(p_reason), '');
  v_item public.stock_request_items%rowtype;
  v_now timestamptz := pg_catalog.now();
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบก่อนทำรายการ';
  end if;

  select p.is_active into v_profile_active from public.profiles p where p.user_id = v_user_id;
  if not found or v_profile_active is distinct from true then
    raise exception 'บัญชีผู้ใช้งานไม่พร้อมใช้งาน';
  end if;

  if not exists (
    select 1 from public.user_roles ur
     where ur.user_id = v_user_id and ur.role::text in ('admin', 'store_head')
  ) then
    raise exception 'เฉพาะผู้อนุมัติจ่ายของหรือ Admin เท่านั้นที่ไม่อนุมัติจ่ายของได้';
  end if;

  if v_reason is null then
    raise exception 'กรุณาระบุเหตุผลที่ไม่อนุมัติจ่ายของ';
  end if;

  select sr.* into v_request from public.stock_requests sr where sr.id = p_request_id for update;
  if not found then
    raise exception 'ไม่พบใบเบิกที่ต้องการ';
  end if;

  if v_request.status::text not in ('pending_issue', 'approved', 'waiting_stock', 'reserved') then
    raise exception 'ใบเบิกนี้ไม่ได้อยู่ในสถานะที่ไม่อนุมัติจ่ายของได้ (สถานะ: %)', v_request.status;
  end if;

  if exists (
    select 1 from public.stock_request_items sri
     where sri.request_id = p_request_id and sri.quantity_issued > 0
  ) then
    raise exception 'ใบเบิกนี้จ่ายวัสดุไปบางส่วนแล้ว ไม่สามารถไม่อนุมัติได้';
  end if;

  -- ปล่อยยอดจองของแต่ละรายการ (เรียงตาม part_id เพื่อลด deadlock)
  for v_item in
    select sri.* from public.stock_request_items sri
     where sri.request_id = p_request_id and sri.quantity_reserved > 0
     order by sri.part_id, sri.id
     for update
  loop
    update public.stock_balances sb
       set quantity_reserved = greatest(0, sb.quantity_reserved - v_item.quantity_reserved),
           updated_at = v_now
     where sb.part_id = v_item.part_id
       and sb.warehouse_id = v_request.warehouse_id
       and sb.location_id is not distinct from v_item.location_id;

    update public.stock_request_items set quantity_reserved = 0 where id = v_item.id;
  end loop;

  update public.stock_requests
     set status = 'rejected',
         issue_reject_reason = v_reason,
         issue_rejected_by = v_user_id,
         issue_rejected_at = v_now
   where id = p_request_id;
end;
$function$;

revoke all on function public.reject_stock_request_issue(uuid, text) from public;
grant execute on function public.reject_stock_request_issue(uuid, text) to authenticated;
