-- issue_stock_request: จ่ายวัสดุตามใบเบิก + ตัดสต็อก ใน transaction เดียว
-- ออกแบบให้สอดคล้องกับ adjust_stock / receive_stock_return ที่ใช้อยู่จริง
-- ทดสอบบน staging (หรือฐานสำเนา) ก่อนรันบน production
--
-- p_items = [{"request_item_id": "<uuid>", "quantity_to_issue": 3}, ...]
-- กรณี p_idempotency_key ซ้ำ จะไม่ตัดสต็อกซ้ำ แต่คืนผลของการจ่ายเดิม (out_duplicate = true)

create or replace function public.issue_stock_request(
  p_request_id uuid,
  p_items jsonb,
  p_note text default null,
  p_idempotency_key text default null
)
returns table(
  out_issue_id uuid,
  out_issue_no text,
  out_request_no text,
  out_status text,
  out_issued_at timestamptz,
  out_duplicate boolean
)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_is_privileged boolean := false;
  v_profile_active boolean := false;
  v_request public.stock_requests%rowtype;
  v_existing public.stock_issues%rowtype;
  v_issue_id uuid;
  v_issue_no text;
  v_item jsonb;
  v_row record;
  v_item_count integer := 0;
  v_request_item public.stock_request_items%rowtype;
  v_balance public.stock_balances%rowtype;
  v_balance_count integer;
  v_part_code text;
  v_qty numeric;
  v_remaining numeric;
  v_release numeric;
  v_new_on_hand numeric;
  v_new_reserved numeric;
  v_all_issued boolean;
  v_next_status text;
  v_issued_at timestamptz := pg_catalog.now();
  v_note text := nullif(pg_catalog.btrim(p_note), '');
  v_key text := nullif(pg_catalog.btrim(p_idempotency_key), '');
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบก่อนจ่ายวัสดุ';
  end if;

  select p.is_active into v_profile_active
    from public.profiles p where p.user_id = v_user_id;
  if not found or v_profile_active is distinct from true then
    raise exception 'บัญชีผู้ใช้งานไม่พร้อมใช้งาน';
  end if;

  select exists (
    select 1 from public.user_roles ur
     where ur.user_id = v_user_id and ur.role::text in ('admin', 'store_head')
  ) into v_is_privileged;
  if not v_is_privileged then
    raise exception 'เฉพาะผู้อนุมัติจ่ายของหรือ Admin เท่านั้นที่จ่ายวัสดุได้';
  end if;

  if p_items is null
     or pg_catalog.jsonb_typeof(p_items) <> 'array'
     or pg_catalog.jsonb_array_length(p_items) < 1
     or pg_catalog.jsonb_array_length(p_items) > 100 then
    raise exception 'กรุณาระบุรายการจ่ายอย่างน้อย 1 รายการ';
  end if;

  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_items) as e(value)
     group by e.value->>'request_item_id'
    having count(*) > 1
  ) then
    raise exception 'มีรายการวัสดุซ้ำในข้อมูลการจ่าย กรุณาตรวจสอบอีกครั้ง';
  end if;

  -- ล็อกใบเบิก กันจ่ายพร้อมกันสองคน
  select sr.* into v_request
    from public.stock_requests sr
   where sr.id = p_request_id
   for update;
  if not found then
    raise exception 'ไม่พบใบเบิกที่ต้องการจ่าย';
  end if;

  -- กันกดซ้ำ: ถ้า key เคยบันทึกแล้ว คืนผลเดิม ไม่ตัดสต็อกซ้ำ
  if v_key is not null then
    select si.* into v_existing
      from public.stock_issues si
     where si.idempotency_key = v_key;
    if found then
      if v_existing.request_id <> p_request_id then
        raise exception 'รหัสป้องกันการกดซ้ำนี้ถูกใช้กับใบเบิกอื่นแล้ว';
      end if;
      return query
        select v_existing.id, v_existing.issue_no, v_request.request_no,
               v_request.status, v_existing.issued_at, true;
      return;
    end if;
  end if;

  if v_request.status not in ('pending_issue', 'approved', 'waiting_stock', 'reserved', 'partially_issued') then
    raise exception 'ใบเบิกนี้ไม่ได้อยู่ในสถานะที่จ่ายวัสดุได้ (สถานะ: %)', v_request.status;
  end if;

  -- ตรวจรูปแบบข้อมูลทุกแถวก่อนเริ่มตัดสต็อก
  for v_item in
    select e.value from pg_catalog.jsonb_array_elements(p_items) as e(value)
  loop
    v_item_count := v_item_count + 1;

    if pg_catalog.jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item->>'request_item_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(v_item->>'quantity_to_issue', '') !~ '^[0-9]+([.][0-9]+)?$' then
      raise exception 'ข้อมูลการจ่ายแถวที่ % ไม่ถูกต้อง', v_item_count;
    end if;

    if (v_item->>'quantity_to_issue')::numeric <= 0 then
      raise exception 'จำนวนจ่ายแถวที่ % ต้องมากกว่า 0', v_item_count;
    end if;

    if not exists (
      select 1 from public.stock_request_items sri
       where sri.id = (v_item->>'request_item_id')::uuid
         and sri.request_id = p_request_id
    ) then
      raise exception 'ไม่พบรายการวัสดุแถวที่ % ในใบเบิกนี้', v_item_count;
    end if;
  end loop;

  v_issue_no := 'ISS-' ||
    pg_catalog.to_char(v_issued_at at time zone 'Asia/Bangkok', 'YYYYMMDD-HH24MISS') ||
    '-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 6));

  -- signature_data ถูกเติมโดย trigger trg_snapshot_issue_signature
  insert into public.stock_issues (issue_no, request_id, issued_by, issued_at, note, idempotency_key)
  values (v_issue_no, p_request_id, v_user_id, v_issued_at, v_note,
          coalesce(v_key, p_request_id::text || ':' || v_issue_no))
  returning id into v_issue_id;

  -- ตัดสต็อกเรียงตาม part_id เพื่อลดโอกาส deadlock ระหว่างใบเบิกที่แตะสินค้าเดียวกัน
  for v_row in
    select e.value as item
      from pg_catalog.jsonb_array_elements(p_items) as e(value)
      join public.stock_request_items sri on sri.id = (e.value->>'request_item_id')::uuid
     where sri.request_id = p_request_id
     order by sri.part_id, sri.id
  loop
    v_item := v_row.item;
    v_qty := (v_item->>'quantity_to_issue')::numeric;

    select sri.* into v_request_item
      from public.stock_request_items sri
     where sri.id = (v_item->>'request_item_id')::uuid
       and sri.request_id = p_request_id
     for update;

    select p.part_code into v_part_code from public.parts p where p.id = v_request_item.part_id;

    v_remaining := v_request_item.quantity_requested - v_request_item.quantity_issued;
    if v_remaining <= 0 then
      raise exception 'วัสดุ % จ่ายครบตามใบเบิกแล้ว', coalesce(v_part_code, '');
    end if;
    if v_qty > v_remaining then
      raise exception 'จำนวนจ่ายของ % มากกว่าจำนวนที่ยังค้างจ่าย (จ่ายได้ไม่เกิน %)', coalesce(v_part_code, ''), v_remaining;
    end if;

    select count(*) into v_balance_count
      from public.stock_balances sb
     where sb.part_id = v_request_item.part_id
       and sb.warehouse_id = v_request.warehouse_id
       and sb.location_id is not distinct from v_request_item.location_id;

    if v_balance_count = 0 then
      raise exception 'ไม่พบยอดสต็อกของ % ในคลัง/ตำแหน่งของใบเบิก', coalesce(v_part_code, '');
    elsif v_balance_count > 1 then
      raise exception 'พบแถวสต็อกซ้ำของ % กรุณาแก้ไขข้อมูล stock_balances ก่อนจ่าย', coalesce(v_part_code, '');
    end if;

    select sb.* into v_balance
      from public.stock_balances sb
     where sb.part_id = v_request_item.part_id
       and sb.warehouse_id = v_request.warehouse_id
       and sb.location_id is not distinct from v_request_item.location_id
     for update;

    -- คืนยอดจองของรายการนี้ (ถ้ามี) พร้อมกับการจ่าย; ถ้าจ่ายครบให้ปล่อยยอดจองที่เหลือทั้งหมด
    if v_request_item.quantity_issued + v_qty >= v_request_item.quantity_requested then
      v_release := v_request_item.quantity_reserved;
    else
      v_release := least(v_request_item.quantity_reserved, v_qty);
    end if;

    v_new_on_hand := v_balance.quantity_on_hand - v_qty;
    v_new_reserved := greatest(0, v_balance.quantity_reserved - v_release);

    if v_new_on_hand < v_new_reserved then
      raise exception 'สต็อกของ % ไม่พอจ่าย (คงเหลือพร้อมจ่าย %, ต้องการ %)',
        coalesce(v_part_code, ''),
        v_balance.quantity_on_hand - (v_balance.quantity_reserved - v_release),
        v_qty;
    end if;

    update public.stock_balances
       set quantity_on_hand = v_new_on_hand,
           quantity_reserved = v_new_reserved,
           updated_at = v_issued_at
     where id = v_balance.id;

    update public.stock_request_items
       set quantity_issued = quantity_issued + v_qty,
           quantity_reserved = quantity_reserved - v_release
     where id = v_request_item.id;

    insert into public.stock_transactions (
      part_id, warehouse_id, location_id, request_item_id, issue_id,
      transaction_type, quantity_delta, reference_no, performed_by, note, idempotency_key
    ) values (
      v_request_item.part_id, v_request.warehouse_id, v_request_item.location_id,
      v_request_item.id, v_issue_id,
      'issue', -v_qty, v_issue_no, v_user_id,
      'จ่ายวัสดุตามใบเบิก ' || v_request.request_no,
      v_issue_no || ':' || v_request_item.id::text
    );
  end loop;

  select not exists (
    select 1 from public.stock_request_items sri
     where sri.request_id = p_request_id
       and sri.quantity_issued < sri.quantity_requested
  ) into v_all_issued;

  v_next_status := case when v_all_issued then 'issued' else 'partially_issued' end;

  update public.stock_requests
     set status = v_next_status,
         updated_at = v_issued_at
   where id = p_request_id;

  insert into public.audit_logs (actor_id, action, table_name, record_id, details)
  values (
    v_user_id, 'issue_stock_request', 'stock_requests', p_request_id::text,
    pg_catalog.jsonb_build_object(
      'request_no', v_request.request_no,
      'issue_no', v_issue_no,
      'status', v_next_status,
      'items', p_items,
      'issued_at', v_issued_at
    )
  );

  return query
    select v_issue_id, v_issue_no, v_request.request_no, v_next_status, v_issued_at, false;
end;
$function$;

revoke all on function public.issue_stock_request(uuid, jsonb, text, text) from public, anon;
grant execute on function public.issue_stock_request(uuid, jsonb, text, text) to authenticated;
