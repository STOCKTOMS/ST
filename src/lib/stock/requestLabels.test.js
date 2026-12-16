import { describe, expect, it } from 'vitest';
import {
  STATUS_LABELS, STATUS_COLORS, RETURN_STATUS_LABELS, RETURN_STATUS_COLORS,
  REQUEST_STAGES, RETURN_STAGES, returnNoOf, formatDate, formatNumber, errorText, requestStageOf,
} from './requestLabels.js';

describe('ป้ายและสีสถานะ', () => {
  it('ทุกสถานะที่มีป้าย ต้องมีสีคู่กัน (ใบเบิกและใบคืน)', () => {
    expect(Object.keys(STATUS_COLORS).sort()).toEqual(Object.keys(STATUS_LABELS).sort());
    expect(Object.keys(RETURN_STATUS_COLORS).sort()).toEqual(Object.keys(RETURN_STATUS_LABELS).sort());
  });
  it('สถานะทุกตัวในปุ่มกรองใบคืนมีป้ายอยู่จริง', () => {
    for (const s of RETURN_STAGES.flatMap((x) => x.statuses)) expect(RETURN_STATUS_LABELS[s]).toBeTruthy();
  });
  it('ปุ่มกรองใบเบิกไม่มีขั้นซ้ำ และขั้น "return" นับรวมเป็น "issued"', () => {
    const keys = REQUEST_STAGES.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(requestStageOf('return')).toBe('issued');
    expect(requestStageOf('approval')).toBe('approval');
  });
});

describe('returnNoOf', () => {
  it('ใช้เลขที่ตามลำดับความสำคัญ และสำรองด้วย id 8 ตัวแรก', () => {
    expect(returnNoOf({ id: 1, return_request_no: 'R1', return_no: 'R2' })).toBe('R1');
    expect(returnNoOf({ id: 1, return_no: 'R2', document_no: 'D' })).toBe('R2');
    expect(returnNoOf({ id: 'abcdef123456' })).toBe('ใบคืน abcdef12');
  });
});

describe('ตัวช่วยแสดงผล', () => {
  it('formatDate: ว่าง/ไม่ถูกต้อง = —', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate('ไม่ใช่วันที่')).toBe('—');
    expect(formatDate('2026-12-16T01:00:00Z')).not.toBe('—');
  });
  it('formatNumber: ทศนิยมไม่เกิน 4 ตำแหน่ง ไม่ใช่ตัวเลข = —', () => {
    expect(formatNumber('1234.56789')).toMatch(/1,?234\.5679/);
    expect(formatNumber('abc')).toBe('—');
    expect(formatNumber(undefined)).toBe('—');
  });
  it('errorText: ใช้ข้อความ error หรือข้อความสำรอง', () => {
    expect(errorText({ message: 'boom' })).toBe('boom');
    expect(errorText(null)).toBe('เกิดข้อผิดพลาด กรุณาลองใหม่');
  });
});
