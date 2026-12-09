-- ใบคืนของเปล่า (blank return slip): คืนของโดยไม่อ้างอิงใบเบิกเดิม
-- ออกแบบแยกตารางใหม่ ไม่แตะตาราง/ฟังก์ชันของใบคืนของเดิม (stock_return_*, create_return_for_approval ฯลฯ)
--
-- ขั้นตอน: ผู้ใช้สร้างใบ -> สถานะ pending (รอคลังตรวจรับ) -> หัวหน้าสโตร์/Admin รับเข้าคลัง (received)
--          หรือไม่รับ (rejected)  /  ผู้สร้างยกเลิกเองได้ตอนยัง pending (cancelled)
-- การเพิ่มสต็อกเรียก public.adjust_stock(... p_mode => 'receive') ตัวเดิมที่หน้า "รับเข้า/ปรับยอด" ใช้อยู่
--   จึงได้ยอดคงเหลือ + ประวัติ Stock Card ตามกติกาเดียวกัน และ forecast ไม่นับเป็น "การใช้"
--
-- ข้อสมมติที่ต้องตรวจก่อนรัน (ผมไม่เห็นนิยาม adjust_stock ในแพ็กเกจ):
--   1) adjust_stock มีพารามิเตอร์ชื่อ p_part_id, p_warehouse_id, p_mode, p_quantity,
--      p_reference_no, p_note, p_idempotency_key (ตามที่ StockAdjustPage เรียก) และ p_idempotency_key เป็น text
--   2) parts.id และ warehouses.id เป็น uuid
-- ทดสอบบน staging ก่อนรันบน production

create table if not exists public.blank_return_slips (
  id uuid primary key default gen_random_uuid(),
  slip_no text not null unique,
  created_by uuid not null default auth.uid(),
  reason text not null,
  job_name text,
  job_no text,
  customer_name text,
  status text not null default 'pending'
    check (status in ('pending', 'received', 'rejected', 'cancelled')),
  warehouse_id uuid,
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now()
);

create table if not exists public.blank_return_slip_items (
  id uuid primary key default gen_random_uuid(),
  slip_id uuid not null references public.blank_return_slips(id) on delete cascade,
  part_id uuid not null references public.parts(id),
  quantity numeric(12, 2) not null check (quantity > 0),
  note text,
  unique (slip_id, part_id)
);

create index if not exists blank_return_slips_created_by_idx on public.blank_return_slips (created_by, created_at desc);
create index if not exists blank_return_slips_status_idx on public.blank_return_slips (status, created_at desc);

-- ผู้มีสิทธิ์ตรวจรับ = admin / store_head
create or replace function public.blank_return_is_staff()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1 from public.user_roles ur
     where ur.user_id = auth.uid() and ur.role::text in ('admin', 'store_head')
  );
$$;
revoke all on function public.blank_return_is_staff() from public, anon;
grant execute on function public.blank_return_is_staff() to authenticated;

-- อ่านได้เฉพาะของตัวเอง หรือผู้ตรวจรับ  /  เขียนผ่านฟังก์ชันด้านล่างเท่านั้น
alter table public.blank_return_slips enable row level security;
alter table public.blank_return_slip_items enable row level security;

drop policy if exists blank_return_slips_select on public.blank_return_slips;
create policy blank_return_slips_select on public.blank_return_slips
  for select to authenticated
  using (created_by = auth.uid() or public.blank_return_is_staff());

drop policy if exists blank_return_slip_items_select on public.blank_return_slip_items;
create policy blank_return_slip_items_select on public.blank_return_slip_items
  for select to authenticated
  using (exists (
    select 1 from public.blank_return_slips s
     where s.id = slip_id and (s.created_by = auth.uid() or public.blank_return_is_staff())
  ));

revoke insert, update, delete on public.blank_return_slips from anon, authenticated;
revoke insert, update, delete on public.blank_return_slip_items from anon, authenticated;

-- ---------- สร้างใบคืนของเปล่า ----------
-- p_items = [{"part_id": "<uuid>", "quantity": 2, "note": "..."}, ...]
create or replace function public.create_blank_return(
  p_reason text,
  p_items jsonb,
  p_job_name text default null,
  p_job_no text default null,
  p_customer_name text default null
)
returns table(out_slip_id uuid, out_slip_no text)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_active boolean := false;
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

  select p.is_active into v_active from public.profiles p where p.user_id = v_user_id;
  if not found or v_active is distinct from true then
    raise exception 'บัญชีผู้ใช้งานไม่พร้อมใช้งาน';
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

  insert into public.blank_return_slips (slip_no, created_by, reason, job_name, job_no, customer_name)
  values (v_slip_no, v_user_id, v_reason,
          nullif(pg_catalog.btrim(p_job_name), ''),
          nullif(pg_catalog.btrim(p_job_no), ''),
          nullif(pg_catalog.btrim(p_customer_name), ''))
  returning id into v_slip_id;

  insert into public.blank_return_slip_items (slip_id, part_id, quantity, note)
  select v_slip_id, (e.value->>'part_id')::uuid, (e.value->>'quantity')::numeric,
         nullif(pg_catalog.btrim(e.value->>'note'), '')
    from pg_catalog.jsonb_array_elements(p_items) as e(value);

  insert into public.audit_logs (actor_id, action, table_name, record_id, details)
  values (v_user_id, 'create_blank_return', 'blank_return_slips', v_slip_id::text,
          pg_catalog.jsonb_build_object('slip_no', v_slip_no, 'reason', v_reason, 'items', p_items));

  return query select v_slip_id, v_slip_no;
end;
$function$;

revoke all on function public.create_blank_return(text, jsonb, text, text, text) from public, anon;
grant execute on function public.create_blank_return(text, jsonb, text, text, text) to authenticated;

-- ---------- ผู้สร้างยกเลิกใบ (ตอนยังรอคลังตรวจรับ) ----------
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
  if v_slip.status <> 'pending' then
    raise exception 'ใบนี้ไม่ได้อยู่ในสถานะรอตรวจรับ (สถานะ: %)', v_slip.status;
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

-- ---------- คลังตรวจรับ: เพิ่มสต็อก ----------
create or replace function public.receive_blank_return(
  p_slip_id uuid,
  p_warehouse_id uuid,
  p_note text default null
)
returns table(out_slip_no text, out_item_count integer)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_slip public.blank_return_slips%rowtype;
  v_row record;
  v_count integer := 0;
  v_note text := nullif(pg_catalog.btrim(p_note), '');
begin
  if v_user_id is null then raise exception 'กรุณาเข้าสู่ระบบ'; end if;
  if not public.blank_return_is_staff() then
    raise exception 'เฉพาะผู้อนุมัติจ่ายของหรือรับคืน (store_head) และ Admin เท่านั้นที่รับคืนของได้';
  end if;
  if p_warehouse_id is null or not exists (select 1 from public.warehouses w where w.id = p_warehouse_id) then
    raise exception 'กรุณาเลือกคลังที่รับคืน';
  end if;

  select s.* into v_slip from public.blank_return_slips s where s.id = p_slip_id for update;
  if not found then raise exception 'ไม่พบใบคืนของ'; end if;
  if v_slip.status <> 'pending' then
    raise exception 'ใบนี้ไม่ได้อยู่ในสถานะรอตรวจรับ (สถานะ: %)', v_slip.status;
  end if;

  -- เรียงตาม part_id ลดโอกาส deadlock; key ผูกกับใบ+รายการ จึงไม่เพิ่มสต็อกซ้ำถ้ากดซ้ำ
  for v_row in
    select i.id, i.part_id, i.quantity
      from public.blank_return_slip_items i
     where i.slip_id = p_slip_id
     order by i.part_id, i.id
  loop
    perform public.adjust_stock(
      p_part_id => v_row.part_id,
      p_warehouse_id => p_warehouse_id,
      p_mode => 'receive',
      p_quantity => v_row.quantity,
      p_reference_no => v_slip.slip_no,
      p_note => 'รับคืนของ (ใบคืนเปล่า) ' || v_slip.slip_no || coalesce(' · ' || v_note, ''),
      p_idempotency_key => p_slip_id::text || ':' || v_row.id::text
    );
    v_count := v_count + 1;
  end loop;

  update public.blank_return_slips
     set status = 'received', warehouse_id = p_warehouse_id,
         decided_by = v_user_id, decided_at = pg_catalog.now(), decision_note = v_note
   where id = p_slip_id;

  insert into public.audit_logs (actor_id, action, table_name, record_id, details)
  values (v_user_id, 'receive_blank_return', 'blank_return_slips', p_slip_id::text,
          pg_catalog.jsonb_build_object('slip_no', v_slip.slip_no, 'warehouse_id', p_warehouse_id, 'items', v_count));

  return query select v_slip.slip_no, v_count;
end;
$function$;

revoke all on function public.receive_blank_return(uuid, uuid, text) from public, anon;
grant execute on function public.receive_blank_return(uuid, uuid, text) to authenticated;

-- ---------- คลังไม่รับคืน ----------
create or replace function public.reject_blank_return(p_slip_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_slip public.blank_return_slips%rowtype;
  v_note text := nullif(pg_catalog.btrim(p_note), '');
begin
  if v_user_id is null then raise exception 'กรุณาเข้าสู่ระบบ'; end if;
  if not public.blank_return_is_staff() then
    raise exception 'เฉพาะผู้อนุมัติจ่ายของหรือรับคืน (store_head) และ Admin เท่านั้นที่ปฏิเสธการรับคืนได้';
  end if;
  if v_note is null then raise exception 'กรุณาระบุเหตุผลที่ไม่รับคืน'; end if;

  select s.* into v_slip from public.blank_return_slips s where s.id = p_slip_id for update;
  if not found then raise exception 'ไม่พบใบคืนของ'; end if;
  if v_slip.status <> 'pending' then
    raise exception 'ใบนี้ไม่ได้อยู่ในสถานะรอตรวจรับ (สถานะ: %)', v_slip.status;
  end if;

  update public.blank_return_slips
     set status = 'rejected', decided_by = v_user_id, decided_at = pg_catalog.now(), decision_note = v_note
   where id = p_slip_id;

  insert into public.audit_logs (actor_id, action, table_name, record_id, details)
  values (v_user_id, 'reject_blank_return', 'blank_return_slips', p_slip_id::text,
          pg_catalog.jsonb_build_object('slip_no', v_slip.slip_no, 'note', v_note));
end;
$function$;

revoke all on function public.reject_blank_return(uuid, text) from public, anon;
grant execute on function public.reject_blank_return(uuid, text) to authenticated;
