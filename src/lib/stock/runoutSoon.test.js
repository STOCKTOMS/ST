import { describe, expect, it, vi } from 'vitest';

vi.mock('../core/supabase.js', () => ({ supabase: {} }));
vi.mock('./parts.js', () => ({
  loadAllActiveParts: async () => [],
  getCategoryCode: (p) => String(p.part_code).slice(0, 3),
}));

const { computeRunoutSoon } = await import('./runoutSoon.js');

const DAY = 86400000;
const NOW = Date.parse('2026-12-15T00:00:00Z');

// สร้างประวัติการเบิก: ทุกสัปดาห์เบิกรวม weeklyQty แบ่งเป็น 2 ครั้ง ย้อนหลัง weeks สัปดาห์
function usage(partId, weeklyQty, weeks = 8) {
  const rows = [];
  for (let w = 0; w < weeks; w += 1) {
    for (const d of [1, 3]) {
      rows.push({ part_id: partId, quantity_delta: -weeklyQty / 2, created_at: new Date(NOW - (w * 7 + d) * DAY).toISOString() });
    }
  }
  return rows;
}

const part = (id, extra = {}) => ({ id, part_code: `A-${String(id).padStart(4, '0')}`, part_name: `สินค้า ${id}`, unit: 'ชิ้น', min_stock: 0, ...extra });
const bal = (onHand, reserved = 0) => ({ onHand, reserved });
const run = (args) => computeRunoutSoon({ now: NOW, windowDays: 56, ...args });

describe('computeRunoutSoon', () => {
  it('หาสินค้าที่จะหมดภายในกรอบวัน และแยกวิกฤตกับใกล้หมด', () => {
    const r = run({
      parts: [part(1), part(2)],
      balances: new Map([[1, bal(10)], [2, bal(12)]]),
      usageRows: [...usage(1, 14), ...usage(2, 7)], // 2 ชิ้น/วัน และ 1 ชิ้น/วัน
    });
    expect(r.total).toBe(2);
    expect(r.critical).toBe(1);
    expect(r.items.map((x) => [x.id, x.left, x.severity])).toEqual([
      [1, 5, 'critical'], // 10 ÷ 2 = 5 วัน ≤ lead time 7 วัน
      [2, 12, 'soon'], // 12 ÷ 1 = 12 วัน
    ]);
  });

  it('แนะนำจำนวนสั่งซื้อจากจุดสั่งซื้อและจำนวนวันที่ต้องการให้พอใช้', () => {
    const r = run({ parts: [part(1)], balances: new Map([[1, bal(10)]]), usageRows: usage(1, 14) });
    // rop = ceil(2 × (7+7)) = 28, เป้า = ceil(2 × 30) + 28 = 88, สั่งเพิ่ม 88 − 10 = 78
    expect(r.items[0].qty).toBe(78);
  });

  it('ไม่รวมสินค้าที่ยังมีของเหลือเฟือ', () => {
    const r = run({ parts: [part(1)], balances: new Map([[1, bal(500)]]), usageRows: usage(1, 14) });
    expect(r.total).toBe(0);
  });

  it('ไม่รวมสินค้าที่หมดแล้ว (มีการ์ดสินค้าหมดแสดงอยู่แล้ว) และที่ของถูกจองจนไม่เหลือ', () => {
    const r = run({
      parts: [part(1), part(2)],
      balances: new Map([[1, bal(0)], [2, bal(10, 10)]]),
      usageRows: [...usage(1, 14), ...usage(2, 14)],
    });
    expect(r.total).toBe(0);
  });

  it('หักยอดจองออกก่อนคำนวณวันที่เหลือ', () => {
    const r = run({ parts: [part(1)], balances: new Map([[1, bal(30, 20)]]), usageRows: usage(1, 14) });
    expect(r.items[0]).toMatchObject({ available: 10, left: 5 });
  });

  it('ไม่พยากรณ์สินค้าที่ประวัติน้อยเกินไป (ความมั่นใจต่ำ)', () => {
    const rows = usage(1, 14, 1); // 2 รายการเท่านั้น
    const r = run({ parts: [part(1)], balances: new Map([[1, bal(5)]]), usageRows: rows });
    expect(r.total).toBe(0);
  });

  it('ไม่นับรายการเบิกที่เก่ากว่ากรอบย้อนหลัง', () => {
    const old = usage(1, 14, 8).map((x) => ({ ...x, created_at: new Date(Date.parse(x.created_at) - 200 * DAY).toISOString() }));
    const r = run({ parts: [part(1)], balances: new Map([[1, bal(5)]]), usageRows: old });
    expect(r.total).toBe(0);
  });

  it('ตัดรายการตาม topN แต่ total ยังนับครบ และเรียงหมดเร็วสุดก่อน', () => {
    const parts = [part(1), part(2), part(3)];
    const r = run({
      parts,
      balances: new Map([[1, bal(12)], [2, bal(4)], [3, bal(8)]]),
      usageRows: [...usage(1, 7), ...usage(2, 7), ...usage(3, 7)],
      topN: 2,
    });
    expect(r.total).toBe(3);
    expect(r.items.map((x) => x.id)).toEqual([2, 3]);
  });

  it('ไม่มีข้อมูลเลยก็ไม่ error', () => {
    expect(run({ parts: [], balances: new Map(), usageRows: [] })).toEqual({ total: 0, critical: 0, items: [] });
  });
});
