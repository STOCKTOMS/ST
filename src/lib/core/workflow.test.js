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

  it('สถานะที่ไม่รู้จักถูกจัดเป็น approval (ค่าเริ่มต้นปลอดภัย)', () => {
    expect(stage('something_new')).toBe('approval');
  });

  it('จำนวนขั้นที่ผ่านแล้ว (done) และขั้นที่กำลังรอ (current) ถูกต้อง', () => {
    const c = (status, pending = false) => classifyRequest({ status }, pending);
    expect(c('pending_department')).toMatchObject({ done: 1, current: 1 });
    expect(c('approved')).toMatchObject({ done: 2, current: 2 });
    expect(c('issued')).toMatchObject({ done: 3, current: -1 });
    expect(c('issued', true)).toMatchObject({ done: 3, current: 3 });
    expect(c('partially_returned')).toMatchObject({ done: 3, current: 3 });
    expect(c('returned')).toMatchObject({ done: 4, current: -1 });
  });

  it('ใบที่ไม่อนุมัติ/ยกเลิกถูกทำเครื่องหมายว่าหยุดแล้ว', () => {
    expect(classifyRequest({ status: 'rejected' }, false)).toMatchObject({ stopped: true, current: -1 });
    expect(classifyRequest({ status: 'cancelled' }, false)).toMatchObject({ stopped: true, current: -1 });
  });
});
