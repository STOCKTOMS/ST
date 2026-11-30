// คำนวณอัตราการใช้และพยากรณ์วันหมด จากประวัติ stock_transactions
// หมายเหตุ: ปรับ EXCLUDE_TYPES ให้ตรงกับค่า transaction_type จริงในฐานข้อมูล
import { supabase } from '../core/supabase.js';

const EXCLUDE_TYPES = ['adjust', 'adjustment', 'return', 'receive', 'opening']; // ไม่นับเป็น "การใช้"
const BATCH = 1000;
const MAX_ROWS = 100000;

export async function loadUsageSince(days = 90) {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const rows = [];
  for (let from = 0; from < MAX_ROWS; from += BATCH) {
    const { data, error } = await supabase
      .from('stock_transactions')
      .select('part_id, quantity_delta, transaction_type, created_at')
      .gte('created_at', since)
      .lt('quantity_delta', 0)
      .order('created_at', { ascending: true })
      .range(from, from + BATCH - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if ((data ?? []).length < BATCH) break;
  }
  return rows.filter((r) => !EXCLUDE_TYPES.includes(String(r.transaction_type || '').toLowerCase()));
}

/** คืน Map(part_id -> { total, avgDaily, count, lastAt }) */
export function summarizeUsage(rows, days) {
  const map = new Map();
  for (const r of rows) {
    const cur = map.get(r.part_id) || { total: 0, count: 0, lastAt: null };
    cur.total += Math.abs(Number(r.quantity_delta || 0));
    cur.count += 1;
    cur.lastAt = r.created_at;
    map.set(r.part_id, cur);
  }
  for (const v of map.values()) v.avgDaily = v.total / days;
  return map;
}

/** จุดสั่งซื้อ = ใช้เฉลี่ย/วัน x (lead time + วันสำรอง) ถ้าสินค้ามี min_stock ใช้ค่าที่มากกว่า */
export function reorderPoint({ avgDaily, minStock, leadTimeDays, safetyDays }) {
  const calc = avgDaily * (leadTimeDays + safetyDays);
  return Math.max(Number(minStock || 0), Math.ceil(calc));
}

export function suggestedQty({ avgDaily, onHand, rop, coverDays }) {
  const target = Math.ceil(avgDaily * coverDays) + rop;
  return Math.max(0, target - onHand);
}

export function daysLeft(onHand, avgDaily) {
  if (!avgDaily || avgDaily <= 0) return null; // ไม่มีการใช้ พยากรณ์ไม่ได้
  return Math.floor(onHand / avgDaily);
}

export function forecastText(onHand, avgDaily, unit = '') {
  const d = daysLeft(onHand, avgDaily);
  if (d == null) return 'ไม่มีประวัติการเบิกพอให้พยากรณ์';
  const avg = avgDaily >= 10 ? Math.round(avgDaily) : Number(avgDaily.toFixed(1));
  return `ใช้เฉลี่ยวันละ ${avg} ${unit} จะหมดในอีก ${d} วัน`;
}
