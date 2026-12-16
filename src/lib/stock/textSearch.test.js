import { describe, expect, it } from 'vitest';
import { matchesAllTerms, searchTerms } from './textSearch.js';

const row = ['REQ-2026-0012', 'อนุมัติแล้ว', 'สมชาย ใจดี', 'ช่างเทคนิค', 'คลังสินค้า'];

describe('matchesAllTerms', () => {
  it('ไม่มีคำค้นตรงทุกรายการ', () => {
    expect(matchesAllTerms(row, '')).toBe(true);
    expect(matchesAllTerms(row, '   ')).toBe(true);
    expect(matchesAllTerms(row, undefined)).toBe(true);
  });
  it('หลายคำต้องตรงครบทุกคำ ไม่สนลำดับ', () => {
    expect(matchesAllTerms(row, 'สมชาย คลัง')).toBe(true);
    expect(matchesAllTerms(row, 'คลัง สมชาย')).toBe(true);
    expect(matchesAllTerms(row, 'สมชาย บัญชี')).toBe(false);
  });
  it('ไม่สนตัวพิมพ์เล็ก/ใหญ่ และเว้นวรรคซ้ำ', () => {
    expect(matchesAllTerms(row, 'req-2026   อนุมัติ')).toBe(true);
  });
  it('ข้ามค่าว่าง/null และไม่พังเมื่อไม่มีรายการ', () => {
    expect(matchesAllTerms([null, undefined, '', 'คลัง'], 'คลัง')).toBe(true);
    expect(matchesAllTerms(null, 'คลัง')).toBe(false);
    expect(matchesAllTerms(null, '')).toBe(true);
  });
  it('searchTerms แยกคำถูกต้อง', () => {
    expect(searchTerms('  A  b ')).toEqual(['a', 'b']);
  });
});
