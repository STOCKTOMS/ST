-- ใบคืนของเปล่า: (1) เลขที่ใบรันต่อจากใบคืนของเดิม  (2) เก็บลายเซ็นผู้อนุมัติ/ผู้รับคืนเหมือนใบคืนของเดิม
-- ต่อยอดจาก 20261209 และ 20261210 (ต้องรันสองไฟล์นั้นก่อน)
--
-- (1) เลขที่ใบ
--   ใบคืนของเดิมสร้างเลขใน RPC ฝั่งฐานข้อมูลที่ไม่มีในแพ็กเกจ ผมจึงไม่เห็นรูปแบบจริง
--   ฟังก์ชัน blank_return_next_no() ทำดังนี้: หาเลขล่าสุดจาก stock_return_requests.return_request_no และใบคืนเปล่า
--   แยกเป็น "ส่วนนำหน้า" + "ตัวเลขท้าย" แล้วใช้ส่วนนำหน้าเดิม + (เลขท้ายที่มากที่สุดของส่วนนำหน้านั้น + 1)
--   เติมศูนย์ให้ความยาวเท่าเดิม ถ้าหาเลขเดิมไม่ได้หรือรูปแบบไม่ลงท้ายด้วยตัวเลข จะใช้รูปแบบ BRT-วันที่-สุ่ม แทน
--   ข้อจำกัด: ถ้าเลขเดิมมีวันที่/ปีอยู่กลางเลขและรีเซ็ตรายวัน/รายปี ต้องปรับฟังก์ชันตามรูปแบบจริง
--   และเนื่องจากฟังก์ชันสร้างเลขของใบคืนเดิมไม่รู้จักเลขที่ใบคืนเปล่าใช้ไป อาจออกเลขซ้ำข้ามตารางได้
--   ถ้าฟังก์ชันเดิมใช้ sequence/ตัวนับของตัวเอง (ให้ส่งนิยามฟังก์ชันมาเพื่อปรับให้ใช้ตัวนับเดียวกัน)
--
-- (2) ลายเซ็น: ใช้ trigger เก็บสำเนาลายเซ็น ณ ตอนอนุมัติ / ตอนคลังรับคืน เหมือน 20261122_return_slip_signatures.sql
--   ลายเซ็นผู้คืนใช้ลายเซ็นปัจจุบันของผู้สร้างใบตอนส่งออก (เหมือนใบคืนเดิม)
-- ทดสอบบน staging ก่อนรันบน production

alter table public.blank_return_slips
  add column if not exists approval_signature_data text,
  add column if not exists responded_by uuid,
  add column if not exists responded_signature_data text;

create or replace function public.trg_snapshot_blank_return_signatures()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  -- ลายเซ็นผู้อนุมัติ: เก็บสำเนา ณ ตอนอนุมัติ/พิจารณา
  if new.approval_by is not null and new.approval_signature_data is null then
    select us.signature_data into new.approval_signature_data
      from public.user_signatures us where us.user_id = new.approval_by;
  end if;

  -- ผู้รับคืน (คลัง): ผู้ที่เปลี่ยนสถานะเป็น received พร้อมเก็บสำเนาลายเซ็น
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

drop trigger if exists trg_snapshot_blank_return_signatures on public.blank_return_slips;
create trigger trg_snapshot_blank_return_signatures
  before update on public.blank_return_slips
  for each row execute function public.trg_snapshot_blank_return_signatures();

-- ใบที่อนุมัติ/รับคืนไปแล้วก่อนรันไฟล์นี้: เติมลายเซ็นจากลายเซ็นปัจจุบัน
update public.blank_return_slips s
   set approval_signature_data = (select us.signature_data from public.user_signatures us where us.user_id = s.approval_by)
 where s.approval_by is not null and s.approval_signature_data is null;
update public.blank_return_slips s
   set responded_by = s.decided_by,
       responded_signature_data = (select us.signature_data from public.user_signatures us where us.user_id = s.decided_by)
 where s.status = 'received' and s.responded_by is null and s.decided_by is not null;

-- ---------- เลขที่ใบ: รันต่อจากใบคืนของเดิม ----------
create or replace function public.blank_return_next_no()
returns text
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_last text;
  v_prefix text;
  v_digits text;
  v_max bigint;
begin
  -- กันสร้างพร้อมกันแล้วได้เลขซ้ำ (ล็อกจนจบ transaction)
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('blank_return_next_no'));

  select x.no into v_last
    from (
      select r.return_request_no as no, r.created_at
        from public.stock_return_requests r
       where r.return_request_no ~ '[0-9]$'
      union all
      select s.slip_no, s.created_at
        from public.blank_return_slips s
       where s.slip_no ~ '[0-9]$' and s.slip_no !~ '^BRT-'
    ) x
   order by x.created_at desc, x.no desc
   limit 1;

  if v_last is not null then
    v_digits := pg_catalog.substring(v_last, '([0-9]+)$');
    v_prefix := pg_catalog.left(v_last, pg_catalog.length(v_last) - pg_catalog.length(v_digits));

    select pg_catalog.max(pg_catalog.substring(x.no, '([0-9]+)$')::bigint) into v_max
      from (
        select r.return_request_no as no from public.stock_return_requests r
         where r.return_request_no is not null
        union all
        select s.slip_no from public.blank_return_slips s where s.slip_no !~ '^BRT-'
      ) x
     where pg_catalog.left(x.no, pg_catalog.length(v_prefix)) = v_prefix
       and pg_catalog.substr(x.no, pg_catalog.length(v_prefix) + 1) ~ '^[0-9]+$';

    return v_prefix || pg_catalog.lpad((coalesce(v_max, 0) + 1)::text, pg_catalog.length(v_digits), '0');
  end if;

  -- ไม่เคยมีใบคืนของ: ใช้รูปแบบเดิมของใบคืนเปล่า
  return 'BRT-' ||
    pg_catalog.to_char(pg_catalog.now() at time zone 'Asia/Bangkok', 'YYYYMMDD-HH24MISS') ||
    '-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 6));
end;
$function$;

revoke all on function public.blank_return_next_no() from public, anon, authenticated;

-- ---------- สร้างใบคืนของเปล่า: ใช้เลขที่ใหม่ ----------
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

  -- เลขที่ใบ: รันต่อจากเลขใบคืนของล่าสุด (ดู blank_return_next_no)
  v_slip_no := public.blank_return_next_no();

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
