import { describe, expect, it } from 'vitest';
import {
  buildRequestFlow,
  countRequestStages,
  filterRequests,
  indexRequestsById,
  requestStatusOptions,
  countReturnStages,
  returnStatusOptions,
  filterReturns,
  makeRelatedToMe,
  mergeBlankReturns,
} from './requestHistoryView.js';

const req = (id, status, extra = {}) => ({ id, status, request_no: `R-${id}`, ...extra });
const ret = (id, status, extra = {}) => ({ id, status, request_id: null, created_at: '2026-01-01', ...extra });

describe('buildRequestFlow / countRequestStages', () => {
  const requests = [
    req('a', 'pending_department'),
    req('b', 'pending_issue'),
    req('c', 'issued'),
    req('d', 'issued'),
    req('e', 'returned'),
    req('f', 'rejected'),
  ];

  it('จัดขั้นตามสถานะ และใบเบิกที่จ่ายแล้วแต่มีใบคืนค้างรอเป็นขั้น "return"', () => {
    const flow = buildRequestFlow(requests, [ret('r1', 'pending', { request_id: 'd' })]);
    expect(flow.a.stage).toBe('approval');
    expect(flow.b.stage).toBe('issue');
    expect(flow.c.stage).toBe('issued');
    expect(flow.d.stage).toBe('return');
    expect(flow.e.stage).toBe('done');
    expect(flow.f).toMatchObject({ stage: 'closed', stopped: true });
  });

  it('ใบคืนเปล่า (_blank) และใบคืนที่เสร็จแล้วไม่ทำให้ใบเบิกกลายเป็นขั้นรับคืน', () => {
    const flow = buildRequestFlow(requests, [
      ret('r1', 'pending', { request_id: 'c', _blank: true }),
      ret('r2', 'received', { request_id: 'd' }),
    ]);
    expect(flow.c.stage).toBe('issued');
    expect(flow.d.stage).toBe('issued');
  });

  it('pending_approval ของใบคืนก็นับว่าค้างรอ', () => {
    expect(buildRequestFlow(requests, [ret('r', 'pending_approval', { request_id: 'c' })]).c.stage).toBe('return');
  });

  it('นับตามขั้นของปุ่มกรอง โดยขั้น "return" นับรวมเป็น "issued"', () => {
    const flow = buildRequestFlow(requests, [ret('r1', 'pending', { request_id: 'd' })]);
    expect(countRequestStages(flow)).toEqual({ approval: 1, issue: 1, issued: 2, done: 1, closed: 1 });
  });

  it('ไม่มีข้อมูล → ว่าง', () => {
    expect(buildRequestFlow([], [])).toEqual({});
    expect(countRequestStages({})).toEqual({});
  });
});

describe('filterRequests', () => {
  const requests = [
    req('a', 'pending_department', { requester: { full_name: 'สมชาย ใจดี', position: 'ช่าง' }, department: { name: 'คลัง' }, job_name: 'ซ่อมปั๊ม' }),
    req('b', 'issued', { requester: { full_name: 'สมหญิง' }, department: { name: 'ผลิต' }, customer_name: 'บริษัท เอ' }),
    req('c', 'issued', { requester: { full_name: 'ประยุทธ' }, department: { name: 'คลัง' } }),
  ];
  const flowById = buildRequestFlow(requests, []);
  const run = (o = {}) =>
    filterRequests({ requests, flowById, search: '', statusFilter: 'all', stageFilter: 'all', ...o }).map((r) => r.id);

  it('ไม่กรอง = ทั้งหมด', () => expect(run()).toEqual(['a', 'b', 'c']));
  it('กรองตามสถานะ', () => expect(run({ statusFilter: 'issued' })).toEqual(['b', 'c']));
  it('กรองตามขั้น', () => expect(run({ stageFilter: 'approval' })).toEqual(['a']));
  it('ค้นหลายคำ ลำดับไม่สำคัญ (ชื่อ + แผนก)', () => {
    expect(run({ search: 'คลัง สมชาย' })).toEqual(['a']);
    expect(run({ search: 'สมชาย คลัง' })).toEqual(['a']);
  });
  it('ค้นจากเลขที่ใบเบิก ชื่องาน ลูกค้า และป้ายสถานะภาษาไทย', () => {
    expect(run({ search: 'R-b' })).toEqual(['b']);
    expect(run({ search: 'ซ่อมปั๊ม' })).toEqual(['a']);
    expect(run({ search: 'บริษัท เอ' })).toEqual(['b']);
    expect(run({ search: 'รออนุมัติจากแผนก' })).toEqual(['a']);
  });
  it('รวมเงื่อนไขทุกตัว (AND)', () => {
    expect(run({ statusFilter: 'issued', search: 'คลัง' })).toEqual(['c']);
    expect(run({ statusFilter: 'issued', stageFilter: 'approval' })).toEqual([]);
  });
  it('ใบเบิกที่ไม่มีข้อมูลขั้น (ไม่อยู่ใน flowById) ไม่หลุดเข้ากรองขั้น', () => {
    expect(filterRequests({ requests, flowById: {}, search: '', statusFilter: 'all', stageFilter: 'issued' })).toEqual([]);
  });
});

describe('ตัวเลือกสถานะ', () => {
  it('ใบเบิก: เฉพาะสถานะที่มีจริง เรียงตามลำดับที่กำหนด ไม่ซ้ำ ข้ามค่าว่าง/สถานะแปลก', () => {
    const rows = [req('1', 'issued'), req('2', 'draft'), req('3', 'issued'), req('4', ''), req('5', 'unknown')];
    expect(requestStatusOptions(rows)).toEqual(['draft', 'issued']);
  });
  it('ใบคืน: เฉพาะที่มีจริงตามลำดับที่กำหนด', () => {
    const rows = [ret('1', 'received'), ret('2', 'pending'), ret('3', 'received')];
    expect(returnStatusOptions(rows)).toEqual(['pending', 'received']);
  });
});

describe('ใบคืนของ: นับและกรอง', () => {
  const requests = [
    req('a', 'issued', { requester: { full_name: 'สมชาย' }, department: { name: 'คลัง' } }),
    req('b', 'issued', { requester: { full_name: 'สมหญิง' }, department: { name: 'ผลิต' } }),
  ];
  const requestById = indexRequestsById(requests);
  const returns = [
    ret('1', 'pending_approval', { request_id: 'a', return_request_no: 'RT-1', reason: 'เหลือใช้' }),
    ret('2', 'pending', { request_id: 'b', return_request_no: 'RT-2' }),
    ret('3', 'received', { request_id: 'a', return_request_no: 'RT-3' }),
    ret('4', 'rejected', { request_id: 'b', return_request_no: 'RT-4' }),
    ret('5', 'approval_rejected', { _blank: true, return_no: 'BL-5', requesterName: 'ปิยะ', departmentName: 'ซ่อมบำรุง' }),
  ];
  const run = (o = {}) =>
    filterReturns({ returnHeaders: returns, requestById, search: '', returnStageFilter: 'all', returnStatusFilter: 'all', ...o }).map((h) => h.id);

  it('นับตามขั้นของใบคืน (ไม่รับคืนรวมหลายสถานะ)', () => {
    expect(countReturnStages(returns)).toEqual({ approval: 1, receive: 1, done: 1, closed: 2 });
  });
  it('กรองตามขั้นและสถานะ', () => {
    expect(run({ returnStageFilter: 'closed' })).toEqual(['4', '5']);
    expect(run({ returnStatusFilter: 'received' })).toEqual(['3']);
    expect(run({ returnStageFilter: 'closed', returnStatusFilter: 'rejected' })).toEqual(['4']);
    expect(run({ returnStageFilter: 'no-such-stage' })).toEqual(['1', '2', '3', '4', '5']);
  });
  it('ค้นจากเลขใบคืน เลขใบเบิกที่อ้างอิง ผู้เบิก/แผนกของใบเบิก และเหตุผล', () => {
    expect(run({ search: 'RT-2' })).toEqual(['2']);
    expect(run({ search: 'R-a' })).toEqual(['1', '3']);
    expect(run({ search: 'สมหญิง' })).toEqual(['2', '4']);
    expect(run({ search: 'เหลือใช้' })).toEqual(['1']);
  });
  it('ใบคืนเปล่า: ค้นด้วย "ใบคืนของเปล่า" ชื่อผู้ขอ และแผนกที่เก็บในใบเอง (ไม่ใช้ข้อมูลใบเบิก)', () => {
    expect(run({ search: 'ใบคืนของเปล่า' })).toEqual(['5']);
    expect(run({ search: 'ปิยะ' })).toEqual(['5']);
    expect(run({ search: 'ซ่อมบำรุง' })).toEqual(['5']);
  });
  it('ค้นจากป้ายสถานะภาษาไทย', () => {
    expect(run({ search: 'รอคลังตรวจรับ' })).toEqual(['2']);
  });
});

describe('makeRelatedToMe (ผู้อนุมัติล้วนเห็นเฉพาะใบคืนที่เกี่ยวกับตัวเอง)', () => {
  const departmentByRequest = new Map([['r1', 'D1'], ['r2', 'D2']]);
  const make = (o = {}) =>
    makeRelatedToMe({ restrict: true, currentUserId: 'me', myDepartmentId: 'D1', departmentByRequest, ...o });

  it('ไม่จำกัดสิทธิ์ = เห็นทั้งหมด แม้ไม่มี user id', () => {
    const f = make({ restrict: false, currentUserId: '' });
    expect(f({ requester_id: 'other', request_id: 'r2' })).toBe(true);
  });
  it('จำกัดสิทธิ์แต่ไม่มี user id = ไม่เห็นอะไรเลย (ปลอดภัยไว้ก่อน)', () => {
    const f = make({ currentUserId: '' });
    expect(f({ requester_id: 'me', request_id: 'r1' })).toBe(false);
  });
  it('เห็นใบที่ตัวเองเป็นผู้ขอคืน / ผู้สร้าง / ผู้อนุมัติ แม้อยู่คนละแผนก', () => {
    const f = make();
    expect(f({ requester_id: 'me', request_id: 'r2' })).toBe(true);
    expect(f({ created_by: 'me', request_id: 'r2' })).toBe(true);
    expect(f({ approval_by: 'me', request_id: 'r2' })).toBe(true);
  });
  it('เห็นใบคืนของใบเบิกในแผนกตัวเอง แต่ไม่เห็นของแผนกอื่น', () => {
    const f = make();
    expect(f({ requester_id: 'x', request_id: 'r1' })).toBe(true);
    expect(f({ requester_id: 'x', request_id: 'r2' })).toBe(false);
  });
  it('ใบคืนเปล่าใช้แผนกที่เก็บในใบเอง ไม่ดูจากใบเบิก', () => {
    const f = make();
    expect(f({ _blank: true, department_id: 'D1', request_id: 'r2' })).toBe(true);
    expect(f({ _blank: true, department_id: 'D2', request_id: 'r1' })).toBe(false);
  });
  it('ไม่รู้แผนกของตัวเอง (ไม่มีข้อมูลโปรไฟล์) → ไม่เห็นใบของคนอื่น แม้แผนกของใบเป็น null เหมือนกัน', () => {
    const f = make({ myDepartmentId: null });
    expect(f({ requester_id: 'x', request_id: 'unknown' })).toBe(false);
    expect(f({ _blank: true, department_id: null })).toBe(false);
  });
});

describe('mergeBlankReturns', () => {
  it('รวมแล้วเรียงใหม่สุดก่อน และไม่แก้ลิสต์เดิม', () => {
    const a = [ret('1', 'pending', { created_at: '2026-01-02' }), ret('2', 'pending', { created_at: '2026-01-05' })];
    const b = [ret('3', 'pending', { created_at: '2026-01-04' })];
    const merged = mergeBlankReturns(a, b);
    expect(merged.map((h) => h.id)).toEqual(['2', '3', '1']);
    expect(a.map((h) => h.id)).toEqual(['1', '2']);
  });
});
