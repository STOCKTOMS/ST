import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ทดสอบส่วนโหลดข้อมูลของ exportForms.js (loadReturnDocument, loadBlankReturnDocument, loadRequestModelByRef)
// และ export*Xlsx โดยจำลอง supabase แยกตามตาราง/ฟังก์ชัน ไม่แก้โค้ดในไฟล์

const h = vi.hoisted(() => ({
  from: () => ({ data: null, error: null }),
  rpc: () => ({ data: [], error: null }),
  saved: [],
  loadRequestDocument: vi.fn(),
}));

vi.mock('../core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  return {
    supabase: {
      from: (table) => queryBuilder((state) => Promise.resolve(h.from(table, state))),
      rpc: (fn, args) => Promise.resolve(h.rpc(fn, args)),
    },
  };
});

vi.mock('../../components/request/RequestDocument.jsx', async (importOriginal) => ({
  ...(await importOriginal()),
  loadRequestDocument: (...args) => h.loadRequestDocument(...args),
}));

vi.mock('./excel.js', async (importOriginal) => ({
  ...(await importOriginal()),
  saveWorkbook: async (wb, name) => { h.saved.push({ wb, name }); },
}));

import {
  exportBlankReturnXlsx,
  exportReturnRequestXlsx,
  exportStockRequestXlsx,
  loadBlankReturnDocument,
  loadRequestModelByRef,
  loadReturnDocument,
} from './exportForms.js';

const PNG = 'data:image/png;base64,AAAA';
const PNG2 = 'data:image/png;base64,BBBB';
const PNG3 = 'data:image/png;base64,CCCC';

const eqValue = (state, column) => state.filters.find(([m, c]) => m === 'eq' && c === column)?.[2];

/** ฐานข้อมูลจำลอง: ใส่ข้อมูลทับบางส่วนได้ และบันทึกการเรียกไว้ใน calls */
function fakeDb(over = {}) {
  const calls = [];
  const db = {
    header: { id: 'rr1', request_id: 'q1', requester_id: 'u1', status: 'approved', approval_by: 'a1', approval_signature_data: PNG2, requester_signature_data: PNG, return_request_no: 'RR-1', reason: 'เหลือใช้', created_at: '2026-12-10T00:00:00Z' },
    headerList: null, // ผลของการค้นด้วย request_id
    request: { id: 'q1', request_no: 'REQ-1', requester_id: 'u1', requester_signature_data: PNG3, job_name: 'งาน A', requester: { user_id: 'u1', full_name: 'สมชาย', position: 'ช่าง' }, department: { name: 'ซ่อมบำรุง' } },
    lines: [{ request_item_id: 'i1', quantity: 2 }],
    items: [{ id: 'i1', description: 'น็อต M8', quantity_issued: 5, part: { part_code: 'P1', part_name: 'น็อต', unit: 'ตัว' } }],
    profiles: { u1: { user_id: 'u1', full_name: 'สมชาย', position: 'ช่าง' }, a1: { user_id: 'a1', full_name: 'หัวหน้า', position: 'หน.' }, w1: { user_id: 'w1', full_name: 'คลัง', position: 'คลัง' } },
    signatures: {},
    rpc: {},
    errors: {},
    slip: null,
    department: { name: 'แผนกคืน' },
    ...over,
  };
  h.from = (table, state) => {
    calls.push({ table, filters: state.filters });
    const err = db.errors[table];
    if (err) return { data: db.errorKeepsData ? db.request : null, error: err };
    switch (table) {
      case 'stock_return_requests':
        if (eqValue(state, 'id')) return { data: db.header, error: null };
        return { data: db.headerList ?? (db.header ? [db.header] : []), error: null };
      case 'stock_requests':
        if (eqValue(state, 'request_no') !== undefined) return { data: db.requestLookup ?? null, error: null };
        return { data: db.request, error: null };
      case 'stock_return_request_items': return { data: db.lines, error: null };
      case 'stock_request_items': return { data: db.items, error: null };
      case 'profiles': return { data: db.profiles[eqValue(state, 'user_id')] ?? null, error: null };
      case 'user_signatures': {
        const sig = db.signatures[eqValue(state, 'user_id')];
        return { data: sig ? { signature_data: sig } : null, error: null };
      }
      case 'blank_return_slips': return { data: db.slip, error: null };
      case 'departments': return { data: db.department, error: null };
      default: return { data: null, error: null };
    }
  };
  h.rpc = (fn, args) => {
    calls.push({ rpc: fn, args });
    if (db.rpc[fn] instanceof Error) return { data: null, error: db.rpc[fn] };
    return { data: db.rpc[fn] ?? [], error: null };
  };
  return { db, calls };
}

beforeEach(() => {
  h.saved.length = 0;
  h.loadRequestDocument.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

/* ---------------------------- loadReturnDocument ---------------------------- */
describe('loadReturnDocument', () => {
  it('ไม่ส่งเลขใบคืนหรือเลขใบเบิก → throw และไม่เรียกฐานข้อมูล', async () => {
    const { calls } = fakeDb();
    await expect(loadReturnDocument({})).rejects.toThrow('ไม่พบข้อมูลใบคืนวัสดุ');
    expect(calls).toHaveLength(0);
  });

  it('ไม่พบใบคืน → throw (ทั้งค้นด้วย id และด้วย request_id)', async () => {
    fakeDb({ header: null });
    await expect(loadReturnDocument({ returnRequestId: 'x' })).rejects.toThrow('ไม่พบข้อมูลใบคืนวัสดุ');
    fakeDb({ header: null, headerList: [] });
    await expect(loadReturnDocument({ requestId: 'q1' })).rejects.toThrow('ไม่พบข้อมูลใบคืนวัสดุ');
  });

  it('โหลดใบคืนพลาด → throw error เดิมของฐานข้อมูล', async () => {
    const boom = new Error('db down');
    fakeDb({ errors: { stock_return_requests: boom } });
    await expect(loadReturnDocument({ returnRequestId: 'rr1' })).rejects.toBe(boom);
    await expect(loadReturnDocument({ requestId: 'q1' })).rejects.toBe(boom);
  });

  it('ค้นด้วย returnRequestId: ได้หัวเอกสาร รายการ สินค้า ผู้คืน และลายเซ็นครบ ไม่เรียกฟังก์ชัน signoffs', async () => {
    const { calls } = fakeDb();
    const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
    expect(doc.header.id).toBe('rr1');
    expect(doc.request.request_no).toBe('REQ-1');
    expect(doc.lines).toEqual([{ request_item_id: 'i1', quantity: 2 }]);
    expect(doc.itemById.i1.part.part_code).toBe('P1');
    expect(doc.returnerId).toBe('u1');
    expect(doc.returner.full_name).toBe('สมชาย');
    expect(doc.signature).toBe(PNG); // สำเนาที่เก็บที่ใบคืนมาก่อน
    expect(doc.approver).toMatchObject({ id: 'a1', signature: PNG2 });
    expect(doc.approver.profile.full_name).toBe('หัวหน้า');
    expect(doc.receiver).toEqual({ id: null, profile: null, signature: null }); // ยังไม่ received
    expect(calls.some((c) => c.rpc)).toBe(false);
    const headerCall = calls.find((c) => c.table === 'stock_return_requests');
    expect(headerCall.filters).toContainEqual(['eq', 'id', 'rr1']);
  });

  it('ค้นด้วย requestId: ใบคืนล่าสุดของใบเบิก (เรียงใหม่ → เก่า จำกัด 1 ใบ)', async () => {
    const { calls } = fakeDb({ headerList: [{ id: 'rr9', request_id: 'q1', requester_id: 'u1', status: 'approved', approval_by: 'a1', approval_signature_data: PNG2, requester_signature_data: PNG }] });
    const doc = await loadReturnDocument({ requestId: 'q1' });
    expect(doc.header.id).toBe('rr9');
    const q = calls.find((c) => c.table === 'stock_return_requests');
    expect(q.filters).toContainEqual(['eq', 'request_id', 'q1']);
    expect(q.filters).toContainEqual(['order', 'created_at', { ascending: false }]);
    expect(q.filters).toContainEqual(['limit', 1]);
    // รายการของใบที่เลือก (rr9) ไม่ใช่ใบอื่น
    const lineQ = calls.find((c) => c.table === 'stock_return_request_items');
    expect(lineQ.filters).toContainEqual(['eq', 'return_request_id', 'rr9']);
  });

  it('โหลดรายการใบคืนพลาด → throw, โหลดสินค้าพลาด → throw', async () => {
    const e1 = new Error('lines');
    fakeDb({ errors: { stock_return_request_items: e1 } });
    await expect(loadReturnDocument({ returnRequestId: 'rr1' })).rejects.toBe(e1);
    const e2 = new Error('items');
    fakeDb({ errors: { stock_request_items: e2 } });
    await expect(loadReturnDocument({ returnRequestId: 'rr1' })).rejects.toBe(e2);
  });

  it('ไม่มีรายการ → ไม่ค้นตารางสินค้า และ itemById ว่าง', async () => {
    const { calls } = fakeDb({ lines: [] });
    const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
    expect(doc.itemById).toEqual({});
    expect(calls.some((c) => c.table === 'stock_request_items')).toBe(false);
  });

  it('โหลดข้อมูลใบเบิกพลาด → ไม่ล้ม (request = null) แต่ผู้คืนยังหาได้จากใบคืน', async () => {
    fakeDb({ errors: { stock_requests: new Error('rls') } });
    const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
    expect(doc.request).toBeNull();
    expect(doc.returnerId).toBe('u1');
  });

  it('โหลดข้อมูลใบเบิกพลาดแต่มี data ติดมา → ไม่ใช้ข้อมูลนั้น (request = null)', async () => {
    fakeDb({ errors: { stock_requests: new Error('rls') }, errorKeepsData: true });
    const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
    expect(doc.request).toBeNull();
  });

  it('ผู้คืนไม่ใช่ผู้เบิก → ค้นโปรไฟล์ผู้คืนจากตาราง profiles', async () => {
    const { calls } = fakeDb({
      header: { id: 'rr1', request_id: 'q1', requester_id: 'u2', status: 'approved', approval_by: 'a1', approval_signature_data: PNG2, requester_signature_data: PNG },
      profiles: { u2: { user_id: 'u2', full_name: 'สมหญิง' }, a1: { user_id: 'a1', full_name: 'หัวหน้า' } },
    });
    const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
    expect(doc.returnerId).toBe('u2');
    expect(doc.returner.full_name).toBe('สมหญิง');
    expect(calls.some((c) => c.table === 'profiles' && c.filters.some(([m, col, v]) => m === 'eq' && col === 'user_id' && v === 'u2'))).toBe(true);
  });

  it('ไม่มี requester_id ในใบคืน → ใช้ผู้เบิกของใบเบิก', async () => {
    fakeDb({ header: { id: 'rr1', request_id: 'q1', status: 'approved', approval_by: 'a1', approval_signature_data: PNG2, requester_signature_data: PNG } });
    const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
    expect(doc.returnerId).toBe('u1');
  });

  describe('ลายเซ็นผู้คืน: สำเนาในใบคืน → สำเนาในใบเบิก (ผู้คืน = ผู้เบิก) → ลายเซ็นปัจจุบัน', () => {
    const noReq = { requester_signature_data: undefined };
    it('ไม่มีสำเนาในใบคืน ผู้คืนคือผู้เบิก → ใช้สำเนาในใบเบิก', async () => {
      fakeDb({ header: { ...fakeHeader(), ...noReq } });
      const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
      expect(doc.signature).toBe(PNG3);
    });
    it('สำเนาในใบคืนไม่ใช่รูป png/jpeg/gif → ข้ามไปใช้สำเนาถัดไป', async () => {
      fakeDb({ header: { ...fakeHeader(), requester_signature_data: 'javascript:alert(1)' } });
      const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
      expect(doc.signature).toBe(PNG3);
    });
    it('สำเนาในใบเบิกไม่ใช่รูป png/jpeg/gif → ไม่ใช้ ข้ามไปลายเซ็นปัจจุบัน', async () => {
      fakeDb({
        header: { ...fakeHeader(), ...noReq },
        request: { ...fakeRequest(), requester_signature_data: 'data:text/html;base64,AAAA' },
        signatures: { u1: PNG2 },
      });
      const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
      expect(doc.signature).toBe(PNG2);
    });
    it('ผู้คืนไม่ใช่ผู้เบิก และไม่มีสำเนา → ใช้ลายเซ็นปัจจุบันจาก user_signatures', async () => {
      fakeDb({
        header: { ...fakeHeader(), requester_id: 'u2', ...noReq },
        profiles: { u2: { user_id: 'u2', full_name: 'สมหญิง' }, a1: { user_id: 'a1', full_name: 'หัวหน้า' } },
        signatures: { u2: PNG },
      });
      const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
      expect(doc.signature).toBe(PNG); // ไม่ใช่ PNG3 ของผู้เบิก
    });
    it('ไม่มีลายเซ็นเลย → null', async () => {
      fakeDb({ header: { ...fakeHeader(), ...noReq }, request: { ...fakeRequest(), requester_signature_data: null }, rpc: { return_slip_signoffs: [] } });
      const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
      expect(doc.signature).toBeNull();
    });
  });

  it('ผู้อนุมัติไม่มีสำเนาลายเซ็น → ใช้ลายเซ็นปัจจุบันของผู้อนุมัติ', async () => {
    fakeDb({ header: { ...fakeHeader(), approval_signature_data: null }, signatures: { a1: PNG3 } });
    const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
    expect(doc.approver.signature).toBe(PNG3);
  });

  it('ไม่มี approval_by → ผู้อนุมัติว่าง แล้วดึงจากฟังก์ชัน return_slip_signoffs (ส่ง id ใบคืน)', async () => {
    const { calls } = fakeDb({
      header: { ...fakeHeader(), approval_by: null, approval_signature_data: null },
      rpc: { return_slip_signoffs: [{ slot: 'approver', signer_id: 'a9', full_name: 'ผู้อนุมัติเบิก', position: 'ผจก.', signature_data: PNG2 }] },
    });
    const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
    expect(calls).toContainEqual({ rpc: 'return_slip_signoffs', args: { p_return_request_id: 'rr1' } });
    expect(doc.approver).toMatchObject({ id: 'a9', signature: PNG2 });
    expect(doc.approver.profile.full_name).toBe('ผู้อนุมัติเบิก');
  });

  it('ฟังก์ชัน signoffs ล้มเหลว → ไม่ทำให้ออกเอกสารล้ม (เตือนใน console)', async () => {
    fakeDb({ header: { ...fakeHeader(), approval_by: null, approval_signature_data: null }, rpc: { return_slip_signoffs: new Error('no function') } });
    const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
    expect(doc.approver).toEqual({ id: null, profile: null, signature: null });
    expect(console.warn).toHaveBeenCalled();
  });

  it('ผู้คืนไม่มีชื่อ/ลายเซ็น → เติมจาก signoffs slot returner', async () => {
    fakeDb({
      header: { ...fakeHeader(), requester_signature_data: null },
      request: { ...fakeRequest(), requester_signature_data: null, requester: { user_id: 'u1', full_name: '' } },
      profiles: { a1: { user_id: 'a1', full_name: 'หัวหน้า' } },
      rpc: { return_slip_signoffs: [{ slot: 'returner', signer_id: 'u1', full_name: 'ชื่อจากฟังก์ชัน', position: 'ช่าง', signature_data: PNG3 }] },
    });
    const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
    expect(doc.signature).toBe(PNG3);
    expect(doc.returner).toEqual({ user_id: 'u1', full_name: 'ชื่อจากฟังก์ชัน', position: 'ช่าง' });
  });

  it('ผู้อนุมัติมีลายเซ็นแล้วแต่ขาดชื่อ → เติมชื่อจาก signoffs โดยไม่ทับลายเซ็นเดิม', async () => {
    fakeDb({
      profiles: { u1: { user_id: 'u1', full_name: 'สมชาย' }, a1: { user_id: 'a1', full_name: '' } },
      rpc: { return_slip_signoffs: [{ slot: 'approver', signer_id: 'a1', full_name: 'ชื่อจากฟังก์ชัน', position: 'หน.', signature_data: PNG3 }] },
    });
    const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
    expect(doc.approver.profile.full_name).toBe('ชื่อจากฟังก์ชัน');
    expect(doc.approver.signature).toBe(PNG2); // สำเนาที่บันทึกตอนอนุมัติมาก่อน
  });

  it('ชื่อใน profiles ว่าง → ถามชื่อจากฟังก์ชัน signer_names', async () => {
    const { calls } = fakeDb({
      profiles: { u1: { user_id: 'u1', full_name: 'สมชาย' }, a1: { user_id: 'a1', full_name: '' } },
      rpc: { signer_names: [{ user_id: 'a1', full_name: 'ชื่อจาก signer_names', position: 'หน.' }] },
    });
    const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
    expect(calls).toContainEqual({ rpc: 'signer_names', args: { p_ids: ['a1'] } });
    expect(doc.approver.profile.full_name).toBe('ชื่อจาก signer_names');
  });

  describe('ใบที่รับคืนแล้ว (status = received)', () => {
    it('โหลดผู้รับคืนจาก responded_by พร้อมสำเนาลายเซ็น', async () => {
      const { calls } = fakeDb({ header: { ...fakeHeader(), status: 'received', responded_by: 'w1', responded_signature_data: PNG3 } });
      const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
      expect(doc.receiver).toMatchObject({ id: 'w1', signature: PNG3 });
      expect(doc.receiver.profile.full_name).toBe('คลัง');
      expect(calls.some((c) => c.rpc === 'return_slip_signoffs')).toBe(false);
    });
    it('ผู้รับคืนขาดลายเซ็น → ดึงจาก signoffs slot receiver', async () => {
      fakeDb({
        header: { ...fakeHeader(), status: 'received', responded_by: 'w1', responded_signature_data: null },
        rpc: { return_slip_signoffs: [{ slot: 'receiver', signer_id: 'w1', full_name: 'คลัง', position: 'คลัง', signature_data: PNG3 }] },
      });
      const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
      expect(doc.receiver.signature).toBe(PNG3);
    });
    it('ยังไม่ received → ไม่ดึงผู้รับคืนแม้มี responded_by', async () => {
      fakeDb({ header: { ...fakeHeader(), status: 'approved', responded_by: 'w1', responded_signature_data: PNG3 } });
      const doc = await loadReturnDocument({ returnRequestId: 'rr1' });
      expect(doc.receiver.id).toBeNull();
    });
  });
});

function fakeHeader() {
  return { id: 'rr1', request_id: 'q1', requester_id: 'u1', status: 'approved', approval_by: 'a1', approval_signature_data: PNG2, requester_signature_data: PNG, return_request_no: 'RR-1', reason: 'เหลือใช้', created_at: '2026-12-10T00:00:00Z' };
}
function fakeRequest() {
  return { id: 'q1', request_no: 'REQ-1', requester_id: 'u1', requester_signature_data: PNG3, job_name: 'งาน A', requester: { user_id: 'u1', full_name: 'สมชาย', position: 'ช่าง' }, department: { name: 'ซ่อมบำรุง' } };
}

/* ------------------------- loadBlankReturnDocument ------------------------- */
describe('loadBlankReturnDocument', () => {
  const slip = (over = {}) => ({
    id: 's1', slip_no: 'BR-1', status: 'approved', created_by: 'u1', approval_by: 'a1', approval_signature_data: PNG2, department_id: 'd1', created_at: '2026-12-11T00:00:00Z',
    items: [{ quantity: 3, note: 'ชำรุด', part: { part_code: 'P1', part_name: 'ถัง', unit: 'ใบ' } }],
    ...over,
  });

  it('ไม่พบใบ → throw, โหลดพลาด → throw error เดิม', async () => {
    fakeDb({ slip: null });
    await expect(loadBlankReturnDocument({ slipId: 'x' })).rejects.toThrow('ไม่พบข้อมูลใบคืนของเปล่า');
    const boom = new Error('db');
    fakeDb({ errors: { blank_return_slips: boom } });
    await expect(loadBlankReturnDocument({ slipId: 's1' })).rejects.toBe(boom);
  });

  it('โหลดใบพร้อมแผนก ผู้คืน (created_by) ผู้อนุมัติ และไม่โหลดผู้รับคืนเมื่อยังไม่ received', async () => {
    const { calls } = fakeDb({ slip: slip(), signatures: { u1: PNG } });
    const doc = await loadBlankReturnDocument({ slipId: 's1' });
    expect(doc.header.department).toEqual({ name: 'แผนกคืน' });
    expect(doc.returner).toMatchObject({ id: 'u1', signature: PNG });
    expect(doc.returner.profile.full_name).toBe('สมชาย');
    expect(doc.approver).toMatchObject({ id: 'a1', signature: PNG2 });
    expect(doc.receiver).toEqual({ id: null, profile: null, signature: null });
    expect(calls.some((c) => c.rpc)).toBe(false);
    expect(calls.find((c) => c.table === 'blank_return_slips').filters).toContainEqual(['eq', 'id', 's1']);
  });

  it('ไม่มี department_id → ไม่ค้นตารางแผนก', async () => {
    const { calls } = fakeDb({ slip: slip({ department_id: null }), signatures: { u1: PNG } });
    const doc = await loadBlankReturnDocument({ slipId: 's1' });
    expect(calls.some((c) => c.table === 'departments')).toBe(false);
    expect(doc.header.department).toBeUndefined();
  });

  it('แผนกอ่านไม่ได้ (null) → department เป็น null ไม่ล้ม', async () => {
    fakeDb({ slip: slip(), department: null, signatures: { u1: PNG } });
    const doc = await loadBlankReturnDocument({ slipId: 's1' });
    expect(doc.header.department).toBeNull();
  });

  it('ผู้คืนใช้ลายเซ็นปัจจุบันเสมอ (ไม่ใช้สำเนา)', async () => {
    fakeDb({ slip: slip({ requester_signature_data: PNG3 }), signatures: { u1: PNG } });
    const doc = await loadBlankReturnDocument({ slipId: 's1' });
    expect(doc.returner.signature).toBe(PNG);
  });

  it('received: ผู้รับคืนใช้ responded_by ก่อน ถ้าไม่มีใช้ decided_by', async () => {
    fakeDb({ slip: slip({ status: 'received', responded_by: 'w1', decided_by: 'a1', responded_signature_data: PNG3 }), signatures: { u1: PNG } });
    let doc = await loadBlankReturnDocument({ slipId: 's1' });
    expect(doc.receiver).toMatchObject({ id: 'w1', signature: PNG3 });
    fakeDb({ slip: slip({ status: 'received', responded_by: null, decided_by: 'w1', responded_signature_data: PNG3 }), signatures: { u1: PNG } });
    doc = await loadBlankReturnDocument({ slipId: 's1' });
    expect(doc.receiver.id).toBe('w1');
  });

  it('ขาดลายเซ็น → เรียก blank_return_slip_signoffs (ส่ง p_slip_id) แล้วเติมโดยไม่ทับของเดิม', async () => {
    const { calls } = fakeDb({
      slip: slip({ approval_signature_data: null, approval_by: 'a1' }),
      signatures: {}, // ผู้คืนไม่มีลายเซ็นปัจจุบัน และผู้อนุมัติก็ไม่มี
      rpc: {
        blank_return_slip_signoffs: [
          { slot: 'returner', signer_id: 'u1', full_name: 'ใหม่ไม่ควรทับ', position: 'x', signature_data: PNG3 },
          { slot: 'approver', signer_id: 'a1', full_name: 'ใหม่ไม่ควรทับ', position: 'x', signature_data: PNG2 },
        ],
      },
    });
    const doc = await loadBlankReturnDocument({ slipId: 's1' });
    expect(calls).toContainEqual({ rpc: 'blank_return_slip_signoffs', args: { p_slip_id: 's1' } });
    expect(doc.returner.signature).toBe(PNG3); // เติมลายเซ็นที่ขาด
    expect(doc.returner.profile.full_name).toBe('สมชาย'); // ชื่อเดิมที่มีอยู่ไม่ถูกทับ
    expect(doc.approver.signature).toBe(PNG2);
    expect(doc.approver.profile.full_name).toBe('หัวหน้า');
  });

  it('ฟังก์ชัน signoffs ล้มเหลว → ไม่ล้ม', async () => {
    fakeDb({ slip: slip(), signatures: {}, rpc: { blank_return_slip_signoffs: new Error('missing') } });
    const doc = await loadBlankReturnDocument({ slipId: 's1' });
    expect(doc.returner.signature).toBeNull();
    expect(console.warn).toHaveBeenCalled();
  });
});

/* -------------------------- loadRequestModelByRef -------------------------- */
describe('loadRequestModelByRef', () => {
  const doc = { request: { request_no: 'REQ-7', requester: { full_name: 'สมชาย' }, requester_id: 'u1', submitted_at: '2026-12-01T00:00:00Z' }, items: [], actions: [], issues: [], returnedByItem: {} };

  it('ส่งเป็นข้อความ = id ของใบเบิก', async () => {
    fakeDb();
    h.loadRequestDocument.mockResolvedValue(doc);
    const m = await loadRequestModelByRef('abc');
    expect(h.loadRequestDocument).toHaveBeenCalledWith('abc');
    expect(m.docNo).toBe('REQ-7');
  });

  it('ส่งเป็น object ที่มี id → ใช้ id ไม่ค้นตามเลขที่', async () => {
    const { calls } = fakeDb();
    h.loadRequestDocument.mockResolvedValue(doc);
    await loadRequestModelByRef({ id: 'abc', requestNo: 'REQ-7' });
    expect(h.loadRequestDocument).toHaveBeenCalledWith('abc');
    expect(calls).toHaveLength(0);
  });

  it('ส่งเลขที่ใบเบิก → ค้นหา id ก่อน', async () => {
    const { calls } = fakeDb({ requestLookup: { id: 'found-id' } });
    h.loadRequestDocument.mockResolvedValue(doc);
    await loadRequestModelByRef({ requestNo: 'REQ-7' });
    expect(calls.find((c) => c.table === 'stock_requests').filters).toContainEqual(['eq', 'request_no', 'REQ-7']);
    expect(h.loadRequestDocument).toHaveBeenCalledWith('found-id');
  });

  it('ไม่ส่ง id และไม่ส่งเลขที่ → throw', async () => {
    fakeDb();
    await expect(loadRequestModelByRef({})).rejects.toThrow('ไม่พบเลขที่ใบเบิก');
    expect(h.loadRequestDocument).not.toHaveBeenCalled();
  });

  it('ไม่พบเลขที่ → throw พร้อมเลขที่ที่ค้น, ค้นพลาด → throw error เดิม', async () => {
    fakeDb({ requestLookup: null });
    await expect(loadRequestModelByRef({ requestNo: 'REQ-404' })).rejects.toThrow('ไม่พบใบเบิกเลขที่ REQ-404');
    const boom = new Error('db');
    fakeDb({ errors: { stock_requests: boom } });
    await expect(loadRequestModelByRef({ requestNo: 'REQ-7' })).rejects.toBe(boom);
    expect(h.loadRequestDocument).not.toHaveBeenCalled();
  });
});

/* ------------------------------ export*Xlsx ------------------------------ */
describe('export*Xlsx: ชื่อไฟล์และสมุดงานที่ส่งไปบันทึก', () => {
  const sheetTexts = (wb) => {
    const out = [];
    wb.worksheets[0].eachRow((row) => row.eachCell((c) => { if (c.value != null && c.value !== '') out.push(String(c.value)); }));
    return out;
  };

  it('ใบเบิก: ชื่อไฟล์ ใบเบิก-<เลขที่> และมีรายการในชีต', async () => {
    fakeDb();
    h.loadRequestDocument.mockResolvedValue({
      request: { request_no: 'REQ-7', requester: { full_name: 'สมชาย' }, requester_id: 'u1', submitted_at: '2026-12-01T00:00:00Z', job_name: 'งาน A' },
      items: [{ id: 'i1', part: { part_code: 'P1', part_name: 'น็อต', unit: 'ตัว' }, quantity_requested: 4, quantity_issued: 4 }],
      actions: [], issues: [], returnedByItem: {},
    });
    await exportStockRequestXlsx('abc');
    expect(h.saved).toHaveLength(1);
    expect(h.saved[0].name).toBe('ใบเบิก-REQ-7');
    const texts = sheetTexts(h.saved[0].wb);
    expect(texts).toContain('P1');
    expect(texts).toContain('สมชาย');
  });

  it('ใบเบิกไม่มีเลขที่ → ชื่อไฟล์ ใบเบิก-request', async () => {
    fakeDb();
    h.loadRequestDocument.mockResolvedValue({ request: { requester: { full_name: 'ก' }, requester_id: 'u1' }, items: [], actions: [], issues: [], returnedByItem: {} });
    await exportStockRequestXlsx('abc');
    expect(h.saved[0].name).toBe('ใบเบิก-request');
  });

  it('ใบคืน: ชื่อไฟล์ ใบคืนวัสดุ-<เลขที่ใบคืน> และแสดงจำนวนคืนกับรหัสสินค้า', async () => {
    fakeDb();
    await exportReturnRequestXlsx({ returnRequestId: 'rr1' });
    expect(h.saved[0].name).toBe('ใบคืนวัสดุ-RR-1');
    const texts = sheetTexts(h.saved[0].wb);
    expect(texts).toContain('P1');
    // เลขใบเบิกอ้างอิงอยู่ในช่องหมายเหตุ (ฟิลด์ refNo ของโมเดลไม่ถูกนำไปวาดที่ใด)
    expect(texts.some((t) => t.includes('อ้างอิงใบเบิก REQ-1'))).toBe(true);
  });

  it('ใบคืนของเปล่า: ชื่อไฟล์ ใบคืนของเปล่า-<เลขที่ใบ>', async () => {
    fakeDb({
      slip: { id: 's1', slip_no: 'BR-1', status: 'approved', created_by: 'u1', approval_by: 'a1', approval_signature_data: PNG2, department_id: 'd1', created_at: '2026-12-11T00:00:00Z', items: [{ quantity: 3, note: 'ชำรุด', part: { part_code: 'P9', part_name: 'ถัง', unit: 'ใบ' } }] },
      signatures: { u1: PNG },
    });
    await exportBlankReturnXlsx({ slipId: 's1' });
    expect(h.saved[0].name).toBe('ใบคืนของเปล่า-BR-1');
    expect(sheetTexts(h.saved[0].wb)).toContain('P9');
  });

  it('โหลดข้อมูลพลาด → throw และไม่บันทึกไฟล์', async () => {
    fakeDb({ header: null });
    await expect(exportReturnRequestXlsx({ returnRequestId: 'x' })).rejects.toThrow('ไม่พบข้อมูลใบคืนวัสดุ');
    fakeDb({ slip: null });
    await expect(exportBlankReturnXlsx({ slipId: 'x' })).rejects.toThrow('ไม่พบข้อมูลใบคืนของเปล่า');
    expect(h.saved).toHaveLength(0);
  });
});
