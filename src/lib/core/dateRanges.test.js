import { describe, expect, it } from 'vitest';
import { dateRangePresets } from './dateRanges.js';

const pick = (now, id) => {
  const { from, to } = dateRangePresets(now).find((p) => p.id === id);
  return [from, to];
};

describe('dateRangePresets', () => {
  it('เดือนก่อนข้ามปีได้ถูกต้อง', () => {
    expect(pick(new Date(2027, 0, 15), 'prevMonth')).toEqual(['2026-12-01', '2026-12-31']);
  });
  it('เดือนก่อนของมีนาคมจบที่สิ้นกุมภาพันธ์', () => {
    expect(pick(new Date(2028, 2, 31), 'prevMonth')).toEqual(['2028-02-01', '2028-02-29']);
  });
  it('30 วัน นับรวมวันนี้', () => {
    expect(pick(new Date(2026, 11, 17), 'last30')).toEqual(['2026-11-18', '2026-12-17']);
  });
});
