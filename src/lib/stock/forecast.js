// คำนวณอัตราการใช้และพยากรณ์วันหมด จากประวัติ stock_transactions
// หมายเหตุ: ปรับ EXCLUDE_TYPES ให้ตรงกับค่า transaction_type จริงในฐานข้อมูล
import { supabase } from '../core/supabase.js';
import { fetchAllRows } from '../core/fetchAll.js';

const EXCLUDE_TYPES = ['adjust', 'adjustment', 'return', 'receive', 'opening']; // ไม่นับเป็น "การใช้"
const BATCH = 1000;
const MAX_ROWS = 100000;

export async function loadUsageSince(days = 90) {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  // ดึงหน้าแรกพร้อมนับจำนวนรวม แล้วดึงหน้าที่เหลือพร้อมกัน (เดิมไล่ทีละหน้า ช้าเมื่อมีหลายหมื่นแถว)
  const rows = await fetchAllRows(
    (from, to, withCount) =>
      supabase
        .from('stock_transactions')
        .select('part_id, quantity_delta, transaction_type, created_at', withCount ? { count: 'exact' } : undefined)
        .gte('created_at', since)
        .lt('quantity_delta', 0)
        .order('created_at', { ascending: true })
        .order('id')
        .range(from, to),
    { pageSize: BATCH, maxRows: MAX_ROWS }
  );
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

// ───────────────────────── พยากรณ์แบบทนค่าผิดปกติ + ตรวจการเบิกผิดปกติ ─────────────────────────
// ทุกฟังก์ชันด้านล่างเป็นฟังก์ชันล้วน (ไม่แตะเครือข่าย) ทดสอบได้ใน forecast.test.js
// rows = รายการเบิก (quantity_delta < 0) ที่กรองประเภทที่ไม่นับเป็น "การใช้" ออกแล้ว (loadUsageSince ทำให้)

const DAY_MS = 86400000;
const WEEK_MS = 7 * DAY_MS;

const sum = (a) => a.reduce((s, x) => s + x, 0);
const mean = (a) => (a.length ? sum(a) / a.length : 0);
const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** ยอดเบิกรายสัปดาห์ (เรียงเก่า → ใหม่) นับย้อนจาก now ทีละ 7 วัน สัปดาห์ล่าสุดจึงครบ 7 วันเสมอ */
export function weeklyTotals(rows, days, now = Date.now()) {
  const weeks = Math.floor(days / 7);
  const out = new Array(Math.max(weeks, 0)).fill(0);
  for (const r of rows) {
    const t = new Date(r.created_at).getTime();
    if (!Number.isFinite(t)) continue;
    const w = Math.floor(Math.max(0, now - t) / WEEK_MS); // เวลาเครื่องเร็วกว่าเซิร์ฟเวอร์เล็กน้อย → นับเป็นสัปดาห์ล่าสุด
    if (w < out.length) out[out.length - 1 - w] += Math.abs(Number(r.quantity_delta || 0));
  }
  return out;
}

/**
 * อัตราใช้ต่อวันแบบทนค่าผิดปกติ ของสินค้าหนึ่งรายการ
 * 1) ยอดรายสัปดาห์ที่สูงเกิน 2.5 เท่าของค่ากลาง (เฉพาะสัปดาห์ที่มีการเบิก) ถูกตัดลงเท่าเพดาน กันงานใหญ่ครั้งเดียวทำให้สั่งของเกิน
 * 2) ผสม 60% เฉลี่ยทั้งช่วง + 40% เฉลี่ย 2 สัปดาห์ล่าสุด เพื่อให้ตามแนวโน้มล่าสุดทัน (ต้องมีข้อมูลอย่างน้อย 4 สัปดาห์)
 */
export function robustDailyRate(rows, days, now = Date.now()) {
  const w = weeklyTotals(rows, days, now);
  if (w.length < 1) return { avgDaily: 0, spike: false, activeWeeks: 0, weeks: 0 };
  const nonZero = w.filter((x) => x > 0);
  let capped = w;
  let spike = false;
  if (nonZero.length >= 3) {
    const cap = median(nonZero) * 2.5;
    capped = w.map((x) => {
      if (x > cap) {
        spike = true;
        return cap;
      }
      return x;
    });
  }
  const baseline = mean(capped) / 7;
  const recent = w.length >= 4 ? mean(capped.slice(-2)) / 7 : baseline;
  return { avgDaily: 0.6 * baseline + 0.4 * recent, spike, activeWeeks: nonZero.length, weeks: w.length };
}

const confidenceOf = (count, activeWeeks) => (count >= 6 && activeWeeks >= 3 ? 'high' : count >= 3 ? 'medium' : 'low');

/** เหมือน summarizeUsage แต่ avgDaily เป็นค่าแบบทนค่าผิดปกติ (plainAvgDaily = ค่าเฉลี่ยเรียบแบบเดิม) + ระดับความมั่นใจ */
export function summarizeUsageRobust(rows, days, now = Date.now()) {
  const byPart = new Map();
  for (const r of rows) {
    const list = byPart.get(r.part_id);
    if (list) list.push(r);
    else byPart.set(r.part_id, [r]);
  }
  const map = new Map();
  for (const [partId, list] of byPart) {
    const total = sum(list.map((r) => Math.abs(Number(r.quantity_delta || 0))));
    const robust = robustDailyRate(list, days, now);
    map.set(partId, {
      total,
      count: list.length,
      lastAt: list[list.length - 1].created_at,
      avgDaily: robust.avgDaily,
      plainAvgDaily: total / days,
      spike: robust.spike,
      confidence: confidenceOf(list.length, robust.activeWeeks),
    });
  }
  return map;
}

/**
 * ทดสอบย้อนหลังกับข้อมูลจริงของคุณ: ใช้ข้อมูลก่อน testDays วันล่าสุดพยากรณ์ แล้วเทียบกับที่เบิกจริงใน testDays วันนั้น
 * คืน { parts, wapeOld, wapeNew, improvement } — wape = ความคลาดเคลื่อนรวม ÷ ยอดเบิกจริงรวม (ยิ่งต่ำยิ่งแม่น)
 * improvement = สัดส่วนที่วิธีใหม่คลาดเคลื่อนน้อยลง (ติดลบ = แย่กว่าเดิม) คืน null ถ้าข้อมูลน้อยเกินไป
 */
export function backtestForecast(rows, days, { testDays = 14, now = Date.now() } = {}) {
  const trainDays = days - testDays;
  if (trainDays < 28) return null;
  const split = now - testDays * DAY_MS;
  const trainFrom = split - trainDays * DAY_MS;
  const train = new Map();
  const test = new Map();
  for (const r of rows) {
    const t = new Date(r.created_at).getTime();
    if (!Number.isFinite(t) || t < trainFrom) continue;
    const target = t < split ? train : test;
    const list = target.get(r.part_id);
    if (list) list.push(r);
    else target.set(r.part_id, [r]);
  }
  let errOld = 0;
  let errNew = 0;
  let actualSum = 0;
  for (const [partId, list] of train) {
    const plain = sum(list.map((r) => Math.abs(Number(r.quantity_delta || 0)))) / trainDays;
    const robust = robustDailyRate(list, trainDays, split).avgDaily;
    const actual = sum((test.get(partId) || []).map((r) => Math.abs(Number(r.quantity_delta || 0))));
    errOld += Math.abs(plain * testDays - actual);
    errNew += Math.abs(robust * testDays - actual);
    actualSum += actual;
  }
  if (!train.size || actualSum <= 0 || errOld <= 0) return null;
  return { parts: train.size, wapeOld: errOld / actualSum, wapeNew: errNew / actualSum, improvement: (errOld - errNew) / errOld };
}

/**
 * ตรวจสินค้าที่ 7 วันล่าสุดถูกเบิกสูงผิดปกติเทียบกับรายสัปดาห์ก่อนหน้า
 * ติดธงเมื่อ: ยอด 7 วันล่าสุด > ค่าเฉลี่ย + sigma × ส่วนเบี่ยงเบนมาตรฐาน, ≥ minRatio เท่าของค่าเฉลี่ย และ ≥ minQty
 * ต้องมีประวัติอย่างน้อย 2 สัปดาห์ที่มีการเบิก (สินค้าที่เพิ่งเริ่มเบิกไม่นับเป็นผิดปกติ)
 */
export function detectUnusualUsage(rows, { now = Date.now(), baselineWeeks = 8, minQty = 5, sigma = 2.5, minRatio = 2 } = {}) {
  const byPart = new Map();
  for (const r of rows) {
    const list = byPart.get(r.part_id);
    if (list) list.push(r);
    else byPart.set(r.part_id, [r]);
  }
  const found = [];
  for (const [partId, list] of byPart) {
    const w = weeklyTotals(list, (baselineWeeks + 1) * 7, now);
    const recent = w[w.length - 1];
    const base = w.slice(0, -1);
    if (base.filter((x) => x > 0).length < 2) continue;
    const m = mean(base);
    const sd = Math.sqrt(mean(base.map((x) => (x - m) ** 2)));
    const threshold = m + sigma * sd;
    if (recent > threshold && recent >= minQty && recent >= minRatio * m) {
      found.push({ part_id: partId, recent, weeklyMean: m, threshold, ratio: m > 0 ? recent / m : Infinity });
    }
  }
  return found.sort((a, b) => b.ratio - a.ratio || b.recent - a.recent);
}
