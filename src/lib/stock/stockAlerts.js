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
        .order('part_id').order('warehouse_id').order('location_id')
        .range(from, to),
    { pageSize: BATCH, maxRows: MAX_ROWS, strict: true }
  );
}

// Dashboard กับป้ายเมนูข้างเรียกพร้อมกันตอนเข้าระบบ → ใช้ผลชุดเดียวกัน ไม่โหลด stock_balances ซ้ำ
const SHARE_MS = 5000; // ผลที่เพิ่งโหลดเสร็จใช้ซ้ำได้ไม่เกินช่วงนี้ (กดรีเฟรชหลังจากนั้นจะได้ข้อมูลใหม่)
let sharedRows = null; // { at, rows }
let sharedInflight = null;
let sharedGeneration = 0;
let rpcUnavailable = false; // true = ฐานข้อมูลยังไม่มี get_stock_alert_summary (ดูด้านล่าง)

/** ล้างผลที่แชร์ไว้ (เรียกเมื่อออกจากระบบ หรือหลังแก้ยอดสต็อกถ้าต้องการให้เห็นทันที) */
export function invalidateStockAlertsCache() {
  rpcUnavailable = false;
  sharedRows = null;
  sharedInflight = null;
  sharedGeneration += 1;
}

supabase?.auth?.onAuthStateChange?.((event) => {
  if (event === 'SIGNED_OUT') invalidateStockAlertsCache();
});

async function computeAlertRows() {
  const [parts, balances] = await Promise.all([loadAllActiveParts(), loadAllBalances()]);

  const onHandByPart = new Map();
  balances.forEach((b) => {
    onHandByPart.set(b.part_id, (onHandByPart.get(b.part_id) || 0) + num(b.quantity_on_hand));
  });

  return parts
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
}

function sharedAlertRows() {
  if (sharedRows && Date.now() - sharedRows.at < SHARE_MS) return Promise.resolve(sharedRows.rows);
  if (sharedInflight) return sharedInflight;
  const generation = sharedGeneration;
  const promise = computeAlertRows()
    .then((rows) => {
      if (generation === sharedGeneration) sharedRows = { at: Date.now(), rows };
      return rows;
    })
    .finally(() => {
      if (sharedInflight === promise) sharedInflight = null;
    });
  sharedInflight = promise;
  return promise;
}

// ให้ฐานข้อมูลนับเอง (migration 20261227_stock_alert_summary.sql) — ได้แค่ตัวเลขกับ top N ไม่ต้องดึงยอดสต็อกทุกแถวมาที่เบราว์เซอร์
// ถ้ายังไม่ได้รัน migration หรือเรียกไม่สำเร็จ จะถอยกลับไปใช้วิธีเดิม (ผลลัพธ์เหมือนกัน)
async function loadViaRpc(topN) {
  if (rpcUnavailable || typeof supabase?.rpc !== 'function') return null;
  try {
    const { data, error } = await supabase.rpc('get_stock_alert_summary', { p_top: topN });
    if (error) {
      // ไม่มีฟังก์ชันในฐานข้อมูล → ไม่ลองอีกจนกว่าจะโหลดหน้าใหม่
      if (error.code === 'PGRST202' || error.code === '42883' || /get_stock_alert_summary/i.test(error.message || '')) {
        rpcUnavailable = true;
      }
      return null;
    }
    if (!data || typeof data.out_count !== 'number') return null;
    const top = (Array.isArray(data.top) ? data.top : []).map((r) => ({
      id: r.id,
      part_code: r.part_code,
      part_name: r.part_name,
      unit: r.unit,
      category: getCategoryCode({ part_code: r.part_code, 'ประเภทหลัก': r.main_type }),
      onHand: num(r.on_hand),
      min: num(r.min_stock),
      status: 'out',
    }));
    return { outCount: data.out_count, lowCount: 0, top };
  } catch {
    return null;
  }
}

/** คืน { outCount, lowCount, top } — top = สินค้าที่หมดสต็อก เรียงตามรหัสสินค้า */
export async function loadStockAlerts(topN = 5) {
  const viaRpc = await loadViaRpc(topN);
  if (viaRpc) return viaRpc;

  const rows = await sharedAlertRows();
  const outCount = rows.filter((r) => r.status === 'out').length;
  // คัดลอกแต่ละแถวที่ส่งออก กันผู้เรียกแก้ค่าแล้วกระทบอีกที่
  return { outCount, lowCount: rows.length - outCount, top: rows.slice(0, topN).map((r) => ({ ...r })) };
}
