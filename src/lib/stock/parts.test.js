import { beforeEach, describe, expect, it, vi } from 'vitest';

// จำลอง supabase: นับจำนวนครั้งที่ยิงตาราง parts
let partsRequests = 0;
let tableRows = [];
let failNext = null;

function makeQuery(table) {
  const q = {
    _range: [0, 999],
    select() { return q; },
    eq() { return q; },
    order() { return q; },
    range(from, to) { q._range = [from, to]; return q; },
    update() { return { eq: async () => ({ error: null }) }; },
    then(resolve, reject) {
      return Promise.resolve().then(async () => {
        if (table === 'parts') partsRequests += 1;
        await new Promise((r) => setTimeout(r, 5));
        if (failNext) { const e = failNext; failNext = null; return { data: null, error: e }; }
        const [from, to] = q._range;
        return { data: tableRows.slice(from, to + 1), error: null, count: tableRows.length };
      }).then(resolve, reject);
    },
  };
  return q;
}

vi.mock('../core/supabase.js', () => ({ supabase: { from: (t) => makeQuery(t) } }));

const parts = await import('./parts.js');

beforeEach(() => {
  partsRequests = 0;
  failNext = null;
  tableRows = Array.from({ length: 30 }, (_, i) => ({ id: i, part_code: `AA-BB${String(i).padStart(4, '0')}`, part_name: `P${i}` }));
  parts.invalidatePartsCache();
});

describe('loadAllActiveParts (แคชกลาง)', () => {
  it('เรียกซ้ำ: ยิงฐานข้อมูลครั้งเดียว', async () => {
    const a = await parts.loadAllActiveParts();
    const b = await parts.loadAllActiveParts();
    expect(a).toHaveLength(30);
    expect(b).toHaveLength(30);
    expect(partsRequests).toBe(1);
  });

  it('เรียกพร้อมกันหลายหน้า: ยิงครั้งเดียว', async () => {
    const results = await Promise.all([parts.loadAllActiveParts(), parts.loadAllActiveParts(), parts.loadAllActiveParts()]);
    expect(results.every((r) => r.length === 30)).toBe(true);
    expect(partsRequests).toBe(1);
  });

  it('คืนอาร์เรย์ใหม่ทุกครั้ง: หน้าหนึ่งเรียง/แก้ไม่กระทบอีกหน้า', async () => {
    const a = await parts.loadAllActiveParts();
    a.reverse();
    a.pop();
    const b = await parts.loadAllActiveParts();
    expect(b).toHaveLength(30);
    expect(b[0].id).toBe(0);
  });

  it('ตัวสินค้าชิ้นเดิมถูกใช้ร่วมกัน (ให้แคชค้นหาใน partSearch ทำงานต่อได้)', async () => {
    const a = await parts.loadAllActiveParts();
    const b = await parts.loadAllActiveParts();
    expect(a[3]).toBe(b[3]);
  });

  it('force / invalidate: โหลดใหม่', async () => {
    await parts.loadAllActiveParts();
    await parts.loadAllActiveParts({ force: true });
    expect(partsRequests).toBe(2);
    parts.invalidatePartsCache();
    await parts.loadAllActiveParts();
    expect(partsRequests).toBe(3);
  });

  it('หมดอายุ (60 วินาที): โหลดใหม่', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      await parts.loadAllActiveParts();
      vi.setSystemTime(Date.now() + 61_000);
      await parts.loadAllActiveParts();
      expect(partsRequests).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('โหลดล้มเหลว: ไม่จำผลที่พัง ครั้งต่อไปลองใหม่ได้', async () => {
    failNext = new Error('network');
    await expect(parts.loadAllActiveParts()).rejects.toThrow('network');
    const ok = await parts.loadAllActiveParts();
    expect(ok).toHaveLength(30);
  });

  it('ล้างแคชระหว่างโหลด: ผลที่เริ่มก่อนล้างไม่ถูกเก็บเป็นแคช', async () => {
    const pending = parts.loadAllActiveParts();
    parts.invalidatePartsCache();
    await pending;
    await parts.loadAllActiveParts();
    expect(partsRequests).toBe(2);
  });

  it('แก้ Min/Max สำเร็จ: ล้างแคชให้อัตโนมัติ', async () => {
    await parts.loadAllActiveParts();
    await parts.updatePartLevels(1, 5, 10);
    await parts.loadAllActiveParts();
    expect(partsRequests).toBe(2);
  });
});
