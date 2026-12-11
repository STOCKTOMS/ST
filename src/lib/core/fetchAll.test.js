import { describe, expect, it, vi } from 'vitest';
import { fetchAllRows } from './fetchAll.js';

// จำลองตารางที่มี n แถว: คืนแถวตามช่วง range และ count (เมื่อขอ)
function fakeTable(n, { failAt = null, countMissing = false } = {}) {
  const calls = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const build = async (from, to, withCount) => {
    calls.push({ from, to, withCount });
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight -= 1;
    if (failAt === from) return { data: null, error: new Error('boom') };
    const data = [];
    for (let i = from; i <= Math.min(to, n - 1); i += 1) data.push({ id: i });
    return { data, error: null, count: withCount && !countMissing ? n : undefined };
  };
  return { build, calls, maxInFlight: () => maxInFlight };
}

describe('fetchAllRows', () => {
  it('ตารางเล็กกว่า 1 หน้า: ยิงครั้งเดียว', async () => {
    const t = fakeTable(10);
    const rows = await fetchAllRows(t.build, { pageSize: 100 });
    expect(rows).toHaveLength(10);
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0].withCount).toBe(true);
  });

  it('หลายหน้า: ได้ครบทุกแถว เรียงตามเดิม ไม่ซ้ำ', async () => {
    const t = fakeTable(2350);
    const rows = await fetchAllRows(t.build, { pageSize: 1000 });
    expect(rows).toHaveLength(2350);
    expect(rows.map((r) => r.id)).toEqual([...Array(2350).keys()]);
    expect(t.calls.filter((c) => c.withCount)).toHaveLength(1); // ขอ count เฉพาะหน้าแรก
  });

  it('หน้าที่เหลือถูกดึงพร้อมกัน ไม่ต่อคิว', async () => {
    const t = fakeTable(5000);
    await fetchAllRows(t.build, { pageSize: 1000, concurrency: 5 });
    expect(t.maxInFlight()).toBeGreaterThan(1);
    expect(t.maxInFlight()).toBeLessThanOrEqual(5);
  });

  it('จำนวนแถวพอดีกับขนาดหน้า: ไม่พลาดและไม่ซ้ำ', async () => {
    const t = fakeTable(2000);
    const rows = await fetchAllRows(t.build, { pageSize: 1000 });
    expect(rows).toHaveLength(2000);
  });

  it('ไม่ได้ count กลับมา: ถอยไปไล่ทีละหน้า แต่ผลลัพธ์ถูกต้อง', async () => {
    const t = fakeTable(2350, { countMissing: true });
    const rows = await fetchAllRows(t.build, { pageSize: 1000 });
    expect(rows).toHaveLength(2350);
    expect(t.maxInFlight()).toBe(1);
  });

  it('ข้อมูลเพิ่มขึ้นระหว่างโหลด (count เก่ากว่าความจริง): ไล่ต่อจนครบ', async () => {
    let n = 2000;
    const build = async (from, to, withCount) => {
      const data = [];
      for (let i = from; i <= Math.min(to, n - 1); i += 1) data.push({ id: i });
      if (withCount) n = 2500; // มีแถวเพิ่มหลังนับ
      return { data, error: null, count: withCount ? 2000 : undefined };
    };
    const rows = await fetchAllRows(build, { pageSize: 1000 });
    expect(rows).toHaveLength(2500);
  });

  it('หน้าใดหน้าหนึ่ง error: โยน error ออกมา', async () => {
    const t = fakeTable(3500, { failAt: 2000 });
    await expect(fetchAllRows(t.build, { pageSize: 1000 })).rejects.toThrow('boom');
  });

  it('เกิน maxRows: หยุดที่เพดาน', async () => {
    const t = fakeTable(10000);
    const rows = await fetchAllRows(t.build, { pageSize: 1000, maxRows: 3000 });
    expect(rows).toHaveLength(3000);
  });
});

describe('fetchAllRows (error หน้าแรก)', () => {
  it('โยน error ทันที', async () => {
    const build = vi.fn(async () => ({ data: null, error: new Error('rls') }));
    await expect(fetchAllRows(build)).rejects.toThrow('rls');
    expect(build).toHaveBeenCalledTimes(1);
  });
});
