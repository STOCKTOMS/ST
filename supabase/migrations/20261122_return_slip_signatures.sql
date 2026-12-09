-- เก็บผู้รับคืน (คลัง) และลายเซ็นของผู้อนุมัติ/ผู้รับคืน ไว้ที่ใบคืนของ เพื่อให้ PDF/Excel ใบคืนมีลายเซ็นครบ
-- ที่มีอยู่แล้ว: stock_return_requests.approval_by / approval_at / approval_note (เขียนโดย decide_return_approval)
-- ที่ขาด: ใครเป็นผู้รับคืน (receive_stock_return_and_close ไม่ได้บันทึก) และลายเซ็นตอนทำรายการ
-- ใช้ trigger จึงไม่ต้องแก้ฟังก์ชันเดิม และครอบคลุมทั้งวิธีใหม่และวิธีสำรอง (markHeader) ในหน้าเว็บ
-- ทดสอบบน staging ก่อนรันบน production

alter table public.stock_return_requests
  add column if not exists approval_signature_data text,
  add column if not exists responded_by uuid,
  add column if not exists responded_signature_data text;

create or replace function public.trg_snapshot_return_signatures()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  -- ลายเซ็นผู้อนุมัติ: เก็บสำเนา ณ ตอนอนุมัติ
  if new.approval_by is not null and new.approval_signature_data is null then
    select us.signature_data into new.approval_signature_data
      from public.user_signatures us where us.user_id = new.approval_by;
  end if;

  -- ผู้รับคืน: ผู้ที่เปลี่ยนสถานะเป็น received พร้อมเก็บสำเนาลายเซ็น
  if new.status = 'received'
     and new.responded_by is null
     and old.status is distinct from new.status then
    new.responded_by := auth.uid();
    if new.responded_by is not null then
      select us.signature_data into new.responded_signature_data
        from public.user_signatures us where us.user_id = new.responded_by;
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists trg_snapshot_return_signatures on public.stock_return_requests;
create trigger trg_snapshot_return_signatures
  before update on public.stock_return_requests
  for each row execute function public.trg_snapshot_return_signatures();

-- ใบเก่าที่อนุมัติไปแล้ว: เติมลายเซ็นผู้อนุมัติจากลายเซ็นปัจจุบัน (ผู้รับคืนของใบเก่าไม่มีข้อมูลว่าใครรับ จึงเว้นว่าง)
update public.stock_return_requests r
   set approval_signature_data = (select us.signature_data from public.user_signatures us where us.user_id = r.approval_by)
 where r.approval_by is not null and r.approval_signature_data is null;
