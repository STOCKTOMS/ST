import { describe, it, expect } from 'vitest';
import { makeQuickFilters, sortPeople } from './peopleQuick.js';

describe('peopleQuick', () => {
  it('กรองรายการที่ต้องจัดการ ไม่นับคนปิดใช้งานเป็นงานค้าง', () => {
    const [, noLogin, noLine] = makeQuickFilters(() => null);
    expect(noLogin.match({ isDirectoryOnly: true })).toBe(true);
    expect(noLogin.match({ isDirectoryOnly: true, is_active: false })).toBe(false);
    expect(noLine.match({ isDirectoryOnly: true })).toBe(false);
  });
  it('พบชื่อซ้ำโดยไม่สนช่องว่างเกิน', () => {
    const people = [{ full_name: 'ก  ข' }, { full_name: 'ก ข' }, { full_name: 'ค' }];
    const dup = makeQuickFilters(() => null, people).find((f) => f.key === 'dupName');
    expect(people.filter(dup.match)).toHaveLength(2);
  });
  it('เรียงรหัสแบบตัวเลข และคนไม่มีรหัสอยู่ท้าย', () => {
    const list = [{ full_name: 'ก' }, { full_name: 'ข', employee_code: '10' }, { full_name: 'ค', employee_code: '2' }];
    expect(sortPeople(list, 'code').map((p) => p.full_name)).toEqual(['ค', 'ข', 'ก']);
  });
});
