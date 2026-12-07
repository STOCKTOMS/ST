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
