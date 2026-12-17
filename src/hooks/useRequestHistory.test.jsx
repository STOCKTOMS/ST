// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ tables: {}, calls: [], blank: [], blankError: null }));

vi.mock('../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../test/supabaseMock.js');
  return {
    supabase: {
      from: (table) =>
        queryBuilder((state) => {
          mocks.calls.push({ table, filters: state.filters });
          return mocks.tables[table](state);
        }),
    },
  };
});
vi.mock('../lib/stock/blankReturn.js', () => ({
  loadBlankReturnHistory: async () => {
    if (mocks.blankError) throw mocks.blankError;
    return mocks.blank;
  },
}));

import { useRequestHistory } from './useRequestHistory.js';

const REQUESTS = [
  { id: 'a', request_no: 'REQ-001', status: 'pending_department', department_id: 'D1', requester_id: 'u1' },
  { id: 'b', request_no: 'REQ-002', status: 'issued', department_id: 'D2', requester_id: 'u2' },
  { id: 'c', request_no: 'REQ-003', status: 'returned', department_id: 'D1', requester_id: 'u3' },
];
const RETURNS = [
  { id: 'r1', request_id: 'b', status: 'pending', return_request_no: 'RET-001', created_at: '2026-12-04', requester_id: 'u-other' },
  { id: 'r2', request_id: 'c', status: 'received', return_request_no: 'RET-002', created_at: '2026-12-03', requester_id: 'u-other' },
];

const ok = (data) => () => ({ data, error: null, count: data.length });
const fail = (message) => () => ({ data: null, error: { message } });
const callsTo = (table) => mocks.calls.filter((call) => call.table === table).length;

beforeEach(() => {
  mocks.calls = [];
  mocks.blank = [];
  mocks.blankError = null;
  mocks.tables = {
    stock_requests: ok(REQUESTS),
    stock_return_requests: ok(RETURNS),
    profiles: () => ({ data: { department_id: 'D1' }, error: null }),
    stock_request_items: ok([]),
    approval_actions: ok([]),
    stock_issues: ok([]),
    stock_return_request_items: ok([]),
  };
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function loaded(options) {
  const hook = renderHook(() => useRequestHistory(options));
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}

describe('useRequestHistory — โหลดรายการ', () => {
  it('โหลดใบเบิกและใบคืนของครบ แล้วปิดสถานะกำลังโหลด', async () => {
    const { result } = await loaded();
    expect(result.current.requests.map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(result.current.returnHeaders.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(result.current.pageError).toBe('');
  });

  it('โหลดใบเบิกพลาด → แจ้งข้อผิดพลาดและรายการว่าง (ไม่ค้างกำลังโหลด)', async () => {
    mocks.tables.stock_requests = fail('boom');
    const { result } = await loaded();
    expect(result.current.requests).toEqual([]);
    expect(result.current.pageError).toContain('โหลดประวัติใบเบิกไม่สำเร็จ');
    expect(result.current.pageError).toContain('boom');
  });

  it('โหลดใบคืนของพลาด → ใบเบิกยังแสดงตามปกติ และไม่ขึ้นข้อผิดพลาดของหน้า', async () => {
    mocks.tables.stock_return_requests = fail('no returns');
    const { result } = await loaded();
    expect(result.current.requests).toHaveLength(3);
    expect(result.current.returnHeaders).toEqual([]);
    expect(result.current.pageError).toBe('');
  });

  it('โหลดซ้ำแล้วใบคืนของพลาด → ไม่ค้างใบคืนชุดเก่าไว้ให้เห็น', async () => {
    const { result } = await loaded();
    expect(result.current.returnHeaders).toHaveLength(2);

    mocks.tables.stock_return_requests = fail('down now');
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.returnHeaders).toEqual([]));
    expect(result.current.requests).toHaveLength(3);
    expect(result.current.pageError).toBe('');
  });

  it('รวมใบคืนของเปล่าเข้ารายการ และโหลดใบเปล่าพลาดก็ไม่กระทบรายการอื่น', async () => {
    mocks.blank = [{ id: 'blank-1', _blank: true, status: 'pending', created_at: '2026-12-05', requester_id: 'u-other', items: [] }];
    const first = await loaded();
    expect(first.result.current.returnHeaders.map((r) => r.id)).toContain('blank-1');
    cleanup();

    mocks.blankError = new Error('blank down');
    const second = await loaded();
    expect(second.result.current.returnHeaders.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(second.result.current.pageError).toBe('');
  });

  it('ผู้อนุมัติล้วน (restrictReturnsToMine): เห็นเฉพาะใบคืนของใบเบิกในแผนกตัวเอง และอ่านแผนกจาก profiles ของตัวเอง', async () => {
    const { result } = await loaded({ restrictReturnsToMine: true, currentUserId: 'u1' });
    // r1 เป็นของใบเบิก b (แผนก D2) → ไม่เห็น, r2 เป็นของใบเบิก c (แผนก D1 เท่ากับเรา) → เห็น
    expect(result.current.returnHeaders.map((r) => r.id)).toEqual(['r2']);
    const profileCall = mocks.calls.find((call) => call.table === 'profiles');
    expect(profileCall.filters).toContainEqual(['eq', 'user_id', 'u1']);
  });

  it('restrictReturnsToMine แต่ไม่มี user id → ไม่เห็นใบคืนของเลย และไม่คิวรี profiles', async () => {
    const { result } = await loaded({ restrictReturnsToMine: true, currentUserId: '' });
    expect(result.current.returnHeaders).toEqual([]);
    expect(callsTo('profiles')).toBe(0);
  });

  it('ไม่ restrict → ไม่คิวรี profiles', async () => {
    await loaded();
    expect(callsTo('profiles')).toBe(0);
  });

  it('reload() โหลดใหม่และล้างรายละเอียดที่เปิดค้างไว้', async () => {
    const { result } = await loaded();
    await act(async () => {
      await result.current.openDetails(REQUESTS[0]);
    });
    expect(result.current.selectedRequestId).toBe('a');
    expect(result.current.details.a).toBeTruthy();

    const before = callsTo('stock_requests');
    act(() => result.current.reload());
    await waitFor(() => expect(callsTo('stock_requests')).toBe(before + 1));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.selectedRequestId).toBe('');
    expect(result.current.details).toEqual({});
  });
});

describe('useRequestHistory — รายละเอียดใบเบิก', () => {
  it('เปิดรายละเอียดแล้วเก็บรายการ/ประวัติอนุมัติ/ใบจ่าย; เปิดซ้ำไม่คิวรีอีก', async () => {
    mocks.tables.stock_request_items = ok([{ id: 'i1', quantity_requested: 2 }]);
    mocks.tables.approval_actions = ok([{ id: 'x1', action: 'approved' }]);
    mocks.tables.stock_issues = ok([{ id: 's1', issue_no: 'ISS-1' }]);
    const { result } = await loaded();

    await act(async () => {
      await result.current.openDetails(REQUESTS[1]);
    });
    expect(result.current.selectedRequestId).toBe('b');
    expect(result.current.details.b).toEqual({
      items: [{ id: 'i1', quantity_requested: 2 }],
      actions: [{ id: 'x1', action: 'approved' }],
      issues: [{ id: 's1', issue_no: 'ISS-1' }],
    });
    expect(result.current.detailLoadingId).toBe('');
    expect(callsTo('stock_request_items')).toBe(1);

    await act(async () => {
      await result.current.openDetails(REQUESTS[1]);
    });
    expect(callsTo('stock_request_items')).toBe(1);
  });

  it('โหลดรายละเอียดพลาด → แจ้งเลขที่ใบเบิก ไม่เก็บค่า และปิดสถานะกำลังโหลด (เปิดใหม่ลองได้อีก)', async () => {
    mocks.tables.approval_actions = fail('rls denied');
    const { result } = await loaded();

    await act(async () => {
      await result.current.openDetails(REQUESTS[0]);
    });
    expect(result.current.pageError).toContain('REQ-001');
    expect(result.current.pageError).toContain('rls denied');
    expect(result.current.details.a).toBeUndefined();
    expect(result.current.detailLoadingId).toBe('');

    mocks.tables.approval_actions = ok([]);
    await act(async () => {
      await result.current.openDetails(REQUESTS[0]);
    });
    expect(result.current.pageError).toBe('');
    expect(result.current.details.a).toBeTruthy();
  });
});

describe('useRequestHistory — รายการในใบคืนของ', () => {
  it('ใบคืนปกติ: ดึงรายการแล้วแนบข้อมูลสินค้า; เปิดซ้ำใช้ค่าที่เก็บไว้', async () => {
    mocks.tables.stock_return_request_items = ok([{ request_item_id: 'i1', quantity: 3 }, { request_item_id: 'i2', quantity: 1 }]);
    mocks.tables.stock_request_items = ok([{ id: 'i1', part: { part_code: 'P1', part_name: 'ท่อ', unit: 'อัน' } }]);
    const { result } = await loaded();

    await act(async () => {
      await result.current.toggleReturn({ id: 'r1' });
    });
    expect(result.current.expandedReturnId).toBe('r1');
    expect(result.current.returnLines.r1).toEqual([
      { request_item_id: 'i1', quantity: 3, part: { part_code: 'P1', part_name: 'ท่อ', unit: 'อัน' } },
      { request_item_id: 'i2', quantity: 1, part: null },
    ]);
    expect(result.current.returnLoadingId).toBe('');

    await act(async () => {
      await result.current.toggleReturn({ id: 'r1' });
    });
    expect(callsTo('stock_return_request_items')).toBe(1);
  });

  it('ใบคืนไม่มีรายการ → ไม่คิวรีตารางสินค้า', async () => {
    const { result } = await loaded();
    await act(async () => {
      await result.current.toggleReturn({ id: 'r1' });
    });
    expect(result.current.returnLines.r1).toEqual([]);
    expect(callsTo('stock_request_items')).toBe(0);
  });

  it('ใบคืนเปล่า: สร้างรายการจากตัวใบเอง ไม่คิวรีฐานข้อมูล', async () => {
    const { result } = await loaded();
    await act(async () => {
      await result.current.toggleReturn({
        id: 'blank-1',
        _blank: true,
        items: [{ quantity: 2, note: 'ชำรุด', part: { part_code: 'P9' } }, { quantity: 1, note: '' }],
      });
    });
    expect(result.current.returnLines['blank-1']).toEqual([
      { request_item_id: 'blank-0', quantity: 2, note: 'ชำรุด', part: { part_code: 'P9' } },
      { request_item_id: 'blank-1', quantity: 1, note: '', part: null },
    ]);
    expect(callsTo('stock_return_request_items')).toBe(0);
  });

  it('โหลดรายการในใบคืนพลาด → แจ้งข้อผิดพลาด ไม่เก็บค่า และปิดสถานะกำลังโหลด', async () => {
    mocks.tables.stock_return_request_items = fail('timeout');
    const { result } = await loaded();
    await act(async () => {
      await result.current.toggleReturn({ id: 'r1' });
    });
    expect(result.current.pageError).toContain('โหลดรายการในใบคืนของไม่สำเร็จ');
    expect(result.current.pageError).toContain('timeout');
    expect(result.current.returnLines.r1).toBeUndefined();
    expect(result.current.returnLoadingId).toBe('');
  });
});
