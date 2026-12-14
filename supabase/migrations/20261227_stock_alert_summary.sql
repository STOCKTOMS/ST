-- สรุปสินค้าหมดสต็อกให้ Dashboard และป้ายเมนู "สินค้าใกล้หมด" (ให้ฐานข้อมูลนับเอง แทนการดึง stock_balances ทุกแถวมานับในเบราว์เซอร์)
--
-- นิยามเดียวกับ src/lib/stock/stockAlerts.js เดิม:
--   สินค้าที่เปิดใช้งาน (parts.is_active) และยอดคงเหลือรวมทุกคลัง (sum quantity_on_hand) <= 0 = หมดสต็อก
-- security invoker: ใช้สิทธิ์ RLS ของผู้เรียก เหมือนการ select ตรงจากตาราง (อ่านได้เฉพาะ admin / store_head)
-- ชื่อขึ้นต้นด้วย get_ เพื่อให้ระบบแจ้งเตือนกิจกรรมในหน้าเว็บมองว่าเป็นการอ่านอย่างเดียว (ไม่สร้างแจ้งเตือน)
--
-- ถ้ายังไม่ได้รันไฟล์นี้ หน้าเว็บจะถอยกลับไปใช้วิธีเดิม (ช้ากว่า แต่ผลลัพธ์เหมือนกัน)

create or replace function public.get_stock_alert_summary(p_top integer default 5)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with on_hand as (
    select p.id,
           p.part_code,
           p.part_name,
           p.unit,
           p.min_stock,
           p."ประเภทหลัก" as main_type,
           coalesce(sum(sb.quantity_on_hand), 0) as on_hand
    from public.parts p
    left join public.stock_balances sb on sb.part_id = p.id
    where p.is_active = true
    group by p.id, p.part_code, p.part_name, p.unit, p.min_stock, p."ประเภทหลัก"
  ),
  out_parts as (
    select * from on_hand where on_hand <= 0
  )
  select jsonb_build_object(
    'out_count', (select count(*) from out_parts),
    'top', coalesce(
      (
        select jsonb_agg(to_jsonb(t) order by t.part_code)
        from (
          select id, part_code, part_name, unit, min_stock, main_type, on_hand
          from out_parts
          order by part_code
          limit greatest(coalesce(p_top, 0), 0)
        ) t
      ),
      '[]'::jsonb
    )
  );
$$;

revoke all on function public.get_stock_alert_summary(integer) from public, anon;
grant execute on function public.get_stock_alert_summary(integer) to authenticated;
