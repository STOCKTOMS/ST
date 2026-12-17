import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  tables: {},
  calls: [],
  rpcCalls: [],
  rpc: () => ({ data: null, error: { code: 'PGRST202', message: 'x' } }),
  user: { id: 'u1' },
  blank: 0,
}));

vi.mock('../core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  return {
    supabase: {
      auth: { getUser: async () => ({ data: { user: mocks.user } }) },
      rpc: async (name, args) => {
        mocks.rpcCalls.push([name, args]);
        return mocks.rpc(name, args);
      },
      from: (table) =>
        queryBuilder((state) => {
          mocks.calls.push({ table, filters: state.filters });
          return mocks.tables[table](state);
        }),
    },
  };
});
vi.mock('./blankReturn.js', () => ({ countPendingBlankReturnReceives: async () => mocks.blank }));

// countRowsByStatus จำค่า "ไม่มี RPC" ไว้ในตัวแปรระดับไฟล์ จึงโหลดไฟล์ใหม่ทุกเทสต์
async function load() {
  vi.resetModules();
  return import('./dashboardData.js');
}

const filterValue = (state, method, col) => state.filters.find((f) => f[0] === method && f[1] === col)?.[2];
const callsTo = (table) => mocks.calls.filter((c) => c.table === table);

beforeEach(() => {
  mocks.tables = {};
  mocks.calls = [];
  mocks.rpcCalls = [];
  mocks.rpc = () => ({ data: null, error: { code: 'PGRST202', message: 'x' } });
  mocks.user = { id: 'u1' };
  mocks.blank = 0;
});

describe('countOpenReturnRequests', () => {
  const slips = (...ids) => ids.map((request_id) => ({ request_id }));
  const requestRows = (map) => (state) => ({
    data: filterValue(state, 'in', 'id').map((id) => ({ id, status: map[id] || 'issued' })),
    error: null,
  });

  it('นับเฉพาะใบคืนของสถานะ pending', async () => {
    mocks.tables.stock_return_requests = () => ({ data: [], error: null });
    const { countOpenReturnRequests } = await load();
    await countOpenReturnRequests();
    expect(callsTo('stock_return_requests')[0].filters).toContainEqual(['eq', 'status', 'pending']);
  });

  it('ไม่มีใบคืนของ → คืนเฉพาะใบคืนของเปล่า และไม่คิวรีใบเบิก', async () => {
    mocks.blank = 4;
    mocks.tables.stock_return_requests = () => ({ data: null, error: null });
    const { countOpenReturnRequests } = await load();
    await expect(countOpenReturnRequests()).resolves.toBe(4);
    expect(callsTo('stock_requests')).toHaveLength(0);
  });

  it('ไม่นับใบคืนของที่ใบเบิกต้นทางคืนเสร็จ/ยกเลิก/ถูกปฏิเสธแล้ว และรวมใบคืนของเปล่า', async () => {
    mocks.blank = 2;
    mocks.tables.stock_return_requests = () => ({ data: slips('a', 'b', 'c', 'd', 'e'), error: null });
    mocks.tables.stock_requests = requestRows({ b: 'returned', c: 'cancelled', d: 'rejected', e: 'partially_returned' });
    const { countOpenReturnRequests } = await load();
    // เหลือ a, e = 2 ใบ + ใบคืนของเปล่า 2
    await expect(countOpenReturnRequests()).resolves.toBe(4);
  });

  it('หลายใบคืนของจากใบเบิกที่ปิดแล้วใบเดียวกัน ถูกตัดทั้งหมด และส่ง id ไม่ซ้ำไปคิวรี', async () => {
    mocks.tables.stock_return_requests = () => ({ data: slips('x', 'x', 'y'), error: null });
    mocks.tables.stock_requests = requestRows({ x: 'returned' });
    const { countOpenReturnRequests } = await load();
    await expect(countOpenReturnRequests()).resolves.toBe(1);
    expect(filterValue(callsTo('stock_requests')[0], 'in', 'id')).toEqual(['x', 'y']);
  });

  it('ใบคืนของที่ไม่มี request_id ยังนับ และไม่ถูกส่งไปคิวรี', async () => {
    mocks.tables.stock_return_requests = () => ({ data: [{ request_id: null }, { request_id: 'a' }], error: null });
    mocks.tables.stock_requests = requestRows({ a: 'returned' });
    const { countOpenReturnRequests } = await load();
    await expect(countOpenReturnRequests()).resolves.toBe(1);
    expect(filterValue(callsTo('stock_requests')[0], 'in', 'id')).toEqual(['a']);
  });

  it('ทุกใบไม่มี request_id → นับครบโดยไม่คิวรีใบเบิก', async () => {
    mocks.tables.stock_return_requests = () => ({ data: [{ request_id: null }, { request_id: null }], error: null });
    const { countOpenReturnRequests } = await load();
    await expect(countOpenReturnRequests()).resolves.toBe(2);
    expect(callsTo('stock_requests')).toHaveLength(0);
  });

  it('แบ่งคิวรีใบเบิกทีละ 150 id', async () => {
    const ids = Array.from({ length: 301 }, (_, i) => `r${i}`);
    mocks.tables.stock_return_requests = () => ({ data: slips(...ids), error: null });
    mocks.tables.stock_requests = requestRows({ r0: 'returned', r150: 'returned', r300: 'cancelled' });
    const { countOpenReturnRequests } = await load();
    await expect(countOpenReturnRequests()).resolves.toBe(298);
    const chunks = callsTo('stock_requests').map((c) => filterValue(c, 'in', 'id').length);
    expect(chunks).toEqual([150, 150, 1]);
  });

  it('คิวรีใบคืนของพลาด → throw', async () => {
    mocks.tables.stock_return_requests = () => ({ data: null, error: new Error('boom') });
    const { countOpenReturnRequests } = await load();
    await expect(countOpenReturnRequests()).rejects.toThrow('boom');
  });

  it('คิวรีใบเบิกพลาด → throw (ไม่ปล่อยให้ตัวเลขผิดโดยเงียบ)', async () => {
    mocks.tables.stock_return_requests = () => ({ data: slips('a'), error: null });
    mocks.tables.stock_requests = () => ({ data: null, error: new Error('requests down') });
    const { countOpenReturnRequests } = await load();
    await expect(countOpenReturnRequests()).rejects.toThrow('requests down');
  });
});

describe('countRowsByStatus ผ่าน RPC', () => {
  const STATUSES = ['draft', 'pending', 'issued'];

  it('รวมจำนวนต่อสถานะ ไม่ใส่สถานะที่เป็น 0 และเรียก RPC ด้วยชื่อตาราง', async () => {
    mocks.rpc = () => ({ data: [{ status: 'draft', total: 3 }, { status: 'issued', total: 5 }], error: null });
    const { countRowsByStatus } = await load();
    await expect(countRowsByStatus('stock_requests', STATUSES)).resolves.toEqual({ total: 8, counts: { draft: 3, issued: 5 } });
    expect(mocks.rpcCalls).toEqual([['count_rows_by_status', { p_table: 'stock_requests' }]]);
    expect(mocks.calls).toHaveLength(0);
  });

  it('สถานะนอกรายการและสถานะ null รวมใน total และ counts.unknown', async () => {
    mocks.rpc = () => ({
      data: [{ status: 'draft', total: 1 }, { status: 'weird', total: 2 }, { status: null, total: 4 }],
      error: null,
    });
    const { countRowsByStatus } = await load();
    await expect(countRowsByStatus('t', STATUSES)).resolves.toEqual({ total: 7, counts: { draft: 1, unknown: 6 } });
  });

  it('แปลงจำนวนที่เป็นข้อความ, ค่าว่างเป็น 0, และรวมแถวสถานะซ้ำ', async () => {
    mocks.rpc = () => ({
      data: [{ status: 'pending', total: '2' }, { status: 'pending', total: 3 }, { status: 'draft', total: null }],
      error: null,
    });
    const { countRowsByStatus } = await load();
    await expect(countRowsByStatus('t', STATUSES)).resolves.toEqual({ total: 5, counts: { pending: 5 } });
  });

  it('ตารางว่าง → total 0 ไม่มี unknown', async () => {
    mocks.rpc = () => ({ data: [], error: null });
    const { countRowsByStatus } = await load();
    await expect(countRowsByStatus('t', STATUSES)).resolves.toEqual({ total: 0, counts: {} });
  });
});

describe('countRowsByStatus ถอยกลับไปนับทีละสถานะ', () => {
  const STATUSES = ['draft', 'issued'];
  const headCounts = (byStatus, total) => (state) => {
    const status = filterValue(state, 'eq', 'status');
    return { count: status === undefined ? total : byStatus[status], error: null };
  };

  it('ยังไม่มีฟังก์ชัน (PGRST202) → นับทีละสถานะ และไม่ลองเรียก RPC ซ้ำในครั้งถัดไป', async () => {
    mocks.tables.stock_requests = headCounts({ draft: 2, issued: 3 }, 6);
    const { countRowsByStatus } = await load();
    await expect(countRowsByStatus('stock_requests', STATUSES)).resolves.toEqual({ total: 6, counts: { draft: 2, issued: 3, unknown: 1 } });
    await countRowsByStatus('stock_requests', STATUSES);
    expect(mocks.rpcCalls).toHaveLength(1);
  });

  it.each([
    ['42883', 'x'],
    ['', 'function public.count_rows_by_status(text) does not exist'],
  ])('รหัส %j / ข้อความ %j ถือว่าไม่มีฟังก์ชัน จึงจำไว้', async (code, message) => {
    mocks.rpc = () => ({ data: null, error: { code, message } });
    mocks.tables.t = headCounts({ draft: 0, issued: 0 }, 0);
    const { countRowsByStatus } = await load();
    await countRowsByStatus('t', STATUSES);
    await countRowsByStatus('t', STATUSES);
    expect(mocks.rpcCalls).toHaveLength(1);
  });

  it('RPC พลาดด้วยเหตุอื่น (เช่นเครือข่าย) → ถอยกลับครั้งนี้ แต่ครั้งถัดไปยังลอง RPC', async () => {
    mocks.rpc = () => ({ data: null, error: { code: '08006', message: 'connection failure' } });
    mocks.tables.t = headCounts({ draft: 1, issued: 1 }, 2);
    const { countRowsByStatus } = await load();
    await expect(countRowsByStatus('t', STATUSES)).resolves.toEqual({ total: 2, counts: { draft: 1, issued: 1 } });
    await countRowsByStatus('t', STATUSES);
    expect(mocks.rpcCalls).toHaveLength(2);
  });

  it('RPC ตอบสำเร็จแต่ไม่ใช่อาร์เรย์ → ถอยกลับ', async () => {
    mocks.rpc = () => ({ data: { total: 99 }, error: null });
    mocks.tables.t = headCounts({ draft: 4, issued: 0 }, 4);
    const { countRowsByStatus } = await load();
    await expect(countRowsByStatus('t', STATUSES)).resolves.toEqual({ total: 4, counts: { draft: 4 } });
  });

  it('คิวรีนับแบบ head ครั้งเดียวต่อสถานะ + รวม และเฉพาะสถานะมีตัวกรอง status', async () => {
    mocks.tables.t = headCounts({ draft: 1, issued: 1 }, 2);
    const { countRowsByStatus } = await load();
    await countRowsByStatus('t', STATUSES);
    const all = callsTo('t');
    expect(all).toHaveLength(3);
    const eqStatuses = all.map((c) => filterValue(c, 'eq', 'status')).sort((a, b) => String(a).localeCompare(String(b)));
    expect(eqStatuses).toEqual(['draft', 'issued', undefined].sort((a, b) => String(a).localeCompare(String(b))));
    expect(all[0].filters[0]).toEqual(['select', 'id', { count: 'exact', head: true }]);
  });

  it('count เป็น null นับเป็น 0', async () => {
    mocks.tables.t = () => ({ count: null, error: null });
    const { countRowsByStatus } = await load();
    await expect(countRowsByStatus('t', STATUSES)).resolves.toEqual({ total: 0, counts: {} });
  });

  it('คิวรีใด ๆ พลาด → throw', async () => {
    mocks.tables.t = (state) =>
      filterValue(state, 'eq', 'status') === 'issued' ? { count: null, error: new Error('count failed') } : { count: 1, error: null };
    const { countRowsByStatus } = await load();
    await expect(countRowsByStatus('t', STATUSES)).rejects.toThrow('count failed');
  });
});

describe('lastModifiedValue / lastModifiedTime', () => {
  it('ใช้ updated_at', async () => {
    const { lastModifiedValue } = await load();
    expect(lastModifiedValue({ updated_at: '2026-12-02T00:00:00Z', created_at: '2026-12-01T00:00:00Z' })).toBe('2026-12-02T00:00:00.000Z');
  });

  it('ใบคืนของ: ใช้ responded_at เมื่อใหม่กว่า updated_at', async () => {
    const { lastModifiedValue } = await load();
    expect(lastModifiedValue({ updated_at: '2026-12-02T00:00:00Z', responded_at: '2026-12-05T00:00:00Z' })).toBe('2026-12-05T00:00:00.000Z');
  });

  it('ใช้ updated_at เมื่อใหม่กว่า responded_at', async () => {
    const { lastModifiedValue } = await load();
    expect(lastModifiedValue({ updated_at: '2026-12-09T00:00:00Z', responded_at: '2026-12-05T00:00:00Z' })).toBe('2026-12-09T00:00:00.000Z');
  });

  it('มีแต่ responded_at ก็ใช้ได้', async () => {
    const { lastModifiedValue } = await load();
    expect(lastModifiedValue({ responded_at: '2026-12-05T00:00:00Z', created_at: '2026-12-01T00:00:00Z' })).toBe('2026-12-05T00:00:00.000Z');
  });

  it('ไม่มีวันแก้ไข → ใช้ created_at ตามที่เก็บไว้', async () => {
    const { lastModifiedValue } = await load();
    expect(lastModifiedValue({ created_at: '2026-12-01T08:00:00+07:00' })).toBe('2026-12-01T08:00:00+07:00');
  });

  it('วันที่ที่อ่านไม่ได้ถูกข้าม', async () => {
    const { lastModifiedValue } = await load();
    expect(lastModifiedValue({ updated_at: 'ไม่ใช่วันที่', responded_at: '2026-12-05T00:00:00Z' })).toBe('2026-12-05T00:00:00.000Z');
    expect(lastModifiedValue({ updated_at: 'ไม่ใช่วันที่', created_at: '2026-12-01' })).toBe('2026-12-01');
  });

  it('ไม่มีข้อมูลเลย → null และเวลา 0', async () => {
    const { lastModifiedValue, lastModifiedTime } = await load();
    expect(lastModifiedValue({})).toBeNull();
    expect(lastModifiedValue(null)).toBeNull();
    expect(lastModifiedTime(undefined)).toBe(0);
  });

  it('lastModifiedTime คืนมิลลิวินาที', async () => {
    const { lastModifiedTime } = await load();
    expect(lastModifiedTime({ updated_at: '2026-12-02T00:00:00Z' })).toBe(Date.parse('2026-12-02T00:00:00Z'));
  });
});

describe('loadPendingReturnApprovals', () => {
  const HEADERS = [
    { id: 'h1', return_request_no: 'RET-1', request_id: 'q1', requester_id: 'p1', created_at: '2026-12-01' },
    { id: 'h2', return_request_no: 'RET-2', request_id: 'q2', requester_id: 'p2', created_at: '2026-12-02' },
    { id: 'h3', return_request_no: 'RET-3', request_id: 'q3', requester_id: 'p1', created_at: '2026-12-03' },
  ];
  const REQUESTS = [
    { id: 'q1', request_no: 'REQ-1', department_id: 'D1' },
    { id: 'q2', request_no: 'REQ-2', department_id: 'D2' },
    { id: 'q3', request_no: 'REQ-3', department_id: 'D1' },
  ];

  function setup({ roles = [], department = 'D1', headers = HEADERS, requests = REQUESTS, people = [{ user_id: 'p1', full_name: 'สมชาย' }] } = {}) {
    mocks.tables.user_roles = () => ({ data: roles.map((role) => ({ role })), error: null });
    mocks.tables.profiles = (state) =>
      state.filters.some((f) => f[0] === 'in')
        ? { data: people, error: null }
        : { data: department ? { department_id: department } : null, error: null };
    mocks.tables.stock_return_requests = () => ({ data: headers, error: null });
    mocks.tables.stock_requests = () => ({ data: requests, error: null });
  }
  const ids = (rows) => rows.map((r) => r.id);

  it('ไม่มีผู้ใช้ที่เข้าสู่ระบบ → throw', async () => {
    mocks.user = null;
    const { loadPendingReturnApprovals } = await load();
    await expect(loadPendingReturnApprovals()).rejects.toThrow('ไม่พบผู้ใช้ที่เข้าสู่ระบบ');
  });

  it('คิวรีเฉพาะสถานะ pending_approval เรียงเก่าสุดก่อน', async () => {
    setup({ roles: ['admin'] });
    const { loadPendingReturnApprovals } = await load();
    await loadPendingReturnApprovals();
    const filters = callsTo('stock_return_requests')[0].filters;
    expect(filters).toContainEqual(['eq', 'status', 'pending_approval']);
    expect(filters).toContainEqual(['order', 'created_at', { ascending: true }]);
  });

  it('admin เห็นทุกแผนก แม้ไม่มีแผนกของตัวเอง', async () => {
    setup({ roles: ['admin'], department: null });
    const { loadPendingReturnApprovals } = await load();
    expect(ids(await loadPendingReturnApprovals())).toEqual(['h1', 'h2', 'h3']);
  });

  it('ผู้อนุมัติเห็นเฉพาะใบเบิกต้นทางในแผนกตัวเอง', async () => {
    setup({ roles: ['approver'], department: 'D1' });
    const { loadPendingReturnApprovals } = await load();
    expect(ids(await loadPendingReturnApprovals())).toEqual(['h1', 'h3']);
  });

  it('ไม่ใช่ admin และไม่มีแผนก → ไม่เห็นอะไรเลย', async () => {
    setup({ roles: ['approver'], department: null });
    const { loadPendingReturnApprovals } = await load();
    expect(await loadPendingReturnApprovals()).toEqual([]);
  });

  it('ใบคืนของที่หาใบเบิกต้นทางไม่เจอ: admin เห็น (request เป็น null) ผู้อนุมัติไม่เห็น', async () => {
    setup({ roles: ['admin'], requests: [REQUESTS[0]] });
    const { loadPendingReturnApprovals } = await load();
    const rows = await loadPendingReturnApprovals();
    expect(rows.find((r) => r.id === 'h2').request).toBeNull();

    setup({ roles: ['approver'], department: 'D1', requests: [REQUESTS[0]] });
    expect(ids(await loadPendingReturnApprovals())).toEqual(['h1']);
  });

  it('ใส่ใบเบิกต้นทางและชื่อผู้ขอ (ไม่พบชื่อ → สตริงว่าง)', async () => {
    setup({ roles: ['admin'] });
    const { loadPendingReturnApprovals } = await load();
    const rows = await loadPendingReturnApprovals();
    expect(rows[0]).toMatchObject({ id: 'h1', requesterName: 'สมชาย', request: { request_no: 'REQ-1' } });
    expect(rows[1]).toMatchObject({ id: 'h2', requesterName: '' });
  });

  it('คิวรีใบเบิกและโปรไฟล์ด้วย id ไม่ซ้ำ', async () => {
    setup({ roles: ['admin'] });
    const { loadPendingReturnApprovals } = await load();
    await loadPendingReturnApprovals();
    expect(filterValue(callsTo('stock_requests')[0], 'in', 'id')).toEqual(['q1', 'q2', 'q3']);
    const nameQuery = callsTo('profiles').find((c) => c.filters.some((f) => f[0] === 'in'));
    expect(filterValue(nameQuery, 'in', 'user_id')).toEqual(['p1', 'p2']);
  });

  it('ไม่มีใบคืนของรออนุมัติ → ไม่คิวรีใบเบิกและโปรไฟล์ชื่อ', async () => {
    setup({ roles: ['admin'], headers: [] });
    const { loadPendingReturnApprovals } = await load();
    expect(await loadPendingReturnApprovals()).toEqual([]);
    expect(callsTo('stock_requests')).toHaveLength(0);
    expect(callsTo('profiles').filter((c) => c.filters.some((f) => f[0] === 'in'))).toHaveLength(0);
  });

  it('คิวรีบทบาทพลาด → throw (ไม่เดาว่าไม่ใช่ admin)', async () => {
    setup();
    mocks.tables.user_roles = () => ({ data: null, error: new Error('roles down') });
    const { loadPendingReturnApprovals } = await load();
    await expect(loadPendingReturnApprovals()).rejects.toThrow('roles down');
  });

  it('คิวรีใบคืนของพลาด → throw', async () => {
    setup({ roles: ['admin'] });
    mocks.tables.stock_return_requests = () => ({ data: null, error: new Error('headers down') });
    const { loadPendingReturnApprovals } = await load();
    await expect(loadPendingReturnApprovals()).rejects.toThrow('headers down');
  });

  it('คิวรีใบเบิกพลาด → throw', async () => {
    setup({ roles: ['admin'] });
    mocks.tables.stock_requests = () => ({ data: null, error: new Error('requests down') });
    const { loadPendingReturnApprovals } = await load();
    await expect(loadPendingReturnApprovals()).rejects.toThrow('requests down');
  });

  it('โหลดแผนกของผู้ใช้พลาด → throw (ไม่แสดงรายการว่างเงียบ ๆ)', async () => {
    setup({ roles: [] });
    mocks.tables.profiles = (state) =>
      state.filters.some((f) => f[0] === 'in') ? { data: [], error: null } : { data: null, error: new Error('profile down') };
    const { loadPendingReturnApprovals } = await load();
    await expect(loadPendingReturnApprovals()).rejects.toThrow('profile down');
  });

  it('โหลดชื่อผู้ขอพลาด → ยังคืนรายการ โดยชื่อว่าง', async () => {
    setup({ roles: ['admin'] });
    mocks.tables.profiles = (state) =>
      state.filters.some((f) => f[0] === 'in') ? { data: null, error: new Error('names down') } : { data: { department_id: 'D1' }, error: null };
    const { loadPendingReturnApprovals } = await load();
    const rows = await loadPendingReturnApprovals();
    expect(ids(rows)).toEqual(['h1', 'h2', 'h3']);
    expect(rows.every((r) => r.requesterName === '')).toBe(true);
  });
});
