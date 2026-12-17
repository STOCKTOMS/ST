import { beforeEach, describe, expect, it, vi } from 'vitest';

// ตัวต่อ query จำลอง: ตอบตามตาราง จดตัวกรองที่เรียกไว้ให้ตรวจ
const state = { tables: {}, log: [] };

function makeQuery(table) {
  const call = { table, filters: [], opts: undefined };
  state.log.push(call);
  const q = {};
  for (const m of ['eq', 'in', 'order', 'range']) {
    q[m] = (...args) => { call.filters.push([m, ...args]); return q; };
  }
  q.select = (cols, opts) => { call.cols = cols; call.opts = opts; return q; };
  q.then = (resolve, reject) => {
    const res = state.tables[table];
    const out = typeof res === 'function' ? res(call) : res;
    return Promise.resolve(out ?? { data: [], error: null }).then(resolve, reject);
  };
  return q;
}

vi.mock('../core/supabase.js', () => ({ supabase: { from: (table) => makeQuery(table) } }));

import {
  BLANK_RETURN_STATUS,
  countPendingBlankReturnReceives,
  loadBlankReturnHistory,
  loadPendingBlankReturnApprovals,
  loadPendingBlankReturnReceives,
} from './blankReturn.js';

const slip = (over = {}) => ({
  id: 's1', slip_no: 'BR-001', reason: 'เกิน', created_by: 'u1', department_id: 'd1', created_at: '2026-12-01', items: [], ...over,
});

beforeEach(() => {
  state.tables = {};
  state.log = [];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('BLANK_RETURN_STATUS', () => {
  it('มีครบทุกสถานะของใบคืนของเปล่า พร้อมป้ายและสี 2 ค่า', () => {
    expect(Object.keys(BLANK_RETURN_STATUS).sort()).toEqual(['approval_rejected', 'cancelled', 'pending', 'pending_approval', 'received', 'rejected']);
    for (const s of Object.values(BLANK_RETURN_STATUS)) {
      expect(s.label).toBeTruthy();
      expect(s.colors).toHaveLength(2);
    }
  });
});

describe('loadPendingBlankReturnApprovals', () => {
  it('กรองสถานะ pending_approval เรียงเก่า→ใหม่ และใส่ชื่อผู้ขอกับชื่อแผนก', async () => {
    state.tables.blank_return_slips = { data: [slip(), slip({ id: 's2', created_by: 'u2', department_id: null })], error: null };
    state.tables.profiles = { data: [{ user_id: 'u1', full_name: 'สมชาย' }], error: null };
    state.tables.departments = { data: [{ id: 'd1', name: 'ซ่อมบำรุง' }], error: null };
    const rows = await loadPendingBlankReturnApprovals();
    const main = state.log.find((c) => c.table === 'blank_return_slips');
    expect(main.filters).toContainEqual(['eq', 'status', 'pending_approval']);
    expect(main.filters).toContainEqual(['order', 'created_at', { ascending: true }]);
    expect(rows[0]).toMatchObject({ requesterName: 'สมชาย', department: { name: 'ซ่อมบำรุง' } });
    expect(rows[1]).toMatchObject({ requesterName: '', department: null });
  });

  it('ไม่คิวรีโปรไฟล์/แผนกเมื่อไม่มีใบ และคืนรายการว่างเมื่อคิวรีพลาด (ยังไม่รัน migration)', async () => {
    state.tables.blank_return_slips = { data: [], error: null };
    expect(await loadPendingBlankReturnApprovals()).toEqual([]);
    expect(state.log.map((c) => c.table)).toEqual(['blank_return_slips']);

    state.tables.blank_return_slips = { data: null, error: new Error('no table') };
    expect(await loadPendingBlankReturnApprovals()).toEqual([]);
  });

  it('ชื่อแผนกที่ไม่พบในตาราง departments → department เป็น null', async () => {
    state.tables.blank_return_slips = { data: [slip()], error: null };
    state.tables.profiles = { data: [], error: null };
    state.tables.departments = { data: [], error: null };
    const [row] = await loadPendingBlankReturnApprovals();
    expect(row.department).toBeNull();
  });

  it('คิวรีโปรไฟล์ครั้งเดียวด้วยรายชื่อผู้ขอที่ไม่ซ้ำ', async () => {
    state.tables.blank_return_slips = { data: [slip(), slip({ id: 's2' }), slip({ id: 's3', created_by: 'u2' })], error: null };
    await loadPendingBlankReturnApprovals();
    const prof = state.log.filter((c) => c.table === 'profiles');
    expect(prof).toHaveLength(1);
    expect(prof[0].filters).toContainEqual(['in', 'user_id', ['u1', 'u2']]);
  });
});

describe('loadPendingBlankReturnReceives', () => {
  it('กรอง pending แล้วแปลงให้เหมือนใบคืนของปกติ (_blank, return_request_no, request null)', async () => {
    state.tables.blank_return_slips = { data: [slip()], error: null };
    state.tables.profiles = { data: [{ user_id: 'u1', full_name: 'สมหญิง' }], error: null };
    const [row] = await loadPendingBlankReturnReceives();
    const main = state.log.find((c) => c.table === 'blank_return_slips');
    expect(main.filters).toContainEqual(['eq', 'status', 'pending']);
    expect(row).toMatchObject({ _blank: true, return_request_no: 'BR-001', request_id: null, request: null, requesterName: 'สมหญิง' });
  });

  it('คิวรีพลาด → [] ไม่กระทบการรับคืนปกติ', async () => {
    state.tables.blank_return_slips = { data: null, error: new Error('x') };
    expect(await loadPendingBlankReturnReceives()).toEqual([]);
  });
});

describe('countPendingBlankReturnReceives', () => {
  it('คืน count ที่ได้ และนับเฉพาะสถานะ pending แบบ head', async () => {
    state.tables.blank_return_slips = { count: 4, error: null };
    expect(await countPendingBlankReturnReceives()).toBe(4);
    const c = state.log[0];
    expect(c.opts).toEqual({ count: 'exact', head: true });
    expect(c.filters).toContainEqual(['eq', 'status', 'pending']);
  });

  it('count เป็น null → 0 และพลาด → 0', async () => {
    state.tables.blank_return_slips = { count: null, error: null };
    expect(await countPendingBlankReturnReceives()).toBe(0);
    state.tables.blank_return_slips = { count: 9, error: new Error('x') };
    expect(await countPendingBlankReturnReceives()).toBe(0);
  });
});

describe('loadBlankReturnHistory', () => {
  it('แปลงแถวเป็นรูปเดียวกับใบคืนของเดิม: วันที่/หมายเหตุตอบกลับ ชื่อผู้ขอ ชื่อแผนก', async () => {
    state.tables.blank_return_slips = {
      data: [slip({ decided_at: '2026-12-02', decision_note: 'ok', status: 'received' })],
      error: null,
    };
    state.tables.profiles = { data: [{ user_id: 'u1', full_name: 'สมชาย' }], error: null };
    state.tables.departments = { data: [{ id: 'd1', name: 'ผลิต' }], error: null };
    const [row] = await loadBlankReturnHistory();
    expect(row).toMatchObject({
      _blank: true, return_request_no: 'BR-001', request_id: null,
      responded_at: '2026-12-02', response_note: 'ok', requesterName: 'สมชาย', departmentName: 'ผลิต',
    });
  });

  it('เรียงใหม่→เก่า มี id เป็นตัวตัดสินอันดับ และขอ count เฉพาะหน้าแรก', async () => {
    state.tables.blank_return_slips = { data: [], error: null };
    await loadBlankReturnHistory();
    const c = state.log[0];
    expect(c.opts).toEqual({ count: 'exact' });
    expect(c.filters).toContainEqual(['order', 'created_at', { ascending: false }]);
    expect(c.filters).toContainEqual(['order', 'id', { ascending: true }]);
    expect(c.filters).toContainEqual(['range', 0, 999]);
  });

  it('ใบเกิน 1,000 แถว ไม่ตกหล่น (ดึงหน้าถัดไป)', async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => slip({ id: `a${i}`, created_by: null, department_id: null }));
    const page2 = [slip({ id: 'z1', created_by: null, department_id: null })];
    state.tables.blank_return_slips = (call) => {
      const range = call.filters.find((f) => f[0] === 'range');
      return range[1] === 0 ? { data: page1, error: null, count: 1001 } : { data: page2, error: null };
    };
    const rows = await loadBlankReturnHistory();
    expect(rows).toHaveLength(1001);
    expect(rows.at(-1).id).toBe('z1');
  });

  it('ดึงข้อมูลพลาด → [] (ไม่ทำให้ประวัติอื่นล้ม)', async () => {
    state.tables.blank_return_slips = { data: null, error: new Error('boom') };
    expect(await loadBlankReturnHistory()).toEqual([]);
  });
});
