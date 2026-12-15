import { describe, expect, it, vi } from 'vitest';

// forecast.js import supabase client ซึ่งต้องมี env จริง ในเทสต์ใช้ตัวหลอก (ฟังก์ชันที่ทดสอบไม่เรียกเครือข่าย)
vi.mock('../core/supabase.js', () => ({ supabase: {} }));

const { summarizeUsage, reorderPoint, suggestedQty, daysLeft, forecastText } = await import('./forecast.js');

describe('summarizeUsage', () => {
  it('รวมจำนวนที่ใช้ต่อสินค้า นับเป็นค่าบวก และคิดเฉลี่ยต่อวัน', () => {
    const rows = [
      { part_id: 'a', quantity_delta: -5, created_at: '2026-01-01' },
      { part_id: 'a', quantity_delta: -15, created_at: '2026-01-05' },
      { part_id: 'b', quantity_delta: -3, created_at: '2026-01-02' },
    ];
    const m = summarizeUsage(rows, 10);
    expect(m.get('a')).toMatchObject({ total: 20, count: 2, avgDaily: 2, lastAt: '2026-01-05' });
    expect(m.get('b')).toMatchObject({ total: 3, count: 1 });
    expect(m.get('b').avgDaily).toBeCloseTo(0.3);
  });

  it('ไม่มีข้อมูลได้ Map ว่าง', () => {
    expect(summarizeUsage([], 90).size).toBe(0);
  });
});

describe('reorderPoint', () => {
  it('ใช้ค่าที่มากกว่าระหว่าง min_stock กับค่าที่คำนวณ (ปัดขึ้น)', () => {
    expect(reorderPoint({ avgDaily: 2.5, minStock: 5, leadTimeDays: 7, safetyDays: 3 })).toBe(25);
    expect(reorderPoint({ avgDaily: 0.1, minStock: 10, leadTimeDays: 7, safetyDays: 3 })).toBe(10);
  });

  it('min_stock ว่างถือเป็น 0', () => {
    expect(reorderPoint({ avgDaily: 0, minStock: null, leadTimeDays: 7, safetyDays: 3 })).toBe(0);
  });
});

describe('suggestedQty', () => {
  it('แนะนำจำนวนที่ต้องสั่งเพิ่ม และไม่ติดลบ', () => {
    expect(suggestedQty({ avgDaily: 2, onHand: 10, rop: 20, coverDays: 30 })).toBe(70);
    expect(suggestedQty({ avgDaily: 1, onHand: 500, rop: 5, coverDays: 30 })).toBe(0);
  });
});

describe('daysLeft / forecastText', () => {
  it('ไม่มีการใช้ พยากรณ์ไม่ได้', () => {
    expect(daysLeft(10, 0)).toBeNull();
    expect(daysLeft(10, undefined)).toBeNull();
    expect(forecastText(10, 0)).toBe('ไม่มีประวัติการเบิกพอให้พยากรณ์');
  });

  it('คำนวณจำนวนวันที่เหลือแบบปัดลง', () => {
    expect(daysLeft(10, 3)).toBe(3);
    expect(forecastText(10, 2, 'ชิ้น')).toBe('ใช้เฉลี่ยวันละ 2 ชิ้น จะหมดในอีก 5 วัน');
  });
});

const { weeklyTotals, robustDailyRate, summarizeUsageRobust, backtestForecast, detectUnusualUsage } = await import('./forecast.js');

const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);
const DAY = 86400000;
const at = (daysAgo) => new Date(NOW - daysAgo * DAY).toISOString();
// ใช้ 2 ชิ้นต่อวันสม่ำเสมอ ตั้งแต่ fromDays วันก่อน ถึง toDays วันก่อน
const steady = (partId, fromDays, toDays, perDay = 2) => {
  const rows = [];
  for (let d = fromDays; d >= toDays; d -= 1) rows.push({ part_id: partId, quantity_delta: -perDay, created_at: at(d) });
  return rows;
};

describe('weeklyTotals', () => {
  it('รวมรายสัปดาห์นับย้อนจากตอนนี้ เรียงเก่า → ใหม่ และข้ามข้อมูลนอกช่วง/วันที่เสีย', () => {
    const rows = [
      { part_id: 'a', quantity_delta: -3, created_at: at(1) },
      { part_id: 'a', quantity_delta: -4, created_at: at(8) },
      { part_id: 'a', quantity_delta: -9, created_at: at(40) }, // นอกช่วง 2 สัปดาห์
      { part_id: 'a', quantity_delta: -1, created_at: 'ไม่ใช่วันที่' },
    ];
    expect(weeklyTotals(rows, 14, NOW)).toEqual([4, 3]);
  });
});

describe('robustDailyRate', () => {
  it('ใช้สม่ำเสมอ ได้ค่าใกล้ค่าจริงเท่ากับวิธีเดิม', () => {
    const r = robustDailyRate(steady('a', 55, 0), 56, NOW);
    expect(r.avgDaily).toBeCloseTo(2, 1);
    expect(r.spike).toBe(false);
  });

  it('งานใหญ่ครั้งเดียวไม่ทำให้อัตราใช้พุ่ง', () => {
    const rows = [...steady('a', 55, 0), { part_id: 'a', quantity_delta: -400, created_at: at(30) }];
    const plain = rows.reduce((s, r) => s + Math.abs(r.quantity_delta), 0) / 56;
    const robust = robustDailyRate(rows, 56, NOW);
    expect(plain).toBeGreaterThan(8);
    expect(robust.avgDaily).toBeLessThan(3);
    expect(robust.spike).toBe(true);
  });

  it('ไม่มีข้อมูล / ช่วงสั้นกว่า 1 สัปดาห์ ไม่พัง', () => {
    expect(robustDailyRate([], 56, NOW).avgDaily).toBe(0);
    expect(robustDailyRate([], 5, NOW).avgDaily).toBe(0);
  });
});

describe('summarizeUsageRobust', () => {
  it('คืนทั้งค่าทนค่าผิดปกติ ค่าเฉลี่ยเรียบเดิม และระดับความมั่นใจ', () => {
    const rows = [...steady('a', 55, 0), { part_id: 'b', quantity_delta: -2, created_at: at(3) }];
    const m = summarizeUsageRobust(rows, 56, NOW);
    expect(m.get('a')).toMatchObject({ count: 56, confidence: 'high' });
    expect(m.get('a').plainAvgDaily).toBeCloseTo(2, 5);
    expect(m.get('b')).toMatchObject({ count: 1, confidence: 'low', total: 2 });
  });
});

describe('backtestForecast', () => {
  it('ข้อมูลที่มีงานใหญ่ปนในอดีต: วิธีใหม่คลาดเคลื่อนน้อยกว่าวิธีเดิมชัดเจน', () => {
    const rows = [];
    for (let i = 0; i < 20; i += 1) {
      const id = `p${i}`;
      rows.push(...steady(id, 59, 0, 1 + (i % 3)), { part_id: id, quantity_delta: -300, created_at: at(35) });
    }
    const r = backtestForecast(rows, 60, { now: NOW });
    expect(r.parts).toBe(20);
    expect(r.wapeNew).toBeLessThan(r.wapeOld);
    expect(r.improvement).toBeGreaterThan(0.5);
  });

  it('ข้อมูลสม่ำเสมอ วิธีใหม่ไม่แย่กว่าวิธีเดิมอย่างมีนัย', () => {
    const rows = [];
    for (let i = 0; i < 10; i += 1) rows.push(...steady(`p${i}`, 59, 0, 2));
    const r = backtestForecast(rows, 60, { now: NOW });
    // ข้อมูลสม่ำเสมอ = วิธีเดิมแทบไม่คลาดเคลื่อน (null) หรือวิธีใหม่ต่างจากเดิมไม่เกิน 10 จุดเปอร์เซ็นต์
    expect(r === null || r.wapeNew - r.wapeOld < 0.1).toBe(true);
  });

  it('ช่วงดูย้อนหลังสั้นเกินไป หรือไม่มีข้อมูล คืน null', () => {
    expect(backtestForecast(steady('a', 29, 0), 30, { now: NOW })).toBeNull();
    expect(backtestForecast([], 60, { now: NOW })).toBeNull();
  });
});

describe('detectUnusualUsage', () => {
  const base = (id) => steady(id, 62, 7, 2); // 2 ชิ้น/วัน = 14 ชิ้น/สัปดาห์ ไม่มีการเบิกใน 7 วันล่าสุด

  it('ติดธงสินค้าที่ 7 วันล่าสุดเบิกสูงกว่าปกติมาก', () => {
    const rows = [...base('a'), { part_id: 'a', quantity_delta: -60, created_at: at(2) }];
    const out = detectUnusualUsage(rows, { now: NOW });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ part_id: 'a', recent: 60 });
    expect(out[0].ratio).toBeGreaterThan(3);
  });

  it('ไม่ติดธงเมื่อสัปดาห์ล่าสุดอยู่ในระดับปกติ', () => {
    const rows = [...steady('a', 62, 0, 2)];
    expect(detectUnusualUsage(rows, { now: NOW })).toEqual([]);
  });

  it('ไม่ติดธงสินค้าที่เพิ่งเริ่มเบิก (ไม่มีประวัติเทียบ) หรือจำนวนน้อยมาก', () => {
    const fresh = [{ part_id: 'n', quantity_delta: -500, created_at: at(1) }];
    const tiny = [...steady('t', 62, 7, 0.1), { part_id: 't', quantity_delta: -3, created_at: at(1) }];
    expect(detectUnusualUsage([...fresh, ...tiny], { now: NOW })).toEqual([]);
  });

  it('เรียงตามความผิดปกติมากสุดก่อน', () => {
    const rows = [
      ...base('a'), { part_id: 'a', quantity_delta: -60, created_at: at(2) },
      ...base('b'), { part_id: 'b', quantity_delta: -200, created_at: at(2) },
    ];
    expect(detectUnusualUsage(rows, { now: NOW }).map((x) => x.part_id)).toEqual(['b', 'a']);
  });
});
