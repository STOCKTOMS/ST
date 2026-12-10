-- ผลนับสต็อกประจำงวดที่ "ยอดตรงกับระบบ" (ส่วนต่าง = 0 เช่น ระบบ 0 นับได้ 0)
-- stock_transactions มี check constraint ห้าม quantity_delta = 0 จึงเก็บแยกไว้ในตารางนี้ แล้วหน้าเว็บนำไปแสดงรวมในสต็อคการ์ดตามวันเวลา
-- ไม่แตะ stock_transactions / stock_balances / ยอดคงเหลือจริง
-- ใช้แทนฟังก์ชัน record_stock_count จาก 20261220 (ไฟล์นั้นใช้ไม่ได้เพราะ constraint ข้างต้น)

create table if not exists public.stock_count_records (
  id uuid primary key default gen_random_uuid(),
  part_id uuid not null,
  warehouse_id uuid,
  quantity numeric not null check (quantity >= 0),
  reference_no text,
  note text not null,
  performed_by uuid,
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  -- ค่าที่แก้ไขในสต็อคการ์ด (แสดงผลเท่านั้น) — เหมือนคอลัมน์ card_* ใน stock_transactions
  list_label text,
  card_note text,
  card_date date,
  card_ref text,
  card_qty_in text,
  card_qty_out text,
  card_balance text,
  card_hidden boolean not null default false
);

create index if not exists stock_count_records_part_idx on public.stock_count_records (part_id, created_at);

alter table public.stock_count_records enable row level security;

-- อ่านได้ทุกคนที่ล็อกอิน (เหมือนข้อมูลสต็อคการ์ด) — เขียนได้ผ่านฟังก์ชันด้านล่างเท่านั้น
drop policy if exists stock_count_records_select on public.stock_count_records;
create policy stock_count_records_select on public.stock_count_records
  for select to authenticated using (true);

revoke insert, update, delete on public.stock_count_records from anon, authenticated;
grant select on public.stock_count_records to authenticated;

-- ---------- บันทึกผลนับที่ยอดตรง (แทนตัวเดิมใน 20261220) ----------
create or replace function public.record_stock_count(
  p_part_id uuid,
  p_warehouse_id uuid,
  p_reference_no text,
  p_note text,
  p_idempotency_key text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_key text := nullif(pg_catalog.btrim(coalesce(p_idempotency_key, '')), '');
  v_id uuid;
  v_on_hand numeric;
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบ';
  end if;

  if not exists (
    select 1 from public.user_roles ur
     where ur.user_id = v_user_id and ur.role::text in ('admin', 'store_head')
  ) then
    raise exception 'เฉพาะ Admin หรือหัวหน้าสโตร์เท่านั้นที่บันทึกผลนับได้';
  end if;

  if v_key is not null then
    select r.id into v_id from public.stock_count_records r where r.idempotency_key = v_key;
    if v_id is not null then
      return v_id; -- เคยบันทึกแล้ว
    end if;
  end if;

  select coalesce(sum(sb.quantity_on_hand), 0) into v_on_hand
    from public.stock_balances sb
   where sb.part_id = p_part_id
     and (p_warehouse_id is null or sb.warehouse_id = p_warehouse_id);

  insert into public.stock_count_records (part_id, warehouse_id, quantity, reference_no, note, performed_by, idempotency_key)
  values (
    p_part_id, p_warehouse_id, v_on_hand,
    nullif(pg_catalog.btrim(coalesce(p_reference_no, '')), ''),
    coalesce(p_note, ''), v_user_id, v_key
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.record_stock_count(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.record_stock_count(uuid, uuid, text, text, text) to authenticated;

-- ---------- แก้ไขแถวผลนับ (ตารางนี้) ในสต็อคการ์ด ----------
create or replace function public.set_stock_count_record_row(
  p_id uuid,
  p_row_date date,
  p_label text,
  p_ref text,
  p_qty_in text,
  p_qty_out text,
  p_balance text,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_label text := nullif(pg_catalog.btrim(coalesce(p_label, '')), '');
  v_ref text := nullif(pg_catalog.btrim(coalesce(p_ref, '')), '');
  v_in text := nullif(pg_catalog.btrim(coalesce(p_qty_in, '')), '');
  v_out text := nullif(pg_catalog.btrim(coalesce(p_qty_out, '')), '');
  v_bal text := nullif(pg_catalog.btrim(coalesce(p_balance, '')), '');
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบ';
  end if;

  if not exists (
    select 1 from public.user_roles ur
     where ur.user_id = v_user_id and ur.role::text in ('admin', 'store_head')
  ) then
    raise exception 'เฉพาะ Admin หรือหัวหน้าสโตร์เท่านั้นที่แก้ไขได้';
  end if;

  if pg_catalog.char_length(coalesce(v_label, '')) > 300 then raise exception 'ช่องรายการยาวเกิน 300 ตัวอักษร'; end if;
  if pg_catalog.char_length(coalesce(v_ref, '')) > 100 then raise exception 'ช่องเลขที่อ้างอิงยาวเกิน 100 ตัวอักษร'; end if;
  if pg_catalog.char_length(coalesce(v_in, '')) > 100
     or pg_catalog.char_length(coalesce(v_out, '')) > 100
     or pg_catalog.char_length(coalesce(v_bal, '')) > 100 then
    raise exception 'ช่องรับเข้า/จ่ายออก/คงเหลือยาวเกิน 100 ตัวอักษร';
  end if;
  if pg_catalog.char_length(coalesce(v_note, '')) > 500 then raise exception 'ช่องหมายเหตุยาวเกิน 500 ตัวอักษร'; end if;

  update public.stock_count_records
     set card_date = p_row_date,
         list_label = v_label,
         card_ref = v_ref,
         card_qty_in = v_in,
         card_qty_out = v_out,
         card_balance = v_bal,
         card_note = v_note
   where id = p_id;
  if not found then
    raise exception 'ไม่พบแถวผลนับนี้';
  end if;
end;
$$;

revoke all on function public.set_stock_count_record_row(uuid, date, text, text, text, text, text, text) from public, anon;
grant execute on function public.set_stock_count_record_row(uuid, date, text, text, text, text, text, text) to authenticated;

-- ---------- ลบแถวผลนับออกจากสต็อคการ์ด (ซ่อน ข้อมูลยังอยู่) ----------
create or replace function public.hide_stock_count_record(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบ';
  end if;

  if not exists (
    select 1 from public.user_roles ur
     where ur.user_id = v_user_id and ur.role::text in ('admin', 'store_head')
  ) then
    raise exception 'เฉพาะ Admin หรือหัวหน้าสโตร์เท่านั้นที่ลบแถวได้';
  end if;

  update public.stock_count_records set card_hidden = true where id = p_id;
  if not found then
    raise exception 'ไม่พบแถวผลนับนี้';
  end if;
end;
$$;

revoke all on function public.hide_stock_count_record(uuid) from public, anon;
grant execute on function public.hide_stock_count_record(uuid) to authenticated;
