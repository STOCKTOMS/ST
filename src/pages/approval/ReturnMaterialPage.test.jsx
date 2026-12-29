// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  headers: [], headersError: null, headersHook: null, headersCalls: 0,
  requests: [], requestsError: null,
  lines: {}, linesError: null,
  items: [], received: [], whError: null,
  warehouses: [], blankRows: [],
  updates: [], updateResult: null,
  rpc: null, rpcCalls: [],
  remember: vi.fn(),
}));

vi.mock('../../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  const find = (state, method) => state.filters.find(([m]) => m === method);
  return {
    supabase: {
      from: (table) => {
        const builder = queryBuilder((state) => {
          if (table === 'stock_return_requests') {
            h.headersCalls += 1;
            if (h.headersHook) return h.headersHook(h.headersCalls);
            return h.headersError ? { data: null, error: h.headersError } : { data: h.headers, error: null };
          }
          if (table === 'stock_requests') {
            if (h.requestsError) return { data: null, error: h.requestsError };
            const ids = find(state, 'in')?.[2] ?? [];
            return { data: h.requests.filter((r) => ids.includes(r.id)), error: null };
          }
          if (table === 'stock_return_request_items') {
            if (h.linesError) return { data: null, error: h.linesError };
            const id = find(state, 'eq')?.[2];
            return { data: h.lines[id] ?? [], error: null };
          }
          if (table === 'stock_request_items') {
            const ids = find(state, 'in')?.[2] ?? [];
            return { data: h.items.filter((r) => ids.includes(r.id)), error: null };
          }
          if (table === 'stock_return_items') {
            const ids = find(state, 'in')?.[2] ?? [];
            return { data: h.received.filter((r) => ids.includes(r.request_item_id)), error: null };
          }
          if (table === 'warehouses') {
            return h.whError ? { data: null, error: h.whError } : { data: h.warehouses, error: null };
          }
          return { data: [], error: null };
        });
        builder.update = (values) =>
          queryBuilder((state) => {
            h.updates.push({ table, values, filters: state.filters });
            return h.updateResult();
          });
        return builder;
      },
      rpc: (name, args) => {
        h.rpcCalls.push([name, args]);
        return h.rpc(name, args);
      },
    },
  };
});
vi.mock('../../lib/stock/blankReturn.js', () => ({ loadPendingBlankReturnReceives: async () => h.blankRows }));
vi.mock('../../lib/core/activityLog.js', () => ({ rememberReturnNo: (...a) => h.remember(...a) }));

import ReturnMaterialPage from './ReturnMaterialPage.jsx';

const H1 = { id: 'ret-1', return_request_no: 'RT-001', request_id: 'req-1', reason: 'งานเลิก', created_at: '2026-12-01T01:00:00Z', status: 'pending' };
const H2 = { id: 'ret-2', return_request_no: 'RT-002', request_id: 'req-2', reason: null, created_at: '2026-12-02T01:00:00Z', status: 'pending' };
const REQ1 = { id: 'req-1', request_no: 'RQ-100', requester_id: 'u1', job_name: 'งานเครื่องกด', status: 'issued', requester: { full_name: 'สมชาย ใจดี' } };
const REQ2 = { id: 'req-2', request_no: 'RQ-200', requester_id: 'u2', job_name: 'งานทาสี', status: 'issued', requester: { full_name: 'สมหญิง รักงาน' } };
const BLANK = {
  id: 'blank-1', _blank: true, return_request_no: 'BR-001', slip_no: 'BR-001', request_id: null, request: null,
  reason: 'เหลือจากงาน', job_name: 'งานนอก', job_no: 'J-9', customer_name: 'ลูกค้า ก', requesterName: 'สมศักดิ์',
  created_at: '2026-12-01T12:00:00Z',
  items: [{ quantity: 4, note: 'สภาพดี', part: { part_code: 'P-009', part_name: 'สายพาน', unit: 'เส้น' } }],
};
const IT1 = { id: 'it-1', quantity_issued: 5, part: { part_code: 'P-001', part_name: 'ลูกปืน', unit: 'ชิ้น' } };
const IT2 = { id: 'it-2', quantity_issued: 2, part: { part_code: 'P-002', part_name: 'น็อต', unit: 'ตัว' } };

let confirmSpy;

const lines1 = [
  { return_request_id: 'ret-1', request_item_id: 'it-1', quantity: 3 }, // จ่าย 5 คืนแล้ว 1 → คืนได้อีก 4 → ค่าเริ่มต้น 3
  { return_request_id: 'ret-1', request_item_id: 'it-2', quantity: 2 }, // จ่าย 2 คืนแล้ว 2 → คืนได้อีก 0
];

beforeEach(() => {
  h.headers = [H1];
  h.headersError = null;
  h.headersHook = null;
  h.headersCalls = 0;
  h.requests = [REQ1, REQ2];
  h.requestsError = null;
  h.lines = { 'ret-1': lines1 };
  h.linesError = null;
  h.items = [IT1, IT2];
  h.received = [
    { request_item_id: 'it-1', quantity_returned: 1 },
    { request_item_id: 'it-2', quantity_returned: 2 },
  ];
  h.whError = null;
  h.warehouses = [{ id: 'wh-1', name: 'คลังหลัก' }, { id: 'wh-2', name: 'คลังสำรอง' }];
  h.blankRows = [];
  h.updates = [];
  h.updateResult = () => ({ data: [{ id: 'ret-1' }], error: null });
  h.rpcCalls = [];
  h.rpc = vi.fn(async () => ({ data: [{ return_no: 'RN-0001' }], error: null }));
  h.remember.mockReset();
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const card = (no) => screen.findByRole('button', { name: `เปิดใบคืนของ ${no}` });
async function openDetail(no = 'RT-001') {
  fireEvent.click(await card(no));
  await screen.findByRole('button', { name: 'ยืนยันรับคืนวัสดุ' });
}
const qtyInput = (unit) => screen.getByLabelText(new RegExp(`จำนวนที่คลังรับคืนจริง \\(${unit}\\)`));
const noteBox = () => screen.getByLabelText(/หมายเหตุจากคลัง/);
const confirmBtn = () => screen.getByRole('button', { name: 'ยืนยันรับคืนวัสดุ' });
const rejectBtn = () => screen.getByRole('button', { name: 'ไม่อนุมัติ' });

describe('รายการใบคืนของที่รอตรวจรับ', () => {
  it('แสดงใบคืนของ ใบเบิก ผู้ขอคืน และตัวนับ', async () => {
    render(<ReturnMaterialPage />);
    const c = await card('RT-001');
    expect(within(c).getByText('RQ-100')).toBeTruthy();
    expect(within(c).getByText('สมชาย ใจดี')).toBeTruthy();
    expect(within(c).getByText('รอคลังตรวจรับ')).toBeTruthy();
    expect(screen.getByText(/รอตรวจรับทั้งหมด 1 ใบ/)).toBeTruthy();
  });

  it('ไม่มีเลขที่ใบคืนเลย → ใช้ id 8 ตัวแรก และไม่มีชื่อผู้ขอ → แสดงรหัสผู้ใช้', async () => {
    h.headers = [{ ...H1, id: 'abcdef12-3456', return_request_no: null }];
    h.requests = [{ ...REQ1, requester: null, requester_id: 'u1234567-xyz' }];
    render(<ReturnMaterialPage />);
    const c = await card('ใบคืน abcdef12');
    expect(within(c).getByText('ผู้ใช้ u1234567…')).toBeTruthy();
  });

  it('ไม่แสดงใบคืนของที่ใบเบิกคืนเสร็จ/ยกเลิก/ถูกปฏิเสธไปแล้ว', async () => {
    h.headers = [
      H1,
      { ...H2, id: 'r-ret', return_request_no: 'RT-R', request_id: 'rq-r' },
      { ...H2, id: 'r-can', return_request_no: 'RT-C', request_id: 'rq-c' },
      { ...H2, id: 'r-rej', return_request_no: 'RT-J', request_id: 'rq-j' },
    ];
    h.requests = [REQ1, { ...REQ2, id: 'rq-r', status: 'returned' }, { ...REQ2, id: 'rq-c', status: 'cancelled' }, { ...REQ2, id: 'rq-j', status: 'rejected' }];
    render(<ReturnMaterialPage />);
    await card('RT-001');
    expect(screen.queryByRole('button', { name: /RT-R|RT-C|RT-J/ })).toBeNull();
    expect(screen.getByText(/รอตรวจรับทั้งหมด 1 ใบ/)).toBeTruthy();
  });

  it('ไม่มีใบคืนของ → ข้อความว่าง', async () => {
    h.headers = [];
    render(<ReturnMaterialPage />);
    expect(await screen.findByText('ไม่มีใบคืนของที่รอตรวจรับ')).toBeTruthy();
  });

  it('รวมใบคืนของเปล่า เรียงเก่าสุดก่อน พร้อมป้าย และโหลดรายชื่อคลัง', async () => {
    h.headers = [H2];
    h.blankRows = [BLANK];
    render(<ReturnMaterialPage />);
    await card('RT-002');
    const cards = screen.getAllByRole('button').filter((b) => b.className.includes('request-list-card'));
    expect(cards.map((c) => c.getAttribute('aria-label'))).toEqual(['เปิดใบคืนของ BR-001', 'เปิดใบคืนของ RT-002']);
    expect(within(cards[0]).getByText('ใบคืนของเปล่า')).toBeTruthy();
    expect(within(cards[0]).getByText('— (ไม่อ้างอิง)')).toBeTruthy();
    expect(within(cards[0]).getByText('สมศักดิ์')).toBeTruthy();
  });

  it('โหลดใบคืนของพลาด → แจ้ง error ไม่ขึ้นข้อความ "ไม่มีใบคืนของ"', async () => {
    h.headersError = { message: 'permission denied' };
    render(<ReturnMaterialPage />);
    expect((await screen.findByRole('alert')).textContent).toContain('โหลดใบคืนของไม่สำเร็จ: permission denied');
    expect(screen.queryByText('ไม่มีใบคืนของที่รอตรวจรับ')).toBeNull();
  });

  it('โหลดข้อมูลใบเบิกพลาด → แจ้ง error', async () => {
    h.requestsError = { message: 'rls' };
    render(<ReturnMaterialPage />);
    expect((await screen.findByRole('alert')).textContent).toContain('โหลดใบคืนของไม่สำเร็จ: rls');
  });

  it('error ไม่มีข้อความ → ใช้ข้อความกลาง', async () => {
    h.headersError = {};
    render(<ReturnMaterialPage />);
    expect((await screen.findByRole('alert')).textContent).toContain('เกิดข้อผิดพลาด กรุณาลองใหม่');
  });

  it('กดรีเฟรชแล้ว error หาย และโหลดใหม่', async () => {
    h.headersError = { message: 'boom' };
    render(<ReturnMaterialPage />);
    await screen.findByRole('alert');
    h.headersError = null;
    fireEvent.click(screen.getByRole('button', { name: /รีเฟรช/ }));
    await card('RT-001');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(h.headersCalls).toBe(2);
  });

  it('refreshKey เปลี่ยน (แจ้งเตือนใหม่) → โหลดซ้ำ ครั้งแรกไม่โหลดซ้อน', async () => {
    const { rerender } = render(<ReturnMaterialPage refreshKey={0} />);
    await card('RT-001');
    expect(h.headersCalls).toBe(1);
    h.headers = [H1, H2];
    rerender(<ReturnMaterialPage refreshKey={1} />);
    await card('RT-002');
    expect(h.headersCalls).toBe(2);
  });

  it('คำตอบของคำขอเก่าที่มาช้า ไม่เขียนทับรายการล่าสุด', async () => {
    let releaseOld;
    h.headersHook = (n) => {
      if (n === 1) return new Promise((resolve) => { releaseOld = () => resolve({ data: [{ ...H1, return_request_no: 'RT-OLD' }], error: null }); });
      return { data: [{ ...H2, return_request_no: 'RT-NEW' }], error: null };
    };
    const { rerender } = render(<ReturnMaterialPage refreshKey={0} />);
    rerender(<ReturnMaterialPage refreshKey={1} />);
    await card('RT-NEW');
    releaseOld();
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole('button', { name: 'เปิดใบคืนของ RT-OLD' })).toBeNull();
    expect(screen.getByRole('button', { name: 'เปิดใบคืนของ RT-NEW' })).toBeTruthy();
  });

  it('คำตอบ error ของคำขอเก่าที่มาช้า ไม่ขึ้น error ทับรายการใหม่ และไม่ปิดสถานะโหลดของคำขอใหม่', async () => {
    let failOld;
    h.headersHook = (n) => {
      if (n === 1) return new Promise((resolve) => { failOld = () => resolve({ data: null, error: { message: 'old boom' } }); });
      return { data: [H2], error: null };
    };
    const { rerender } = render(<ReturnMaterialPage refreshKey={0} />);
    rerender(<ReturnMaterialPage refreshKey={1} />);
    await card('RT-002');
    failOld();
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('โหลดรายชื่อคลังพลาด (มีใบคืนของเปล่า) → แจ้ง error แต่ยังเห็นรายการ', async () => {
    h.blankRows = [BLANK];
    h.whError = { message: 'wh down' };
    render(<ReturnMaterialPage />);
    await card('BR-001');
    expect(screen.getByRole('alert').textContent).toContain('โหลดรายชื่อคลังไม่สำเร็จ');
    expect(screen.getByRole('alert').textContent).toContain('wh down');
  });
});

describe('ค้นหา', () => {
  beforeEach(() => {
    h.headers = [H1, H2];
    h.blankRows = [BLANK];
  });

  it.each([
    ['เลขที่ใบคืน', 'rt-002', ['RT-002']],
    ['เลขที่ใบเบิก', 'RQ-100', ['RT-001']],
    ['ชื่อผู้ขอคืน', 'สมหญิง', ['RT-002']],
    ['ชื่องานของใบเบิก', 'ทาสี', ['RT-002']],
    ['เหตุผล', 'งานเลิก', ['RT-001']],
    ['ชื่อผู้ขอของใบคืนเปล่า', 'สมศักดิ์', ['BR-001']],
    ['เลขที่งานของใบคืนเปล่า', 'j-9', ['BR-001']],
  ])('ค้นหาด้วย%s', async (_name, text, expected) => {
    render(<ReturnMaterialPage />);
    await card('RT-001');
    fireEvent.change(screen.getByLabelText('ค้นหาใบคืนของ'), { target: { value: text } });
    const labels = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label')).filter((l) => l?.startsWith('เปิดใบคืนของ'));
    expect(labels).toEqual(expected.map((n) => `เปิดใบคืนของ ${n}`));
  });

  it('ไม่พบ → ข้อความให้เปลี่ยนคำค้น และตัดช่องว่างหัวท้าย', async () => {
    render(<ReturnMaterialPage />);
    await card('RT-001');
    fireEvent.change(screen.getByLabelText('ค้นหาใบคืนของ'), { target: { value: 'ไม่มีแน่นอน' } });
    expect(screen.getByText('ลองเปลี่ยนคำค้นหา')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('ค้นหาใบคืนของ'), { target: { value: '  RT-001  ' } });
    expect(screen.getByRole('button', { name: 'เปิดใบคืนของ RT-001' })).toBeTruthy();
  });
});

describe('เปิดรายละเอียด', () => {
  it('แสดงจำนวนที่แจ้ง/จ่ายจริง/รับคืนแล้ว/คืนได้อีก และค่าเริ่มต้นไม่เกินที่คืนได้', async () => {
    render(<ReturnMaterialPage />);
    await openDetail();
    expect(screen.getByText(/ผู้ขอแจ้งคืน 3 ชิ้น · จ่ายจริง 5 · คลังรับคืนแล้ว 1 · คืนได้อีก 4/)).toBeTruthy();
    expect(screen.getByText(/ผู้ขอแจ้งคืน 2 ตัว · จ่ายจริง 2 · คลังรับคืนแล้ว 2 · คืนได้อีก 0/)).toBeTruthy();
    expect(qtyInput('ชิ้น').value).toBe('3');
    expect(qtyInput('ตัว').value).toBe('0');
    expect(qtyInput('ตัว').disabled).toBe(true);
    expect(qtyInput('ชิ้น').getAttribute('max')).toBe('3');
  });

  it('ยอดที่คืนได้น้อยกว่าที่แจ้ง → ค่าเริ่มต้นเท่ายอดที่คืนได้', async () => {
    h.received = [{ request_item_id: 'it-1', quantity_returned: 4 }, { request_item_id: 'it-1', quantity_returned: 0.5 }];
    render(<ReturnMaterialPage />);
    await openDetail();
    expect(qtyInput('ชิ้น').value).toBe('0.5');
  });

  it('ปุ่มกลับ/ยกเลิก กลับไปหน้ารายการ', async () => {
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.click(screen.getByRole('button', { name: '← กลับไปรายการใบคืนของ' }));
    await card('RT-001');
    fireEvent.click(await card('RT-001'));
    fireEvent.click(await screen.findByRole('button', { name: 'ยกเลิก' }));
    await card('RT-001');
  });

  it('เปิดด้วยปุ่ม Enter/Space ที่การ์ด', async () => {
    render(<ReturnMaterialPage />);
    fireEvent.keyDown(await card('RT-001'), { key: 'Enter' });
    await screen.findByRole('button', { name: 'ยืนยันรับคืนวัสดุ' });
  });

  it('โหลดรายการในใบพลาด → แจ้ง error + ปุ่มลองใหม่ ไม่ค้าง "กำลังโหลด"', async () => {
    h.linesError = { message: 'lines down' };
    render(<ReturnMaterialPage />);
    fireEvent.click(await card('RT-001'));
    expect((await screen.findByRole('alert')).textContent).toContain('โหลดรายการในใบคืนของไม่สำเร็จ: lines down');
    expect(screen.queryByText('กำลังโหลดรายละเอียด...')).toBeNull();
    h.linesError = null;
    fireEvent.click(screen.getByRole('button', { name: 'ลองโหลดอีกครั้ง' }));
    await screen.findByRole('button', { name: 'ยืนยันรับคืนวัสดุ' });
    expect(qtyInput('ชิ้น').value).toBe('3');
  });

  it('ใบที่เปิดแล้วเปิดซ้ำไม่โหลดรายการใหม่ (แต่ค่าที่แก้ไว้ยังอยู่)', async () => {
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.change(qtyInput('ชิ้น'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: '← กลับไปรายการใบคืนของ' }));
    fireEvent.click(await card('RT-001'));
    await screen.findByRole('button', { name: 'ยืนยันรับคืนวัสดุ' });
    expect(qtyInput('ชิ้น').value).toBe('2');
  });

  it('focusId เปิดใบที่ระบุอัตโนมัติ', async () => {
    render(<ReturnMaterialPage focusId="ret-1" />);
    await screen.findByRole('button', { name: 'ยืนยันรับคืนวัสดุ' });
    expect(screen.getByText('ใบคืนของ RT-001')).toBeTruthy();
  });

  it('focusId ที่ไม่อยู่ในรายการ → แจ้งว่าอาจถูกดำเนินการไปแล้ว', async () => {
    render(<ReturnMaterialPage focusId="ret-999" />);
    expect((await screen.findByRole('status')).textContent).toContain('ไม่พบใบคืนของที่ระบุ');
  });

  it('focusId แต่โหลดรายการพลาด → ไม่บอกว่า "ถูกดำเนินการไปแล้ว" (บอกแค่ error โหลดพลาด)', async () => {
    h.headersError = { message: 'down' };
    render(<ReturnMaterialPage focusId="ret-1" />);
    await screen.findByRole('alert');
    expect(screen.queryByText(/ไม่พบใบคืนของที่ระบุ/)).toBeNull();
  });
});

describe('รับคืนวัสดุ (ใบคืนของปกติ)', () => {
  it('ส่ง RPC ด้วยรายการที่รับจริง เหตุผล และหมายเหตุที่ตัดช่องว่าง แล้วแจ้งสำเร็จและเอาใบออกจากรายการ', async () => {
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.change(qtyInput('ชิ้น'), { target: { value: '2.5' } });
    fireEvent.change(noteBox(), { target: { value: '  ครบ  ' } });
    h.headers = []; // หลังรับแล้วใบนี้ไม่ค้างในฐานข้อมูล
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(h.rpcCalls).toHaveLength(1));
    expect(h.rpcCalls[0]).toEqual(['receive_stock_return_and_close', {
      p_return_id: 'ret-1',
      p_request_id: 'req-1',
      p_items: [{ request_item_id: 'it-1', quantity_to_return: 2.5 }],
      p_reason: 'ตามใบคืนของ RT-001: งานเลิก',
      p_note: 'ครบ',
    }]);
    const msg = await screen.findByRole('status');
    expect(msg.textContent).toContain('รับคืนวัสดุตามใบคืนของ RT-001 สำเร็จ');
    expect(msg.textContent).toContain('RN-0001');
    expect(await screen.findByText('ไม่มีใบคืนของที่รอตรวจรับ')).toBeTruthy();
    expect(h.remember).toHaveBeenCalledWith('ret-1', 'RT-001');
  });

  it('ข้อความยืนยันสรุปรายการที่จะรับ และไม่ใส่รายการที่ 0', async () => {
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(confirmSpy).toHaveBeenCalled());
    const text = confirmSpy.mock.calls[0][0];
    expect(text).toContain('RT-001');
    expect(text).toContain('ใบเบิก RQ-100');
    expect(text).toContain('P-001 ลูกปืน: รับคืน 3 ชิ้น');
    expect(text).not.toContain('P-002');
  });

  it('ไม่มีเหตุผลในใบ และไม่มีหมายเหตุ → reason ไม่มี ":" และ p_note เป็น null', async () => {
    h.headers = [{ ...H1, reason: null }];
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.change(noteBox(), { target: { value: '   ' } });
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(h.rpcCalls).toHaveLength(1));
    expect(h.rpcCalls[0][1].p_reason).toBe('ตามใบคืนของ RT-001');
    expect(h.rpcCalls[0][1].p_note).toBeNull();
  });

  it('ผลตอบเป็นอ็อบเจ็กต์เดี่ยวก็อ่านเลขที่รับคืนได้ และไม่มีเลข → "—"', async () => {
    h.rpc = vi.fn(async () => ({ data: null, error: null }));
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.click(confirmBtn());
    expect((await screen.findByRole('status')).textContent).toContain('เลขที่รับคืน —');
  });

  it('ยกเลิกหน้าต่างยืนยัน → ไม่เรียก RPC', async () => {
    confirmSpy.mockReturnValue(false);
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.click(confirmBtn());
    await new Promise((r) => setTimeout(r, 20));
    expect(h.rpcCalls).toHaveLength(0);
    expect(confirmBtn().disabled).toBe(false);
  });

  it('จำนวนเกินที่ผู้ขอแจ้ง → error และไม่ถามยืนยัน', async () => {
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.change(qtyInput('ชิ้น'), { target: { value: '3.5' } });
    fireEvent.click(confirmBtn());
    expect((await screen.findByRole('alert')).textContent).toContain('เกินจำนวนที่ระบุในใบคืนของ (3)');
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(h.rpcCalls).toHaveLength(0);
  });

  it('จำนวนไม่เกินที่แจ้งแต่เกินที่จ่ายจริงและยังไม่คืน → error', async () => {
    h.received = [{ request_item_id: 'it-1', quantity_returned: 4 }, { request_item_id: 'it-2', quantity_returned: 2 }];
    h.lines = { 'ret-1': [{ return_request_id: 'ret-1', request_item_id: 'it-1', quantity: 3 }] };
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.change(qtyInput('ชิ้น'), { target: { value: '2' } });
    fireEvent.click(confirmBtn());
    expect((await screen.findByRole('alert')).textContent).toContain('เกินจำนวนที่จ่ายจริงและยังไม่คืน (1)');
    expect(h.rpcCalls).toHaveLength(0);
  });

  it('จำนวนติดลบ → ปฏิเสธ ไม่ปิดใบเป็น "สมบูรณ์" โดยเงียบ ๆ', async () => {
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.change(qtyInput('ชิ้น'), { target: { value: '-1' } });
    fireEvent.click(confirmBtn());
    expect((await screen.findByRole('alert')).textContent).toContain('ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป');
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(h.updates).toHaveLength(0);
    expect(h.rpcCalls).toHaveLength(0);
  });

  it('ช่องจำนวนว่าง = 0 (ข้ามรายการ) ไม่ใช่ error', async () => {
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.change(qtyInput('ชิ้น'), { target: { value: '' } });
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(confirmSpy).toHaveBeenCalled());
    expect(confirmSpy.mock.calls[0][0]).toContain('ไม่มีจำนวนที่ต้องรับเข้าสต็อก');
  });

  it('ทุกรายการเป็น 0 → ถามก่อนปิดใบเป็นสมบูรณ์ แล้วอัปเดตสถานะโดยไม่เรียก RPC รับสต็อก', async () => {
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.change(qtyInput('ชิ้น'), { target: { value: '0' } });
    fireEvent.change(noteBox(), { target: { value: 'คืนครบแล้ว' } });
    h.headers = [];
    fireEvent.click(confirmBtn());
    expect((await screen.findByRole('status')).textContent).toContain('ปิดใบคืนของ RT-001 เป็นสมบูรณ์แล้ว (ไม่มีการเพิ่มสต็อก)');
    expect(h.rpcCalls).toHaveLength(0);
    expect(h.updates).toHaveLength(1);
    expect(h.updates[0].values).toMatchObject({ status: 'received', response_note: 'คืนครบแล้ว' });
    expect(h.updates[0].filters).toContainEqual(['eq', 'id', 'ret-1']);
  });

  it('ยกเลิกการปิดใบที่ไม่มีจำนวน → ไม่อัปเดตอะไร', async () => {
    confirmSpy.mockReturnValue(false);
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.change(qtyInput('ชิ้น'), { target: { value: '0' } });
    fireEvent.click(confirmBtn());
    await new Promise((r) => setTimeout(r, 20));
    expect(h.updates).toHaveLength(0);
  });

  it('ปิดใบแต่ไม่มีสิทธิ์ (อัปเดตได้ 0 แถว) → แจ้ง error เรื่อง RLS', async () => {
    h.updateResult = () => ({ data: [], error: null });
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.change(qtyInput('ชิ้น'), { target: { value: '0' } });
    fireEvent.click(confirmBtn());
    expect((await screen.findByRole('alert')).textContent).toContain('ไม่มีสิทธิ์แก้ไข');
    expect(confirmBtn().disabled).toBe(false);
  });

  it('RPC พลาด → แจ้ง error ใบยังอยู่และกดใหม่ได้', async () => {
    h.rpc = vi.fn(async () => ({ data: null, error: { message: 'stock locked' } }));
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.click(confirmBtn());
    expect((await screen.findByRole('alert')).textContent).toBe('stock locked');
    expect(confirmBtn().disabled).toBe(false);
    h.rpc = vi.fn(async () => ({ data: [{ return_no: 'RN-9' }], error: null }));
    fireEvent.click(confirmBtn());
    expect((await screen.findByRole('status')).textContent).toContain('RN-9');
  });

  it('กดซ้ำระหว่างบันทึก → เรียก RPC ครั้งเดียว และปุ่มทั้งหมดปิด', async () => {
    let release;
    h.rpc = vi.fn(() => new Promise((resolve) => { release = () => resolve({ data: [{ return_no: 'RN-1' }], error: null }); }));
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(h.rpcCalls).toHaveLength(1));
    const busyBtn = screen.getByRole('button', { name: 'กำลังบันทึก...' });
    expect(busyBtn.disabled).toBe(true);
    expect(rejectBtn().disabled).toBe(true);
    fireEvent.click(busyBtn);
    fireEvent.click(rejectBtn());
    expect(h.rpcCalls).toHaveLength(1);
    expect(qtyInput('ชิ้น').disabled).toBe(true);
    h.headers = [];
    release();
    await screen.findByRole('status');
  });

  describe('ฐานข้อมูลยังไม่มีฟังก์ชันรับ+ปิดในชุดเดียว (วิธีเดิม)', () => {
    const missing = (code) => ({ data: null, error: { code, message: 'function not found' } });

    it.each(['PGRST202', '42883'])('รหัส %s → ใช้ receive_stock_return แล้วปิดใบ', async (code) => {
      h.rpc = vi.fn(async (name) => (name === 'receive_stock_return_and_close' ? missing(code) : { data: [{ return_no: 'RN-L1' }], error: null }));
      render(<ReturnMaterialPage />);
      await openDetail();
      h.headers = [];
      fireEvent.click(confirmBtn());
      expect((await screen.findByRole('status')).textContent).toContain('RN-L1');
      expect(h.rpcCalls.map(([n]) => n)).toEqual(['receive_stock_return_and_close', 'receive_stock_return']);
      expect(h.rpcCalls[1][1]).toEqual({
        p_request_id: 'req-1',
        p_items: [{ request_item_id: 'it-1', quantity_to_return: 3 }],
        p_reason: 'ตามใบคืนของ RT-001: งานเลิก',
      });
      expect(h.updates).toHaveLength(1);
      expect(h.updates[0].values.status).toBe('received');
    });

    it('วิธีเดิมรับสต็อกพลาด → error ปกติ ไม่ปิดใบ และยังกดใหม่ได้', async () => {
      h.rpc = vi.fn(async (name) => (name === 'receive_stock_return_and_close' ? missing('42883') : { data: null, error: { message: 'cannot receive' } }));
      render(<ReturnMaterialPage />);
      await openDetail();
      fireEvent.click(confirmBtn());
      expect((await screen.findByRole('alert')).textContent).toBe('cannot receive');
      expect(h.updates).toHaveLength(0);
      expect(confirmBtn().disabled).toBe(false);
    });

    it('ปิดใบพลาดครั้งแรกแต่ลองซ้ำสำเร็จ → สำเร็จปกติ', async () => {
      h.rpc = vi.fn(async (name) => (name === 'receive_stock_return_and_close' ? missing('42883') : { data: [{ return_no: 'RN-L2' }], error: null }));
      let n = 0;
      h.updateResult = () => (++n === 1 ? { data: null, error: { message: 'blip' } } : { data: [{ id: 'ret-1' }], error: null });
      render(<ReturnMaterialPage />);
      await openDetail();
      h.headers = [];
      fireEvent.click(confirmBtn());
      expect((await screen.findByRole('status')).textContent).toContain('RN-L2');
      expect(h.updates).toHaveLength(2);
    });

    it('เข้าสต็อกแล้วแต่ปิดใบพลาด 2 ครั้ง → เตือนไม่ให้รับซ้ำ และกดรับซ้ำไม่ได้จริง (สต็อกไม่เพิ่มซ้ำ)', async () => {
      h.rpc = vi.fn(async (name) => (name === 'receive_stock_return_and_close' ? missing('42883') : { data: [{ return_no: 'RN-L3' }], error: null }));
      h.updateResult = () => ({ data: null, error: { message: 'network lost' } });
      render(<ReturnMaterialPage />);
      await openDetail();
      fireEvent.click(confirmBtn());
      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toContain('บันทึกรับคืนวัสดุเข้าสต็อกแล้ว');
      expect(alert.textContent).toContain('อย่ากดรับคืนซ้ำ');
      expect(h.rpcCalls.filter(([n]) => n === 'receive_stock_return')).toHaveLength(1);

      confirmSpy.mockClear();
      fireEvent.click(confirmBtn());
      expect((await screen.findByRole('alert')).textContent).toContain('ห้ามรับคืนซ้ำ');
      expect(h.rpcCalls.filter(([n]) => n === 'receive_stock_return')).toHaveLength(1);
      expect(confirmSpy).not.toHaveBeenCalled();
    });
  });
});

describe('ไม่อนุมัติรับคืน (ใบคืนของปกติ)', () => {
  it('ต้องระบุเหตุผลก่อน', async () => {
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.change(noteBox(), { target: { value: '   ' } });
    fireEvent.click(rejectBtn());
    expect((await screen.findByRole('alert')).textContent).toContain('กรุณาระบุเหตุผลที่ไม่อนุมัติรับคืน');
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(h.updates).toHaveLength(0);
  });

  it('ยืนยันแล้วอัปเดตสถานะเป็น rejected พร้อมเหตุผล ไม่เรียก RPC สต็อก', async () => {
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.change(noteBox(), { target: { value: ' ของชำรุด ' } });
    h.headers = [];
    fireEvent.click(rejectBtn());
    expect((await screen.findByRole('status')).textContent).toContain('บันทึกไม่รับคืนตามใบคืนของ RT-001 แล้ว');
    expect(h.updates[0].values).toMatchObject({ status: 'rejected', response_note: 'ของชำรุด' });
    expect(h.rpcCalls).toHaveLength(0);
    expect(await screen.findByText('ไม่มีใบคืนของที่รอตรวจรับ')).toBeTruthy();
  });

  it('ยกเลิกหน้าต่างยืนยัน → ไม่อัปเดต', async () => {
    confirmSpy.mockReturnValue(false);
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.change(noteBox(), { target: { value: 'เหตุผล' } });
    fireEvent.click(rejectBtn());
    await new Promise((r) => setTimeout(r, 20));
    expect(h.updates).toHaveLength(0);
  });

  it('อัปเดตพลาด → แจ้ง error ใบยังอยู่', async () => {
    h.updateResult = () => ({ data: null, error: { message: 'update failed' } });
    render(<ReturnMaterialPage />);
    await openDetail();
    fireEvent.change(noteBox(), { target: { value: 'เหตุผล' } });
    fireEvent.click(rejectBtn());
    expect((await screen.findByRole('alert')).textContent).toBe('update failed');
    expect(confirmBtn().disabled).toBe(false);
  });
});

describe('ใบคืนของเปล่า', () => {
  beforeEach(() => {
    h.headers = [];
    h.blankRows = [BLANK];
  });

  it('แสดงรายการที่แจ้ง จำนวนล็อกไว้ตามที่แจ้ง ข้อมูลงาน/ลูกค้า และเลือกคลังได้', async () => {
    render(<ReturnMaterialPage />);
    await openDetail('BR-001');
    expect(screen.getByText('P-009 — สายพาน')).toBeTruthy();
    expect(screen.getByText(/ผู้ขอแจ้งคืน 4 เส้น · สภาพดี/)).toBeTruthy();
    const input = qtyInput('เส้น');
    expect(input.value).toBe('4');
    expect(input.disabled).toBe(true);
    expect(screen.getByText(/ใบคืนของเปล่า \(ไม่อ้างอิงใบเบิก\)/).textContent).toContain('งาน งานนอก (J-9) · ลูกค้า ลูกค้า ก');
    const select = screen.getByLabelText('คลังที่รับคืนเข้า');
    expect(select.value).toBe('wh-1');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['คลังหลัก', 'คลังสำรอง']);
  });

  it('รับคืนเข้าคลังที่เลือก ด้วย receive_blank_return ตามจำนวนทั้งใบ', async () => {
    render(<ReturnMaterialPage />);
    await openDetail('BR-001');
    fireEvent.change(screen.getByLabelText('คลังที่รับคืนเข้า'), { target: { value: 'wh-2' } });
    fireEvent.change(noteBox(), { target: { value: ' รับครบ ' } });
    h.blankRows = [];
    fireEvent.click(confirmBtn());
    expect((await screen.findByRole('status')).textContent).toContain('รับคืนวัสดุตามใบคืนของ BR-001 สำเร็จ');
    expect(h.rpcCalls).toEqual([['receive_blank_return', { p_slip_id: 'blank-1', p_warehouse_id: 'wh-2', p_note: 'รับครบ' }]]);
    expect(confirmSpy.mock.calls[0][0]).toContain('P-009 สายพาน: รับคืน 4 เส้น');
    expect(h.updates).toHaveLength(0);
    expect(await screen.findByText('ไม่มีใบคืนของที่รอตรวจรับ')).toBeTruthy();
  });

  it('ไม่มีหมายเหตุ → p_note เป็น null', async () => {
    render(<ReturnMaterialPage />);
    await openDetail('BR-001');
    h.blankRows = [];
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(h.rpcCalls).toHaveLength(1));
    expect(h.rpcCalls[0][1].p_note).toBeNull();
  });

  it('ไม่มีคลังให้เลือก → ขอให้เลือกคลัง ไม่เรียก RPC', async () => {
    h.warehouses = [];
    render(<ReturnMaterialPage />);
    await openDetail('BR-001');
    fireEvent.click(confirmBtn());
    expect((await screen.findByRole('alert')).textContent).toContain('กรุณาเลือกคลังที่รับคืน');
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(h.rpcCalls).toHaveLength(0);
  });

  it('ยกเลิกหน้าต่างยืนยัน → ไม่เรียก RPC', async () => {
    confirmSpy.mockReturnValue(false);
    render(<ReturnMaterialPage />);
    await openDetail('BR-001');
    fireEvent.click(confirmBtn());
    await new Promise((r) => setTimeout(r, 20));
    expect(h.rpcCalls).toHaveLength(0);
  });

  it('RPC พลาด → แจ้ง error ใบยังอยู่', async () => {
    h.rpc = vi.fn(async () => ({ data: null, error: { message: 'slip already received' } }));
    render(<ReturnMaterialPage />);
    await openDetail('BR-001');
    fireEvent.click(confirmBtn());
    expect((await screen.findByRole('alert')).textContent).toBe('slip already received');
    expect(confirmBtn().disabled).toBe(false);
  });

  it('ใบคืนของเปล่าไม่มีรายการ → แจ้งว่าไม่พบรายการ', async () => {
    h.blankRows = [{ ...BLANK, items: [] }];
    render(<ReturnMaterialPage />);
    await openDetail('BR-001');
    expect(screen.getByText('ไม่พบรายการในใบคืนของนี้')).toBeTruthy();
  });

  it('ไม่อนุมัติ: ต้องมีเหตุผล แล้วเรียก reject_blank_return', async () => {
    render(<ReturnMaterialPage />);
    await openDetail('BR-001');
    fireEvent.click(rejectBtn());
    expect((await screen.findByRole('alert')).textContent).toContain('กรุณาระบุเหตุผลที่ไม่อนุมัติรับคืน');
    expect(h.rpcCalls).toHaveLength(0);
    fireEvent.change(noteBox(), { target: { value: ' ไม่ตรงที่แจ้ง ' } });
    h.blankRows = [];
    fireEvent.click(rejectBtn());
    expect((await screen.findByRole('status')).textContent).toContain('บันทึกไม่รับคืนตามใบคืนของ BR-001 แล้ว');
    expect(h.rpcCalls).toEqual([['reject_blank_return', { p_slip_id: 'blank-1', p_note: 'ไม่ตรงที่แจ้ง' }]]);
  });

  it('ไม่อนุมัติ: RPC พลาด → แจ้ง error', async () => {
    h.rpc = vi.fn(async () => ({ data: null, error: { message: 'not allowed' } }));
    render(<ReturnMaterialPage />);
    await openDetail('BR-001');
    fireEvent.change(noteBox(), { target: { value: 'เหตุผล' } });
    fireEvent.click(rejectBtn());
    expect((await screen.findByRole('alert')).textContent).toBe('not allowed');
  });
});

describe('ไม่รับคืนบนมือถือ', () => {
  afterEach(() => { delete window.matchMedia; });

  it('เปิดแผงเหตุผล แล้วยืนยันครั้งเดียว', async () => {
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    render(<ReturnMaterialPage />);
    await openDetail();
    const confirmSpy = vi.spyOn(window, 'confirm');
    confirmSpy.mockClear();
    fireEvent.click(rejectBtn());
    fireEvent.click(screen.getByRole('button', { name: 'วัสดุชำรุด' }));
    fireEvent.click(screen.getByRole('button', { name: 'ยืนยันไม่รับคืน' }));
    expect((await screen.findByRole('status')).textContent).toContain('บันทึกไม่รับคืนตามใบคืนของ RT-001 แล้ว');
    expect(confirmSpy).not.toHaveBeenCalled();
  });
});
