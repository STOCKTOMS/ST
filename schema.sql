


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE EXTENSION IF NOT EXISTS "pg_cron" WITH SCHEMA "pg_catalog";






CREATE EXTENSION IF NOT EXISTS "pg_net" WITH SCHEMA "extensions";






COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE EXTENSION IF NOT EXISTS "pg_stat_statements" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "supabase_vault" WITH SCHEMA "vault";






CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA "extensions";






CREATE OR REPLACE FUNCTION "public"."_purge_stale_drafts"("p_days" integer, "p_owner" "uuid") RETURNS TABLE("deleted_request_drafts" integer, "deleted_return_drafts" integer)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_days integer := greatest(coalesce(p_days, 60), 7);   -- กันตั้งค่าสั้นเกินไปจนลบฉบับร่างที่เพิ่งสร้าง
  v_cutoff timestamptz;
  v_ids uuid[];
  v_req integer := 0;
  v_ret integer := 0;
begin
  v_cutoff := now() - make_interval(days => v_days);

  delete from public.stock_return_drafts d
   where d.updated_at < v_cutoff
     and (p_owner is null or d.requester_id = p_owner);
  get diagnostics v_ret = row_count;

  select coalesce(array_agg(sr.id), '{}') into v_ids
    from public.stock_requests sr
   where sr.status = 'draft'
     and sr.submitted_at is null
     and sr.updated_at < v_cutoff
     and (p_owner is null or sr.requester_id = p_owner)
     and not exists (select 1 from public.approval_actions aa where aa.request_id = sr.id);

  if array_length(v_ids, 1) is not null then
    delete from public.stock_request_items where request_id = any(v_ids);
    delete from public.stock_requests where id = any(v_ids);
    get diagnostics v_req = row_count;
  end if;

  return query select v_req, v_ret;
end;
$$;


ALTER FUNCTION "public"."_purge_stale_drafts"("p_days" integer, "p_owner" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."adjust_stock"("p_part_id" "uuid", "p_warehouse_id" "uuid", "p_mode" "text", "p_quantity" numeric, "p_reference_no" "text" DEFAULT NULL::"text", "p_note" "text" DEFAULT NULL::"text", "p_idempotency_key" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_uid uuid := auth.uid();
  v_on_hand numeric := 0;
  v_reserved numeric := 0;
  v_found boolean := false;
  v_delta numeric;
  v_new numeric;
begin
  if v_uid is null then
    raise exception 'ต้องเข้าสู่ระบบก่อน';
  end if;

  if not exists (
    select 1 from public.user_roles
    where user_id = v_uid and role::text in ('admin', 'store_head')
  ) then
    raise exception 'เฉพาะผู้ดูแลระบบและหัวหน้าคลังเท่านั้น';
  end if;

  if p_mode not in ('receive', 'adjust') then
    raise exception 'โหมดไม่ถูกต้อง';
  end if;
  if p_quantity is null or p_quantity < 0 or (p_mode = 'receive' and p_quantity <= 0) then
    raise exception 'จำนวนไม่ถูกต้อง';
  end if;
  if p_mode = 'adjust' and coalesce(btrim(p_note), '') = '' then
    raise exception 'การปรับยอดต้องระบุเหตุผล';
  end if;

  -- กันกดซ้ำ
  if p_idempotency_key is not null and exists (
    select 1 from public.stock_transactions where idempotency_key = p_idempotency_key
  ) then
    return jsonb_build_object('duplicate', true);
  end if;

  select quantity_on_hand, coalesce(quantity_reserved, 0)
    into v_on_hand, v_reserved
  from public.stock_balances
  where part_id = p_part_id and warehouse_id = p_warehouse_id and location_id is null
  for update;
  v_found := found;
  v_on_hand := coalesce(v_on_hand, 0);

  if p_mode = 'receive' then
    v_delta := p_quantity;
  else
    v_delta := p_quantity - v_on_hand;
    if v_delta = 0 then
      raise exception 'ยอดที่นับได้เท่ากับยอดในระบบอยู่แล้ว';
    end if;
  end if;

  v_new := v_on_hand + v_delta;
  if v_new < v_reserved then
    raise exception 'ยอดใหม่ (%) ต่ำกว่ายอดที่ถูกจองไว้ (%)', v_new, v_reserved;
  end if;

  if v_found then
    update public.stock_balances
       set quantity_on_hand = v_new
     where part_id = p_part_id and warehouse_id = p_warehouse_id and location_id is null;
  else
    insert into public.stock_balances (part_id, warehouse_id, location_id, quantity_on_hand, quantity_reserved)
    values (p_part_id, p_warehouse_id, null, v_new, 0);
  end if;

  insert into public.stock_transactions (
    part_id, warehouse_id, transaction_type, quantity_delta,
    reference_no, note, performed_by, idempotency_key
  ) values (
    p_part_id, p_warehouse_id, p_mode, v_delta,
    nullif(btrim(p_reference_no), ''), nullif(btrim(p_note), ''), v_uid, p_idempotency_key
  );

  return jsonb_build_object('duplicate', false, 'delta', v_delta, 'balance', v_new);
end;
$$;


ALTER FUNCTION "public"."adjust_stock"("p_part_id" "uuid", "p_warehouse_id" "uuid", "p_mode" "text", "p_quantity" numeric, "p_reference_no" "text", "p_note" "text", "p_idempotency_key" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."assign_department_request_no"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_code text;
  v_next bigint;
BEGIN
  IF NEW.department_id IS NULL THEN
    RAISE EXCEPTION 'ไม่สามารถออกเลขที่ใบเบิกได้ เนื่องจากไม่ได้ระบุแผนก';
  END IF;

  SELECT department_code INTO v_code
  FROM public.department_request_codes
  WHERE department_id = NEW.department_id;

  IF v_code IS NULL THEN
    RAISE EXCEPTION 'ยังไม่ได้กำหนดรหัสเลขที่ใบเบิกให้แผนกนี้';
  END IF;

  INSERT INTO public.department_request_counters(department_id, department_code, last_number)
  VALUES (NEW.department_id, v_code, 1)
  ON CONFLICT (department_id) DO UPDATE
    SET last_number = public.department_request_counters.last_number + 1,
        department_code = EXCLUDED.department_code,
        updated_at = now()
  RETURNING last_number INTO v_next;

  NEW.request_no := v_code || '-' || lpad(v_next::text, 4, '0');
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."assign_department_request_no"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."assign_department_return_no"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_department_id uuid;
  v_code text;
  v_next bigint;
BEGIN
  IF NEW.request_id IS NULL THEN
    RAISE EXCEPTION 'ไม่สามารถออกเลขที่ใบคืนได้ เนื่องจากไม่พบใบเบิกอ้างอิง';
  END IF;

  SELECT department_id INTO v_department_id
  FROM public.stock_requests
  WHERE id = NEW.request_id;

  IF v_department_id IS NULL THEN
    RAISE EXCEPTION 'ไม่พบแผนกของใบเบิกที่อ้างอิงในใบคืน';
  END IF;

  SELECT department_code INTO v_code
  FROM public.department_request_codes
  WHERE department_id = v_department_id;

  IF v_code IS NULL THEN
    RAISE EXCEPTION 'ยังไม่ได้กำหนดรหัสเลขที่เอกสารให้แผนกของใบเบิกนี้';
  END IF;

  -- Share the exact same counter with stock_requests, so request and return
  -- documents never restart or overlap within a department.
  INSERT INTO public.department_request_counters(department_id, department_code, last_number)
  VALUES (v_department_id, v_code, 1)
  ON CONFLICT (department_id) DO UPDATE
    SET last_number = public.department_request_counters.last_number + 1,
        department_code = EXCLUDED.department_code,
        updated_at = now()
  RETURNING last_number INTO v_next;

  NEW.return_request_no := v_code || '-' || lpad(v_next::text, 4, '0');
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."assign_department_return_no"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."can_view_requester_profile"("p_profile_user_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select coalesce(
    (select auth.uid()) is not null
    and exists (
      select 1
      from public.stock_requests sr
      where sr.requester_id = p_profile_user_id
        and (
          sr.requester_id = (select auth.uid())
          or (select public.is_toms_admin())
          or exists (
            select 1 from public.user_roles ur
            where ur.user_id = (select auth.uid())
              and ur.role in ('admin', 'storekeeper', 'final_approver')
          )
          or exists (
            select 1
            from public.user_roles ur
            join public.profiles actor on actor.user_id = ur.user_id
            where ur.user_id = (select auth.uid())
              and ur.role in ('approver', 'department_approver')
              and actor.is_active = true
              and actor.department_id = sr.department_id
          )
        )
    ),
    false
  );
$$;


ALTER FUNCTION "public"."can_view_requester_profile"("p_profile_user_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cancel_stock_request"("p_request_id" "uuid", "p_reason" "text" DEFAULT NULL::"text") RETURNS TABLE("request_id" "uuid", "request_no" "text", "status" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_user_id uuid := auth.uid();
  v_request public.stock_requests%rowtype;
  v_item public.stock_request_items%rowtype;
  v_balance_id uuid;
  v_is_admin boolean := false;
  v_profile_active boolean := false;
  v_reason text := nullif(pg_catalog.btrim(p_reason), '');
  v_previous_status text;
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบก่อนยกเลิกใบเบิก';
  end if;

  select p.is_active
    into v_profile_active
    from public.profiles p
   where p.user_id = v_user_id;

  if not found or v_profile_active is distinct from true then
    raise exception 'บัญชีผู้ใช้งานไม่พร้อมใช้งาน';
  end if;

  select coalesce(bool_or(ur.role = 'admin'), false)
    into v_is_admin
    from public.user_roles ur
   where ur.user_id = v_user_id;

  select sr.*
    into v_request
    from public.stock_requests sr
   where sr.id = p_request_id
   for update;

  if not found then
    raise exception 'ไม่พบใบเบิกที่ต้องการยกเลิก';
  end if;

  if v_request.requester_id <> v_user_id and not v_is_admin then
    raise exception 'คุณไม่มีสิทธิ์ยกเลิกใบเบิกของผู้ใช้งานคนอื่น';
  end if;

  if v_request.status not in (
    'draft', 'pending_department', 'pending_final',
    'pending_approval', 'approved', 'pending_issue',
    'waiting_stock', 'reserved'
  ) then
    raise exception 'ใบเบิกสถานะนี้ไม่สามารถยกเลิกได้';
  end if;

  if exists (
    select 1
      from public.stock_request_items sri
     where sri.request_id = v_request.id
       and coalesce(sri.quantity_issued, 0) > 0
  ) or exists (
    select 1
      from public.stock_issues si
     where si.request_id = v_request.id
  ) then
    raise exception 'ใบเบิกมีการจ่ายวัสดุแล้ว จึงไม่สามารถยกเลิกทั้งใบได้ กรุณาติดต่อผู้ดูแลระบบ';
  end if;

  v_previous_status := v_request.status;

  for v_item in
    select sri.*
      from public.stock_request_items sri
     where sri.request_id = v_request.id
     for update
  loop
    if coalesce(v_item.quantity_reserved, 0) > 0 then
      v_balance_id := null;

      select sb.id
        into v_balance_id
        from public.stock_balances sb
       where sb.part_id = v_item.part_id
         and sb.warehouse_id = v_request.warehouse_id
         and sb.location_id is not distinct from v_item.location_id
         and sb.quantity_reserved >= v_item.quantity_reserved
       order by sb.updated_at desc
       limit 1
       for update;

      if v_balance_id is null then
        raise exception 'ไม่สามารถคืนยอดจองของสินค้าได้ เนื่องจากยอดจองในคลังไม่ตรงกัน กรุณาตรวจสอบสต็อกก่อนยกเลิก';
      end if;

      update public.stock_balances sb
         set quantity_reserved = sb.quantity_reserved - v_item.quantity_reserved,
             updated_at = pg_catalog.now()
       where sb.id = v_balance_id;

      update public.stock_request_items sri
         set quantity_reserved = 0
       where sri.id = v_item.id;
    end if;
  end loop;

  update public.stock_requests sr
     set status = 'cancelled',
         updated_at = pg_catalog.now()
   where sr.id = v_request.id;

  insert into public.audit_logs (
    actor_id, action, table_name, record_id, details
  )
  values (
    v_user_id,
    'cancel_stock_request',
    'stock_requests',
    v_request.id::text,
    pg_catalog.jsonb_build_object(
      'request_no', v_request.request_no,
      'previous_status', v_previous_status,
      'new_status', 'cancelled',
      'reason', v_reason
    )
  );

  return query
    select sr.id, sr.request_no, sr.status
      from public.stock_requests sr
     where sr.id = v_request.id;
end;
$$;


ALTER FUNCTION "public"."cancel_stock_request"("p_request_id" "uuid", "p_reason" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."count_rows_by_status"("p_table" "text") RETURNS TABLE("status" "text", "total" bigint)
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO 'public'
    AS $$
begin
  if p_table not in ('stock_requests', 'stock_return_requests') then
    raise exception 'table not allowed: %', p_table;
  end if;

  return query execute format(
    'select status::text, count(*)::bigint from public.%I group by status',
    p_table
  );
end;
$$;


ALTER FUNCTION "public"."count_rows_by_status"("p_table" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_line_link_code"() RETURNS TABLE("code" "text", "expires_at" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
#variable_conflict use_column
declare
  v_code text;
  v_exp  timestamptz := now() + interval '10 minutes';
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  delete from public.line_link_codes c
   where c.user_id = auth.uid() or c.expires_at < now();

  loop
    v_code := lpad((floor(random() * 1000000))::int::text, 6, '0');
    begin
      insert into public.line_link_codes (code, user_id, expires_at)
      values (v_code, auth.uid(), v_exp);
      exit;
    exception when unique_violation then
      -- สุ่มซ้ำ ลองใหม่
    end;
  end loop;

  return query select v_code, v_exp;
end;
$$;


ALTER FUNCTION "public"."create_line_link_code"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_purchase_request"("p_items" "jsonb", "p_note" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare v_id uuid; v_no text; v_item jsonb;
begin
  if not exists (select 1 from user_roles r where r.user_id = auth.uid() and r.role in ('admin','store_head')) then
    raise exception 'ไม่มีสิทธิ์สร้างใบขอซื้อ';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'ไม่มีรายการสินค้า';
  end if;
  v_no := 'PR' || to_char(now() at time zone 'Asia/Bangkok', 'YYMM') || '-' || lpad(nextval('public.purchase_request_seq')::text, 4, '0');
  insert into purchase_requests (pr_no, note) values (v_no, p_note) returning id into v_id;
  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into purchase_request_items (purchase_request_id, part_id, quantity, note)
    values (v_id, (v_item->>'part_id')::uuid, (v_item->>'quantity')::numeric, v_item->>'note');
  end loop;
  return jsonb_build_object('id', v_id, 'pr_no', v_no);
end $$;


ALTER FUNCTION "public"."create_purchase_request"("p_items" "jsonb", "p_note" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_return_and_restock"("p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") RETURNS TABLE("result_return_request_id" "uuid", "return_request_no" "text", "return_no" "text", "request_status" "text", "received_at" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
#variable_conflict use_column
declare
  v_user_id uuid := auth.uid();
  v_active boolean := false;
  v_is_admin boolean := false;
  v_is_store boolean := false;
  v_request public.stock_requests%rowtype;
  v_item jsonb;
  v_request_item public.stock_request_items%rowtype;
  v_balance public.stock_balances%rowtype;
  v_qty numeric;
  v_returned numeric;
  v_pending numeric;
  v_available numeric;
  v_balance_count integer;
  v_item_count integer := 0;
  v_now timestamptz := pg_catalog.now();
  v_reason text := nullif(pg_catalog.btrim(p_reason), '');
  v_stamp text;
  v_return_id uuid;
  v_return_no text;
  v_header_id uuid;
  v_header_no text;
  v_cols text[];
  v_vals text[];
  v_col text;
  v_any_issued numeric := 0;
  v_all_returned boolean := false;
  v_remaining_unissued boolean := false;
  v_next_status text;
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบก่อนสร้างใบคืนของ';
  end if;

  select p.is_active into v_active from public.profiles p where p.user_id = v_user_id;
  if not found or v_active is distinct from true then
    raise exception 'บัญชีผู้ใช้งานไม่พร้อมใช้งาน';
  end if;

  select coalesce(bool_or(ur.role = 'admin'), false),
         coalesce(bool_or(ur.role in ('store_head','storekeeper')), false)
    into v_is_admin, v_is_store
    from public.user_roles ur where ur.user_id = v_user_id;

  if v_reason is null then
    raise exception 'กรุณาระบุเหตุผลในการคืนของ';
  end if;

  if p_items is null
     or pg_catalog.jsonb_typeof(p_items) <> 'array'
     or pg_catalog.jsonb_array_length(p_items) < 1
     or pg_catalog.jsonb_array_length(p_items) > 100 then
    raise exception 'กรุณาระบุรายการคืนอย่างน้อย 1 รายการ';
  end if;

  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_items) as e(value)
     group by e.value->>'request_item_id' having count(*) > 1
  ) then
    raise exception 'มีรายการวัสดุซ้ำในข้อมูลคืนของ';
  end if;

  select sr.* into v_request from public.stock_requests sr
   where sr.id = p_request_id for update;

  if not found then
    raise exception 'ไม่พบใบเบิกที่ต้องการคืนของ';
  end if;

  if not v_is_admin and not v_is_store and v_request.requester_id is distinct from v_user_id then
    raise exception 'คืนของได้เฉพาะใบเบิกของตัวเอง';
  end if;

  if v_request.status = 'returned' then
    raise exception 'ใบเบิกนี้คืนของครบแล้ว ไม่สามารถสร้างใบคืนของเพิ่มได้';
  end if;

  if v_request.status not in ('issued','partially_issued','partially_returned') then
    raise exception 'ใบเบิกนี้ไม่มีสถานะที่สามารถคืนของได้';
  end if;

  v_stamp := pg_catalog.to_char(v_now at time zone 'Asia/Bangkok', 'YYYYMMDD-HH24MISS') || '-' ||
             pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 6));
  v_return_no := 'RET-' || v_stamp;
  v_header_no := 'RR-' || v_stamp;

  v_cols := array['request_id','return_request_no','status','reason'];
  v_vals := array[
    pg_catalog.quote_literal(p_request_id::text) || '::uuid',
    pg_catalog.quote_literal(v_header_no),
    pg_catalog.quote_literal('received'),
    pg_catalog.quote_literal(v_reason)
  ];

  -- หัวใบคืนของ (สถานะ received ทันที) : เติมคอลัมน์ที่มีอยู่จริงเท่านั้น
  foreach v_col in array array['requested_by','requester_id','created_by'] loop
    if exists (select 1 from information_schema.columns c
                where c.table_schema = 'public' and c.table_name = 'stock_return_requests' and c.column_name = v_col) then
      v_cols := pg_catalog.array_append(v_cols, v_col);
      v_vals := pg_catalog.array_append(v_vals, pg_catalog.quote_literal(v_user_id::text) || '::uuid');
      exit;
    end if;
  end loop;
  if exists (select 1 from information_schema.columns c
              where c.table_schema = 'public' and c.table_name = 'stock_return_requests' and c.column_name = 'responded_at') then
    v_cols := pg_catalog.array_append(v_cols, 'responded_at');
    v_vals := pg_catalog.array_append(v_vals, pg_catalog.quote_literal(v_now::text) || '::timestamptz');
  end if;
  if exists (select 1 from information_schema.columns c
              where c.table_schema = 'public' and c.table_name = 'stock_return_requests' and c.column_name = 'response_note') then
    v_cols := pg_catalog.array_append(v_cols, 'response_note');
    v_vals := pg_catalog.array_append(v_vals, pg_catalog.quote_literal('เพิ่มสต็อกอัตโนมัติเมื่อสร้างใบคืนของ'));
  end if;

  execute pg_catalog.format(
    'insert into public.stock_return_requests (%s) values (%s) returning id',
    (select pg_catalog.string_agg(pg_catalog.quote_ident(x), ',') from pg_catalog.unnest(v_cols) x),
    pg_catalog.array_to_string(v_vals, ',')
  ) into v_header_id
  ;

  insert into public.stock_returns (return_no, request_id, received_by, received_at, reason, idempotency_key)
  values (v_return_no, p_request_id, v_user_id, v_now, v_reason, p_request_id::text || ':' || v_return_no)
  returning id into v_return_id;

  for v_item in select e.value from pg_catalog.jsonb_array_elements(p_items) as e(value) loop
    v_item_count := v_item_count + 1;

    if pg_catalog.jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item->>'request_item_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(v_item->>'quantity','') !~ '^[0-9]+([.][0-9]+)?$' then
      raise exception 'ข้อมูลคืนของแถวที่ % ไม่ถูกต้อง', v_item_count;
    end if;

    v_qty := (v_item->>'quantity')::numeric;
    if v_qty <= 0 then
      raise exception 'จำนวนคืนแถวที่ % ต้องมากกว่า 0', v_item_count;
    end if;

    select sri.* into v_request_item from public.stock_request_items sri
     where sri.id = (v_item->>'request_item_id')::uuid and sri.request_id = p_request_id
     for update;
    if not found then
      raise exception 'ไม่พบรายการวัสดุแถวที่ % ในใบเบิกนี้', v_item_count;
    end if;

    select coalesce(sum(i.quantity_returned), 0) into v_returned
      from public.stock_return_items i
      join public.stock_returns r on r.id = i.return_id
     where r.request_id = p_request_id and i.request_item_id = v_request_item.id;

    -- ใบคืนของเก่าที่ยังค้าง pending (ยังไม่ได้เพิ่มสต็อก) นับเป็นยอดที่ถูกจองไว้
    select coalesce(sum(l.quantity), 0) into v_pending
      from public.stock_return_request_items l
      join public.stock_return_requests h on h.id = l.return_request_id
     where h.request_id = p_request_id and h.status = 'pending'
       and l.request_item_id = v_request_item.id
       and h.id <> v_header_id;

    v_available := coalesce(v_request_item.quantity_issued, 0) - v_returned - v_pending;
    if v_available <= 0 then
      raise exception 'วัสดุรายการแถวที่ % คืนครบแล้ว ไม่สามารถคืนเพิ่มได้', v_item_count;
    end if;
    if v_qty > v_available then
      raise exception 'จำนวนคืนแถวที่ % เกินจำนวนที่คืนได้ (คืนได้ไม่เกิน %)', v_item_count, v_available;
    end if;

    select count(*) into v_balance_count from public.stock_balances sb
     where sb.part_id = v_request_item.part_id and sb.warehouse_id = v_request.warehouse_id
       and sb.location_id is not distinct from v_request_item.location_id;
    if v_balance_count = 0 then
      raise exception 'ไม่พบยอดสต็อกของวัสดุแถวที่ % ในคลัง/ตำแหน่งเดิม', v_item_count;
    elsif v_balance_count > 1 then
      raise exception 'พบแถวสต็อกซ้ำสำหรับวัสดุแถวที่ % กรุณาแก้ข้อมูล stock_balances ก่อน', v_item_count;
    end if;

    select sb.* into v_balance from public.stock_balances sb
     where sb.part_id = v_request_item.part_id and sb.warehouse_id = v_request.warehouse_id
       and sb.location_id is not distinct from v_request_item.location_id
     for update;

    update public.stock_balances
       set quantity_on_hand = quantity_on_hand + v_qty, updated_at = v_now
     where id = v_balance.id;

    insert into public.stock_return_request_items (return_request_id, request_item_id, quantity)
    values (v_header_id, v_request_item.id, v_qty);

    insert into public.stock_return_items (return_id, request_item_id, part_id, quantity_returned, note)
    values (v_return_id, v_request_item.id, v_request_item.part_id, v_qty, nullif(pg_catalog.btrim(v_item->>'note'), ''));

    insert into public.stock_transactions (
      part_id, warehouse_id, location_id, request_item_id, issue_id,
      transaction_type, quantity_delta, reference_no, performed_by, note, idempotency_key
    ) values (
      v_request_item.part_id, v_request.warehouse_id, v_request_item.location_id,
      v_request_item.id, null, 'return', v_qty, v_return_no, v_user_id,
      v_reason || ' | ใบเบิก ' || v_request.request_no,
      v_return_no || ':' || v_request_item.id::text
    );
  end loop;

  -- อัปเดตสถานะใบเบิก: คืนครบทุกรายการที่จ่าย => returned
  select coalesce(sum(sri.quantity_issued), 0) into v_any_issued
    from public.stock_request_items sri where sri.request_id = p_request_id;

  select (v_any_issued > 0 and not exists (
    select 1 from public.stock_request_items sri
     where sri.request_id = p_request_id
       and sri.quantity_issued > coalesce((
         select sum(i2.quantity_returned)
           from public.stock_return_items i2
           join public.stock_returns r2 on r2.id = i2.return_id
          where r2.request_id = p_request_id and i2.request_item_id = sri.id
       ), 0)
  )) into v_all_returned;

  select exists (
    select 1 from public.stock_request_items sri
     where sri.request_id = p_request_id and sri.quantity_issued < sri.quantity_requested
  ) into v_remaining_unissued;

  v_next_status := case
    when v_remaining_unissued then 'partially_issued'
    when v_all_returned then 'returned'
    else 'partially_returned'
  end;

  update public.stock_requests
     set status = v_next_status,
         completed_at = case when v_remaining_unissued then null
                             when v_all_returned then v_now else completed_at end,
         updated_at = v_now
   where id = p_request_id;

  insert into public.audit_logs (actor_id, action, table_name, record_id, details)
  values (v_user_id, 'create_return_and_restock', 'stock_requests', p_request_id::text,
          pg_catalog.jsonb_build_object('request_no', v_request.request_no, 'return_request_no', v_header_no,
                                        'return_no', v_return_no, 'reason', v_reason,
                                        'status', v_next_status, 'items', p_items, 'received_at', v_now));

  return query select v_header_id, v_header_no, v_return_no, v_next_status, v_now;
end;
$_$;


ALTER FUNCTION "public"."create_return_and_restock"("p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_return_for_approval"("p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") RETURNS TABLE("result_return_request_id" "uuid", "result_return_request_no" "text", "result_status" "text", "result_request_status" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  v_user_id uuid := auth.uid();
  v_active boolean := false;
  v_is_admin boolean := false;
  v_is_store boolean := false;
  v_request public.stock_requests%rowtype;
  v_header_id uuid;
  v_header_no text;
  v_item jsonb;
  v_request_item public.stock_request_items%rowtype;
  v_qty numeric;
  v_returned numeric;
  v_pending numeric;
  v_available numeric;
  v_item_count integer := 0;
  v_reason text := nullif(pg_catalog.btrim(p_reason), '');
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบก่อนสร้างใบคืนของ';
  end if;

  select p.is_active into v_active from public.profiles p where p.user_id = v_user_id;
  if not found or v_active is distinct from true then
    raise exception 'บัญชีผู้ใช้งานไม่พร้อมใช้งาน';
  end if;

  select coalesce(bool_or(ur.role::text = 'admin'), false),
         coalesce(bool_or(ur.role::text in ('store_head', 'storekeeper')), false)
    into v_is_admin, v_is_store
    from public.user_roles ur where ur.user_id = v_user_id;

  if v_reason is null then
    raise exception 'กรุณาระบุเหตุผลในการคืนของ';
  end if;

  if p_items is null
     or pg_catalog.jsonb_typeof(p_items) <> 'array'
     or pg_catalog.jsonb_array_length(p_items) < 1
     or pg_catalog.jsonb_array_length(p_items) > 100 then
    raise exception 'กรุณาระบุรายการคืนอย่างน้อย 1 รายการ';
  end if;

  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_items) as e(value)
     group by e.value->>'request_item_id' having count(*) > 1
  ) then
    raise exception 'มีรายการวัสดุซ้ำในข้อมูลคืนของ';
  end if;

  select sr.* into v_request from public.stock_requests sr
   where sr.id = p_request_id for update;
  if not found then
    raise exception 'ไม่พบใบเบิกที่ต้องการคืนของ';
  end if;

  if not v_is_admin and not v_is_store and v_request.requester_id is distinct from v_user_id then
    raise exception 'คืนของได้เฉพาะใบเบิกของตัวเอง';
  end if;

  if v_request.status = 'returned' then
    raise exception 'ใบเบิกนี้คืนของครบแล้ว ไม่สามารถสร้างใบคืนของเพิ่มได้';
  end if;
  if v_request.status not in ('issued', 'partially_issued', 'partially_returned') then
    raise exception 'ใบเบิกนี้ไม่มีสถานะที่สามารถคืนของได้';
  end if;

  -- เลขที่ใบคืนออกโดย trigger trg_assign_department_return_no
  insert into public.stock_return_requests (request_id, requester_id, reason, status)
  values (p_request_id, v_user_id, v_reason, 'pending_approval')
  returning id, return_request_no into v_header_id, v_header_no;

  for v_item in select e.value from pg_catalog.jsonb_array_elements(p_items) as e(value) loop
    v_item_count := v_item_count + 1;

    if pg_catalog.jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item->>'request_item_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(v_item->>'quantity', '') !~ '^[0-9]+([.][0-9]+)?$' then
      raise exception 'ข้อมูลคืนของแถวที่ % ไม่ถูกต้อง', v_item_count;
    end if;

    v_qty := (v_item->>'quantity')::numeric;
    if v_qty <= 0 then
      raise exception 'จำนวนคืนแถวที่ % ต้องมากกว่า 0', v_item_count;
    end if;

    select sri.* into v_request_item from public.stock_request_items sri
     where sri.id = (v_item->>'request_item_id')::uuid and sri.request_id = p_request_id
     for update;
    if not found then
      raise exception 'ไม่พบรายการวัสดุแถวที่ % ในใบเบิกนี้', v_item_count;
    end if;

    -- ที่คืนเข้าคลังแล้ว
    select coalesce(sum(i.quantity_returned), 0) into v_returned
      from public.stock_return_items i
      join public.stock_returns r on r.id = i.return_id
     where r.request_id = p_request_id and i.request_item_id = v_request_item.id;

    -- ที่อยู่ในใบคืนอื่นซึ่งยังรออนุมัติหรือรอคลังรับ (นับเป็นยอดที่ถูกจองไว้)
    select coalesce(sum(l.quantity), 0) into v_pending
      from public.stock_return_request_items l
      join public.stock_return_requests h on h.id = l.return_request_id
     where h.request_id = p_request_id
       and h.status in ('pending_approval', 'pending')
       and l.request_item_id = v_request_item.id
       and h.id <> v_header_id;

    v_available := coalesce(v_request_item.quantity_issued, 0) - v_returned - v_pending;
    if v_available <= 0 then
      raise exception 'วัสดุรายการแถวที่ % คืนครบแล้ว หรืออยู่ในใบคืนอื่นที่รอดำเนินการ', v_item_count;
    end if;
    if v_qty > v_available then
      raise exception 'จำนวนคืนแถวที่ % เกินจำนวนที่คืนได้ (คืนได้ไม่เกิน %)', v_item_count, v_available;
    end if;

    insert into public.stock_return_request_items (return_request_id, request_item_id, quantity)
    values (v_header_id, v_request_item.id, v_qty);
  end loop;

  insert into public.audit_logs (actor_id, action, table_name, record_id, details)
  values (v_user_id, 'create_return_for_approval', 'stock_return_requests', v_header_id::text,
          pg_catalog.jsonb_build_object('request_no', v_request.request_no,
                                        'return_request_no', v_header_no,
                                        'reason', v_reason, 'items', p_items));

  return query select v_header_id, v_header_no, 'pending_approval'::text, v_request.status;
end;
$_$;


ALTER FUNCTION "public"."create_return_for_approval"("p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_return_request"("p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_req public.stock_requests%rowtype;
  v_ret_id uuid;
  v_no text;
  v_item jsonb;
  v_item_id uuid;
  v_qty numeric;
  v_issued numeric;
  v_received numeric;
  v_pending numeric;
  v_is_staff boolean;
begin
  select * into v_req from public.stock_requests where id = p_request_id for update;
  if not found then raise exception 'ไม่พบใบเบิก'; end if;

  select exists (
    select 1 from public.user_roles
     where user_id = auth.uid() and role in ('admin','store_head')
  ) into v_is_staff;

  if v_req.requester_id is distinct from auth.uid() and not v_is_staff then
    raise exception 'สร้างใบคืนของได้เฉพาะใบเบิกของตัวเอง';
  end if;

  if v_req.status not in ('partially_issued','issued','partially_returned') then
    raise exception 'ใบเบิกนี้ยังไม่มีการจ่ายวัสดุหรือปิดแล้ว ไม่สามารถคืนของได้ (สถานะ: %)', v_req.status;
  end if;

  if coalesce(trim(p_reason), '') = '' then raise exception 'กรุณาระบุเหตุผลในการคืนของ'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'ต้องมีรายการคืนอย่างน้อย 1 รายการ';
  end if;

  v_no := 'RET-' || to_char(now(), 'YYMM') || '-' || lpad(nextval('public.stock_return_request_no_seq')::text, 4, '0');

  insert into public.stock_return_requests (request_id, requester_id, status, reason, return_request_no)
  values (p_request_id, coalesce(auth.uid(), v_req.requester_id), 'pending', trim(p_reason), v_no)
  returning id into v_ret_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_item_id := (v_item->>'request_item_id')::uuid;
    v_qty := (v_item->>'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'จำนวนคืนต้องมากกว่า 0'; end if;

    select quantity_issued into v_issued
      from public.stock_request_items where id = v_item_id and request_id = p_request_id;
    if not found then raise exception 'ไม่พบรายการวัสดุในใบเบิก'; end if;

    select coalesce(sum(quantity_returned), 0) into v_received
      from public.stock_return_items where request_item_id = v_item_id;

    select coalesce(sum(i.quantity), 0) into v_pending
      from public.stock_return_request_items i
      join public.stock_return_requests h on h.id = i.return_request_id
     where i.request_item_id = v_item_id and h.status = 'pending' and h.id <> v_ret_id;

    if v_qty > coalesce(v_issued, 0) - v_received - v_pending then
      raise exception 'จำนวนคืนเกินจำนวนที่คืนได้ (เหลือคืนได้ % )', coalesce(v_issued, 0) - v_received - v_pending;
    end if;

    insert into public.stock_return_request_items (return_request_id, request_item_id, quantity)
    values (v_ret_id, v_item_id, v_qty);
  end loop;

  return jsonb_build_object('id', v_ret_id, 'return_request_no', v_no);
end $$;


ALTER FUNCTION "public"."create_return_request"("p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_stock_request"("p_department_id" "uuid", "p_warehouse_id" "uuid", "p_job_name" "text", "p_job_no" "text", "p_customer_name" "text", "p_other_reason" "text", "p_items" "jsonb") RETURNS TABLE("id" "uuid", "request_no" "text", "status" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_no text;
  v_item jsonb;
  v_qty numeric;
  v_purpose text;
  v_active boolean;
  v_profile_dept uuid;
  v_is_admin boolean := false;
  v_dept uuid;
  v_part uuid;
  v_n integer := 0;
begin
  if v_uid is null then raise exception 'กรุณาเข้าสู่ระบบ'; end if;

  select p.is_active, p.department_id into v_active, v_profile_dept
  from public.profiles p where p.user_id = v_uid;
  if not found or v_active is distinct from true then
    raise exception 'บัญชีผู้ใช้งานไม่พร้อมใช้งาน';
  end if;

  select coalesce(bool_or(ur.role = 'admin'), false) into v_is_admin
  from public.user_roles ur where ur.user_id = v_uid;

  v_dept := coalesce(p_department_id, v_profile_dept);
  if v_dept is null then raise exception 'กรุณาเลือกแผนกที่ได้รับสิทธิ์'; end if;
  if not v_is_admin and not public.user_can_request_department(v_uid, v_dept) then
    raise exception 'คุณไม่มีสิทธิ์เบิกในนามแผนกนี้';
  end if;
  if not exists (select 1 from public.departments d where d.id = v_dept and d.is_active) then
    raise exception 'แผนกนี้ถูกปิดใช้งาน';
  end if;

  if p_warehouse_id is null or not exists (
    select 1 from public.warehouses w where w.id = p_warehouse_id and w.is_active
  ) then raise exception 'ไม่พบคลังสินค้าที่เปิดใช้งาน'; end if;
  if coalesce(trim(p_job_name), '') = '' then raise exception 'กรุณาระบุชื่องาน'; end if;
  if coalesce(trim(p_job_no), '') = '' then raise exception 'กรุณาระบุเลขที่งาน'; end if;
  if coalesce(trim(p_customer_name), '') = '' then raise exception 'กรุณาระบุชื่อลูกค้า'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'ใบเบิกต้องมีอย่างน้อย 1 รายการ';
  end if;
  if jsonb_array_length(p_items) > 100 then raise exception 'ใบเบิกมีได้ไม่เกิน 100 รายการ'; end if;

  v_purpose := trim(p_job_no) || ' ' || trim(p_job_name) || ' / ' || trim(p_customer_name);
  if coalesce(trim(p_other_reason), '') <> '' then v_purpose := v_purpose || ' / ' || trim(p_other_reason); end if;

  v_no := 'REQ-' || to_char(now() at time zone 'Asia/Bangkok', 'YYYYMM') || '-' ||
          lpad(nextval('public.stock_request_no_seq')::text, 4, '0');

  insert into public.stock_requests
    (request_no, requester_id, department_id, warehouse_id, purpose,
     job_name, job_no, customer_name, other_reason, status, submitted_at)
  values
    (v_no, v_uid, v_dept, p_warehouse_id, v_purpose,
     trim(p_job_name), trim(p_job_no), trim(p_customer_name),
     nullif(trim(p_other_reason), ''), 'pending_department', now())
  returning stock_requests.id into v_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_n := v_n + 1;
    if jsonb_typeof(v_item) <> 'object' then raise exception 'ข้อมูลรายการที่ % ไม่ถูกต้อง', v_n; end if;
    if coalesce(v_item->>'quantity_requested', '') !~ '^[0-9]+([.][0-9]+)?$' then
      raise exception 'จำนวนที่ขอเบิกรายการที่ % ไม่ถูกต้อง', v_n;
    end if;
    v_qty := (v_item->>'quantity_requested')::numeric;
    if v_qty <= 0 or v_qty > 1000000000 then
      raise exception 'จำนวนที่ขอเบิกรายการที่ % ต้องมากกว่า 0 และไม่เกิน 1,000,000,000', v_n;
    end if;
    v_part := null;
    if coalesce(v_item->>'part_id', '') <> '' then
      if (v_item->>'part_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'รหัสสินค้ารายการที่ % ไม่ถูกต้อง', v_n;
      end if;
      v_part := (v_item->>'part_id')::uuid;
      if not exists (select 1 from public.parts pa where pa.id = v_part and pa.is_active) then
        raise exception 'ไม่พบสินค้าที่เปิดใช้งานในรายการที่ %', v_n;
      end if;
    end if;
    insert into public.stock_request_items
      (request_id, part_id, description, quantity_requested, quantity_reserved, quantity_issued, note)
    values
      (v_id, v_part, nullif(trim(v_item->>'description'), ''), v_qty, 0, 0, nullif(trim(v_item->>'note'), ''));
  end loop;
  return query select v_id, v_no, 'pending_department'::text;
end;
$_$;


ALTER FUNCTION "public"."create_stock_request"("p_department_id" "uuid", "p_warehouse_id" "uuid", "p_job_name" "text", "p_job_no" "text", "p_customer_name" "text", "p_other_reason" "text", "p_items" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_stock_request_draft"("p_department_id" "uuid", "p_warehouse_id" "uuid", "p_job_name" "text", "p_job_no" "text", "p_customer_name" "text", "p_other_reason" "text", "p_items" "jsonb") RETURNS TABLE("id" "uuid", "request_no" "text", "status" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_no text;
  v_item jsonb;
  v_qty numeric;
  v_active boolean;
  v_profile_dept uuid;
  v_is_admin boolean := false;
  v_dept uuid;
  v_part uuid;
  v_purpose text;
  v_n integer := 0;
begin
  if v_uid is null then raise exception 'กรุณาเข้าสู่ระบบ'; end if;
  select p.is_active, p.department_id into v_active, v_profile_dept
  from public.profiles p where p.user_id = v_uid;
  if not found or v_active is distinct from true then raise exception 'บัญชีผู้ใช้งานไม่พร้อมใช้งาน'; end if;

  select coalesce(bool_or(ur.role = 'admin'), false) into v_is_admin
  from public.user_roles ur where ur.user_id = v_uid;
  if not exists (select 1 from public.user_roles ur where ur.user_id = v_uid and ur.role in ('requester', 'admin')) then
    raise exception 'บัญชีนี้ไม่มีสิทธิ์สร้างใบเบิก';
  end if;

  v_dept := coalesce(p_department_id, v_profile_dept);
  if v_dept is null then raise exception 'กรุณาเลือกแผนกที่ได้รับสิทธิ์'; end if;
  if not v_is_admin and not public.user_can_request_department(v_uid, v_dept) then
    raise exception 'คุณไม่มีสิทธิ์เบิกในนามแผนกนี้';
  end if;
  if not exists (select 1 from public.departments d where d.id = v_dept and d.is_active) then
    raise exception 'แผนกนี้ถูกปิดใช้งาน';
  end if;
  if p_warehouse_id is null or not exists (
    select 1 from public.warehouses w where w.id = p_warehouse_id and w.is_active
  ) then raise exception 'ไม่พบคลังสินค้าที่เปิดใช้งาน'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'ฉบับร่างต้องมีรายการสินค้าอย่างน้อย 1 รายการ';
  end if;
  if jsonb_array_length(p_items) > 100 then raise exception 'ใบเบิกมีได้ไม่เกิน 100 รายการ'; end if;

  v_purpose := nullif(trim(concat_ws(' ', nullif(trim(p_job_no), ''), nullif(trim(p_job_name), ''))), '');
  if coalesce(trim(p_customer_name), '') <> '' then v_purpose := coalesce(v_purpose || ' / ', '') || trim(p_customer_name); end if;
  if coalesce(trim(p_other_reason), '') <> '' then v_purpose := coalesce(v_purpose || ' / ', '') || trim(p_other_reason); end if;

  v_no := 'REQ-' || to_char(now() at time zone 'Asia/Bangkok', 'YYYYMM') || '-' ||
          lpad(nextval('public.stock_request_no_seq')::text, 4, '0');
  insert into public.stock_requests
    (request_no, requester_id, department_id, warehouse_id, purpose,
     job_name, job_no, customer_name, other_reason, status, submitted_at)
  values
    (v_no, v_uid, v_dept, p_warehouse_id, v_purpose,
     nullif(trim(p_job_name), ''), nullif(trim(p_job_no), ''), nullif(trim(p_customer_name), ''),
     nullif(trim(p_other_reason), ''), 'draft', null)
  returning stock_requests.id into v_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_n := v_n + 1;
    if jsonb_typeof(v_item) <> 'object' then raise exception 'ข้อมูลรายการที่ % ไม่ถูกต้อง', v_n; end if;
    if coalesce(v_item->>'quantity_requested', '') !~ '^[0-9]+([.][0-9]+)?$' then
      raise exception 'จำนวนที่ขอเบิกรายการที่ % ไม่ถูกต้อง', v_n;
    end if;
    v_qty := (v_item->>'quantity_requested')::numeric;
    if v_qty <= 0 or v_qty > 1000000000 then
      raise exception 'จำนวนที่ขอเบิกรายการที่ % ต้องมากกว่า 0 และไม่เกิน 1,000,000,000', v_n;
    end if;
    if coalesce(v_item->>'part_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'รหัสสินค้ารายการที่ % ไม่ถูกต้อง', v_n;
    end if;
    v_part := (v_item->>'part_id')::uuid;
    if not exists (select 1 from public.parts pa where pa.id = v_part and pa.is_active) then
      raise exception 'ไม่พบสินค้าที่เปิดใช้งานในรายการที่ %', v_n;
    end if;
    insert into public.stock_request_items
      (request_id, part_id, description, quantity_requested, quantity_reserved, quantity_issued, note)
    values
      (v_id, v_part, nullif(trim(v_item->>'description'), ''), v_qty, 0, 0, nullif(trim(v_item->>'note'), ''));
  end loop;
  return query select v_id, v_no, 'draft'::text;
end;
$_$;


ALTER FUNCTION "public"."create_stock_request_draft"("p_department_id" "uuid", "p_warehouse_id" "uuid", "p_job_name" "text", "p_job_no" "text", "p_customer_name" "text", "p_other_reason" "text", "p_items" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."decide_return_approval"("p_return_request_id" "uuid", "p_action" "text", "p_comment" "text" DEFAULT NULL::"text") RETURNS TABLE("result_return_request_id" "uuid", "result_return_request_no" "text", "result_status" "text", "result_acted_at" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_user_id uuid := auth.uid();
  v_active boolean := false;
  v_user_department uuid;
  v_is_admin boolean := false;
  v_is_approver boolean := false;
  v_header public.stock_return_requests%rowtype;
  v_request_department uuid;
  v_request_no text;
  v_next_status text;
  v_now timestamptz := pg_catalog.now();
  v_comment text := nullif(pg_catalog.btrim(p_comment), '');
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบก่อนดำเนินการ';
  end if;
  if p_action not in ('approved', 'rejected') then
    raise exception 'ผลการพิจารณาไม่ถูกต้อง';
  end if;
  if p_action = 'rejected' and v_comment is null then
    raise exception 'กรุณาระบุเหตุผลที่ไม่อนุมัติ';
  end if;

  select p.is_active, p.department_id into v_active, v_user_department
    from public.profiles p where p.user_id = v_user_id;
  if not found or v_active is distinct from true then
    raise exception 'บัญชีผู้ใช้งานไม่พร้อมใช้งาน';
  end if;

  select coalesce(bool_or(ur.role::text = 'admin'), false),
         coalesce(bool_or(ur.role::text in ('approver', 'department_approver')), false)
    into v_is_admin, v_is_approver
    from public.user_roles ur where ur.user_id = v_user_id;

  select h.* into v_header from public.stock_return_requests h
   where h.id = p_return_request_id for update;
  if not found then
    raise exception 'ไม่พบใบคืนของที่ต้องการดำเนินการ';
  end if;
  if v_header.status <> 'pending_approval' then
    raise exception 'ใบคืนของนี้ไม่ได้อยู่ในสถานะรออนุมัติ (สถานะ: %)', v_header.status;
  end if;

  select sr.department_id, sr.request_no into v_request_department, v_request_no
    from public.stock_requests sr where sr.id = v_header.request_id;

  if not v_is_admin
     and not (v_is_approver and v_user_department is not null and v_user_department = v_request_department) then
    raise exception 'คุณไม่มีสิทธิ์อนุมัติใบคืนของของแผนกนี้';
  end if;

  v_next_status := case when p_action = 'approved' then 'pending' else 'rejected' end;

  update public.stock_return_requests
     set status = v_next_status,
         approval_by = v_user_id,
         approval_at = v_now,
         approval_note = v_comment,
         responded_at = case when p_action = 'rejected' then v_now else responded_at end,
         response_note = case when p_action = 'rejected' then 'ผู้อนุมัติไม่อนุมัติ: ' || v_comment else response_note end
   where id = p_return_request_id;

  insert into public.audit_logs (actor_id, action, table_name, record_id, details)
  values (v_user_id, 'decide_return_approval', 'stock_return_requests', p_return_request_id::text,
          pg_catalog.jsonb_build_object('request_no', v_request_no,
                                        'return_request_no', v_header.return_request_no,
                                        'action', p_action, 'comment', v_comment));

  return query select p_return_request_id, v_header.return_request_no, v_next_status, v_now;
end;
$$;


ALTER FUNCTION "public"."decide_return_approval"("p_return_request_id" "uuid", "p_action" "text", "p_comment" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."decide_stock_request"("p_request_id" "uuid", "p_action" "text", "p_comment" "text" DEFAULT NULL::"text") RETURNS TABLE("request_id" "uuid", "request_no" "text", "status" "text", "step_no" integer, "acted_at" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_user_id uuid := auth.uid();
  v_role_admin boolean := false;
  v_role_department boolean := false;
  v_role_final boolean := false;
  v_role_store boolean := false; -- NEW
  v_profile_active boolean := false;
  v_user_department uuid;
  v_request public.stock_requests%rowtype;
  v_step integer;
  v_next_status text;
  v_acted_at timestamptz := pg_catalog.now();
  v_has_final_approver boolean := false;
  v_comment text := nullif(pg_catalog.btrim(p_comment), '');
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบก่อนดำเนินการ';
  end if;

  if p_action not in ('approved', 'rejected') then
    raise exception 'ผลการพิจารณาไม่ถูกต้อง';
  end if;

  if p_action = 'rejected' and v_comment is null then
    raise exception 'กรุณาระบุเหตุผลที่ไม่อนุมัติ';
  end if;

  select p.is_active, p.department_id
    into v_profile_active, v_user_department
    from public.profiles p
   where p.user_id = v_user_id;

  if not found or v_profile_active is distinct from true then
    raise exception 'บัญชีผู้ใช้งานไม่พร้อมใช้งาน';
  end if;

  select
    coalesce(bool_or(ur.role = 'admin'), false),
    coalesce(bool_or(ur.role in ('approver', 'department_approver')), false),
    coalesce(bool_or(ur.role = 'final_approver'), false),
    coalesce(bool_or(ur.role = 'store_head'), false) -- NEW
    into v_role_admin, v_role_department, v_role_final, v_role_store
    from public.user_roles ur
   where ur.user_id = v_user_id;

  select sr.*
    into v_request
    from public.stock_requests sr
   where sr.id = p_request_id
   for update;

  if not found then
    raise exception 'ไม่พบใบเบิกที่ต้องการดำเนินการ';
  end if;

  if v_request.status = 'pending_department' then
    if not v_role_admin
       and not (v_role_department and v_user_department = v_request.department_id) then
      raise exception 'คุณไม่มีสิทธิ์อนุมัติใบเบิกของแผนกนี้';
    end if;

    v_step := 1;

    if p_action = 'rejected' then
      v_next_status := 'rejected';
    else
      select exists (
        select 1
          from public.profiles p
          join public.user_roles ur on ur.user_id = p.user_id
         where p.is_active = true
           and ur.role = 'final_approver'
      ) into v_has_final_approver;

      if v_has_final_approver then
        v_next_status := 'pending_final';
      else
        v_next_status := 'pending_issue';
      end if;
    end if;

  elsif v_request.status = 'pending_final' then
    if not v_role_admin and not v_role_final then
      raise exception 'คุณไม่มีสิทธิ์อนุมัติขั้นสุดท้าย';
    end if;

    v_step := 2;
    if p_action = 'rejected' then
      v_next_status := 'rejected';
    else
      v_next_status := 'pending_issue';
    end if;

  -- NEW: คลังไม่อนุมัติจ่ายของ (ใบที่ผ่านอนุมัติแล้วและยังไม่มีการจ่าย)
  elsif v_request.status in ('pending_issue', 'approved', 'waiting_stock') then
    if not v_role_admin and not v_role_store then
      raise exception 'คุณไม่มีสิทธิ์ไม่อนุมัติจ่ายของ';
    end if;

    if p_action <> 'rejected' then
      raise exception 'การจ่ายวัสดุให้ทำที่หน้าอนุมัติจ่ายของ';
    end if;

    v_step := 3;
    v_next_status := 'rejected';

  else
    raise exception 'ใบเบิกนี้ไม่ได้อยู่ในสถานะที่รอการอนุมัติ';
  end if;

  if exists (
    select 1
      from public.approval_actions aa
     where aa.request_id = p_request_id
       and aa.step_no = v_step
  ) then
    raise exception 'ขั้นตอนการอนุมัตินี้มีประวัติแล้ว ไม่สามารถดำเนินการซ้ำ';
  end if;

  insert into public.approval_actions (
    request_id, approver_id, action, step_no, comment, acted_at
  )
  values (
    p_request_id, v_user_id, p_action, v_step, v_comment, v_acted_at
  );

  update public.stock_requests sr
     set status = v_next_status,
         approved_at = case
           when v_next_status = 'pending_issue' then v_acted_at
           when p_action = 'rejected' then sr.approved_at
           else sr.approved_at
         end,
         updated_at = v_acted_at
   where sr.id = p_request_id;

  return query
    select p_request_id, v_request.request_no, v_next_status, v_step, v_acted_at;
end;
$$;


ALTER FUNCTION "public"."decide_stock_request"("p_request_id" "uuid", "p_action" "text", "p_comment" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."delete_return_draft"("p_draft_id" "uuid") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
begin
  if v_uid is null then
    raise exception 'กรุณาเข้าสู่ระบบ';
  end if;
  select requester_id into v_owner from public.stock_return_drafts where id = p_draft_id for update;
  if not found then
    raise exception 'ไม่พบฉบับร่างใบคืนของ';
  end if;
  if v_owner is distinct from v_uid then
    raise exception 'ลบได้เฉพาะฉบับร่างของตัวเอง';
  end if;
  delete from public.stock_return_drafts where id = p_draft_id;
  return p_draft_id;
end;
$$;


ALTER FUNCTION "public"."delete_return_draft"("p_draft_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."detect_issue_anomalies"("p_recent_days" integer DEFAULT 7, "p_ratio" numeric DEFAULT 2.5, "p_min_qty" numeric DEFAULT 10) RETURNS TABLE("part_id" "uuid", "part_code" "text", "part_name" "text", "recent_qty" numeric, "baseline_weekly" numeric, "ratio" numeric)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  with recent as (
    select t.part_id, sum(abs(t.quantity_delta)) q from stock_transactions t
    where t.quantity_delta < 0 and lower(coalesce(t.transaction_type,'')) not in ('adjust','adjustment','return','receive','opening')
      and t.created_at >= now() - make_interval(days => p_recent_days)
    group by t.part_id
  ), base as (
    select t.part_id, sum(abs(t.quantity_delta)) / 8.0 q from stock_transactions t
    where t.quantity_delta < 0 and lower(coalesce(t.transaction_type,'')) not in ('adjust','adjustment','return','receive','opening')
      and t.created_at >= now() - make_interval(days => p_recent_days + 56) and t.created_at < now() - make_interval(days => p_recent_days)
    group by t.part_id
  )
  select p.id, p.part_code, p.part_name, r.q, coalesce(b.q, 0), case when coalesce(b.q,0) = 0 then null else round(r.q / b.q, 2) end
  from recent r join parts p on p.id = r.part_id left join base b on b.part_id = r.part_id
  where r.q >= p_min_qty and (coalesce(b.q,0) = 0 or r.q >= b.q * p_ratio)
  order by r.q desc limit 50
$$;


ALTER FUNCTION "public"."detect_issue_anomalies"("p_recent_days" integer, "p_ratio" numeric, "p_min_qty" numeric) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."fanout_admin_watch"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare actor_name text; msg text;
begin
  if new.category = 'admin_watch' then return new; end if;

  select coalesce(nullif(p.full_name,''), nullif(p.employee_code,''), p.email, 'ไม่ทราบชื่อ')
    into actor_name from public.profiles p where p.user_id = new.user_id limit 1;

  msg := '[ความเคลื่อนไหว] ' ||
         case when new.target_page is not null then 'ถึง ' else '' end ||
         coalesce(actor_name,'ผู้ใช้') || ': ' || new.message;
  msg := left(msg, 900);

  insert into public.user_notifications (user_id, message, category, is_read, target_page, ref_id)
  select r.user_id, msg, 'admin_watch', false, coalesce(new.target_page,'dashboard'), new.ref_id
    from (
      select distinct on (coalesce(l.line_user_id, a.user_id::text)) a.user_id
        from (select distinct user_id from public.user_roles where role = 'admin') a
        left join public.line_links l on l.user_id = a.user_id
       where a.user_id <> new.user_id
       order by coalesce(l.line_user_id, a.user_id::text), a.user_id
    ) r
    left join public.admin_watch_settings s on s.user_id = r.user_id
   where coalesce(s.enabled, true)
     and (new.category <> 'login' or coalesce(s.include_login, false))
     and not exists (
       select 1 from public.user_notifications n
        where n.user_id = r.user_id and n.category = 'admin_watch'
          and n.message = msg and n.created_at > now() - interval '10 seconds');
  return new;
exception when others then
  raise warning 'fanout_admin_watch failed: %', sqlerrm;
  return new;
end; $$;


ALTER FUNCTION "public"."fanout_admin_watch"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."fill_profile_email_on_insert"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if new.email is null then
    select u.email into new.email
      from auth.users u
     where u.id = new.user_id;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."fill_profile_email_on_insert"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."handle_new_user"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
    insert into public.profiles (
        user_id,
        full_name,
        is_active
    )
    values (
        new.id,
        coalesce(
            nullif(new.raw_user_meta_data ->> 'full_name', ''),
            new.email,
            'TOMS User'
        ),
        true
    )
    on conflict (user_id) do nothing;

    return new;
end;
$$;


ALTER FUNCTION "public"."handle_new_user"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."has_any_role"("roles" "text"[]) RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role = any(roles)
  );
$$;


ALTER FUNCTION "public"."has_any_role"("roles" "text"[]) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_admin"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role = 'admin'
  );
$$;


ALTER FUNCTION "public"."is_admin"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_toms_admin"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
    select exists (
        select 1
        from public.user_roles ur
        where ur.user_id = (select auth.uid())
          and ur.role = 'admin'
    );
$$;


ALTER FUNCTION "public"."is_toms_admin"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."issue_stock_request"("p_request_id" "uuid", "p_items" "jsonb", "p_note" "text" DEFAULT NULL::"text") RETURNS TABLE("request_id" "uuid", "request_no" "text", "issue_no" "text", "status" "text", "issued_at" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  v_user_id uuid := auth.uid();
  v_is_storekeeper boolean := false;
  v_is_admin boolean := false;
  v_profile_active boolean := false;
  v_request public.stock_requests%rowtype;
  v_issue_id uuid;
  v_issue_no text;
  v_item jsonb;
  v_request_item public.stock_request_items%rowtype;
  v_balance public.stock_balances%rowtype;
  v_qty numeric;
  v_total integer := 0;
  v_remaining boolean := false;
  v_any_returned numeric := 0;
  v_all_issued_returned boolean := false;
  v_next_status text;
  v_issued_at timestamptz := pg_catalog.now();
  v_note text := nullif(pg_catalog.btrim(p_note), '');
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบก่อนจ่ายวัสดุ';
  end if;

  select p.is_active into v_profile_active
    from public.profiles p where p.user_id = v_user_id;

  if not found or v_profile_active is distinct from true then
    raise exception 'บัญชีผู้ใช้งานไม่พร้อมใช้งาน';
  end if;

  select
    coalesce(bool_or(ur.role in ('storekeeper', 'store_head')), false),
    coalesce(bool_or(ur.role = 'admin'), false)
    into v_is_storekeeper, v_is_admin
    from public.user_roles ur where ur.user_id = v_user_id;

  if not v_is_storekeeper and not v_is_admin then
    raise exception 'เฉพาะเจ้าหน้าที่คลังหรือผู้ดูแลระบบเท่านั้นที่จ่ายวัสดุได้';
  end if;

  if p_items is null
     or pg_catalog.jsonb_typeof(p_items) <> 'array'
     or pg_catalog.jsonb_array_length(p_items) < 1
     or pg_catalog.jsonb_array_length(p_items) > 100 then
    raise exception 'กรุณาระบุรายการจ่ายวัสดุอย่างน้อย 1 รายการ';
  end if;

  select sr.* into v_request
    from public.stock_requests sr
   where sr.id = p_request_id
   for update;

  if not found then
    raise exception 'ไม่พบใบเบิกที่ต้องการจ่ายวัสดุ';
  end if;

  if v_request.status not in ('pending_issue', 'partially_issued', 'partially_returned') then
    raise exception 'ใบเบิกนี้ยังไม่ผ่านการอนุมัติ หรือจ่ายวัสดุครบแล้ว';
  end if;

  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_items) as e(value)
    group by e.value->>'request_item_id'
    having count(*) > 1
  ) then
    raise exception 'มีรายการวัสดุซ้ำในข้อมูลจ่าย กรุณาตรวจสอบรายการอีกครั้ง';
  end if;

  v_issue_no := 'ISS-' ||
    pg_catalog.to_char(v_issued_at at time zone 'Asia/Bangkok', 'YYYYMMDD-HH24MISS') ||
    '-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.stock_issues (
    issue_no, request_id, issued_by, issued_at, note, idempotency_key
  ) values (
    v_issue_no, p_request_id, v_user_id, v_issued_at, v_note,
    p_request_id::text || ':' || v_issue_no
  ) returning id into v_issue_id;

  for v_item in select value from pg_catalog.jsonb_array_elements(p_items)
  loop
    v_total := v_total + 1;

    if pg_catalog.jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item->>'request_item_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(v_item->>'quantity_to_issue', '') !~ '^[0-9]+([.][0-9]+)?$' then
      raise exception 'ข้อมูลการจ่ายแถวที่ % ไม่ถูกต้อง', v_total;
    end if;

    v_qty := (v_item->>'quantity_to_issue')::numeric;
    if v_qty <= 0 then
      raise exception 'จำนวนจ่ายแถวที่ % ต้องมากกว่า 0', v_total;
    end if;

    select sri.* into v_request_item
      from public.stock_request_items sri
     where sri.id = (v_item->>'request_item_id')::uuid
       and sri.request_id = p_request_id
     for update;

    if not found then
      raise exception 'ไม่พบรายการสินค้าแถวที่ % ในใบเบิกนี้', v_total;
    end if;

    if v_qty > v_request_item.quantity_requested - v_request_item.quantity_issued then
      raise exception 'จำนวนจ่ายแถวที่ % มากกว่าจำนวนที่ยังไม่ได้จ่าย', v_total;
    end if;

    select sb.* into v_balance
      from public.stock_balances sb
     where sb.part_id = v_request_item.part_id
       and sb.warehouse_id = v_request.warehouse_id
       and sb.location_id is not distinct from v_request_item.location_id
     for update;

    if not found then
      raise exception 'ไม่พบยอดคงเหลือของสินค้าแถวที่ % ในตำแหน่งจัดเก็บที่ระบุ', v_total;
    end if;

    if v_balance.quantity_on_hand - v_balance.quantity_reserved < v_qty then
      raise exception 'สต็อกพร้อมจ่ายไม่เพียงพอสำหรับสินค้าแถวที่ % (คงเหลือพร้อมจ่าย %)', v_total,
        (v_balance.quantity_on_hand - v_balance.quantity_reserved);
    end if;

    update public.stock_balances
       set quantity_on_hand = quantity_on_hand - v_qty,
           quantity_reserved = greatest(0, quantity_reserved - least(quantity_reserved, v_qty)),
           updated_at = v_issued_at
     where id = v_balance.id;

    update public.stock_request_items
       set quantity_issued = quantity_issued + v_qty
     where id = v_request_item.id;

    insert into public.stock_transactions (
      part_id, warehouse_id, location_id, request_item_id, issue_id,
      transaction_type, quantity_delta, reference_no, performed_by, note, idempotency_key
    ) values (
      v_request_item.part_id, v_request.warehouse_id, v_request_item.location_id,
      v_request_item.id, v_issue_id, 'issue', -v_qty, v_request.request_no,
      v_user_id, v_note, v_issue_no || ':' || v_request_item.id::text
    );
  end loop;

  select exists (
    select 1 from public.stock_request_items sri
     where sri.request_id = p_request_id
       and sri.quantity_issued < sri.quantity_requested
  ) into v_remaining;

  select coalesce(sum(sri2.quantity_returned), 0)
    into v_any_returned
    from public.stock_return_items sri2
    join public.stock_returns sr2 on sr2.id = sri2.return_id
   where sr2.request_id = p_request_id;

  select (v_any_returned > 0 and not exists (
    select 1 from public.stock_request_items sri
    where sri.request_id = p_request_id
      and sri.quantity_issued > coalesce((
        select sum(sri2.quantity_returned)
        from public.stock_return_items sri2
        join public.stock_returns sr2 on sr2.id = sri2.return_id
        where sr2.request_id = p_request_id and sri2.request_item_id = sri.id
      ), 0)
  )) into v_all_issued_returned;

  v_next_status := case
    when v_remaining then 'partially_issued'
    when v_all_issued_returned then 'returned'
    when v_any_returned > 0 then 'partially_returned'
    else 'issued'
  end;

  update public.stock_requests
     set status = v_next_status,
         completed_at = case when v_remaining then null else v_issued_at end,
         updated_at = v_issued_at
   where id = p_request_id;

  return query
    select p_request_id, v_request.request_no, v_issue_no, v_next_status, v_issued_at;
end;
$_$;


ALTER FUNCTION "public"."issue_stock_request"("p_request_id" "uuid", "p_items" "jsonb", "p_note" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."issue_stock_request"("p_request_id" "uuid", "p_items" "jsonb", "p_note" "text" DEFAULT NULL::"text", "p_idempotency_key" "text" DEFAULT NULL::"text") RETURNS TABLE("out_issue_id" "uuid", "out_issue_no" "text", "out_request_no" "text", "out_status" "text", "out_issued_at" timestamp with time zone, "out_duplicate" boolean)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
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
$_$;


ALTER FUNCTION "public"."issue_stock_request"("p_request_id" "uuid", "p_items" "jsonb", "p_note" "text", "p_idempotency_key" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."line_decide_request"("p_user_id" "uuid", "p_request_id" "uuid", "p_action" "text", "p_comment" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare v_res jsonb;
begin
  -- เหมือนหน้าเว็บ: ต้องมีลายเซ็นก่อนอนุมัติ
  if p_action = 'approved' and not exists (
    select 1 from user_signatures s where s.user_id = p_user_id and coalesce(s.signature_data, '') <> ''
  ) then
    raise exception 'ยังไม่มีลายเซ็น กรุณาเพิ่มลายเซ็นในเว็บ (เมนูจัดการลายเซ็น) ก่อนอนุมัติ';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user_id, 'role', 'authenticated')::text, true);
  select to_jsonb(r) into v_res from decide_stock_request(p_request_id, p_action, p_comment) r;
  return v_res;
end $$;


ALTER FUNCTION "public"."line_decide_request"("p_user_id" "uuid", "p_request_id" "uuid", "p_action" "text", "p_comment" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."line_push_bump"("p_limit" integer) RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare v_n int;
begin
  insert into line_push_usage (month, pushes) values (to_char(now() at time zone 'Asia/Bangkok', 'YYYY-MM'), 1)
  on conflict (month) do update set pushes = line_push_usage.pushes + 1
  returning pushes into v_n;
  return v_n <= p_limit;
end $$;


ALTER FUNCTION "public"."line_push_bump"("p_limit" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."notif_dept_heads"("p_department_id" "uuid") RETURNS "uuid"[]
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select coalesce(array_agg(distinct p.user_id), '{}'::uuid[])
  from public.profiles p
  join public.user_roles r on r.user_id = p.user_id
  where p.department_id = p_department_id
    and p.is_active
    and r.role in ('approver', 'department_approver');
$$;


ALTER FUNCTION "public"."notif_dept_heads"("p_department_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."notif_store_heads"() RETURNS "uuid"[]
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select coalesce(array_agg(distinct p.user_id), '{}'::uuid[])
  from public.profiles p
  join public.user_roles r on r.user_id = p.user_id
  where p.is_active
    and r.role = 'store_head';
$$;


ALTER FUNCTION "public"."notif_store_heads"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."notify_line_push"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'net'
    AS $$
begin
  begin
    perform net.http_post(
      url     := 'https://wkfjneltpxatwexvybow.supabase.co/functions/v1/line-push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', '22fc1bb103e647efa8f7e156fce4433e1d454146e68b4ee2902a3d1452a2de60'),
      body    := jsonb_build_object('type', 'INSERT', 'record', to_jsonb(new))
    );
  exception when others then
    raise warning 'notify_line_push failed: %', sqlerrm;
  end;
  return new;
end;
$$;


ALTER FUNCTION "public"."notify_line_push"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."notify_users"("p_user_ids" "uuid"[], "p_message" "text", "p_target_page" "text", "p_ref_id" "uuid") RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  insert into public.user_notifications (user_id, message, category, is_read, target_page, ref_id)
  select distinct u, p_message, 'info', false, p_target_page, p_ref_id
  from unnest(coalesce(p_user_ids, '{}'::uuid[])) as u
  where u is not null
    and u is distinct from auth.uid();
$$;


ALTER FUNCTION "public"."notify_users"("p_user_ids" "uuid"[], "p_message" "text", "p_target_page" "text", "p_ref_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."purge_my_stale_drafts"("p_days" integer DEFAULT 60) RETURNS TABLE("deleted_request_drafts" integer, "deleted_return_drafts" integer)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if auth.uid() is null then
    raise exception 'กรุณาเข้าสู่ระบบ';
  end if;
  return query select * from public._purge_stale_drafts(p_days, auth.uid());
end;
$$;


ALTER FUNCTION "public"."purge_my_stale_drafts"("p_days" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."purge_stale_drafts"("p_days" integer DEFAULT 60) RETURNS TABLE("deleted_request_drafts" integer, "deleted_return_drafts" integer)
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select * from public._purge_stale_drafts(p_days, null);
$$;


ALTER FUNCTION "public"."purge_stale_drafts"("p_days" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."receive_stock_return"("p_request_id" "uuid", "p_items" "jsonb", "p_reason" "text") RETURNS TABLE("request_id" "uuid", "request_no" "text", "return_no" "text", "status" "text", "received_at" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  v_user_id uuid := auth.uid();
  v_is_admin boolean := false;
  v_is_storekeeper boolean := false;
  v_profile_active boolean := false;
  v_request public.stock_requests%rowtype;
  v_return_id uuid;
  v_return_no text;
  v_item jsonb;
  v_request_item public.stock_request_items%rowtype;
  v_balance public.stock_balances%rowtype;
  v_qty numeric;
  v_already_returned numeric;
  v_available_to_return numeric;
  v_balance_count integer;
  v_item_count integer := 0;
  v_any_issued numeric := 0;
  v_all_issued_returned boolean := false;
  v_next_status text;
  v_remaining_unissued boolean := false;
  v_received_at timestamptz := pg_catalog.now();
  v_reason text := nullif(pg_catalog.btrim(p_reason), '');
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบก่อนรับคืนวัสดุ';
  end if;

  select p.is_active
    into v_profile_active
    from public.profiles p
   where p.user_id = v_user_id;

  if not found or v_profile_active is distinct from true then
    raise exception 'บัญชีผู้ใช้งานไม่พร้อมใช้งาน';
  end if;

  select
    coalesce(bool_or(ur.role = 'admin'), false),
    coalesce(bool_or(ur.role in ('store_head', 'storekeeper')), false)
    into v_is_admin, v_is_storekeeper
    from public.user_roles ur
   where ur.user_id = v_user_id;

  if not v_is_admin and not v_is_storekeeper then
    raise exception 'เฉพาะผู้อนุมัติจ่ายของหรือรับคืน หรือ Admin เท่านั้นที่ยืนยันรับคืนได้';
  end if;

  if v_reason is null then
    raise exception 'กรุณาระบุเหตุผลในการรับคืนวัสดุ';
  end if;

  if p_items is null
     or pg_catalog.jsonb_typeof(p_items) <> 'array'
     or pg_catalog.jsonb_array_length(p_items) < 1
     or pg_catalog.jsonb_array_length(p_items) > 100 then
    raise exception 'กรุณาระบุรายการรับคืนอย่างน้อย 1 รายการ';
  end if;

  if exists (
    select 1
      from pg_catalog.jsonb_array_elements(p_items) as e(value)
     group by e.value->>'request_item_id'
    having count(*) > 1
  ) then
    raise exception 'มีรายการวัสดุซ้ำในข้อมูลรับคืน กรุณาตรวจสอบรายการอีกครั้ง';
  end if;

  select sr.*
    into v_request
    from public.stock_requests sr
   where sr.id = p_request_id
   for update;

  if not found then
    raise exception 'ไม่พบใบเบิกที่ต้องการรับคืน';
  end if;

  if v_request.status not in ('issued','partially_issued','partially_returned') then
    raise exception 'ใบเบิกนี้ไม่มีสถานะที่สามารถรับคืนวัสดุได้';
  end if;

  if not exists (
    select 1
      from public.stock_request_items sri
     where sri.request_id = p_request_id
       and coalesce(sri.quantity_issued, 0) > 0
  ) then
    raise exception 'ใบเบิกนี้ยังไม่มีจำนวนวัสดุที่จ่ายจริง จึงไม่สามารถรับคืนได้';
  end if;

  v_return_no := 'RET-' ||
    pg_catalog.to_char(v_received_at at time zone 'Asia/Bangkok', 'YYYYMMDD-HH24MISS') ||
    '-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.stock_returns (
    return_no, request_id, received_by, received_at, reason, idempotency_key
  ) values (
    v_return_no, p_request_id, v_user_id, v_received_at, v_reason,
    p_request_id::text || ':' || v_return_no
  ) returning id into v_return_id;

  for v_item in
    select e.value from pg_catalog.jsonb_array_elements(p_items) as e(value)
  loop
    v_item_count := v_item_count + 1;

    if pg_catalog.jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item->>'request_item_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(v_item->>'quantity_to_return', '') !~ '^[0-9]+([.][0-9]+)?$' then
      raise exception 'ข้อมูลรับคืนแถวที่ % ไม่ถูกต้อง', v_item_count;
    end if;

    v_qty := (v_item->>'quantity_to_return')::numeric;
    if v_qty <= 0 then
      raise exception 'จำนวนรับคืนแถวที่ % ต้องมากกว่า 0', v_item_count;
    end if;

    select sri.*
      into v_request_item
      from public.stock_request_items sri
     where sri.id = (v_item->>'request_item_id')::uuid
       and sri.request_id = p_request_id
     for update;

    if not found then
      raise exception 'ไม่พบรายการวัสดุแถวที่ % ในใบเบิกนี้', v_item_count;
    end if;

    select coalesce(sum(sri2.quantity_returned), 0)
      into v_already_returned
      from public.stock_return_items sri2
      join public.stock_returns sr2 on sr2.id = sri2.return_id
     where sr2.request_id = p_request_id
       and sri2.request_item_id = v_request_item.id;

    v_available_to_return := v_request_item.quantity_issued - v_already_returned;
    if v_available_to_return <= 0 then
      raise exception 'วัสดุรายการแถวที่ % คืนครบแล้ว', v_item_count;
    end if;

    if v_qty > v_available_to_return then
      raise exception 'จำนวนรับคืนแถวที่ % มากกว่าจำนวนที่จ่ายจริงและยังไม่คืน (รับคืนได้ไม่เกิน %)', v_item_count, v_available_to_return;
    end if;

    select count(*)
      into v_balance_count
      from public.stock_balances sb
     where sb.part_id = v_request_item.part_id
       and sb.warehouse_id = v_request.warehouse_id
       and sb.location_id is not distinct from v_request_item.location_id;

    if v_balance_count = 0 then
      raise exception 'ไม่พบยอดสต็อกของวัสดุแถวที่ % ในคลัง/ตำแหน่งเดิม', v_item_count;
    elsif v_balance_count > 1 then
      raise exception 'พบแถวสต็อกซ้ำสำหรับวัสดุแถวที่ % กรุณาแก้ไขข้อมูล stock_balances ก่อนรับคืน', v_item_count;
    end if;

    select sb.*
      into v_balance
      from public.stock_balances sb
     where sb.part_id = v_request_item.part_id
       and sb.warehouse_id = v_request.warehouse_id
       and sb.location_id is not distinct from v_request_item.location_id
     for update;

    update public.stock_balances
       set quantity_on_hand = quantity_on_hand + v_qty,
           updated_at = v_received_at
     where id = v_balance.id;

    insert into public.stock_return_items (
      return_id, request_item_id, part_id, quantity_returned, note
    ) values (
      v_return_id, v_request_item.id, v_request_item.part_id, v_qty,
      nullif(pg_catalog.btrim(v_item->>'note'), '')
    );

    insert into public.stock_transactions (
      part_id, warehouse_id, location_id, request_item_id, issue_id,
      transaction_type, quantity_delta, reference_no, performed_by, note, idempotency_key
    ) values (
      v_request_item.part_id, v_request.warehouse_id, v_request_item.location_id,
      v_request_item.id, null, 'return', v_qty, v_return_no, v_user_id,
      v_reason || ' | ใบเบิก ' || v_request.request_no,
      v_return_no || ':' || v_request_item.id::text
    );
  end loop;

  select coalesce(sum(sri.quantity_issued), 0)
    into v_any_issued
    from public.stock_request_items sri
   where sri.request_id = p_request_id;

  select (
    v_any_issued > 0
    and not exists (
      select 1
        from public.stock_request_items sri
       where sri.request_id = p_request_id
         and sri.quantity_issued > coalesce((
           select sum(sri2.quantity_returned)
             from public.stock_return_items sri2
             join public.stock_returns sr2 on sr2.id = sri2.return_id
            where sr2.request_id = p_request_id
              and sri2.request_item_id = sri.id
         ), 0)
    )
  ) into v_all_issued_returned;

  select exists (
    select 1 from public.stock_request_items sri
    where sri.request_id = p_request_id
      and sri.quantity_issued < sri.quantity_requested
  ) into v_remaining_unissued;

  v_next_status := case
    when v_remaining_unissued then 'partially_issued'
    when v_all_issued_returned then 'returned'
    else 'partially_returned'
  end;

  update public.stock_requests
     set status = v_next_status,
         completed_at = case
           when v_remaining_unissued then null
           when v_all_issued_returned then v_received_at
           else completed_at
         end,
         updated_at = v_received_at
   where id = p_request_id;

  insert into public.audit_logs (actor_id, action, table_name, record_id, details)
  values (
    v_user_id,
    'receive_stock_return',
    'stock_requests',
    p_request_id::text,
    pg_catalog.jsonb_build_object(
      'request_no', v_request.request_no,
      'return_no', v_return_no,
      'reason', v_reason,
      'status', v_next_status,
      'items', p_items,
      'received_at', v_received_at
    )
  );

  return query
    select p_request_id, v_request.request_no, v_return_no, v_next_status, v_received_at;
end;
$_$;


ALTER FUNCTION "public"."receive_stock_return"("p_request_id" "uuid", "p_items" "jsonb", "p_reason" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."receive_stock_return_and_close"("p_return_id" "uuid", "p_request_id" "uuid", "p_items" "jsonb", "p_reason" "text", "p_note" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
declare
  v_result jsonb;
  v_status text;
  v_updated int;
begin
  -- ล็อกแถวใบคืนไว้ กันกดรับซ้ำพร้อมกันสองคน
  select status into v_status
  from public.stock_return_requests
  where id = p_return_id
  for update;

  if not found then
    raise exception 'ไม่พบใบคืนของ หรือไม่มีสิทธิ์เข้าถึง';
  end if;

  if v_status <> 'pending' then
    raise exception 'ใบคืนของนี้ถูกดำเนินการแล้ว (สถานะ: %)', v_status;
  end if;

  select to_jsonb(r) into v_result
  from public.receive_stock_return(p_request_id, p_items, p_reason) r
  limit 1;

  update public.stock_return_requests
  set status = 'received',
      responded_at = now(),
      response_note = nullif(p_note, '')
  where id = p_return_id
    and status = 'pending';

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception 'อัปเดตสถานะใบคืนของไม่สำเร็จ (ไม่มีสิทธิ์แก้ไข)';
  end if;

  return coalesce(v_result, '{}'::jsonb);
end;
$$;


ALTER FUNCTION "public"."receive_stock_return_and_close"("p_return_id" "uuid", "p_request_id" "uuid", "p_items" "jsonb", "p_reason" "text", "p_note" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."record_receive_details"("p_idempotency_key" "text", "p_po_no" "text", "p_delivery_note_no" "text", "p_vendor_name" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if not exists (
    select 1 from public.user_roles r
    where r.user_id = auth.uid() and r.role in ('admin', 'store_head')
  ) then
    raise exception 'ไม่มีสิทธิ์บันทึกรายละเอียดรับเข้า';
  end if;

  update public.stock_transactions
     set po_no = nullif(btrim(p_po_no), ''),
         delivery_note_no = nullif(btrim(p_delivery_note_no), ''),
         vendor_name = nullif(btrim(p_vendor_name), '')
   where idempotency_key::text = p_idempotency_key
     and performed_by = auth.uid();
end;
$$;


ALTER FUNCTION "public"."record_receive_details"("p_idempotency_key" "text", "p_po_no" "text", "p_delivery_note_no" "text", "p_vendor_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."request_stock_return"("p_request_id" "uuid", "p_items" "jsonb", "p_reason" "text") RETURNS TABLE("id" "uuid", "return_request_no" "text", "status" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_uid uuid := auth.uid();
  v_req record;
  v_id uuid;
  v_no text;
  v_line jsonb;
  v_item record;
  v_qty numeric;
  v_received numeric;
  v_pending numeric;
  v_is_staff boolean;
begin
  if v_uid is null then
    raise exception 'กรุณาเข้าสู่ระบบ';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'กรุณาระบุเหตุผลในการคืนวัสดุ';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'กรุณาระบุรายการที่ต้องการคืน';
  end if;

  -- admin และเจ้าหน้าที่คลังทำใบคืนของแทนผู้ขอได้
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = v_uid and ur.role in ('admin', 'storekeeper', 'store_head')
  ) into v_is_staff;

  select * into v_req from public.stock_requests where stock_requests.id = p_request_id for update;
  if not found or (v_req.requester_id <> v_uid and not v_is_staff) then
    raise exception 'ไม่พบใบเบิก หรือไม่ใช่ใบเบิกของคุณ';
  end if;
  if v_req.status not in ('issued', 'partially_issued', 'partially_returned') then
    raise exception 'ใบเบิกนี้ยังไม่อยู่ในสถานะที่ขอคืนได้';
  end if;

  v_no := 'RTR-' || to_char(now(), 'YYYYMM') || '-' ||
          lpad((floor(random() * 9000) + 1000)::int::text, 4, '0');

  -- บันทึกเป็นใบคืนของของผู้ขอเบิกเดิม เพื่อให้ผู้ขอเห็นในประวัติของตน
  insert into public.stock_return_requests (return_request_no, request_id, requester_id, reason)
  values (v_no, p_request_id, v_req.requester_id, trim(p_reason))
  returning stock_return_requests.id into v_id;

  for v_line in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_line->>'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'จำนวนคืนต้องมากกว่า 0';
    end if;

    select * into v_item from public.stock_request_items i
    where i.id = (v_line->>'request_item_id')::uuid and i.request_id = p_request_id
    for update;
    if not found then
      raise exception 'ไม่พบรายการวัสดุในใบเบิกนี้';
    end if;

    select coalesce(sum(quantity_returned), 0) into v_received
    from public.stock_return_items where request_item_id = v_item.id;

    select coalesce(sum(l.quantity), 0) into v_pending
    from public.stock_return_request_items l
    join public.stock_return_requests h on h.id = l.return_request_id
    where l.request_item_id = v_item.id and h.status = 'pending' and h.id <> v_id;

    if v_qty > v_item.quantity_issued - v_received - v_pending then
      raise exception 'จำนวนคืนเกินจำนวนที่คืนได้';
    end if;

    insert into public.stock_return_request_items (return_request_id, request_item_id, quantity)
    values (v_id, v_item.id, v_qty);
  end loop;

  return query select v_id, v_no, 'pending'::text;
end;
$$;


ALTER FUNCTION "public"."request_stock_return"("p_request_id" "uuid", "p_items" "jsonb", "p_reason" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."save_return_draft"("p_draft_id" "uuid", "p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare
  v_uid uuid := auth.uid();
  v_active boolean;
  v_is_admin boolean := false;
  v_req public.stock_requests%rowtype;
  v_draft public.stock_return_drafts%rowtype;
  v_draft_id uuid;
  v_item jsonb;
  v_ri public.stock_request_items%rowtype;
  v_qty numeric;
  v_n integer := 0;
  v_stamp text;
begin
  if v_uid is null then
    raise exception 'กรุณาเข้าสู่ระบบ';
  end if;
  select p.is_active into v_active from public.profiles p where p.user_id = v_uid;
  if not found or v_active is distinct from true then
    raise exception 'บัญชีผู้ใช้งานไม่พร้อมใช้งาน';
  end if;
  select coalesce(bool_or(ur.role = 'admin'), false) into v_is_admin
    from public.user_roles ur where ur.user_id = v_uid;

  select * into v_req from public.stock_requests sr where sr.id = p_request_id;
  if not found then
    raise exception 'ไม่พบใบเบิกที่ต้องการคืนของ';
  end if;
  if v_req.requester_id is distinct from v_uid and not v_is_admin then
    raise exception 'บันทึกฉบับร่างได้เฉพาะใบเบิกของตัวเอง';
  end if;
  if v_req.status not in ('issued', 'partially_issued', 'partially_returned') then
    raise exception 'ใบเบิกนี้ไม่มีสถานะที่สามารถคืนของได้';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 100 then
    raise exception 'ฉบับร่างต้องมีรายการคืนอย่างน้อย 1 รายการ';
  end if;

  if p_draft_id is null then
    v_stamp := to_char(now() at time zone 'Asia/Bangkok', 'YYYYMMDD-HH24MISS') || '-' ||
               upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    insert into public.stock_return_drafts (draft_no, request_id, requester_id, reason)
    values ('RRD-' || v_stamp, p_request_id, v_uid, nullif(btrim(p_reason), ''))
    returning id into v_draft_id;
  else
    select * into v_draft from public.stock_return_drafts where id = p_draft_id for update;
    if not found then
      raise exception 'ไม่พบฉบับร่างใบคืนของ';
    end if;
    if v_draft.requester_id is distinct from v_uid then
      raise exception 'แก้ไขได้เฉพาะฉบับร่างของตัวเอง';
    end if;
    if v_draft.request_id <> p_request_id then
      raise exception 'ไม่สามารถเปลี่ยนใบเบิกอ้างอิงของฉบับร่างได้';
    end if;
    update public.stock_return_drafts
       set reason = nullif(btrim(p_reason), ''), updated_at = now()
     where id = p_draft_id;
    delete from public.stock_return_draft_items where draft_id = p_draft_id;
    v_draft_id := p_draft_id;
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_n := v_n + 1;
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item->>'request_item_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(v_item->>'quantity', '') !~ '^[0-9]+([.][0-9]+)?$' then
      raise exception 'ข้อมูลคืนของแถวที่ % ไม่ถูกต้อง', v_n;
    end if;
    v_qty := (v_item->>'quantity')::numeric;
    if v_qty <= 0 then
      raise exception 'จำนวนคืนแถวที่ % ต้องมากกว่า 0', v_n;
    end if;

    select * into v_ri from public.stock_request_items sri
     where sri.id = (v_item->>'request_item_id')::uuid and sri.request_id = p_request_id;
    if not found then
      raise exception 'ไม่พบรายการวัสดุแถวที่ % ในใบเบิกนี้', v_n;
    end if;
    if v_qty > coalesce(v_ri.quantity_issued, 0) then
      raise exception 'จำนวนคืนแถวที่ % เกินจำนวนที่จ่ายแล้ว (%)', v_n, v_ri.quantity_issued;
    end if;

    insert into public.stock_return_draft_items (draft_id, request_item_id, quantity)
    values (v_draft_id, v_ri.id, v_qty);
  end loop;

  return v_draft_id;
end;
$_$;


ALTER FUNCTION "public"."save_return_draft"("p_draft_id" "uuid", "p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."snapshot_approval_signature"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if new.action = 'approved' then
    new.signature_data :=
      (select s.signature_data from public.user_signatures s where s.user_id = new.approver_id);
    if new.signature_data is null then
      raise exception 'กรุณาเพิ่มลายเซ็นในเมนู "จัดการลายเซ็น" ก่อนอนุมัติใบเบิก';
    end if;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."snapshot_approval_signature"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."snapshot_issue_signature"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_issuer uuid := coalesce(new.issued_by, auth.uid());
begin
  new.signature_data :=
    (select s.signature_data from public.user_signatures s where s.user_id = v_issuer);
  if new.signature_data is null then
    raise exception 'กรุณาเพิ่มลายเซ็นในเมนู "จัดการลายเซ็น" ก่อนจ่ายวัสดุ';
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."snapshot_issue_signature"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."snapshot_requester_signature"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  new.requester_signature_data :=
    (select s.signature_data from public.user_signatures s where s.user_id = new.requester_id);
  return new;
end;
$$;


ALTER FUNCTION "public"."snapshot_requester_signature"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."submit_return_draft"("p_draft_id" "uuid") RETURNS TABLE("result_return_request_id" "uuid", "return_request_no" "text", "return_no" "text", "request_status" "text", "received_at" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_draft public.stock_return_drafts%rowtype;
  v_items jsonb;
  v_res record;
begin
  if v_uid is null then
    raise exception 'กรุณาเข้าสู่ระบบ';
  end if;

  select * into v_draft from public.stock_return_drafts d where d.id = p_draft_id for update;
  if not found then
    raise exception 'ไม่พบฉบับร่างใบคืนของ';
  end if;
  if v_draft.requester_id is distinct from v_uid then
    raise exception 'ส่งได้เฉพาะฉบับร่างของตัวเอง';
  end if;
  if coalesce(btrim(v_draft.reason), '') = '' then
    raise exception 'กรุณาแก้ไขฉบับร่างให้ระบุเหตุผลในการคืนของก่อนส่ง';
  end if;

  select jsonb_agg(jsonb_build_object('request_item_id', i.request_item_id, 'quantity', i.quantity))
    into v_items
    from public.stock_return_draft_items i where i.draft_id = p_draft_id;
  if v_items is null then
    raise exception 'ฉบับร่างนี้ไม่มีรายการคืน';
  end if;

  select * into v_res
    from public.create_return_for_approval(v_draft.request_id, v_draft.reason, v_items);

  delete from public.stock_return_drafts where id = p_draft_id;

  return query select v_res.result_return_request_id, v_res.result_return_request_no,
                      null::text, v_res.result_request_status, null::timestamptz;
end;
$$;


ALTER FUNCTION "public"."submit_return_draft"("p_draft_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."submit_stock_request_draft"("p_request_id" "uuid") RETURNS TABLE("id" "uuid", "request_no" "text", "status" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_req public.stock_requests%rowtype;
  v_active boolean;
begin
  if v_uid is null then
    raise exception 'กรุณาเข้าสู่ระบบ';
  end if;
  select p.is_active into v_active from public.profiles p where p.user_id = v_uid;
  if not found or v_active is distinct from true then
    raise exception 'บัญชีผู้ใช้งานไม่พร้อมใช้งาน';
  end if;

  select * into v_req from public.stock_requests sr where sr.id = p_request_id for update;
  if not found then
    raise exception 'ไม่พบใบเบิก';
  end if;
  if v_req.requester_id is distinct from v_uid then
    raise exception 'ส่งขออนุมัติได้เฉพาะฉบับร่างของตัวเอง';
  end if;
  if v_req.status <> 'draft' then
    raise exception 'ใบเบิกนี้ไม่ใช่ฉบับร่าง (สถานะ: %)', v_req.status;
  end if;

  if coalesce(trim(v_req.job_name), '') = '' then
    raise exception 'กรุณาแก้ไขฉบับร่างให้ระบุชื่องานก่อนส่งขออนุมัติ';
  end if;
  if coalesce(trim(v_req.job_no), '') = '' then
    raise exception 'กรุณาแก้ไขฉบับร่างให้ระบุเลขที่งานก่อนส่งขออนุมัติ';
  end if;
  if coalesce(trim(v_req.customer_name), '') = '' then
    raise exception 'กรุณาแก้ไขฉบับร่างให้ระบุชื่อลูกค้าก่อนส่งขออนุมัติ';
  end if;
  if not exists (select 1 from public.stock_request_items sri where sri.request_id = p_request_id) then
    raise exception 'ฉบับร่างนี้ไม่มีรายการสินค้า';
  end if;

  update public.stock_requests
     set status = 'pending_department', submitted_at = now(), updated_at = now()
   where id = p_request_id;

  return query select v_req.id, v_req.request_no, 'pending_department'::text;
end;
$$;


ALTER FUNCTION "public"."submit_stock_request_draft"("p_request_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."sync_directory_username_to_profile"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if (new.username is null or trim(new.username) = '') and new.employee_code is not null then
    select d.username into new.username
    from public.employee_directory d
    where d.employee_code = new.employee_code
    limit 1;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."sync_directory_username_to_profile"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."sync_profile_email_from_auth"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  update public.profiles
     set email = new.email
   where user_id = new.id
     and email is distinct from new.email;
  return new;
end;
$$;


ALTER FUNCTION "public"."sync_profile_email_from_auth"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."theph_bump_usage"("p_user_id" "uuid", "p_limit" integer) RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare v_calls int;
begin
  insert into theph_usage (user_id, day, calls) values (p_user_id, (now() at time zone 'Asia/Bangkok')::date, 1)
  on conflict (user_id, day) do update set calls = theph_usage.calls + 1
  returning calls into v_calls;
  return v_calls <= p_limit;
end $$;


ALTER FUNCTION "public"."theph_bump_usage"("p_user_id" "uuid", "p_limit" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."theph_create_draft"("p_user_id" "uuid", "p_job_name" "text", "p_items" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare v_dept uuid; v_wh uuid; v_res jsonb;
begin
  select department_id into v_dept from profiles where user_id = p_user_id;
  if v_dept is null then raise exception 'บัญชีนี้ยังไม่ได้กำหนดแผนก'; end if;
  select id into v_wh from warehouses order by id limit 1;
  if v_wh is null then raise exception 'ไม่พบคลังสินค้า'; end if;
  -- ให้ auth.uid() ภายในทรานแซกชันนี้เป็นผู้ใช้เจ้าของ LINE
  perform set_config('request.jwt.claims', json_build_object('sub', p_user_id, 'role', 'authenticated')::text, true);
  select to_jsonb(r) into v_res from create_stock_request_draft(
    v_dept, v_wh, nullif(trim(p_job_name), ''), null, null, null, p_items) r;
  return v_res;
end $$;


ALTER FUNCTION "public"."theph_create_draft"("p_user_id" "uuid", "p_job_name" "text", "p_items" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."trg_notify_stock_request"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_old text := case when tg_op = 'UPDATE' then old.status else null end;
  v_no text := new.request_no;
  v_name text;
begin
  if new.status is not distinct from v_old then
    return new;
  end if;

  begin
    select coalesce(nullif(trim(full_name), ''), employee_code, 'ผู้เบิก')
      into v_name
    from public.profiles
    where user_id = new.requester_id;

    if new.status in ('pending_department', 'pending_final', 'pending_approval') then
      perform public.notify_users(
        public.notif_dept_heads(new.department_id),
        format('ใบเบิก %s จาก %s รออนุมัติ', v_no, coalesce(v_name, 'ผู้เบิก')),
        'approvals', new.id);

    elsif new.status = 'pending_issue' then
      perform public.notify_users(
        public.notif_store_heads(),
        format('ใบเบิก %s อนุมัติแล้ว รอคลังจ่ายวัสดุ', v_no),
        'store-issue', new.id);
      perform public.notify_users(
        array[new.requester_id],
        format('ใบเบิก %s ของคุณได้รับการอนุมัติแล้ว รอคลังจ่ายวัสดุ', v_no),
        'requests', new.id);

    elsif new.status = 'rejected' then
      perform public.notify_users(
        array[new.requester_id],
        format('ใบเบิก %s ไม่ได้รับการอนุมัติ', v_no),
        'requests', new.id);

    elsif new.status = 'waiting_stock' then
      perform public.notify_users(
        array[new.requester_id],
        format('ใบเบิก %s อยู่ระหว่างรอสินค้า', v_no),
        'requests', new.id);

    elsif new.status = 'partially_issued' then
      perform public.notify_users(
        array[new.requester_id],
        format('คลังจ่ายวัสดุตามใบเบิก %s บางส่วนแล้ว', v_no),
        'requests', new.id);

    elsif new.status = 'issued' then
      perform public.notify_users(
        array[new.requester_id],
        format('คลังจ่ายวัสดุตามใบเบิก %s ครบแล้ว', v_no),
        'requests', new.id);

    elsif new.status = 'cancelled'
          and v_old in ('pending_issue', 'approved', 'reserved', 'waiting_stock', 'partially_issued') then
      perform public.notify_users(
        public.notif_store_heads(),
        format('ใบเบิก %s ถูกยกเลิก', v_no),
        'store-issue', new.id);
    end if;
  exception when others then
    raise warning 'trg_notify_stock_request failed: %', sqlerrm;
  end;

  return new;
end;
$$;


ALTER FUNCTION "public"."trg_notify_stock_request"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."trg_notify_stock_return"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_old text := case when tg_op = 'UPDATE' then old.status else null end;
  v_no text := coalesce(new.return_request_no, 'ใบคืนของ');
begin
  if new.status is not distinct from v_old then
    return new;
  end if;

  begin
    if new.status = 'pending' then
      perform public.notify_users(
        public.notif_store_heads(),
        format('%s รอคลังตรวจรับคืน', v_no),
        'store-return', new.id);

    elsif new.status = 'received' then
      perform public.notify_users(
        array[new.requester_id],
        format('คลังรับคืนวัสดุตาม %s แล้ว', v_no),
        'requests', new.request_id);

    elsif new.status = 'rejected' then
      perform public.notify_users(
        array[new.requester_id],
        format('คลังไม่รับคืนวัสดุตาม %s', v_no),
        'requests', new.request_id);
    end if;
  exception when others then
    raise warning 'trg_notify_stock_return failed: %', sqlerrm;
  end;

  return new;
end;
$$;


ALTER FUNCTION "public"."trg_notify_stock_return"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_stock_request"("p_request_id" "uuid", "p_job_name" "text", "p_job_no" "text", "p_customer_name" "text", "p_other_reason" "text", "p_items" "jsonb") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_req public.stock_requests%rowtype;
  v_item jsonb;
  v_qty numeric;
  v_keep uuid[] := '{}';
begin
  select * into v_req from public.stock_requests where id = p_request_id for update;
  if not found then raise exception 'ไม่พบใบเบิก'; end if;
  if v_req.requester_id is distinct from auth.uid() then
    raise exception 'แก้ไขได้เฉพาะใบเบิกของตัวเอง';
  end if;
  if v_req.status not in ('draft','pending_department','pending_approval') then
    raise exception 'ใบเบิกนี้ไม่สามารถแก้ไขได้แล้ว (สถานะ: %)', v_req.status;
  end if;
  if exists (select 1 from public.approval_actions where request_id = p_request_id and action = 'approved') then
    raise exception 'ใบเบิกนี้มีผู้อนุมัติแล้ว ไม่สามารถแก้ไขได้';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'ต้องมีรายการวัสดุอย่างน้อย 1 รายการ';
  end if;

  update public.stock_requests
     set job_name = p_job_name, job_no = p_job_no,
         customer_name = p_customer_name, other_reason = p_other_reason,
         updated_at = now()
   where id = p_request_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity_requested')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'จำนวนเบิกต้องมากกว่า 0'; end if;

    update public.stock_request_items
       set quantity_requested = v_qty, note = v_item->>'note'
     where id = (v_item->>'id')::uuid and request_id = p_request_id;
    if not found then raise exception 'ไม่พบรายการในใบเบิก'; end if;

    v_keep := v_keep || (v_item->>'id')::uuid;
  end loop;

  -- รายการที่ผู้ใช้ลบออก
  delete from public.stock_request_items
   where request_id = p_request_id and id <> all (v_keep);

  return p_request_id;
end $$;


ALTER FUNCTION "public"."update_stock_request"("p_request_id" "uuid", "p_job_name" "text", "p_job_no" "text", "p_customer_name" "text", "p_other_reason" "text", "p_items" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."user_can_request_department"("p_user_id" "uuid", "p_department_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.employee_department_access a
    JOIN public.departments d ON d.id = a.department_id
    WHERE a.user_id = p_user_id
      AND a.department_id = p_department_id
      AND d.is_active = true
  )
  OR EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.departments d ON d.id = p.department_id
    WHERE p.user_id = p_user_id
      AND p.department_id = p_department_id
      AND d.is_active = true
  );
$$;


ALTER FUNCTION "public"."user_can_request_department"("p_user_id" "uuid", "p_department_id" "uuid") OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."admin_watch_settings" (
    "user_id" "uuid" NOT NULL,
    "enabled" boolean DEFAULT true NOT NULL,
    "include_login" boolean DEFAULT false NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."admin_watch_settings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."approval_actions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "request_id" "uuid" NOT NULL,
    "approver_id" "uuid" NOT NULL,
    "action" "text" NOT NULL,
    "step_no" integer NOT NULL,
    "comment" "text",
    "acted_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "signature_data" "text",
    CONSTRAINT "approval_actions_action_check" CHECK (("action" = ANY (ARRAY['approved'::"text", 'rejected'::"text"]))),
    CONSTRAINT "approval_actions_step_no_check" CHECK (("step_no" > 0))
);


ALTER TABLE "public"."approval_actions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."audit_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "actor_id" "uuid",
    "action" "text" NOT NULL,
    "table_name" "text" NOT NULL,
    "record_id" "text",
    "details" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."audit_logs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_balances_20261031" (
    "id" "uuid",
    "part_id" "uuid",
    "warehouse_id" "uuid",
    "location_id" "uuid",
    "quantity_on_hand" numeric(14,2),
    "quantity_reserved" numeric(14,2),
    "updated_at" timestamp with time zone
);


ALTER TABLE "public"."backup_stock_balances_20261031" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_balances_20261107" (
    "id" "uuid",
    "part_id" "uuid",
    "warehouse_id" "uuid",
    "location_id" "uuid",
    "quantity_on_hand" numeric(14,2),
    "quantity_reserved" numeric(14,2),
    "updated_at" timestamp with time zone
);


ALTER TABLE "public"."backup_stock_balances_20261107" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_issues_20261031" (
    "id" "uuid",
    "issue_no" "text",
    "request_id" "uuid",
    "issued_by" "uuid",
    "issued_at" timestamp with time zone,
    "note" "text",
    "idempotency_key" "text",
    "signature_data" "text"
);


ALTER TABLE "public"."backup_stock_issues_20261031" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_issues_20261107" (
    "id" "uuid",
    "issue_no" "text",
    "request_id" "uuid",
    "issued_by" "uuid",
    "issued_at" timestamp with time zone,
    "note" "text",
    "idempotency_key" "text",
    "signature_data" "text"
);


ALTER TABLE "public"."backup_stock_issues_20261107" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_request_items_20261031" (
    "id" "uuid",
    "request_id" "uuid",
    "part_id" "uuid",
    "location_id" "uuid",
    "quantity_requested" numeric(14,2),
    "quantity_reserved" numeric(14,2),
    "quantity_issued" numeric(14,2),
    "note" "text",
    "created_at" timestamp with time zone,
    "description" "text"
);


ALTER TABLE "public"."backup_stock_request_items_20261031" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_request_items_20261107" (
    "id" "uuid",
    "request_id" "uuid",
    "part_id" "uuid",
    "location_id" "uuid",
    "quantity_requested" numeric(14,2),
    "quantity_reserved" numeric(14,2),
    "quantity_issued" numeric(14,2),
    "note" "text",
    "created_at" timestamp with time zone,
    "description" "text"
);


ALTER TABLE "public"."backup_stock_request_items_20261107" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_requests_20261031" (
    "id" "uuid",
    "request_no" "text",
    "requester_id" "uuid",
    "department_id" "uuid",
    "warehouse_id" "uuid",
    "purpose" "text",
    "status" "text",
    "submitted_at" timestamp with time zone,
    "approved_at" timestamp with time zone,
    "completed_at" timestamp with time zone,
    "created_at" timestamp with time zone,
    "updated_at" timestamp with time zone,
    "job_name" "text",
    "job_no" "text",
    "customer_name" "text",
    "other_reason" "text",
    "requester_signature_data" "text"
);


ALTER TABLE "public"."backup_stock_requests_20261031" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_requests_20261107" (
    "id" "uuid",
    "request_no" "text",
    "requester_id" "uuid",
    "department_id" "uuid",
    "warehouse_id" "uuid",
    "purpose" "text",
    "status" "text",
    "submitted_at" timestamp with time zone,
    "approved_at" timestamp with time zone,
    "completed_at" timestamp with time zone,
    "created_at" timestamp with time zone,
    "updated_at" timestamp with time zone,
    "job_name" "text",
    "job_no" "text",
    "customer_name" "text",
    "other_reason" "text",
    "requester_signature_data" "text"
);


ALTER TABLE "public"."backup_stock_requests_20261107" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_return_items_20261031" (
    "id" "uuid",
    "return_id" "uuid",
    "request_item_id" "uuid",
    "part_id" "uuid",
    "quantity_returned" numeric,
    "note" "text",
    "created_at" timestamp with time zone
);


ALTER TABLE "public"."backup_stock_return_items_20261031" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_return_items_20261107" (
    "id" "uuid",
    "return_id" "uuid",
    "request_item_id" "uuid",
    "part_id" "uuid",
    "quantity_returned" numeric,
    "note" "text",
    "created_at" timestamp with time zone
);


ALTER TABLE "public"."backup_stock_return_items_20261107" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_return_request_items_20261031" (
    "id" "uuid",
    "return_request_id" "uuid",
    "request_item_id" "uuid",
    "quantity" numeric
);


ALTER TABLE "public"."backup_stock_return_request_items_20261031" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_return_request_items_20261107" (
    "id" "uuid",
    "return_request_id" "uuid",
    "request_item_id" "uuid",
    "quantity" numeric
);


ALTER TABLE "public"."backup_stock_return_request_items_20261107" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_return_requests_20261031" (
    "id" "uuid",
    "return_request_no" "text",
    "request_id" "uuid",
    "requester_id" "uuid",
    "reason" "text",
    "status" "text",
    "response_note" "text",
    "responded_at" timestamp with time zone,
    "created_at" timestamp with time zone
);


ALTER TABLE "public"."backup_stock_return_requests_20261031" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_return_requests_20261107" (
    "id" "uuid",
    "return_request_no" "text",
    "request_id" "uuid",
    "requester_id" "uuid",
    "reason" "text",
    "status" "text",
    "response_note" "text",
    "responded_at" timestamp with time zone,
    "created_at" timestamp with time zone
);


ALTER TABLE "public"."backup_stock_return_requests_20261107" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_returns_20261031" (
    "id" "uuid",
    "return_no" "text",
    "request_id" "uuid",
    "received_by" "uuid",
    "received_at" timestamp with time zone,
    "reason" "text",
    "idempotency_key" "text",
    "created_at" timestamp with time zone
);


ALTER TABLE "public"."backup_stock_returns_20261031" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_returns_20261107" (
    "id" "uuid",
    "return_no" "text",
    "request_id" "uuid",
    "received_by" "uuid",
    "received_at" timestamp with time zone,
    "reason" "text",
    "idempotency_key" "text",
    "created_at" timestamp with time zone
);


ALTER TABLE "public"."backup_stock_returns_20261107" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_transactions_20261031" (
    "id" "uuid",
    "part_id" "uuid",
    "warehouse_id" "uuid",
    "location_id" "uuid",
    "request_item_id" "uuid",
    "issue_id" "uuid",
    "transaction_type" "text",
    "quantity_delta" numeric(14,2),
    "reference_no" "text",
    "performed_by" "uuid",
    "note" "text",
    "idempotency_key" "text",
    "created_at" timestamp with time zone
);


ALTER TABLE "public"."backup_stock_transactions_20261031" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backup_stock_transactions_20261107" (
    "id" "uuid",
    "part_id" "uuid",
    "warehouse_id" "uuid",
    "location_id" "uuid",
    "request_item_id" "uuid",
    "issue_id" "uuid",
    "transaction_type" "text",
    "quantity_delta" numeric(14,2),
    "reference_no" "text",
    "performed_by" "uuid",
    "note" "text",
    "idempotency_key" "text",
    "created_at" timestamp with time zone
);


ALTER TABLE "public"."backup_stock_transactions_20261107" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."department_request_codes" (
    "department_id" "uuid" NOT NULL,
    "department_code" "text" NOT NULL,
    "department_name" "text" NOT NULL,
    CONSTRAINT "department_request_codes_format" CHECK (("department_code" ~ '^[0-9A-Z]{2}$'::"text"))
);


ALTER TABLE "public"."department_request_codes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."department_request_counters" (
    "department_id" "uuid" NOT NULL,
    "department_code" "text" NOT NULL,
    "last_number" bigint DEFAULT 0 NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "department_request_counters_last_number_check" CHECK (("last_number" >= 0))
);


ALTER TABLE "public"."department_request_counters" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."departments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."departments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."employee_department_access" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "department_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."employee_department_access" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."employee_directory" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_code" "text",
    "first_name" "text" NOT NULL,
    "last_name" "text",
    "full_name" "text" NOT NULL,
    "email" "text",
    "department_id" "uuid",
    "position" "text",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "role" "text" DEFAULT 'requester'::"text" NOT NULL,
    "username" "text"
);


ALTER TABLE "public"."employee_directory" OWNER TO "postgres";


COMMENT ON TABLE "public"."employee_directory" IS 'ทะเบียนพนักงาน ไม่ผูกกับ auth.users; email, last_name, position และ department_id เป็น optional';



CREATE TABLE IF NOT EXISTS "public"."employee_directory_department_access" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "directory_id" "uuid" NOT NULL,
    "department_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."employee_directory_department_access" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."employee_directory_signatures" (
    "employee_directory_id" "uuid" NOT NULL,
    "signature_data" "text" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "employee_directory_signatures_data_length" CHECK (("length"("signature_data") <= 300000))
);


ALTER TABLE "public"."employee_directory_signatures" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."line_link_codes" (
    "code" "text" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "expires_at" timestamp with time zone NOT NULL
);


ALTER TABLE "public"."line_link_codes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."line_links" (
    "user_id" "uuid" NOT NULL,
    "line_user_id" "text" NOT NULL,
    "display_name" "text",
    "enabled" boolean DEFAULT true NOT NULL,
    "linked_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."line_links" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."line_pending_decision" (
    "user_id" "uuid" NOT NULL,
    "request_id" "uuid" NOT NULL,
    "expires_at" timestamp with time zone DEFAULT ("now"() + '00:10:00'::interval) NOT NULL
);


ALTER TABLE "public"."line_pending_decision" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."line_push_usage" (
    "month" "text" NOT NULL,
    "pushes" integer DEFAULT 0 NOT NULL
);


ALTER TABLE "public"."line_push_usage" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."locations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "warehouse_id" "uuid" NOT NULL,
    "code" "text" NOT NULL,
    "name" "text" NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."locations" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."part_categories" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "category_code" "text" NOT NULL,
    "category_name" "text",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."part_categories" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."part_category_import" (
    "part_code" "text" NOT NULL,
    "category_code" "text" NOT NULL
);


ALTER TABLE "public"."part_category_import" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."parts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "part_code" "text" NOT NULL,
    "part_name" "text" NOT NULL,
    "description" "text",
    "unit" "text" DEFAULT 'ชิ้น'::"text" NOT NULL,
    "min_stock" numeric NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "ประเภทหลัก" "text",
    "max_stock" numeric,
    CONSTRAINT "parts_max_stock_check" CHECK ((("max_stock" IS NULL) OR ("max_stock" >= (0)::numeric))),
    CONSTRAINT "parts_min_stock_check" CHECK (("min_stock" >= (0)::numeric))
);


ALTER TABLE "public"."parts" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."profiles" (
    "user_id" "uuid" NOT NULL,
    "employee_code" "text",
    "full_name" "text" NOT NULL,
    "department_id" "uuid",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "position" "text",
    "email" "text",
    "username" "text",
    "must_change_password" boolean DEFAULT false NOT NULL
);


ALTER TABLE "public"."profiles" OWNER TO "postgres";


COMMENT ON COLUMN "public"."profiles"."position" IS 'ตำแหน่งงานของพนักงาน';



CREATE TABLE IF NOT EXISTS "public"."purchase_request_items" (
    "id" bigint NOT NULL,
    "purchase_request_id" "uuid" NOT NULL,
    "part_id" "uuid" NOT NULL,
    "quantity" numeric NOT NULL,
    "note" "text",
    CONSTRAINT "purchase_request_items_quantity_check" CHECK (("quantity" > (0)::numeric))
);


ALTER TABLE "public"."purchase_request_items" OWNER TO "postgres";


ALTER TABLE "public"."purchase_request_items" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."purchase_request_items_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE SEQUENCE IF NOT EXISTS "public"."purchase_request_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."purchase_request_seq" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."purchase_requests" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "pr_no" "text" NOT NULL,
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "note" "text",
    "created_by" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "purchase_requests_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'submitted'::"text", 'ordered'::"text", 'received'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."purchase_requests" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."push_subscriptions" (
    "id" bigint NOT NULL,
    "user_id" "uuid" NOT NULL,
    "endpoint" "text" NOT NULL,
    "p256dh" "text" NOT NULL,
    "auth" "text" NOT NULL,
    "user_agent" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."push_subscriptions" OWNER TO "postgres";


ALTER TABLE "public"."push_subscriptions" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."push_subscriptions_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."request_photos" (
    "id" bigint NOT NULL,
    "ref_type" "text" NOT NULL,
    "ref_id" "uuid" NOT NULL,
    "storage_path" "text" NOT NULL,
    "uploaded_by" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "request_photos_ref_type_check" CHECK (("ref_type" = ANY (ARRAY['stock_request'::"text", 'return_request'::"text"])))
);


ALTER TABLE "public"."request_photos" OWNER TO "postgres";


ALTER TABLE "public"."request_photos" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."request_photos_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."stock_balances" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "part_id" "uuid" NOT NULL,
    "warehouse_id" "uuid" NOT NULL,
    "location_id" "uuid",
    "quantity_on_hand" numeric(14,2) DEFAULT 0 NOT NULL,
    "quantity_reserved" numeric(14,2) DEFAULT 0 NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "stock_balances_check" CHECK ((("quantity_reserved" >= (0)::numeric) AND ("quantity_reserved" <= "quantity_on_hand"))),
    CONSTRAINT "stock_balances_quantity_on_hand_check" CHECK (("quantity_on_hand" >= (0)::numeric))
);


ALTER TABLE "public"."stock_balances" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."stock_issues" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "issue_no" "text" NOT NULL,
    "request_id" "uuid" NOT NULL,
    "issued_by" "uuid" NOT NULL,
    "issued_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "note" "text",
    "idempotency_key" "text",
    "signature_data" "text"
);


ALTER TABLE "public"."stock_issues" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."stock_request_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "request_id" "uuid" NOT NULL,
    "part_id" "uuid" NOT NULL,
    "location_id" "uuid",
    "quantity_requested" numeric(14,2) NOT NULL,
    "quantity_reserved" numeric(14,2) DEFAULT 0 NOT NULL,
    "quantity_issued" numeric(14,2) DEFAULT 0 NOT NULL,
    "note" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "description" "text",
    CONSTRAINT "stock_request_items_check" CHECK ((("quantity_reserved" >= (0)::numeric) AND ("quantity_reserved" <= "quantity_requested"))),
    CONSTRAINT "stock_request_items_check1" CHECK ((("quantity_issued" >= (0)::numeric) AND ("quantity_issued" <= "quantity_requested"))),
    CONSTRAINT "stock_request_items_quantity_requested_check" CHECK (("quantity_requested" > (0)::numeric))
);


ALTER TABLE "public"."stock_request_items" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."stock_request_no_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."stock_request_no_seq" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."stock_requests" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "request_no" "text" NOT NULL,
    "requester_id" "uuid" NOT NULL,
    "department_id" "uuid",
    "warehouse_id" "uuid" NOT NULL,
    "purpose" "text",
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "submitted_at" timestamp with time zone,
    "approved_at" timestamp with time zone,
    "completed_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "job_name" "text",
    "job_no" "text",
    "customer_name" "text",
    "other_reason" "text",
    "requester_signature_data" "text",
    CONSTRAINT "stock_requests_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'pending_department'::"text", 'pending_final'::"text", 'pending_approval'::"text", 'approved'::"text", 'pending_issue'::"text", 'waiting_stock'::"text", 'reserved'::"text", 'partially_issued'::"text", 'issued'::"text", 'partially_returned'::"text", 'returned'::"text", 'rejected'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."stock_requests" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."stock_return_draft_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "draft_id" "uuid" NOT NULL,
    "request_item_id" "uuid" NOT NULL,
    "quantity" numeric NOT NULL,
    CONSTRAINT "stock_return_draft_items_quantity_check" CHECK (("quantity" > (0)::numeric))
);


ALTER TABLE "public"."stock_return_draft_items" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."stock_return_drafts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "draft_no" "text" NOT NULL,
    "request_id" "uuid" NOT NULL,
    "requester_id" "uuid" NOT NULL,
    "reason" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."stock_return_drafts" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."stock_return_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "return_id" "uuid" NOT NULL,
    "request_item_id" "uuid" NOT NULL,
    "part_id" "uuid" NOT NULL,
    "quantity_returned" numeric NOT NULL,
    "note" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "stock_return_items_quantity_returned_check" CHECK (("quantity_returned" > (0)::numeric))
);


ALTER TABLE "public"."stock_return_items" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."stock_return_request_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "return_request_id" "uuid" NOT NULL,
    "request_item_id" "uuid" NOT NULL,
    "quantity" numeric NOT NULL,
    CONSTRAINT "stock_return_request_items_quantity_check" CHECK (("quantity" > (0)::numeric))
);


ALTER TABLE "public"."stock_return_request_items" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."stock_return_request_no_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."stock_return_request_no_seq" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."stock_return_requests" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "return_request_no" "text",
    "request_id" "uuid" NOT NULL,
    "requester_id" "uuid" NOT NULL,
    "reason" "text" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "response_note" "text",
    "responded_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "approval_by" "uuid",
    "approval_at" timestamp with time zone,
    "approval_note" "text",
    CONSTRAINT "stock_return_requests_status_check" CHECK (("status" = ANY (ARRAY['pending_approval'::"text", 'pending'::"text", 'received'::"text", 'rejected'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."stock_return_requests" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."stock_returns" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "return_no" "text" NOT NULL,
    "request_id" "uuid" NOT NULL,
    "received_by" "uuid" NOT NULL,
    "received_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "reason" "text" NOT NULL,
    "idempotency_key" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "stock_returns_reason_nonempty" CHECK (("length"("btrim"("reason")) > 0))
);


ALTER TABLE "public"."stock_returns" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."stock_transactions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "part_id" "uuid" NOT NULL,
    "warehouse_id" "uuid" NOT NULL,
    "location_id" "uuid",
    "request_item_id" "uuid",
    "issue_id" "uuid",
    "transaction_type" "text" NOT NULL,
    "quantity_delta" numeric(14,2) NOT NULL,
    "reference_no" "text",
    "performed_by" "uuid",
    "note" "text",
    "idempotency_key" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "po_no" "text",
    "delivery_note_no" "text",
    "vendor_name" "text",
    CONSTRAINT "stock_transactions_quantity_delta_check" CHECK (("quantity_delta" <> (0)::numeric)),
    CONSTRAINT "stock_transactions_transaction_type_check" CHECK (("transaction_type" = ANY (ARRAY['opening_balance'::"text", 'receipt'::"text", 'issue'::"text", 'reservation'::"text", 'reservation_release'::"text", 'adjustment_in'::"text", 'adjustment_out'::"text", 'return'::"text"])))
);


ALTER TABLE "public"."stock_transactions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."theph_pending" (
    "user_id" "uuid" NOT NULL,
    "payload" "jsonb" NOT NULL,
    "expires_at" timestamp with time zone DEFAULT ("now"() + '00:10:00'::interval) NOT NULL
);


ALTER TABLE "public"."theph_pending" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."theph_usage" (
    "user_id" "uuid" NOT NULL,
    "day" "date" DEFAULT (("now"() AT TIME ZONE 'Asia/Bangkok'::"text"))::"date" NOT NULL,
    "calls" integer DEFAULT 0 NOT NULL
);


ALTER TABLE "public"."theph_usage" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."user_notifications" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "message" "text" NOT NULL,
    "category" "text" DEFAULT 'info'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "read_at" timestamp with time zone,
    "is_read" boolean DEFAULT false NOT NULL,
    "target_page" "text",
    "ref_id" "uuid"
);


ALTER TABLE "public"."user_notifications" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."user_roles" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "role" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "user_roles_role_check" CHECK (("role" = ANY (ARRAY['admin'::"text", 'requester'::"text", 'approver'::"text", 'department_approver'::"text", 'final_approver'::"text", 'storekeeper'::"text", 'store_head'::"text", 'viewer'::"text"])))
);


ALTER TABLE "public"."user_roles" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."user_signatures" (
    "user_id" "uuid" NOT NULL,
    "signature_data" "text" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "user_signatures_signature_data_check" CHECK ((("signature_data" ~~ 'data:image/png;base64,%'::"text") AND ("length"("signature_data") <= 300000)))
);


ALTER TABLE "public"."user_signatures" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."warehouses" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "code" "text" NOT NULL,
    "name" "text" NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."warehouses" OWNER TO "postgres";


ALTER TABLE ONLY "public"."admin_watch_settings"
    ADD CONSTRAINT "admin_watch_settings_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "public"."approval_actions"
    ADD CONSTRAINT "approval_actions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."approval_actions"
    ADD CONSTRAINT "approval_actions_request_id_step_no_key" UNIQUE ("request_id", "step_no");



ALTER TABLE ONLY "public"."audit_logs"
    ADD CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."department_request_codes"
    ADD CONSTRAINT "department_request_codes_department_code_key" UNIQUE ("department_code");



ALTER TABLE ONLY "public"."department_request_codes"
    ADD CONSTRAINT "department_request_codes_pkey" PRIMARY KEY ("department_id");



ALTER TABLE ONLY "public"."department_request_counters"
    ADD CONSTRAINT "department_request_counters_department_code_key" UNIQUE ("department_code");



ALTER TABLE ONLY "public"."department_request_counters"
    ADD CONSTRAINT "department_request_counters_pkey" PRIMARY KEY ("department_id");



ALTER TABLE ONLY "public"."departments"
    ADD CONSTRAINT "departments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."employee_department_access"
    ADD CONSTRAINT "employee_department_access_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."employee_department_access"
    ADD CONSTRAINT "employee_department_access_user_department_key" UNIQUE ("user_id", "department_id");



ALTER TABLE ONLY "public"."employee_directory_department_access"
    ADD CONSTRAINT "employee_directory_department_access_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."employee_directory_department_access"
    ADD CONSTRAINT "employee_directory_department_access_unique" UNIQUE ("directory_id", "department_id");



ALTER TABLE ONLY "public"."employee_directory"
    ADD CONSTRAINT "employee_directory_employee_code_key" UNIQUE ("employee_code");



ALTER TABLE ONLY "public"."employee_directory"
    ADD CONSTRAINT "employee_directory_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."employee_directory_signatures"
    ADD CONSTRAINT "employee_directory_signatures_pkey" PRIMARY KEY ("employee_directory_id");



ALTER TABLE ONLY "public"."line_link_codes"
    ADD CONSTRAINT "line_link_codes_pkey" PRIMARY KEY ("code");



ALTER TABLE ONLY "public"."line_links"
    ADD CONSTRAINT "line_links_line_user_id_key" UNIQUE ("line_user_id");



ALTER TABLE ONLY "public"."line_links"
    ADD CONSTRAINT "line_links_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "public"."line_pending_decision"
    ADD CONSTRAINT "line_pending_decision_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "public"."line_push_usage"
    ADD CONSTRAINT "line_push_usage_pkey" PRIMARY KEY ("month");



ALTER TABLE ONLY "public"."locations"
    ADD CONSTRAINT "locations_id_warehouse_id_key" UNIQUE ("id", "warehouse_id");



ALTER TABLE ONLY "public"."locations"
    ADD CONSTRAINT "locations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."locations"
    ADD CONSTRAINT "locations_warehouse_id_code_key" UNIQUE ("warehouse_id", "code");



ALTER TABLE ONLY "public"."part_categories"
    ADD CONSTRAINT "part_categories_category_code_key" UNIQUE ("category_code");



ALTER TABLE ONLY "public"."part_categories"
    ADD CONSTRAINT "part_categories_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."part_category_import"
    ADD CONSTRAINT "part_category_import_pkey" PRIMARY KEY ("part_code");



ALTER TABLE ONLY "public"."parts"
    ADD CONSTRAINT "parts_part_code_key" UNIQUE ("part_code");



ALTER TABLE ONLY "public"."parts"
    ADD CONSTRAINT "parts_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_employee_code_key" UNIQUE ("employee_code");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "public"."purchase_request_items"
    ADD CONSTRAINT "purchase_request_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."purchase_requests"
    ADD CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."purchase_requests"
    ADD CONSTRAINT "purchase_requests_pr_no_key" UNIQUE ("pr_no");



ALTER TABLE ONLY "public"."push_subscriptions"
    ADD CONSTRAINT "push_subscriptions_endpoint_key" UNIQUE ("endpoint");



ALTER TABLE ONLY "public"."push_subscriptions"
    ADD CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."request_photos"
    ADD CONSTRAINT "request_photos_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."stock_balances"
    ADD CONSTRAINT "stock_balances_part_id_warehouse_id_location_id_key" UNIQUE ("part_id", "warehouse_id", "location_id");



ALTER TABLE ONLY "public"."stock_balances"
    ADD CONSTRAINT "stock_balances_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."stock_issues"
    ADD CONSTRAINT "stock_issues_idempotency_key_key" UNIQUE ("idempotency_key");



ALTER TABLE ONLY "public"."stock_issues"
    ADD CONSTRAINT "stock_issues_issue_no_key" UNIQUE ("issue_no");



ALTER TABLE ONLY "public"."stock_issues"
    ADD CONSTRAINT "stock_issues_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."stock_request_items"
    ADD CONSTRAINT "stock_request_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."stock_request_items"
    ADD CONSTRAINT "stock_request_items_request_id_part_id_key" UNIQUE ("request_id", "part_id");



ALTER TABLE ONLY "public"."stock_requests"
    ADD CONSTRAINT "stock_requests_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."stock_requests"
    ADD CONSTRAINT "stock_requests_request_no_key" UNIQUE ("request_no");



ALTER TABLE ONLY "public"."stock_return_draft_items"
    ADD CONSTRAINT "stock_return_draft_items_draft_id_request_item_id_key" UNIQUE ("draft_id", "request_item_id");



ALTER TABLE ONLY "public"."stock_return_draft_items"
    ADD CONSTRAINT "stock_return_draft_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."stock_return_drafts"
    ADD CONSTRAINT "stock_return_drafts_draft_no_key" UNIQUE ("draft_no");



ALTER TABLE ONLY "public"."stock_return_drafts"
    ADD CONSTRAINT "stock_return_drafts_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."stock_return_items"
    ADD CONSTRAINT "stock_return_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."stock_return_items"
    ADD CONSTRAINT "stock_return_items_return_item_unique" UNIQUE ("return_id", "request_item_id");



ALTER TABLE ONLY "public"."stock_return_request_items"
    ADD CONSTRAINT "stock_return_request_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."stock_return_requests"
    ADD CONSTRAINT "stock_return_requests_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."stock_return_requests"
    ADD CONSTRAINT "stock_return_requests_return_request_no_key" UNIQUE ("return_request_no");



ALTER TABLE ONLY "public"."stock_returns"
    ADD CONSTRAINT "stock_returns_idempotency_key_key" UNIQUE ("idempotency_key");



ALTER TABLE ONLY "public"."stock_returns"
    ADD CONSTRAINT "stock_returns_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."stock_returns"
    ADD CONSTRAINT "stock_returns_return_no_key" UNIQUE ("return_no");



ALTER TABLE ONLY "public"."stock_transactions"
    ADD CONSTRAINT "stock_transactions_idempotency_key_key" UNIQUE ("idempotency_key");



ALTER TABLE ONLY "public"."stock_transactions"
    ADD CONSTRAINT "stock_transactions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."theph_pending"
    ADD CONSTRAINT "theph_pending_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "public"."theph_usage"
    ADD CONSTRAINT "theph_usage_pkey" PRIMARY KEY ("user_id", "day");



ALTER TABLE ONLY "public"."user_notifications"
    ADD CONSTRAINT "user_notifications_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."user_roles"
    ADD CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."user_roles"
    ADD CONSTRAINT "user_roles_user_id_role_key" UNIQUE ("user_id", "role");



ALTER TABLE ONLY "public"."user_signatures"
    ADD CONSTRAINT "user_signatures_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "public"."warehouses"
    ADD CONSTRAINT "warehouses_code_key" UNIQUE ("code");



ALTER TABLE ONLY "public"."warehouses"
    ADD CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id");



CREATE INDEX "employee_department_access_department_idx" ON "public"."employee_department_access" USING "btree" ("department_id");



CREATE INDEX "employee_department_access_user_idx" ON "public"."employee_department_access" USING "btree" ("user_id");



CREATE INDEX "employee_directory_active_idx" ON "public"."employee_directory" USING "btree" ("is_active");



CREATE INDEX "employee_directory_department_access_department_idx" ON "public"."employee_directory_department_access" USING "btree" ("department_id");



CREATE INDEX "employee_directory_department_access_directory_idx" ON "public"."employee_directory_department_access" USING "btree" ("directory_id");



CREATE INDEX "employee_directory_department_idx" ON "public"."employee_directory" USING "btree" ("department_id");



CREATE INDEX "employee_directory_full_name_idx" ON "public"."employee_directory" USING "btree" ("full_name");



CREATE UNIQUE INDEX "employee_directory_username_unique_idx" ON "public"."employee_directory" USING "btree" ("lower"("username")) WHERE (("username" IS NOT NULL) AND (TRIM(BOTH FROM "username") <> ''::"text"));



CREATE INDEX "idx_approval_actions_request" ON "public"."approval_actions" USING "btree" ("request_id");



CREATE INDEX "idx_audit_logs_date" ON "public"."audit_logs" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_parts_name" ON "public"."parts" USING "btree" ("part_name");



CREATE INDEX "idx_profiles_department" ON "public"."profiles" USING "btree" ("department_id");



CREATE INDEX "idx_request_items_request" ON "public"."stock_request_items" USING "btree" ("request_id");



CREATE INDEX "idx_srr_request" ON "public"."stock_return_requests" USING "btree" ("request_id");



CREATE INDEX "idx_srri_parent" ON "public"."stock_return_request_items" USING "btree" ("return_request_id");



CREATE INDEX "idx_stock_balances_part" ON "public"."stock_balances" USING "btree" ("part_id");



CREATE INDEX "idx_stock_requests_requester" ON "public"."stock_requests" USING "btree" ("requester_id");



CREATE INDEX "idx_stock_requests_status" ON "public"."stock_requests" USING "btree" ("status");



CREATE INDEX "idx_transactions_part_date" ON "public"."stock_transactions" USING "btree" ("part_id", "created_at" DESC);



CREATE UNIQUE INDEX "profiles_username_unique_idx" ON "public"."profiles" USING "btree" ("lower"("username")) WHERE (("username" IS NOT NULL) AND (TRIM(BOTH FROM "username") <> ''::"text"));



CREATE INDEX "request_photos_ref_idx" ON "public"."request_photos" USING "btree" ("ref_type", "ref_id");



CREATE UNIQUE INDEX "stock_balances_part_warehouse_no_location_uidx" ON "public"."stock_balances" USING "btree" ("part_id", "warehouse_id") WHERE ("location_id" IS NULL);



CREATE INDEX "stock_return_drafts_request_idx" ON "public"."stock_return_drafts" USING "btree" ("request_id");



CREATE INDEX "stock_return_items_request_item_id_idx" ON "public"."stock_return_items" USING "btree" ("request_item_id");



CREATE INDEX "stock_returns_request_id_received_at_idx" ON "public"."stock_returns" USING "btree" ("request_id", "received_at" DESC);



CREATE INDEX "user_notifications_user_created_idx" ON "public"."user_notifications" USING "btree" ("user_id", "created_at" DESC);



CREATE INDEX "user_notifications_user_unread_idx" ON "public"."user_notifications" USING "btree" ("user_id") WHERE ("is_read" = false);



CREATE OR REPLACE TRIGGER "notify_stock_request" AFTER INSERT OR UPDATE OF "status" ON "public"."stock_requests" FOR EACH ROW EXECUTE FUNCTION "public"."trg_notify_stock_request"();



CREATE OR REPLACE TRIGGER "notify_stock_return" AFTER INSERT OR UPDATE OF "status" ON "public"."stock_return_requests" FOR EACH ROW EXECUTE FUNCTION "public"."trg_notify_stock_return"();



CREATE OR REPLACE TRIGGER "on_profile_insert_fill_email" BEFORE INSERT ON "public"."profiles" FOR EACH ROW EXECUTE FUNCTION "public"."fill_profile_email_on_insert"();



CREATE OR REPLACE TRIGGER "profiles_sync_directory_username" BEFORE INSERT ON "public"."profiles" FOR EACH ROW EXECUTE FUNCTION "public"."sync_directory_username_to_profile"();



CREATE OR REPLACE TRIGGER "trg_assign_department_request_no" BEFORE INSERT ON "public"."stock_requests" FOR EACH ROW EXECUTE FUNCTION "public"."assign_department_request_no"();



CREATE OR REPLACE TRIGGER "trg_assign_department_return_no" BEFORE INSERT ON "public"."stock_return_requests" FOR EACH ROW EXECUTE FUNCTION "public"."assign_department_return_no"();



CREATE OR REPLACE TRIGGER "trg_fanout_admin_watch" AFTER INSERT ON "public"."user_notifications" FOR EACH ROW WHEN (("new"."category" IS DISTINCT FROM 'admin_watch'::"text")) EXECUTE FUNCTION "public"."fanout_admin_watch"();



CREATE OR REPLACE TRIGGER "trg_line_push" AFTER INSERT ON "public"."user_notifications" FOR EACH ROW WHEN (("new"."target_page" IS NOT NULL)) EXECUTE FUNCTION "public"."notify_line_push"();



CREATE OR REPLACE TRIGGER "trg_snapshot_approval_signature" BEFORE INSERT ON "public"."approval_actions" FOR EACH ROW EXECUTE FUNCTION "public"."snapshot_approval_signature"();



CREATE OR REPLACE TRIGGER "trg_snapshot_issue_signature" BEFORE INSERT ON "public"."stock_issues" FOR EACH ROW EXECUTE FUNCTION "public"."snapshot_issue_signature"();



CREATE OR REPLACE TRIGGER "trg_snapshot_requester_signature" BEFORE INSERT ON "public"."stock_requests" FOR EACH ROW EXECUTE FUNCTION "public"."snapshot_requester_signature"();



ALTER TABLE ONLY "public"."admin_watch_settings"
    ADD CONSTRAINT "admin_watch_settings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."approval_actions"
    ADD CONSTRAINT "approval_actions_approver_id_fkey" FOREIGN KEY ("approver_id") REFERENCES "public"."profiles"("user_id");



ALTER TABLE ONLY "public"."approval_actions"
    ADD CONSTRAINT "approval_actions_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "public"."stock_requests"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."audit_logs"
    ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "public"."profiles"("user_id");



ALTER TABLE ONLY "public"."department_request_codes"
    ADD CONSTRAINT "department_request_codes_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."department_request_counters"
    ADD CONSTRAINT "department_request_counters_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."employee_department_access"
    ADD CONSTRAINT "employee_department_access_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employee_department_access"
    ADD CONSTRAINT "employee_department_access_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("user_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."employee_directory_department_access"
    ADD CONSTRAINT "employee_directory_department_access_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employee_directory_department_access"
    ADD CONSTRAINT "employee_directory_department_access_directory_id_fkey" FOREIGN KEY ("directory_id") REFERENCES "public"."employee_directory"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."employee_directory"
    ADD CONSTRAINT "employee_directory_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."employee_directory_signatures"
    ADD CONSTRAINT "employee_directory_signatures_employee_directory_id_fkey" FOREIGN KEY ("employee_directory_id") REFERENCES "public"."employee_directory"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."line_link_codes"
    ADD CONSTRAINT "line_link_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."line_links"
    ADD CONSTRAINT "line_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."line_pending_decision"
    ADD CONSTRAINT "line_pending_decision_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."locations"
    ADD CONSTRAINT "locations_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."purchase_request_items"
    ADD CONSTRAINT "purchase_request_items_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id");



ALTER TABLE ONLY "public"."purchase_request_items"
    ADD CONSTRAINT "purchase_request_items_purchase_request_id_fkey" FOREIGN KEY ("purchase_request_id") REFERENCES "public"."purchase_requests"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."purchase_requests"
    ADD CONSTRAINT "purchase_requests_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."push_subscriptions"
    ADD CONSTRAINT "push_subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."request_photos"
    ADD CONSTRAINT "request_photos_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."stock_balances"
    ADD CONSTRAINT "stock_balances_location_id_warehouse_id_fkey" FOREIGN KEY ("location_id", "warehouse_id") REFERENCES "public"."locations"("id", "warehouse_id");



ALTER TABLE ONLY "public"."stock_balances"
    ADD CONSTRAINT "stock_balances_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id");



ALTER TABLE ONLY "public"."stock_balances"
    ADD CONSTRAINT "stock_balances_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id");



ALTER TABLE ONLY "public"."stock_issues"
    ADD CONSTRAINT "stock_issues_issued_by_fkey" FOREIGN KEY ("issued_by") REFERENCES "public"."profiles"("user_id");



ALTER TABLE ONLY "public"."stock_issues"
    ADD CONSTRAINT "stock_issues_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "public"."stock_requests"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."stock_request_items"
    ADD CONSTRAINT "stock_request_items_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id");



ALTER TABLE ONLY "public"."stock_request_items"
    ADD CONSTRAINT "stock_request_items_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id");



ALTER TABLE ONLY "public"."stock_request_items"
    ADD CONSTRAINT "stock_request_items_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "public"."stock_requests"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."stock_requests"
    ADD CONSTRAINT "stock_requests_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id");



ALTER TABLE ONLY "public"."stock_requests"
    ADD CONSTRAINT "stock_requests_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "public"."profiles"("user_id");



ALTER TABLE ONLY "public"."stock_requests"
    ADD CONSTRAINT "stock_requests_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id");



ALTER TABLE ONLY "public"."stock_return_draft_items"
    ADD CONSTRAINT "stock_return_draft_items_draft_id_fkey" FOREIGN KEY ("draft_id") REFERENCES "public"."stock_return_drafts"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."stock_return_draft_items"
    ADD CONSTRAINT "stock_return_draft_items_request_item_id_fkey" FOREIGN KEY ("request_item_id") REFERENCES "public"."stock_request_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."stock_return_drafts"
    ADD CONSTRAINT "stock_return_drafts_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "public"."stock_requests"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."stock_return_drafts"
    ADD CONSTRAINT "stock_return_drafts_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."stock_return_items"
    ADD CONSTRAINT "stock_return_items_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."stock_return_items"
    ADD CONSTRAINT "stock_return_items_request_item_id_fkey" FOREIGN KEY ("request_item_id") REFERENCES "public"."stock_request_items"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."stock_return_items"
    ADD CONSTRAINT "stock_return_items_return_id_fkey" FOREIGN KEY ("return_id") REFERENCES "public"."stock_returns"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."stock_return_request_items"
    ADD CONSTRAINT "stock_return_request_items_request_item_id_fkey" FOREIGN KEY ("request_item_id") REFERENCES "public"."stock_request_items"("id");



ALTER TABLE ONLY "public"."stock_return_request_items"
    ADD CONSTRAINT "stock_return_request_items_return_request_id_fkey" FOREIGN KEY ("return_request_id") REFERENCES "public"."stock_return_requests"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."stock_return_requests"
    ADD CONSTRAINT "stock_return_requests_approval_by_fkey" FOREIGN KEY ("approval_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."stock_return_requests"
    ADD CONSTRAINT "stock_return_requests_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "public"."stock_requests"("id");



ALTER TABLE ONLY "public"."stock_return_requests"
    ADD CONSTRAINT "stock_return_requests_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."stock_returns"
    ADD CONSTRAINT "stock_returns_received_by_fkey" FOREIGN KEY ("received_by") REFERENCES "public"."profiles"("user_id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."stock_returns"
    ADD CONSTRAINT "stock_returns_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "public"."stock_requests"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."stock_transactions"
    ADD CONSTRAINT "stock_transactions_issue_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "public"."stock_issues"("id");



ALTER TABLE ONLY "public"."stock_transactions"
    ADD CONSTRAINT "stock_transactions_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id");



ALTER TABLE ONLY "public"."stock_transactions"
    ADD CONSTRAINT "stock_transactions_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id");



ALTER TABLE ONLY "public"."stock_transactions"
    ADD CONSTRAINT "stock_transactions_performed_by_fkey" FOREIGN KEY ("performed_by") REFERENCES "public"."profiles"("user_id");



ALTER TABLE ONLY "public"."stock_transactions"
    ADD CONSTRAINT "stock_transactions_request_item_id_fkey" FOREIGN KEY ("request_item_id") REFERENCES "public"."stock_request_items"("id");



ALTER TABLE ONLY "public"."stock_transactions"
    ADD CONSTRAINT "stock_transactions_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id");



ALTER TABLE ONLY "public"."theph_pending"
    ADD CONSTRAINT "theph_pending_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."theph_usage"
    ADD CONSTRAINT "theph_usage_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_notifications"
    ADD CONSTRAINT "user_notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_roles"
    ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("user_id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."user_signatures"
    ADD CONSTRAINT "user_signatures_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



CREATE POLICY "Authenticated users can read locations" ON "public"."locations" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "Authenticated users can read part categories" ON "public"."part_categories" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "admin can read all line_links" ON "public"."line_links" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "ur"
  WHERE (("ur"."user_id" = "auth"."uid"()) AND ("ur"."role" = 'admin'::"text")))));



ALTER TABLE "public"."admin_watch_settings" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "admin_watch_settings_own" ON "public"."admin_watch_settings" TO "authenticated" USING ((("user_id" = "auth"."uid"()) AND (EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = 'admin'::"text")))))) WITH CHECK ((("user_id" = "auth"."uid"()) AND (EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = 'admin'::"text"))))));



ALTER TABLE "public"."approval_actions" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "approval_actions_read_via_request" ON "public"."approval_actions" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."stock_requests" "sr"
  WHERE ("sr"."id" = "approval_actions"."request_id"))));



CREATE POLICY "approval_actions_select_store" ON "public"."approval_actions" FOR SELECT TO "authenticated" USING ("public"."has_any_role"(ARRAY['admin'::"text", 'store_head'::"text"]));



ALTER TABLE "public"."audit_logs" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "audit_logs_select_admin" ON "public"."audit_logs" FOR SELECT TO "authenticated" USING (( SELECT "public"."is_toms_admin"() AS "is_toms_admin"));



ALTER TABLE "public"."backup_stock_balances_20261031" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backup_stock_balances_20261107" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backup_stock_issues_20261031" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backup_stock_issues_20261107" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backup_stock_request_items_20261031" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backup_stock_request_items_20261107" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backup_stock_requests_20261031" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backup_stock_requests_20261107" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backup_stock_return_items_20261031" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backup_stock_return_items_20261107" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backup_stock_return_request_items_20261031" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backup_stock_return_request_items_20261107" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backup_stock_return_requests_20261031" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backup_stock_return_requests_20261107" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backup_stock_returns_20261031" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backup_stock_returns_20261107" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backup_stock_transactions_20261031" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backup_stock_transactions_20261107" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."department_request_codes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."department_request_counters" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."departments" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "departments_insert_admin" ON "public"."departments" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_toms_admin"());



CREATE POLICY "departments_read_authenticated" ON "public"."departments" FOR SELECT TO "authenticated" USING ((("is_active" = true) OR ( SELECT "public"."is_toms_admin"() AS "is_toms_admin")));



CREATE POLICY "departments_update_admin" ON "public"."departments" FOR UPDATE TO "authenticated" USING (( SELECT "public"."is_toms_admin"() AS "is_toms_admin")) WITH CHECK (( SELECT "public"."is_toms_admin"() AS "is_toms_admin"));



ALTER TABLE "public"."employee_department_access" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "employee_department_access_admin_all" ON "public"."employee_department_access" TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "ur"
  WHERE (("ur"."user_id" = "auth"."uid"()) AND ("ur"."role" = 'admin'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "ur"
  WHERE (("ur"."user_id" = "auth"."uid"()) AND ("ur"."role" = 'admin'::"text")))));



CREATE POLICY "employee_department_access_read_own" ON "public"."employee_department_access" FOR SELECT TO "authenticated" USING (("user_id" = "auth"."uid"()));



ALTER TABLE "public"."employee_directory" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "employee_directory_admin_delete" ON "public"."employee_directory" FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = 'admin'::"text")))));



CREATE POLICY "employee_directory_admin_insert" ON "public"."employee_directory" FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = 'admin'::"text")))));



CREATE POLICY "employee_directory_admin_select" ON "public"."employee_directory" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = 'admin'::"text")))));



CREATE POLICY "employee_directory_admin_update" ON "public"."employee_directory" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = 'admin'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = 'admin'::"text")))));



ALTER TABLE "public"."employee_directory_department_access" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "employee_directory_department_access_admin_all" ON "public"."employee_directory_department_access" TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "ur"
  WHERE (("ur"."user_id" = "auth"."uid"()) AND ("ur"."role" = 'admin'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "ur"
  WHERE (("ur"."user_id" = "auth"."uid"()) AND ("ur"."role" = 'admin'::"text")))));



ALTER TABLE "public"."employee_directory_signatures" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "employee_directory_signatures_admin_delete" ON "public"."employee_directory_signatures" FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = 'admin'::"text")))));



CREATE POLICY "employee_directory_signatures_admin_insert" ON "public"."employee_directory_signatures" FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = 'admin'::"text")))));



CREATE POLICY "employee_directory_signatures_admin_select" ON "public"."employee_directory_signatures" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = 'admin'::"text")))));



CREATE POLICY "employee_directory_signatures_admin_update" ON "public"."employee_directory_signatures" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = 'admin'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = 'admin'::"text")))));



ALTER TABLE "public"."line_link_codes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."line_links" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "line_links_delete_own" ON "public"."line_links" FOR DELETE TO "authenticated" USING (("user_id" = "auth"."uid"()));



CREATE POLICY "line_links_select_own" ON "public"."line_links" FOR SELECT TO "authenticated" USING (("user_id" = "auth"."uid"()));



CREATE POLICY "line_links_update_own" ON "public"."line_links" FOR UPDATE TO "authenticated" USING (("user_id" = "auth"."uid"())) WITH CHECK (("user_id" = "auth"."uid"()));



ALTER TABLE "public"."line_pending_decision" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."line_push_usage" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."locations" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "notif_select_admin" ON "public"."user_notifications" FOR SELECT TO "authenticated" USING ("public"."is_admin"());



ALTER TABLE "public"."part_categories" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."part_category_import" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."parts" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "parts_read_authenticated" ON "public"."parts" FOR SELECT TO "authenticated" USING ((("is_active" = true) OR ( SELECT "public"."is_toms_admin"() AS "is_toms_admin")));



CREATE POLICY "parts_staff_insert" ON "public"."parts" FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = ANY (ARRAY['admin'::"text", 'store_head'::"text"]))))));



CREATE POLICY "parts_staff_update" ON "public"."parts" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = ANY (ARRAY['admin'::"text", 'store_head'::"text"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = ANY (ARRAY['admin'::"text", 'store_head'::"text"]))))));



CREATE POLICY "pr_staff" ON "public"."purchase_requests" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = ANY (ARRAY['admin'::"text", 'store_head'::"text"]))))));



CREATE POLICY "pri_staff" ON "public"."purchase_request_items" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = ANY (ARRAY['admin'::"text", 'store_head'::"text"]))))));



ALTER TABLE "public"."profiles" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "profiles_insert_admin" ON "public"."profiles" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_toms_admin"());



CREATE POLICY "profiles_read_own_or_admin" ON "public"."profiles" FOR SELECT TO "authenticated" USING ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) OR ( SELECT "public"."is_toms_admin"() AS "is_toms_admin")));



CREATE POLICY "profiles_read_requester_for_visible_requests" ON "public"."profiles" FOR SELECT TO "authenticated" USING ("public"."can_view_requester_profile"("user_id"));



CREATE POLICY "profiles_select_admin" ON "public"."profiles" FOR SELECT TO "authenticated" USING ("public"."is_admin"());



CREATE POLICY "profiles_select_store" ON "public"."profiles" FOR SELECT TO "authenticated" USING ("public"."has_any_role"(ARRAY['admin'::"text", 'store_head'::"text"]));



CREATE POLICY "profiles_update_admin" ON "public"."profiles" FOR UPDATE TO "authenticated" USING ("public"."is_toms_admin"()) WITH CHECK ("public"."is_toms_admin"());



ALTER TABLE "public"."purchase_request_items" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."purchase_requests" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "push_sub_own" ON "public"."push_subscriptions" TO "authenticated" USING (("user_id" = "auth"."uid"())) WITH CHECK (("user_id" = "auth"."uid"()));



ALTER TABLE "public"."push_subscriptions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."request_photos" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "request_photos_insert" ON "public"."request_photos" FOR INSERT TO "authenticated" WITH CHECK ((("uploaded_by" = "auth"."uid"()) AND ("storage_path" ~~ (("auth"."uid"())::"text" || '/%'::"text"))));



CREATE POLICY "request_photos_select" ON "public"."request_photos" FOR SELECT TO "authenticated" USING ((("uploaded_by" = "auth"."uid"()) OR (EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = ANY (ARRAY['admin'::"text", 'store_head'::"text", 'approver'::"text", 'department_approver'::"text"])))))));



CREATE POLICY "srr_select" ON "public"."stock_return_requests" FOR SELECT TO "authenticated" USING ((("requester_id" = "auth"."uid"()) OR (EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = ANY (ARRAY['admin'::"text", 'store_head'::"text", 'approver'::"text"])))))));



CREATE POLICY "srri_select" ON "public"."stock_return_request_items" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."stock_return_requests" "h"
  WHERE (("h"."id" = "stock_return_request_items"."return_request_id") AND (("h"."requester_id" = "auth"."uid"()) OR (EXISTS ( SELECT 1
           FROM "public"."user_roles" "r"
          WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = ANY (ARRAY['admin'::"text", 'store_head'::"text", 'approver'::"text"]))))))))));



ALTER TABLE "public"."stock_balances" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "stock_balances_read_inventory_roles" ON "public"."stock_balances" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "ur"
  WHERE (("ur"."user_id" = ( SELECT "auth"."uid"() AS "uid")) AND ("ur"."role" = ANY (ARRAY['admin'::"text", 'storekeeper'::"text"]))))));



CREATE POLICY "stock_balances_select_authenticated" ON "public"."stock_balances" FOR SELECT TO "authenticated" USING (true);



ALTER TABLE "public"."stock_issues" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "stock_issues_read_via_request" ON "public"."stock_issues" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."stock_requests" "sr"
  WHERE ("sr"."id" = "stock_issues"."request_id"))));



ALTER TABLE "public"."stock_request_items" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "stock_request_items_read_via_request" ON "public"."stock_request_items" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."stock_requests" "sr"
  WHERE ("sr"."id" = "stock_request_items"."request_id"))));



CREATE POLICY "stock_request_items_select_store" ON "public"."stock_request_items" FOR SELECT TO "authenticated" USING ("public"."has_any_role"(ARRAY['admin'::"text", 'store_head'::"text"]));



ALTER TABLE "public"."stock_requests" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "stock_requests_read_workflow_roles" ON "public"."stock_requests" FOR SELECT TO "authenticated" USING ((("requester_id" = ( SELECT "auth"."uid"() AS "uid")) OR (EXISTS ( SELECT 1
   FROM "public"."user_roles" "ur"
  WHERE (("ur"."user_id" = ( SELECT "auth"."uid"() AS "uid")) AND ("ur"."role" = 'admin'::"text")))) OR (EXISTS ( SELECT 1
   FROM "public"."user_roles" "ur"
  WHERE (("ur"."user_id" = ( SELECT "auth"."uid"() AS "uid")) AND ("ur"."role" = 'storekeeper'::"text")))) OR (("department_id" = ( SELECT "p"."department_id"
   FROM "public"."profiles" "p"
  WHERE (("p"."user_id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."is_active" = true)))) AND (EXISTS ( SELECT 1
   FROM "public"."user_roles" "ur"
  WHERE (("ur"."user_id" = ( SELECT "auth"."uid"() AS "uid")) AND ("ur"."role" = ANY (ARRAY['approver'::"text", 'department_approver'::"text"])))))) OR (EXISTS ( SELECT 1
   FROM "public"."user_roles" "ur"
  WHERE (("ur"."user_id" = ( SELECT "auth"."uid"() AS "uid")) AND ("ur"."role" = 'final_approver'::"text"))))));



CREATE POLICY "stock_requests_select_store" ON "public"."stock_requests" FOR SELECT TO "authenticated" USING ("public"."has_any_role"(ARRAY['admin'::"text", 'store_head'::"text"]));



ALTER TABLE "public"."stock_return_draft_items" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "stock_return_draft_items_select_own" ON "public"."stock_return_draft_items" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."stock_return_drafts" "d"
  WHERE (("d"."id" = "stock_return_draft_items"."draft_id") AND ("d"."requester_id" = "auth"."uid"())))));



ALTER TABLE "public"."stock_return_drafts" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "stock_return_drafts_select_own" ON "public"."stock_return_drafts" FOR SELECT TO "authenticated" USING (("requester_id" = "auth"."uid"()));



ALTER TABLE "public"."stock_return_items" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "stock_return_items_select_inventory_roles" ON "public"."stock_return_items" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "ur"
  WHERE (("ur"."user_id" = ( SELECT "auth"."uid"() AS "uid")) AND ("ur"."role" = ANY (ARRAY['admin'::"text", 'store_head'::"text", 'approver'::"text"]))))));



ALTER TABLE "public"."stock_return_request_items" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."stock_return_requests" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."stock_returns" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "stock_returns_select_inventory_roles" ON "public"."stock_returns" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "ur"
  WHERE (("ur"."user_id" = ( SELECT "auth"."uid"() AS "uid")) AND ("ur"."role" = ANY (ARRAY['admin'::"text", 'storekeeper'::"text"]))))));



ALTER TABLE "public"."stock_transactions" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "stock_transactions_read_inventory_roles" ON "public"."stock_transactions" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "ur"
  WHERE (("ur"."user_id" = ( SELECT "auth"."uid"() AS "uid")) AND ("ur"."role" = ANY (ARRAY['admin'::"text", 'storekeeper'::"text"]))))));



CREATE POLICY "stock_transactions_select_authenticated" ON "public"."stock_transactions" FOR SELECT TO "authenticated" USING (true);



ALTER TABLE "public"."theph_pending" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."theph_usage" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "us_delete" ON "public"."user_signatures" FOR DELETE TO "authenticated" USING ((("user_id" = "auth"."uid"()) OR (EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = 'admin'::"text"))))));



CREATE POLICY "us_insert" ON "public"."user_signatures" FOR INSERT TO "authenticated" WITH CHECK (("user_id" = "auth"."uid"()));



CREATE POLICY "us_select" ON "public"."user_signatures" FOR SELECT TO "authenticated" USING ((("user_id" = "auth"."uid"()) OR (EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = 'admin'::"text"))))));



CREATE POLICY "us_update" ON "public"."user_signatures" FOR UPDATE TO "authenticated" USING (("user_id" = "auth"."uid"())) WITH CHECK (("user_id" = "auth"."uid"()));



ALTER TABLE "public"."user_notifications" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "user_notifications_insert_own" ON "public"."user_notifications" FOR INSERT TO "authenticated" WITH CHECK (("user_id" = "auth"."uid"()));



CREATE POLICY "user_notifications_select_own" ON "public"."user_notifications" FOR SELECT TO "authenticated" USING (("user_id" = "auth"."uid"()));



CREATE POLICY "user_notifications_update_own" ON "public"."user_notifications" FOR UPDATE TO "authenticated" USING (("user_id" = "auth"."uid"())) WITH CHECK (("user_id" = "auth"."uid"()));



ALTER TABLE "public"."user_roles" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "user_roles_delete_admin" ON "public"."user_roles" FOR DELETE TO "authenticated" USING ("public"."is_toms_admin"());



CREATE POLICY "user_roles_insert_admin" ON "public"."user_roles" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_toms_admin"());



CREATE POLICY "user_roles_read_own_or_admin" ON "public"."user_roles" FOR SELECT TO "authenticated" USING ((("user_id" = ( SELECT "auth"."uid"() AS "uid")) OR ( SELECT "public"."is_toms_admin"() AS "is_toms_admin")));



CREATE POLICY "user_roles_select_admin" ON "public"."user_roles" FOR SELECT TO "authenticated" USING ("public"."is_admin"());



CREATE POLICY "user_roles_update_admin" ON "public"."user_roles" FOR UPDATE TO "authenticated" USING ("public"."is_toms_admin"()) WITH CHECK ("public"."is_toms_admin"());



ALTER TABLE "public"."user_signatures" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "user_signatures_admin_insert" ON "public"."user_signatures" FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = 'admin'::"text")))));



CREATE POLICY "user_signatures_admin_update" ON "public"."user_signatures" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = 'admin'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "r"
  WHERE (("r"."user_id" = "auth"."uid"()) AND ("r"."role" = 'admin'::"text")))));



CREATE POLICY "warehouse can update return requests" ON "public"."stock_return_requests" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles" "ur"
  WHERE (("ur"."user_id" = "auth"."uid"()) AND ("ur"."role" = ANY (ARRAY['admin'::"text", 'store_head'::"text"]))))));



ALTER TABLE "public"."warehouses" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "warehouses_read_authenticated" ON "public"."warehouses" FOR SELECT TO "authenticated" USING ((("is_active" = true) OR ( SELECT "public"."is_toms_admin"() AS "is_toms_admin")));





ALTER PUBLICATION "supabase_realtime" OWNER TO "postgres";






ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."user_notifications";









GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";











































































































































































REVOKE ALL ON FUNCTION "public"."_purge_stale_drafts"("p_days" integer, "p_owner" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_purge_stale_drafts"("p_days" integer, "p_owner" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."adjust_stock"("p_part_id" "uuid", "p_warehouse_id" "uuid", "p_mode" "text", "p_quantity" numeric, "p_reference_no" "text", "p_note" "text", "p_idempotency_key" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."adjust_stock"("p_part_id" "uuid", "p_warehouse_id" "uuid", "p_mode" "text", "p_quantity" numeric, "p_reference_no" "text", "p_note" "text", "p_idempotency_key" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."adjust_stock"("p_part_id" "uuid", "p_warehouse_id" "uuid", "p_mode" "text", "p_quantity" numeric, "p_reference_no" "text", "p_note" "text", "p_idempotency_key" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."adjust_stock"("p_part_id" "uuid", "p_warehouse_id" "uuid", "p_mode" "text", "p_quantity" numeric, "p_reference_no" "text", "p_note" "text", "p_idempotency_key" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."assign_department_request_no"() TO "anon";
GRANT ALL ON FUNCTION "public"."assign_department_request_no"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."assign_department_request_no"() TO "service_role";



GRANT ALL ON FUNCTION "public"."assign_department_return_no"() TO "anon";
GRANT ALL ON FUNCTION "public"."assign_department_return_no"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."assign_department_return_no"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."can_view_requester_profile"("p_profile_user_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."can_view_requester_profile"("p_profile_user_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."can_view_requester_profile"("p_profile_user_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."cancel_stock_request"("p_request_id" "uuid", "p_reason" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cancel_stock_request"("p_request_id" "uuid", "p_reason" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."cancel_stock_request"("p_request_id" "uuid", "p_reason" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."count_rows_by_status"("p_table" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."count_rows_by_status"("p_table" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."count_rows_by_status"("p_table" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."count_rows_by_status"("p_table" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_line_link_code"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_line_link_code"() TO "anon";
GRANT ALL ON FUNCTION "public"."create_line_link_code"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_line_link_code"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_purchase_request"("p_items" "jsonb", "p_note" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_purchase_request"("p_items" "jsonb", "p_note" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_purchase_request"("p_items" "jsonb", "p_note" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_return_and_restock"("p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_return_and_restock"("p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_return_for_approval"("p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_return_for_approval"("p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_return_for_approval"("p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_return_request"("p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_return_request"("p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_return_request"("p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_stock_request"("p_department_id" "uuid", "p_warehouse_id" "uuid", "p_job_name" "text", "p_job_no" "text", "p_customer_name" "text", "p_other_reason" "text", "p_items" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_stock_request"("p_department_id" "uuid", "p_warehouse_id" "uuid", "p_job_name" "text", "p_job_no" "text", "p_customer_name" "text", "p_other_reason" "text", "p_items" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_stock_request"("p_department_id" "uuid", "p_warehouse_id" "uuid", "p_job_name" "text", "p_job_no" "text", "p_customer_name" "text", "p_other_reason" "text", "p_items" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_stock_request_draft"("p_department_id" "uuid", "p_warehouse_id" "uuid", "p_job_name" "text", "p_job_no" "text", "p_customer_name" "text", "p_other_reason" "text", "p_items" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_stock_request_draft"("p_department_id" "uuid", "p_warehouse_id" "uuid", "p_job_name" "text", "p_job_no" "text", "p_customer_name" "text", "p_other_reason" "text", "p_items" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_stock_request_draft"("p_department_id" "uuid", "p_warehouse_id" "uuid", "p_job_name" "text", "p_job_no" "text", "p_customer_name" "text", "p_other_reason" "text", "p_items" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."decide_return_approval"("p_return_request_id" "uuid", "p_action" "text", "p_comment" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."decide_return_approval"("p_return_request_id" "uuid", "p_action" "text", "p_comment" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."decide_return_approval"("p_return_request_id" "uuid", "p_action" "text", "p_comment" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."decide_stock_request"("p_request_id" "uuid", "p_action" "text", "p_comment" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."decide_stock_request"("p_request_id" "uuid", "p_action" "text", "p_comment" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."decide_stock_request"("p_request_id" "uuid", "p_action" "text", "p_comment" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."delete_return_draft"("p_draft_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."delete_return_draft"("p_draft_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."delete_return_draft"("p_draft_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."detect_issue_anomalies"("p_recent_days" integer, "p_ratio" numeric, "p_min_qty" numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."detect_issue_anomalies"("p_recent_days" integer, "p_ratio" numeric, "p_min_qty" numeric) TO "service_role";



GRANT ALL ON FUNCTION "public"."fanout_admin_watch"() TO "anon";
GRANT ALL ON FUNCTION "public"."fanout_admin_watch"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."fanout_admin_watch"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."fill_profile_email_on_insert"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."fill_profile_email_on_insert"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."handle_new_user"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."handle_new_user"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."has_any_role"("roles" "text"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."has_any_role"("roles" "text"[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."has_any_role"("roles" "text"[]) TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_admin"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_admin"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_admin"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_toms_admin"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_toms_admin"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_toms_admin"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."issue_stock_request"("p_request_id" "uuid", "p_items" "jsonb", "p_note" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."issue_stock_request"("p_request_id" "uuid", "p_items" "jsonb", "p_note" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."issue_stock_request"("p_request_id" "uuid", "p_items" "jsonb", "p_note" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."issue_stock_request"("p_request_id" "uuid", "p_items" "jsonb", "p_note" "text", "p_idempotency_key" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."issue_stock_request"("p_request_id" "uuid", "p_items" "jsonb", "p_note" "text", "p_idempotency_key" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."issue_stock_request"("p_request_id" "uuid", "p_items" "jsonb", "p_note" "text", "p_idempotency_key" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."line_decide_request"("p_user_id" "uuid", "p_request_id" "uuid", "p_action" "text", "p_comment" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."line_decide_request"("p_user_id" "uuid", "p_request_id" "uuid", "p_action" "text", "p_comment" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."line_push_bump"("p_limit" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."line_push_bump"("p_limit" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."notif_dept_heads"("p_department_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."notif_dept_heads"("p_department_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."notif_store_heads"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."notif_store_heads"() TO "service_role";



GRANT ALL ON FUNCTION "public"."notify_line_push"() TO "anon";
GRANT ALL ON FUNCTION "public"."notify_line_push"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."notify_line_push"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."notify_users"("p_user_ids" "uuid"[], "p_message" "text", "p_target_page" "text", "p_ref_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."notify_users"("p_user_ids" "uuid"[], "p_message" "text", "p_target_page" "text", "p_ref_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."purge_my_stale_drafts"("p_days" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."purge_my_stale_drafts"("p_days" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."purge_my_stale_drafts"("p_days" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."purge_stale_drafts"("p_days" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."purge_stale_drafts"("p_days" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."receive_stock_return"("p_request_id" "uuid", "p_items" "jsonb", "p_reason" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."receive_stock_return"("p_request_id" "uuid", "p_items" "jsonb", "p_reason" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."receive_stock_return"("p_request_id" "uuid", "p_items" "jsonb", "p_reason" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."receive_stock_return_and_close"("p_return_id" "uuid", "p_request_id" "uuid", "p_items" "jsonb", "p_reason" "text", "p_note" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."receive_stock_return_and_close"("p_return_id" "uuid", "p_request_id" "uuid", "p_items" "jsonb", "p_reason" "text", "p_note" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."receive_stock_return_and_close"("p_return_id" "uuid", "p_request_id" "uuid", "p_items" "jsonb", "p_reason" "text", "p_note" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."receive_stock_return_and_close"("p_return_id" "uuid", "p_request_id" "uuid", "p_items" "jsonb", "p_reason" "text", "p_note" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."record_receive_details"("p_idempotency_key" "text", "p_po_no" "text", "p_delivery_note_no" "text", "p_vendor_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."record_receive_details"("p_idempotency_key" "text", "p_po_no" "text", "p_delivery_note_no" "text", "p_vendor_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."record_receive_details"("p_idempotency_key" "text", "p_po_no" "text", "p_delivery_note_no" "text", "p_vendor_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."record_receive_details"("p_idempotency_key" "text", "p_po_no" "text", "p_delivery_note_no" "text", "p_vendor_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."request_stock_return"("p_request_id" "uuid", "p_items" "jsonb", "p_reason" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."request_stock_return"("p_request_id" "uuid", "p_items" "jsonb", "p_reason" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."request_stock_return"("p_request_id" "uuid", "p_items" "jsonb", "p_reason" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."save_return_draft"("p_draft_id" "uuid", "p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."save_return_draft"("p_draft_id" "uuid", "p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."save_return_draft"("p_draft_id" "uuid", "p_request_id" "uuid", "p_reason" "text", "p_items" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."snapshot_approval_signature"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."snapshot_approval_signature"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."snapshot_issue_signature"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."snapshot_issue_signature"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."snapshot_requester_signature"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."snapshot_requester_signature"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."submit_return_draft"("p_draft_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."submit_return_draft"("p_draft_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."submit_return_draft"("p_draft_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."submit_stock_request_draft"("p_request_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."submit_stock_request_draft"("p_request_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."submit_stock_request_draft"("p_request_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."sync_directory_username_to_profile"() TO "anon";
GRANT ALL ON FUNCTION "public"."sync_directory_username_to_profile"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."sync_directory_username_to_profile"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."sync_profile_email_from_auth"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."sync_profile_email_from_auth"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."theph_bump_usage"("p_user_id" "uuid", "p_limit" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."theph_bump_usage"("p_user_id" "uuid", "p_limit" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."theph_create_draft"("p_user_id" "uuid", "p_job_name" "text", "p_items" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."theph_create_draft"("p_user_id" "uuid", "p_job_name" "text", "p_items" "jsonb") TO "service_role";



GRANT ALL ON FUNCTION "public"."trg_notify_stock_request"() TO "anon";
GRANT ALL ON FUNCTION "public"."trg_notify_stock_request"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."trg_notify_stock_request"() TO "service_role";



GRANT ALL ON FUNCTION "public"."trg_notify_stock_return"() TO "anon";
GRANT ALL ON FUNCTION "public"."trg_notify_stock_return"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."trg_notify_stock_return"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."update_stock_request"("p_request_id" "uuid", "p_job_name" "text", "p_job_no" "text", "p_customer_name" "text", "p_other_reason" "text", "p_items" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_stock_request"("p_request_id" "uuid", "p_job_name" "text", "p_job_no" "text", "p_customer_name" "text", "p_other_reason" "text", "p_items" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_stock_request"("p_request_id" "uuid", "p_job_name" "text", "p_job_no" "text", "p_customer_name" "text", "p_other_reason" "text", "p_items" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."user_can_request_department"("p_user_id" "uuid", "p_department_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."user_can_request_department"("p_user_id" "uuid", "p_department_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."user_can_request_department"("p_user_id" "uuid", "p_department_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."user_can_request_department"("p_user_id" "uuid", "p_department_id" "uuid") TO "service_role";
























GRANT ALL ON TABLE "public"."admin_watch_settings" TO "anon";
GRANT ALL ON TABLE "public"."admin_watch_settings" TO "authenticated";
GRANT ALL ON TABLE "public"."admin_watch_settings" TO "service_role";



GRANT ALL ON TABLE "public"."approval_actions" TO "service_role";
GRANT SELECT ON TABLE "public"."approval_actions" TO "authenticated";



GRANT ALL ON TABLE "public"."audit_logs" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_balances_20261031" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_balances_20261031" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_balances_20261031" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_balances_20261107" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_balances_20261107" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_balances_20261107" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_issues_20261031" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_issues_20261031" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_issues_20261031" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_issues_20261107" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_issues_20261107" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_issues_20261107" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_request_items_20261031" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_request_items_20261031" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_request_items_20261031" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_request_items_20261107" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_request_items_20261107" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_request_items_20261107" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_requests_20261031" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_requests_20261031" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_requests_20261031" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_requests_20261107" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_requests_20261107" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_requests_20261107" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_return_items_20261031" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_return_items_20261031" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_return_items_20261031" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_return_items_20261107" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_return_items_20261107" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_return_items_20261107" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_return_request_items_20261031" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_return_request_items_20261031" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_return_request_items_20261031" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_return_request_items_20261107" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_return_request_items_20261107" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_return_request_items_20261107" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_return_requests_20261031" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_return_requests_20261031" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_return_requests_20261031" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_return_requests_20261107" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_return_requests_20261107" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_return_requests_20261107" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_returns_20261031" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_returns_20261031" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_returns_20261031" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_returns_20261107" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_returns_20261107" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_returns_20261107" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_transactions_20261031" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_transactions_20261031" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_transactions_20261031" TO "service_role";



GRANT ALL ON TABLE "public"."backup_stock_transactions_20261107" TO "anon";
GRANT ALL ON TABLE "public"."backup_stock_transactions_20261107" TO "authenticated";
GRANT ALL ON TABLE "public"."backup_stock_transactions_20261107" TO "service_role";



GRANT ALL ON TABLE "public"."department_request_codes" TO "service_role";



GRANT ALL ON TABLE "public"."department_request_counters" TO "service_role";



GRANT ALL ON TABLE "public"."departments" TO "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."departments" TO "authenticated";



GRANT ALL ON TABLE "public"."employee_department_access" TO "anon";
GRANT ALL ON TABLE "public"."employee_department_access" TO "authenticated";
GRANT ALL ON TABLE "public"."employee_department_access" TO "service_role";



GRANT ALL ON TABLE "public"."employee_directory" TO "anon";
GRANT ALL ON TABLE "public"."employee_directory" TO "authenticated";
GRANT ALL ON TABLE "public"."employee_directory" TO "service_role";



GRANT ALL ON TABLE "public"."employee_directory_department_access" TO "anon";
GRANT ALL ON TABLE "public"."employee_directory_department_access" TO "authenticated";
GRANT ALL ON TABLE "public"."employee_directory_department_access" TO "service_role";



GRANT ALL ON TABLE "public"."employee_directory_signatures" TO "anon";
GRANT ALL ON TABLE "public"."employee_directory_signatures" TO "authenticated";
GRANT ALL ON TABLE "public"."employee_directory_signatures" TO "service_role";



GRANT ALL ON TABLE "public"."line_link_codes" TO "anon";
GRANT ALL ON TABLE "public"."line_link_codes" TO "authenticated";
GRANT ALL ON TABLE "public"."line_link_codes" TO "service_role";



GRANT ALL ON TABLE "public"."line_links" TO "anon";
GRANT ALL ON TABLE "public"."line_links" TO "authenticated";
GRANT ALL ON TABLE "public"."line_links" TO "service_role";



GRANT ALL ON TABLE "public"."line_pending_decision" TO "anon";
GRANT ALL ON TABLE "public"."line_pending_decision" TO "authenticated";
GRANT ALL ON TABLE "public"."line_pending_decision" TO "service_role";



GRANT ALL ON TABLE "public"."line_push_usage" TO "anon";
GRANT ALL ON TABLE "public"."line_push_usage" TO "authenticated";
GRANT ALL ON TABLE "public"."line_push_usage" TO "service_role";



GRANT ALL ON TABLE "public"."locations" TO "service_role";
GRANT SELECT ON TABLE "public"."locations" TO "authenticated";



GRANT ALL ON TABLE "public"."part_categories" TO "anon";
GRANT ALL ON TABLE "public"."part_categories" TO "authenticated";
GRANT ALL ON TABLE "public"."part_categories" TO "service_role";



GRANT ALL ON TABLE "public"."part_category_import" TO "anon";
GRANT ALL ON TABLE "public"."part_category_import" TO "authenticated";
GRANT ALL ON TABLE "public"."part_category_import" TO "service_role";



GRANT ALL ON TABLE "public"."parts" TO "service_role";
GRANT SELECT ON TABLE "public"."parts" TO "authenticated";



GRANT ALL ON TABLE "public"."profiles" TO "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."profiles" TO "authenticated";



GRANT ALL ON TABLE "public"."purchase_request_items" TO "anon";
GRANT ALL ON TABLE "public"."purchase_request_items" TO "authenticated";
GRANT ALL ON TABLE "public"."purchase_request_items" TO "service_role";



GRANT ALL ON SEQUENCE "public"."purchase_request_items_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."purchase_request_items_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."purchase_request_items_id_seq" TO "service_role";



GRANT ALL ON SEQUENCE "public"."purchase_request_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."purchase_request_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."purchase_request_seq" TO "service_role";



GRANT ALL ON TABLE "public"."purchase_requests" TO "anon";
GRANT ALL ON TABLE "public"."purchase_requests" TO "authenticated";
GRANT ALL ON TABLE "public"."purchase_requests" TO "service_role";



GRANT ALL ON TABLE "public"."push_subscriptions" TO "anon";
GRANT ALL ON TABLE "public"."push_subscriptions" TO "authenticated";
GRANT ALL ON TABLE "public"."push_subscriptions" TO "service_role";



GRANT ALL ON SEQUENCE "public"."push_subscriptions_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."push_subscriptions_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."push_subscriptions_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."request_photos" TO "anon";
GRANT ALL ON TABLE "public"."request_photos" TO "authenticated";
GRANT ALL ON TABLE "public"."request_photos" TO "service_role";



GRANT ALL ON SEQUENCE "public"."request_photos_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."request_photos_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."request_photos_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."stock_balances" TO "service_role";
GRANT SELECT ON TABLE "public"."stock_balances" TO "authenticated";



GRANT ALL ON TABLE "public"."stock_issues" TO "service_role";
GRANT SELECT ON TABLE "public"."stock_issues" TO "authenticated";



GRANT ALL ON TABLE "public"."stock_request_items" TO "service_role";
GRANT SELECT ON TABLE "public"."stock_request_items" TO "authenticated";



GRANT ALL ON SEQUENCE "public"."stock_request_no_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."stock_request_no_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."stock_request_no_seq" TO "service_role";



GRANT ALL ON TABLE "public"."stock_requests" TO "service_role";
GRANT SELECT ON TABLE "public"."stock_requests" TO "authenticated";



GRANT ALL ON TABLE "public"."stock_return_draft_items" TO "service_role";
GRANT SELECT ON TABLE "public"."stock_return_draft_items" TO "authenticated";



GRANT ALL ON TABLE "public"."stock_return_drafts" TO "service_role";
GRANT SELECT ON TABLE "public"."stock_return_drafts" TO "authenticated";



GRANT ALL ON TABLE "public"."stock_return_items" TO "service_role";
GRANT SELECT ON TABLE "public"."stock_return_items" TO "authenticated";



GRANT ALL ON TABLE "public"."stock_return_request_items" TO "anon";
GRANT ALL ON TABLE "public"."stock_return_request_items" TO "authenticated";
GRANT ALL ON TABLE "public"."stock_return_request_items" TO "service_role";



GRANT ALL ON SEQUENCE "public"."stock_return_request_no_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."stock_return_request_no_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."stock_return_request_no_seq" TO "service_role";



GRANT ALL ON TABLE "public"."stock_return_requests" TO "anon";
GRANT ALL ON TABLE "public"."stock_return_requests" TO "authenticated";
GRANT ALL ON TABLE "public"."stock_return_requests" TO "service_role";



GRANT ALL ON TABLE "public"."stock_returns" TO "service_role";
GRANT SELECT ON TABLE "public"."stock_returns" TO "authenticated";



GRANT ALL ON TABLE "public"."stock_transactions" TO "service_role";
GRANT SELECT ON TABLE "public"."stock_transactions" TO "authenticated";



GRANT ALL ON TABLE "public"."theph_pending" TO "anon";
GRANT ALL ON TABLE "public"."theph_pending" TO "authenticated";
GRANT ALL ON TABLE "public"."theph_pending" TO "service_role";



GRANT ALL ON TABLE "public"."theph_usage" TO "anon";
GRANT ALL ON TABLE "public"."theph_usage" TO "authenticated";
GRANT ALL ON TABLE "public"."theph_usage" TO "service_role";



GRANT ALL ON TABLE "public"."user_notifications" TO "anon";
GRANT ALL ON TABLE "public"."user_notifications" TO "authenticated";
GRANT ALL ON TABLE "public"."user_notifications" TO "service_role";



GRANT ALL ON TABLE "public"."user_roles" TO "service_role";
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE "public"."user_roles" TO "authenticated";



GRANT ALL ON TABLE "public"."user_signatures" TO "anon";
GRANT ALL ON TABLE "public"."user_signatures" TO "authenticated";
GRANT ALL ON TABLE "public"."user_signatures" TO "service_role";



GRANT ALL ON TABLE "public"."warehouses" TO "service_role";
GRANT SELECT ON TABLE "public"."warehouses" TO "authenticated";









ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";































