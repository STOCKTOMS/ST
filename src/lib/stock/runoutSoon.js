// สินค้าที่ "ยังมีของ แต่คาดว่าจะหมดเร็ว ๆ นี้" จากอัตราการเบิกจริง
// ใช้ฟังก์ชันพยากรณ์เดิมใน forecast.js (ตัดงานใหญ่ครั้งเดียว + ถ่วงน้ำหนักช่วงล่าสุด) ไม่คิดสูตรใหม่
// - ส่วนคำนวณ (computeRunoutSoon) เป็นฟังก์ชันล้วน ทดสอบได้ใน runoutSoon.test.js
// - ส่วนโหลดข้อมูล (loadRunoutSoon) อ่านได้เฉพาะ admin / store_head ตาม RLS ของ stock_balances
import { supabase } from '../core/supabase.js';
import { fetchAllRows } from '../core/fetchAll.js';
import { loadAllActiveParts, getCategoryCode } from './parts.js';
import { loadUsageSince, summarizeUsageRobust, reorderPoint, suggestedQty, daysLeft } from './forecast.js';

const num = (v) => Number(v || 0);

export const RUNOUT_DEFAULTS = {
  windowDays: 60, // ดูประวัติการเบิกย้อนหลังกี่วัน
  horizonDays: 14, // แสดงสินค้าที่คาดว่าจะหมดภายในกี่วัน
  leadTimeDays: 7, // เวลารอของเข้า (ใช้แยกสถานะ "วิกฤต" = หมดก่อนของใหม่มาถึง)
  safetyDays: 7,
  coverDays: 30, // ต้องการให้ของพอใช้กี่วันหลังสั่งซื้อ (ใช้คำนวณจำนวนที่แนะนำ)
  topN: 5,
};

/**
 * parts: [{ id, part_code, part_name, unit, min_stock }]
 * balances: Map(part_id -> { onHand, reserved })
 * usageRows: รายการเบิก (quantity_delta < 0) ที่กรองประเภทที่ไม่นับเป็น "การใช้" แล้ว
 * คืน { total, critical, items } — items เรียงจากหมดเร็วสุด ตัดเหลือ topN
 * ข้ามสินค้าที่หมดแล้ว (มีการ์ด "สินค้าหมด" แสดงอยู่) และสินค้าที่ประวัติน้อยเกินไปจนพยากรณ์ไม่น่าเชื่อถือ
 */
export function computeRunoutSoon({ parts, balances, usageRows, now = Date.now(), ...opts }) {
  const o = { ...RUNOUT_DEFAULTS, ...opts };
  const cutoff = now - o.windowDays * 86400000;
  const recent = usageRows.filter((r) => new Date(r.created_at).getTime() >= cutoff);
  const usage = summarizeUsageRobust(recent, o.windowDays, now);

  const found = [];
  for (const p of parts) {
    const u = usage.get(p.id);
    if (!u || !(u.avgDaily > 0) || u.confidence === 'low') continue;

    const bal = balances.get(p.id) || { onHand: 0, reserved: 0 };
    const available = num(bal.onHand) - num(bal.reserved);
    if (available <= 0) continue;

    const left = daysLeft(available, u.avgDaily);
    if (left == null || left > o.horizonDays) continue;

    const rop = reorderPoint({ avgDaily: u.avgDaily, minStock: p.min_stock, leadTimeDays: o.leadTimeDays, safetyDays: o.safetyDays });
    found.push({
      id: p.id,
      part_code: p.part_code,
      part_name: p.part_name,
      unit: p.unit,
      category: getCategoryCode(p),
      available,
      avgDaily: u.avgDaily,
      left,
      confidence: u.confidence,
      spike: Boolean(u.spike),
      severity: left <= o.leadTimeDays ? 'critical' : 'soon',
      qty: Math.max(1, suggestedQty({ avgDaily: u.avgDaily, onHand: available, rop, coverDays: o.coverDays })),
    });
  }

  found.sort((a, b) => a.left - b.left || b.avgDaily - a.avgDaily || String(a.part_code).localeCompare(String(b.part_code), 'th', { numeric: true }));
  return {
    total: found.length,
    critical: found.filter((x) => x.severity === 'critical').length,
    items: found.slice(0, o.topN),
  };
}

async function loadBalanceMap() {
  const rows = await fetchAllRows(
    (from, to, withCount) =>
      supabase
        .from('stock_balances')
        .select('part_id, quantity_on_hand, quantity_reserved', withCount ? { count: 'exact' } : undefined)
        .order('part_id').order('warehouse_id').order('location_id')
        .range(from, to),
    { pageSize: 1000, maxRows: 50000, strict: true }
  );
  const map = new Map();
  for (const b of rows) {
    const c = map.get(b.part_id) || { onHand: 0, reserved: 0 };
    c.onHand += num(b.quantity_on_hand);
    c.reserved += num(b.quantity_reserved);
    map.set(b.part_id, c);
  }
  return map;
}

// ดึงประวัติการเบิกหลายหมื่นแถว จึงเก็บผลไว้ชั่วคราว กด "รีเฟรช" ถี่ ๆ ไม่ต้องโหลดซ้ำ
const CACHE_MS = 60 * 1000;
let cache = null; // { at, key, value }
let inflight = null; // { key, promise }

export function invalidateRunoutCache() {
  cache = null;
  inflight = null;
}

supabase?.auth?.onAuthStateChange?.((event) => {
  if (event === 'SIGNED_OUT') invalidateRunoutCache();
});

export async function loadRunoutSoon(opts = {}) {
  const o = { ...RUNOUT_DEFAULTS, ...opts };
  const key = JSON.stringify(o);
  if (cache && cache.key === key && Date.now() - cache.at < CACHE_MS) return cache.value;
  if (inflight && inflight.key === key) return inflight.promise;

  const promise = Promise.all([loadAllActiveParts(), loadBalanceMap(), loadUsageSince(o.windowDays)])
    .then(([parts, balances, usageRows]) => {
      const value = computeRunoutSoon({ parts, balances, usageRows, ...o });
      if (inflight?.promise === promise) cache = { at: Date.now(), key, value };
      return value;
    })
    .finally(() => {
      if (inflight?.promise === promise) inflight = null;
    });
  inflight = { key, promise };
  return promise;
}
