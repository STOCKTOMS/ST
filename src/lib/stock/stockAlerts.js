import { supabase } from '../core/supabase.js';
import { fetchAllRows } from '../core/fetchAll.js';
import { loadAllActiveParts, getCategoryCode } from './parts.js';

/**
 * ข้อมูลสินค้าหมด/ใกล้หมดสำหรับหน้า Dashboard
 * ใช้ตรรกะเดียวกับหน้า "สินค้าใกล้หมด" (LowStockPage):
 *   ยอดคงเหลือรวมทุกคลัง (stock_balances) เทียบจุดขั้นต่ำ (parts.min_stock)
 *   นับทุกสินค้าที่ยอดคงเหลือรวมทุกคลัง <= 0 (หมดสต็อก) ไม่ต้องตั้งจุดขั้นต่ำ และไม่นับสินค้าที่ยังเหลือยอด
 * อ่านได้เฉพาะ admin / store_head ตาม RLS เดิมของ stock_balances
 */
const BATCH = 1000;
const MAX_ROWS = 50000;
const num = (v) => Number(v || 0);

function loadAllBalances() {
  return fetchAllRows(
    (from, to, withCount) =>
      supabase
        .from('stock_balances')
        .select('part_id, quantity_on_hand', withCount ? { count: 'exact' } : undefined)
        .range(from, to),
    { pageSize: BATCH, maxRows: MAX_ROWS }
  );
}

/** คืน { outCount, lowCount, top } — top = สินค้าที่หมดสต็อก เรียงตามรหัสสินค้า */
export async function loadStockAlerts(topN = 5) {
  const [parts, balances] = await Promise.all([loadAllActiveParts(), loadAllBalances()]);

  const onHandByPart = new Map();
  balances.forEach((b) => {
    onHandByPart.set(b.part_id, (onHandByPart.get(b.part_id) || 0) + num(b.quantity_on_hand));
  });

  const rows = parts
    .map((p) => {
      const onHand = onHandByPart.get(p.id) || 0;
      const min = num(p.min_stock);
      return {
        id: p.id,
        part_code: p.part_code,
        part_name: p.part_name,
        unit: p.unit,
        category: getCategoryCode(p),
        onHand,
        min,
        status: onHand <= 0 ? 'out' : 'ok',
      };
    })
    .filter((r) => r.status !== 'ok')
    .sort((a, b) => String(a.part_code).localeCompare(String(b.part_code), 'th', { numeric: true }));

  const outCount = rows.filter((r) => r.status === 'out').length;
  return { outCount, lowCount: rows.length - outCount, top: rows.slice(0, topN) };
}
