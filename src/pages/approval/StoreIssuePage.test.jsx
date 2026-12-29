// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ tables: {}, rpc: null, seen: {} }));

vi.mock('../../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  return {
    supabase: {
      from: (table) => queryBuilder((state) => {
        mocks.seen[table] = state.filters;
        return mocks.tables[table]();
      }),
      rpc: (...args) => mocks.rpc(...args),
    },
  };
});

import StoreIssuePage from './StoreIssuePage.jsx';

const REQUESTS = [
  { id: 'a', request_no: 'REQ-001', status: 'pending_issue', created_at: '2026-12-03', submitted_at: '2026-12-03',
    warehouse_id: 'W1', job_name: 'ซ่อมปั๊ม', requester: { full_name: 'สมชาย ใจดี' }, department: { name: 'ซ่อมบำรุง' } },
  { id: 'b', request_no: 'REQ-002', status: 'partially_issued', created_at: '2026-12-02', submitted_at: '2026-12-02',
    warehouse_id: 'W1', job_name: 'เปลี่ยนสายพาน', requester: { full_name: 'สมหญิง รักงาน' }, department: { name: 'ผลิต' } },
];

// ใบเบิก REQ-001: P1 ขอ 10 (ยังไม่จ่าย, จอง 4) ยอดคงเหลือ 6 จอง 6 → พร้อมจ่าย 6-6+4 = 4
//                 P2 ขอ 5 สต็อกเหลือ 100 → แนะนำ 5 | P3 ไม่มียอดสต็อก | P4 จ่ายครบแล้ว
const ITEMS = [
  { id: 'i1', part_id: 'P1', location_id: null, quantity_requested: 10, quantity_reserved: 4, quantity_issued: 0,
    part: { part_code: 'P-001', part_name: 'ลูกปืน', unit: 'ตัว' } },
  { id: 'i2', part_id: 'P2', location_id: null, quantity_requested: 5, quantity_reserved: 0, quantity_issued: 0,
    part: { part_code: 'P-002', part_name: 'น็อต', unit: 'ตัว' } },
  { id: 'i3', part_id: 'P3', location_id: null, quantity_requested: 2, quantity_reserved: 0, quantity_issued: 0,
    part: { part_code: 'P-003', part_name: 'สายไฟ', unit: 'เมตร' } },
  { id: 'i4', part_id: 'P4', location_id: null, quantity_requested: 3, quantity_reserved: 0, quantity_issued: 3,
    part: { part_code: 'P-004', part_name: 'ซีล', unit: 'ชิ้น' } },
];
const BALANCES = [
  { part_id: 'P1', location_id: null, quantity_on_hand: 6, quantity_reserved: 6 },
  { part_id: 'P2', location_id: null, quantity_on_hand: 100, quantity_reserved: 0 },
  { part_id: 'P4', location_id: null, quantity_on_hand: 10, quantity_reserved: 0 },
];

const ok = (data) => () => ({ data, error: null });
let confirmSpy;

beforeEach(() => {
  mocks.seen = {};
  mocks.tables = {
    stock_requests: ok(REQUESTS),
    stock_request_items: ok(ITEMS),
    stock_balances: ok(BALANCES),
  };
  mocks.rpc = vi.fn(async () => ({ data: [{ out_issue_no: 'ISS-001', out_duplicate: false }], error: null }));
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openPanel(label = 'เปิดจ่ายวัสดุ ใบเบิก REQ-001') {
  render(<StoreIssuePage />);
  fireEvent.click(await screen.findByRole('button', { name: label }));
  await screen.findByText('อนุมัติจ่ายของและตัดสต็อก');
}
const qtyInput = (code) => screen.getByLabelText(`จำนวนจ่าย ${code}`);
const setQty = (code, value) => fireEvent.change(qtyInput(code), { target: { value } });
const clickIssue = () => fireEvent.click(screen.getByRole('button', { name: 'อนุมัติจ่ายของและตัดสต็อก' }));
const clickReject = () => fireEvent.click(screen.getByRole('button', { name: 'ไม่อนุมัติจ่ายของ' }));
const setNote = (value) => fireEvent.change(screen.getByLabelText(/หมายเหตุการจ่าย/), { target: { value } });

describe('StoreIssuePage: รายการรอจ่าย', () => {
  it('โหลดเฉพาะใบเบิกที่จ่ายได้และแสดงจำนวนที่พบ', async () => {
    render(<StoreIssuePage />);
    expect(await screen.findByText('REQ-001')).toBeTruthy();
    expect(screen.getByText('REQ-002')).toBeTruthy();
    expect(screen.getByText('รอจ่ายวัสดุ')).toBeTruthy();
    expect(screen.getByText('จ่ายบางส่วน')).toBeTruthy();
    const statusFilter = mocks.seen.stock_requests.find(([m]) => m === 'in');
    expect(statusFilter[1]).toBe('status');
    expect(statusFilter[2]).toEqual(['pending_issue', 'approved', 'waiting_stock', 'reserved', 'partially_issued']);
  });

  it('ไม่มีใบเบิก → แสดงสถานะว่าง', async () => {
    mocks.tables.stock_requests = ok([]);
    render(<StoreIssuePage />);
    expect(await screen.findByText('ไม่พบรายการรอจ่ายวัสดุ')).toBeTruthy();
    expect(screen.getByText('ไม่มีใบเบิกที่รอจ่ายวัสดุในตอนนี้')).toBeTruthy();
  });

  it('โหลดไม่สำเร็จ → แสดงข้อความผิดพลาด ไม่ล้มทั้งหน้า', async () => {
    mocks.tables.stock_requests = () => ({ data: null, error: { message: 'permission denied' } });
    render(<StoreIssuePage />);
    expect((await screen.findByRole('alert')).textContent).toContain('permission denied');
  });

  it('ค้นหาตามเลขที่/ผู้เบิก/แผนก/งาน และแจ้งเมื่อไม่พบ', async () => {
    render(<StoreIssuePage />);
    await screen.findByText('REQ-001');
    const box = screen.getByLabelText('ค้นหาใบเบิก');
    fireEvent.change(box, { target: { value: 'สายพาน' } });
    expect(screen.queryByText('REQ-001')).toBeNull();
    expect(screen.getByText('REQ-002')).toBeTruthy();
    fireEvent.change(box, { target: { value: 'ผลิต' } });
    expect(screen.getByText('REQ-002')).toBeTruthy();
    fireEvent.change(box, { target: { value: 'ไม่มีแน่นอน' } });
    expect(screen.getByText('ลองเปลี่ยนคำค้นหา')).toBeTruthy();
  });

  it('focusId เปิดแผงจ่ายของใบเบิกนั้นอัตโนมัติ', async () => {
    render(<StoreIssuePage focusId="b" />);
    expect(await screen.findByText('อนุมัติจ่ายของและตัดสต็อก')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ปิด ใบเบิก REQ-002' })).toBeTruthy();
  });
});

describe('StoreIssuePage: แผงจ่ายวัสดุ', () => {
  it('ค้นยอดสต็อกจากคลังของใบเบิกเท่านั้น', async () => {
    await openPanel();
    const filters = mocks.seen.stock_balances;
    expect(filters).toContainEqual(['eq', 'warehouse_id', 'W1']);
    expect(filters).toContainEqual(['in', 'part_id', ['P1', 'P2', 'P3', 'P4']]);
  });

  it('แนะนำจำนวนจ่าย = min(ค้างจ่าย, พร้อมจ่าย) โดยนับยอดจองของรายการนั้นเอง', async () => {
    await openPanel();
    expect(qtyInput('P-001').value).toBe('4'); // ขอ 10 พร้อมจ่าย 6-6+4 = 4
    expect(qtyInput('P-002').value).toBe('5'); // ขอ 5 สต็อก 100 → 5
  });

  it('ไม่พบยอดสต็อก → ช่องกรอกถูกปิด; จ่ายครบแล้ว → ไม่มีช่องกรอก', async () => {
    await openPanel();
    expect(screen.getByText('ไม่พบยอดสต็อก')).toBeTruthy();
    expect(qtyInput('P-003').disabled).toBe(true);
    expect(qtyInput('P-003').value).toBe('');
    expect(screen.getByText('จ่ายครบแล้ว')).toBeTruthy();
    expect(screen.queryByLabelText('จำนวนจ่าย P-004')).toBeNull();
  });

  it('โหลดรายการวัสดุไม่สำเร็จ → แสดงข้อผิดพลาด', async () => {
    mocks.tables.stock_request_items = () => ({ data: null, error: { message: 'boom' } });
    render(<StoreIssuePage />);
    fireEvent.click(await screen.findByRole('button', { name: 'เปิดจ่ายวัสดุ ใบเบิก REQ-001' }));
    expect((await screen.findByRole('alert')).textContent).toBe('boom');
  });

  it('ปุ่มยกเลิกปิดแผง', async () => {
    await openPanel();
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(screen.queryByText('อนุมัติจ่ายของและตัดสต็อก')).toBeNull();
  });
});

describe('StoreIssuePage: ตรวจจำนวนก่อนตัดสต็อก (ต้องไม่เรียก RPC)', () => {
  const blocked = async (message) => {
    clickIssue();
    expect((await screen.findByRole('alert')).textContent).toContain(message);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(confirmSpy).not.toHaveBeenCalled();
  };

  it('ไม่กรอกอะไรเลย', async () => {
    await openPanel();
    setQty('P-001', '');
    setQty('P-002', '');
    await blocked('กรุณากรอกจำนวนจ่ายอย่างน้อย 1 รายการ');
  });

  it('จ่ายเกินจำนวนค้างจ่าย', async () => {
    await openPanel();
    setQty('P-002', '6');
    await blocked('จำนวนจ่ายของ P-002 เกินจำนวนที่ค้างจ่าย (5)');
  });

  it('จ่ายเกินสต็อกพร้อมจ่าย', async () => {
    await openPanel();
    setQty('P-001', '5'); // ค้างจ่าย 10 แต่พร้อมจ่าย 4
    await blocked('สต็อกของ P-001 ไม่พอ (พร้อมจ่าย 4)');
  });

  it('จำนวนติดลบ', async () => {
    await openPanel();
    setQty('P-002', '-1');
    await blocked('จำนวนจ่ายของ P-002 ไม่ถูกต้อง');
  });

  it('จำนวน 0 ถือว่าข้ามรายการ (ถ้าทุกรายการเป็น 0 → ต้องกรอกอย่างน้อย 1)', async () => {
    await openPanel();
    setQty('P-001', '0');
    setQty('P-002', '0');
    await blocked('กรุณากรอกจำนวนจ่ายอย่างน้อย 1 รายการ');
  });
});

describe('StoreIssuePage: อนุมัติจ่ายของ', () => {
  it('ผู้ใช้กดยกเลิกในหน้าต่างยืนยัน → ไม่เรียก RPC', async () => {
    confirmSpy.mockReturnValue(false);
    await openPanel();
    clickIssue();
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('ส่งเฉพาะรายการที่จ่ายจริง พร้อมหมายเหตุที่ตัดช่องว่างและ idempotency key', async () => {
    await openPanel();
    setQty('P-001', '2.5');
    setNote('  จ่ายรอบเช้า  ');
    clickIssue();
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(1));
    const [fn, args] = mocks.rpc.mock.calls[0];
    expect(fn).toBe('issue_stock_request');
    expect(args.p_request_id).toBe('a');
    expect(args.p_items).toEqual([
      { request_item_id: 'i1', quantity_to_issue: 2.5 },
      { request_item_id: 'i2', quantity_to_issue: 5 },
    ]);
    expect(args.p_note).toBe('จ่ายรอบเช้า');
    expect(typeof args.p_idempotency_key).toBe('string');
    expect(args.p_idempotency_key.length).toBeGreaterThan(8);
    expect(confirmSpy.mock.calls[0][0]).toContain('2 รายการ');
    expect(confirmSpy.mock.calls[0][0]).toContain('REQ-001');
  });

  it('หมายเหตุว่าง → ส่ง null', async () => {
    await openPanel();
    clickIssue();
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalled());
    expect(mocks.rpc.mock.calls[0][1].p_note).toBeNull();
  });

  it('สำเร็จ → แสดงเลขที่จ่าย ปิดแผง และโหลดรายการใหม่', async () => {
    await openPanel();
    const before = mocks.seen.stock_requests;
    mocks.seen.stock_requests = null;
    clickIssue();
    expect((await screen.findByRole('status')).textContent).toContain('จ่ายวัสดุตามใบเบิก REQ-001 สำเร็จ เลขที่จ่าย ISS-001');
    expect(screen.queryByText('อนุมัติจ่ายของและตัดสต็อก')).toBeNull();
    await waitFor(() => expect(mocks.seen.stock_requests).not.toBeNull());
    expect(before).toBeTruthy();
  });

  it('ฐานข้อมูลตอบว่าซ้ำ → แจ้งว่าไม่ตัดสต็อกซ้ำ', async () => {
    mocks.rpc = vi.fn(async () => ({ data: { out_issue_no: 'ISS-009', out_duplicate: true }, error: null }));
    await openPanel();
    clickIssue();
    expect((await screen.findByRole('status')).textContent).toContain('ไม่มีการตัดสต็อกซ้ำ');
    expect(screen.getByRole('status').textContent).toContain('ISS-009');
  });

  it('RPC ล้มเหลว → แสดงข้อผิดพลาด แผงยังเปิด และกดซ้ำใช้ idempotency key เดิม', async () => {
    mocks.rpc = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { message: 'network down' } })
      .mockResolvedValueOnce({ data: [{ out_issue_no: 'ISS-002' }], error: null });
    await openPanel();
    clickIssue();
    expect((await screen.findByRole('alert')).textContent).toBe('network down');
    expect(screen.getByRole('button', { name: 'อนุมัติจ่ายของและตัดสต็อก' }).disabled).toBe(false);
    clickIssue();
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(2));
    expect(mocks.rpc.mock.calls[1][1].p_idempotency_key).toBe(mocks.rpc.mock.calls[0][1].p_idempotency_key);
    expect((await screen.findByRole('status')).textContent).toContain('ISS-002');
  });

  it('ยังไม่ได้ติดตั้งฟังก์ชัน → บอกให้รัน migration ที่ถูกไฟล์', async () => {
    mocks.rpc = vi.fn(async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }));
    await openPanel();
    clickIssue();
    expect((await screen.findByRole('alert')).textContent).toContain('20261112_issue_stock_request.sql');
  });

  it('กดซ้ำระหว่างบันทึก → เรียก RPC ครั้งเดียว และปุ่มถูกปิด', async () => {
    let release;
    mocks.rpc = vi.fn(() => new Promise((resolve) => { release = () => resolve({ data: [{ out_issue_no: 'ISS-003' }], error: null }); }));
    await openPanel();
    clickIssue();
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(1));
    const busy = screen.getAllByRole('button', { name: 'กำลังบันทึก...' });
    expect(busy.length).toBe(2);
    busy.forEach((b) => expect(b.disabled).toBe(true));
    fireEvent.click(busy[0]);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    release();
    await screen.findByRole('status');
  });

  it('คลิกสองครั้งในรอบเดียวกัน (ก่อนปุ่มถูก disabled) → เรียก RPC ครั้งเดียว', async () => {
    mocks.rpc = vi.fn(() => new Promise(() => {}));
    await openPanel();
    const button = screen.getByRole('button', { name: 'อนุมัติจ่ายของและตัดสต็อก' });
    const { act } = await import('react');
    await act(async () => {
      button.click();
      button.click();
    });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
});

describe('StoreIssuePage: ไม่อนุมัติจ่ายของ', () => {
  it('ต้องระบุเหตุผล', async () => {
    await openPanel();
    clickReject();
    expect((await screen.findByRole('alert')).textContent).toContain('กรุณาระบุเหตุผล');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('จ่ายไปบางส่วนแล้วไม่อนุญาต', async () => {
    mocks.tables.stock_request_items = ok([{ ...ITEMS[0], quantity_issued: 1 }]);
    await openPanel();
    setNote('ไม่ต้องการแล้ว');
    clickReject();
    expect((await screen.findByRole('alert')).textContent).toContain('จ่ายวัสดุไปบางส่วนแล้ว');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  // หมายเหตุ: ITEMS ชุดเริ่มต้นมี P4 ที่จ่ายครบแล้ว จึงถือว่า "จ่ายไปบางส่วนแล้ว" อยู่ด้วย (ทดสอบแยกด้านล่าง)

  it('ใบเบิกที่ยังไม่เคยจ่าย: ยืนยันแล้วเรียก reject_stock_request_issue ด้วยเหตุผล', async () => {
    mocks.tables.stock_request_items = ok(ITEMS.slice(0, 3));
    mocks.rpc = vi.fn(async () => ({ data: null, error: null }));
    await openPanel();
    setNote('  เบิกผิดแผนก  ');
    clickReject();
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(1));
    expect(mocks.rpc).toHaveBeenCalledWith('reject_stock_request_issue', { p_request_id: 'a', p_reason: 'เบิกผิดแผนก' });
    expect(confirmSpy.mock.calls[0][0]).toContain('เหตุผล: เบิกผิดแผนก');
    expect((await screen.findByRole('status')).textContent).toContain('ไม่อนุมัติจ่ายของใบเบิก REQ-001 แล้ว');
  });

  it('ยกเลิกในหน้าต่างยืนยัน → ไม่เรียก RPC', async () => {
    mocks.tables.stock_request_items = ok(ITEMS.slice(0, 3));
    confirmSpy.mockReturnValue(false);
    await openPanel();
    setNote('เหตุผล');
    clickReject();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('ยังไม่ได้ติดตั้งฟังก์ชัน reject → บอกให้รัน migration ที่ถูกไฟล์', async () => {
    mocks.tables.stock_request_items = ok(ITEMS.slice(0, 3));
    mocks.rpc = vi.fn(async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.reject_stock_request_issue' } }));
    await openPanel();
    setNote('เหตุผล');
    clickReject();
    expect((await screen.findByRole('alert')).textContent).toContain('20261121_reject_stock_request_issue.sql');
  });

  it('รายการที่จ่ายครบแล้วในใบ (quantity_issued > 0) ก็นับว่าจ่ายบางส่วน → ไม่ให้ปฏิเสธ', async () => {
    await openPanel(); // ITEMS เต็มชุดมี P4 ที่ quantity_issued = 3
    setNote('เหตุผล');
    clickReject();
    expect((await screen.findByRole('alert')).textContent).toContain('จ่ายวัสดุไปบางส่วนแล้ว');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe('StoreIssuePage: ไม่อนุมัติบนมือถือ', () => {
  afterEach(() => { delete window.matchMedia; });

  it('เปิดแผงเหตุผลแม้ยังไม่พิมพ์ และยืนยันครั้งเดียวโดยไม่มีกล่องของเบราว์เซอร์', async () => {
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    mocks.tables.stock_request_items = ok([{ ...ITEMS[0], quantity_issued: 0 }]);
    await openPanel();
        clickReject();
    expect(mocks.rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'สินค้าไม่พอ' }));
    fireEvent.click(screen.getByRole('button', { name: 'ยืนยันไม่อนุมัติ' }));
    await vi.waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('reject_stock_request_issue', { p_request_id: 'a', p_reason: 'สินค้าไม่พอ' }));
    expect(confirmSpy).not.toHaveBeenCalled();
  });
});

describe('StoreIssuePage: จำที่กรอกค้างบนมือถือ', () => {
  beforeEach(() => {
    localStorage.clear();
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  });
  afterEach(() => { delete window.matchMedia; localStorage.clear(); });

  it('หน้าโหลดใหม่ เปิดใบเดิมพร้อมจำนวนและหมายเหตุ', async () => {
    await openPanel();
    setQty('P-001', '1');
    setNote('รอของอีกชุด');
    cleanup();
    render(<StoreIssuePage />);
    expect((await screen.findByLabelText('จำนวนจ่าย P-001')).value).toBe('1');
    expect(screen.getByLabelText(/หมายเหตุการจ่าย/).value).toBe('รอของอีกชุด');
  });

  it('ยอดจ่ายแล้วเปลี่ยน ไม่เอาของเก่ามาเติม', async () => {
    await openPanel();
    setNote('ของเก่า');
    cleanup();
    mocks.tables.stock_request_items = ok(ITEMS.map((item) => ({ ...item, quantity_issued: Number(item.quantity_issued || 0) + 1 })));
    render(<StoreIssuePage />);
    expect((await screen.findByLabelText(/หมายเหตุการจ่าย/)).value).toBe('');
  });
});

describe('StoreIssuePage: สแกนหารายการ', () => {
  // jsdom ไม่มีกล้อง จึงส่งรหัสผ่านช่องพิมพ์ในหน้าต่างสแกน
  const scan = (code) => {
    fireEvent.click(screen.getByRole('button', { name: /สแกนหารายการ/ }));
    const dialog = screen.getByRole('dialog', { name: 'สแกนบาร์โค้ด' });
    fireEvent.change(within(dialog).getByPlaceholderText('หรือพิมพ์รหัสสินค้า'), { target: { value: code } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'ตกลง' }));
  };

  it('รหัสตรง → ไปช่องจำนวนของรายการนั้นโดยไม่เปลี่ยนจำนวน', async () => {
    await openPanel();
    const before = qtyInput('P-002').value;
    scan('p-002');
    await waitFor(() => expect(document.activeElement).toBe(qtyInput('P-002')));
    expect(qtyInput('P-002').value).toBe(before);
  });

  it('รหัสไม่อยู่ในใบ → แจ้งเตือน', async () => {
    await openPanel();
    scan('XXX');
    expect(screen.getByText('ไม่พบรหัส XXX ในใบเบิกนี้')).toBeTruthy();
  });
});
