import { localYmd } from './localDate.js';

/** ช่วงวันที่สำเร็จรูป (นับรวมวันนี้) คืน [{ id, label, from, to }] */
export function dateRangePresets(now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth();
  const day = (yy, mm, dd) => localYmd(new Date(yy, mm, dd));
  const today = localYmd(now);
  return [
    { id: 'today', label: 'วันนี้', from: today, to: today },
    { id: 'last30', label: '30 วัน', from: day(y, m, now.getDate() - 29), to: today },
    { id: 'month', label: 'เดือนนี้', from: day(y, m, 1), to: today },
    { id: 'prevMonth', label: 'เดือนก่อน', from: day(y, m - 1, 1), to: day(y, m, 0) },
    { id: 'year', label: 'ปีนี้', from: day(y, 0, 1), to: today },
  ];
}
