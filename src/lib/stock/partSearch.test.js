import { describe, expect, it, vi } from 'vitest';

vi.mock('../core/supabase.js', () => ({ supabase: {} }));

const { matchesPart, matchParts, thaiPartName } = await import('./partSearch.js');

const parts = [
  { part_code: 'X-001', part_name: 'Bearing 6204' },
  { part_code: 'X-002', part_name: 'Hex Bolt M8' },
  { part_code: 'X-003', part_name: 'ปั๊มน้ำ 1HP' },
];

describe('thaiPartName', () => {
  it('แปลคำภาษาอังกฤษที่รู้จักเป็นไทย ไม่ซ้ำ', () => {
    expect(thaiPartName('Bearing 6204')).toBe('แบริ่ง');
    expect(thaiPartName('Bolt and Nut')).toBe('โบลท์ / น็อต');
    expect(thaiPartName('bearing BEARING')).toBe('แบริ่ง');
  });

  it('ไม่รู้จักหรือค่าว่างคืนข้อความว่าง', () => {
    expect(thaiPartName('Widget')).toBe('');
    expect(thaiPartName(null)).toBe('');
  });
});

describe('matchesPart', () => {
  it('ค้นจากชื่อและรหัสโดยไม่สนตัวพิมพ์', () => {
    expect(matchesPart(parts[0], 'BEARING')).toBe(true);
    expect(matchesPart(parts[0], 'x-001')).toBe(true);
    expect(matchesPart(parts[0], 'bolt')).toBe(false);
  });

  it('ค้นด้วยชื่อไทยที่แปลจากชื่ออังกฤษได้', () => {
    expect(matchesPart(parts[1], 'โบลท์')).toBe(true);
  });

  it('หลายคำต้องตรงทุกคำ', () => {
    expect(matchesPart(parts[0], 'bearing 6204')).toBe(true);
    expect(matchesPart(parts[0], 'bearing 9999')).toBe(false);
  });

  it('คำค้นว่างถือว่าตรงทุกรายการ และค่า part ที่ไม่ใช่ object ไม่ error', () => {
    expect(matchesPart(parts[0], '   ')).toBe(true);
    expect(matchesPart(null, 'bearing')).toBe(false);
  });
});

describe('matchParts', () => {
  it('คืนเฉพาะรายการที่ตรง', () => {
    expect(matchParts(parts, 'bolt')).toEqual([parts[1]]);
  });

  it('คำค้นว่างคืนอาร์เรย์ว่าง', () => {
    expect(matchParts(parts, '')).toEqual([]);
  });

  it('จำกัดจำนวนผลลัพธ์ได้ และ limit 0 ได้ว่าง', () => {
    expect(matchParts(parts, 'x-00', 2)).toHaveLength(2);
    expect(matchParts(parts, 'x-00', 0)).toEqual([]);
  });

  it('ไม่ใช่อาร์เรย์คืนอาร์เรย์ว่าง', () => {
    expect(matchParts(null, 'bolt')).toEqual([]);
  });
});

describe('loadPartSearchAliases', () => {
  it('โหลดชื่อพ้องแบบแยกไฟล์ แล้วแจ้งผู้ฟังและเพิ่มเลขเวอร์ชัน', async () => {
    const { loadPartSearchAliases, subscribePartSearch, getPartSearchVersion } = await import('./partSearch.js');
    const before = getPartSearchVersion();
    let notified = 0;
    const off = subscribePartSearch(() => { notified += 1; });
    await loadPartSearchAliases();
    await loadPartSearchAliases(); // เรียกซ้ำไม่โหลดซ้ำ
    off();
    expect(getPartSearchVersion()).toBe(before + 1);
    expect(notified).toBe(1);
    expect(matchesPart(parts[0], 'bearing')).toBe(true); // ค้นหาปกติยังใช้ได้
  });
});
