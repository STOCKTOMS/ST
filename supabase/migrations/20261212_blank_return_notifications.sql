-- ใบคืนของเปล่า: แจ้งเตือนผู้เกี่ยวข้องแบบเดียวกับใบเบิก/ใบคืนของอื่น (ตาราง user_notifications)
-- ต่อยอดจาก 20261209, 20261210, 20261211 (ต้องรันสามไฟล์นั้นก่อน)
--
--   ส่งใบ (pending_approval)      -> แจ้งผู้อนุมัติของแผนก + admin   -> เมนู "อนุมัติใบคืนของ" (target_page = return-approvals)
--   ผู้อนุมัติอนุมัติ (pending)     -> แจ้งคลัง (store_head/admin)    -> เมนู "ตรวจรับคืนเข้าคลัง" (target_page = store-return)
--                                  และแจ้งผู้สร้างใบ (requests)
--   ผู้อนุมัติไม่อนุมัติ            -> แจ้งผู้สร้างใบ
--   คลังรับคืน / ไม่รับคืน          -> แจ้งผู้สร้างใบ
--
-- ข้อสมมติ (ผมไม่เห็นนิยามตาราง user_notifications ในแพ็กเกจ ดูจากที่หน้าเว็บอ่านเท่านั้น):
--   user_notifications มีคอลัมน์ user_id, message, category, target_page, ref_id และคอลัมน์อื่นมีค่า default
--   (ถ้า ref_id เป็น uuid ให้ค่าที่ใส่เป็น uuid ของใบได้เลย; ถ้าเป็น text ก็ใส่ได้เช่นกัน)
-- เพื่อไม่ให้การสร้าง/อนุมัติใบพังถ้าสมมติผิด การแจ้งเตือนห่อด้วย exception: ล้มเหลวแล้วแค่ raise warning
-- ผู้ใช้แต่ละคนยังรับ LINE ตามเงื่อนไขเดิมของ Database Webhook (line-push อนุญาตเฉพาะบางหน้า)
-- ทดสอบบน staging ก่อนรันบน production

create or replace function public.trg_notify_blank_return()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := auth.uid();
begin
  begin
    -- ส่งใบใหม่ -> ผู้อนุมัติของแผนก (และ admin) ยกเว้นผู้สร้างเอง
    if tg_op = 'INSERT' and new.status = 'pending_approval' then
      insert into public.user_notifications (user_id, message, category, target_page, ref_id)
      select distinct ur.user_id,
             'มีใบคืนของเปล่า ' || new.slip_no || ' รอพิจารณาอนุมัติ',
             'info', 'return-approvals', new.id::text
        from public.user_roles ur
        join public.profiles p on p.user_id = ur.user_id and p.is_active
       where ur.user_id <> new.created_by
         and (
           ur.role::text = 'admin'
           or (
             ur.role::text in ('approver', 'department_approver')
             and (
               p.department_id = new.department_id
               or exists (select 1 from public.employee_department_access a
                           where a.user_id = ur.user_id and a.department_id = new.department_id)
             )
           )
         );

    elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
      if old.status = 'pending_approval' and new.status = 'pending' then
        -- ผ่านผู้อนุมัติ -> คลัง
        insert into public.user_notifications (user_id, message, category, target_page, ref_id)
        select distinct ur.user_id,
               'ใบคืนของเปล่า ' || new.slip_no || ' อนุมัติแล้ว รอตรวจรับคืน',
               'info', 'store-return', new.id::text
          from public.user_roles ur
          join public.profiles p on p.user_id = ur.user_id and p.is_active
         where ur.role::text in ('admin', 'store_head');
        insert into public.user_notifications (user_id, message, category, target_page, ref_id)
        values (new.created_by, 'ใบคืนของเปล่า ' || new.slip_no || ' ผ่านการอนุมัติแล้ว รอคลังตรวจรับ', 'info', 'requests', new.id::text);

      elsif old.status = 'pending_approval' and new.status = 'approval_rejected' then
        insert into public.user_notifications (user_id, message, category, target_page, ref_id)
        values (new.created_by,
                'ใบคืนของเปล่า ' || new.slip_no || ' ผู้อนุมัติไม่อนุมัติ' || coalesce(' — ' || new.approval_note, ''),
                'info', 'requests', new.id::text);

      elsif old.status = 'pending' and new.status = 'received' then
        if new.created_by is distinct from v_actor then
          insert into public.user_notifications (user_id, message, category, target_page, ref_id)
          values (new.created_by, 'ใบคืนของเปล่า ' || new.slip_no || ' คลังรับคืนแล้ว', 'info', 'requests', new.id::text);
        end if;

      elsif old.status = 'pending' and new.status = 'rejected' then
        if new.created_by is distinct from v_actor then
          insert into public.user_notifications (user_id, message, category, target_page, ref_id)
          values (new.created_by,
                  'ใบคืนของเปล่า ' || new.slip_no || ' คลังไม่รับคืน' || coalesce(' — ' || new.decision_note, ''),
                  'info', 'requests', new.id::text);
        end if;
      end if;
    end if;
  exception when others then
    raise warning 'trg_notify_blank_return: % (%)', sqlerrm, sqlstate;
  end;
  return new;
end;
$function$;

drop trigger if exists trg_notify_blank_return on public.blank_return_slips;
create trigger trg_notify_blank_return
  after insert or update on public.blank_return_slips
  for each row execute function public.trg_notify_blank_return();
