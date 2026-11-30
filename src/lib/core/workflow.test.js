import { describe, expect, it } from 'vitest';
import { classifyRequest } from './workflow.js';

const stage = (status, hasPendingReturn = false) => classifyRequest({ status }, hasPendingReturn).stage;

describe('classifyRequest', () => {
  it('ฉบับร่างและรออนุมัติทุกแบบอยู่ขั้น approval', () => {
    for (const s of ['draft', 'pending_department', 'pending_final', 'pending_approval']) {
      expect(stage(s)).toBe('approval');
    }
  });

  it('อนุมัติแล้วรอคลังจ่ายอยู่ขั้น issue', () => {
    for (const s of ['approved', 'pending_issue', 'reserved', 'waiting_stock', 'partially_issued']) {
      expect(stage(s)).toBe('issue');
    }
  });

  it('จ่ายแล้วที่ไม่มีใบคืนค้างอยู่ขั้น issued', () => {
    expect(stage('issued')).toBe('issued');
  });

  it('จ่ายแล้วที่มีใบคืนค้าง หรือรับคืนบางส่วน อยู่ขั้น return', () => {
    expect(stage('issued', true)).toBe('return');
    expect(stage('partially_returned')).toBe('return');
  });

  it('คืนครบเป็น done และไม่อนุมัติ/ยกเลิกเป็น closed', () => {
    expect(stage('returned')).toBe('done');
    expect(stage('rejected')).toBe('closed');
    expect(stage('cancelled')).toBe('closed');
  });
});
