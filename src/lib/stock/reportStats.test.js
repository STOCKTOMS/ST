import { describe, expect, it } from 'vitest';
import { topRequesters } from './reportStats.js';

const req = (id, name) => ({ requester_id: id, requester: name ? { full_name: name } : null });

describe('topRequesters', () => {
  it('นับใบเบิกต่อคน เรียงมากไปน้อย', () => {
    const rows = [req('a', 'สมชาย'), req('b', 'สมหญิง'), req('a', 'สมชาย'), req('c', 'วิชัย'), req('a', 'สมชาย'), req('b', 'สมหญิง')];
    expect(topRequesters(rows).map((r) => [r.name, r.count])).toEqual([['สมชาย', 3], ['สมหญิง', 2], ['วิชัย', 1]]);
  });

  it('จำนวนเท่ากันเรียงตามชื่อ', () => {
    const rows = [req('b', 'ขวัญ'), req('a', 'กมล')];
    expect(topRequesters(rows).map((r) => r.name)).toEqual(['กมล', 'ขวัญ']);
  });

  it('ตัดตาม limit และ limit ติดลบได้ผลว่าง', () => {
    const rows = [req('a', 'A'), req('b', 'B'), req('c', 'C')];
    expect(topRequesters(rows, 2)).toHaveLength(2);
    expect(topRequesters(rows, -1)).toEqual([]);
  });

  it('ข้ามใบที่ไม่มีผู้เบิก และรับค่า null/undefined', () => {
    expect(topRequesters([{ requester_id: null }, {}, null])).toEqual([]);
    expect(topRequesters(undefined)).toEqual([]);
  });

  it('มี id แต่ไม่มีชื่อ ใช้ "ไม่ทราบชื่อ" และเติมชื่อเมื่อพบภายหลัง', () => {
    expect(topRequesters([req('a', null)])[0].name).toBe('ไม่ทราบชื่อ');
    expect(topRequesters([req('a', null), req('a', 'สมชาย')])[0]).toMatchObject({ name: 'สมชาย', count: 2 });
  });
});
