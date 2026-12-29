// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  parts: [], tables: {}, rpc: null, scan: null, balanceCalls: 0,
  notify: { success: vi.fn(), error: vi.fn() }, exportRows: vi.fn(),
}));

vi.mock('../../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  return {
    supabase: {
      from: (table) => queryBuilder((state) => h.tables[table](state)),
      rpc: (...args) => h.rpc(...args),
    },
  };
});
vi.mock('../../lib/stock/parts.js', async (importActual) => ({ ...(await importActual()), loadAllActiveParts: async () => h.parts }));
vi.mock('../../lib/core/toast.js', () => ({ notify: h.notify }));
vi.mock('../../lib/export/excel.js', () => ({ exportRowsToXlsx: (...a) => h.exportRows(...a) }));
vi.mock('../../components/stock/BarcodeScanner.jsx', () => ({
  ScanButton: (props) => { h.scan = props.onDetected; return props.children ?? null; },
}));

import CycleCountPage from './CycleCountPage.jsx';
import { countNote } from '../../lib/stock/stockCards.js';

const PARTS = [
  { id: 'P1', part_code: 'ABCDE-001', part_name: 'ลูกปืน', unit: 'ตัว' },
  { id: 'P2', part_code: 'ABCDE-002', part_name: 'น็อต', unit: 'ตัว' },
  { id: 'P3', part_code: 'FGHIJ-001', part_name: 'สายไฟ', unit: 'เมตร' },
];
const SYSTEM = {
  W1: [{ part_id: 'P1', quantity_on_hand: 4 }, { part_id: 'P1', quantity_on_hand: 6 }, { part_id: 'P2', quantity_on_hand: 5 }],
  W2: [{ part_id: 'P1', quantity_on_hand: 99 }],
};
const whOf = (state) => state.filters.find(([m, c]) => m === 'eq' && c === 'warehouse_id')?.[2];
const ok = (data) => () => ({ data, error: null });
let confirmSpy;
let view;

beforeEach(() => {
  localStorage.clear();
  h.parts = PARTS;
  h.balanceCalls = 0;
  h.notify.success.mockReset();
  h.notify.error.mockReset();
  h.exportRows.mockReset();
  h.tables = {
    warehouses: ok([{ id: 'W1', name: 'คลัง 1' }]),
    stock_balances: (state) => { h.balanceCalls += 1; return { data: SYSTEM[whOf(state)] || [], error: null }; },
  };
  h.rpc = vi.fn(async () => ({ data: null, error: null }));
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const selects = () => view.container.querySelectorAll('select'); // [คลัง, ประเภทหลัก]
const countInput = (id) => view.container.querySelector(`#cc-${id}`);
const type = (id, value) => fireEvent.change(countInput(id), { target: { value } });
const confirmBtn = () => screen.getByRole('button', { name: /ยืนยันผลนับ/ });
const alertText = async () => (await screen.findByRole('alert')).textContent;
const dateInput = () => view.container.querySelector('input[type="date"]');
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

async function ready({ systemWait = true } = {}) {
  view = render(<CycleCountPage />);
  await screen.findByText(/ลูกปืน/);
  if (systemWait) await screen.findByText(/ในระบบ 10 ตัว/); // รอยอดในระบบของ W1 (P1 = 4+6)
  fireEvent.change(dateInput(), { target: { value: '2026-12-17' } });
}
const draft = (wh) => JSON.parse(localStorage.getItem(`toms-cycle-count:${wh}`) || 'null');

describe('CycleCountPage: เริ่มต้นและรายการ', () => {
  it('ยังไม่เลือกคลัง (หลายคลัง) → ให้เลือกคลังก่อน; คลังเดียวเลือกให้เอง', async () => {
    h.tables.warehouses = ok([{ id: 'W1', name: 'คลัง 1' }, { id: 'W2', name: 'คลัง 2' }]);
    view = render(<CycleCountPage />);
    expect(await screen.findByText('เลือกคลังก่อนเริ่มนับ')).toBeTruthy();
    fireEvent.change(selects()[0], { target: { value: 'W1' } });
    expect(await screen.findByText(/ในระบบ 10 ตัว/)).toBeTruthy();
    cleanup();
    h.tables.warehouses = ok([{ id: 'W1', name: 'คลัง 1' }]);
    await ready();
    expect(screen.queryByText('เลือกคลังก่อนเริ่มนับ')).toBeNull();
  });

  it('ยอดในระบบรวมทุกตำแหน่ง และอ่านหลายหน้า (1,000 แถวต่อหน้า)', async () => {
    h.tables.stock_balances = (state) => {
      const range = state.filters.find(([m]) => m === 'range');
      if (range[1] === 0) return { data: Array.from({ length: 1000 }, () => ({ part_id: 'P1', quantity_on_hand: 1 })), error: null };
      return { data: [{ part_id: 'P1', quantity_on_hand: 5 }], error: null };
    };
    view = render(<CycleCountPage />);
    expect(await screen.findByText(/ในระบบ 1,005 ตัว/)).toBeTruthy();
  });

  it('กรองด้วยประเภทหลักและคำค้น', async () => {
    await ready();
    fireEvent.change(selects()[1], { target: { value: 'FGHIJ' } });
    expect(screen.queryByText(/ลูกปืน/)).toBeNull();
    expect(screen.getByText(/สายไฟ/)).toBeTruthy();
    fireEvent.change(selects()[1], { target: { value: '' } });
    fireEvent.change(view.container.querySelector('input[type="search"]'), { target: { value: 'น็อต' } });
    expect(screen.queryByText(/ลูกปืน/)).toBeNull();
    expect(screen.getByText(/น็อต/)).toBeTruthy();
  });

  it('โหลดสินค้าไม่สำเร็จ → แสดงข้อผิดพลาด', async () => {
    h.tables.warehouses = () => { throw new Error('boom'); };
    view = render(<CycleCountPage />);
    expect(await alertText()).toContain('โหลดข้อมูลไม่สำเร็จ');
  });
});

describe('CycleCountPage: กรอกจำนวนและสรุปส่วนต่าง', () => {
  it('แสดงส่วนต่างรายแถว สรุปจำนวน และตารางเฉพาะรายการที่ต่าง', async () => {
    await ready();
    type('P1', '13'); // ระบบ 10 → +3
    type('P2', '5');  // ตรง
    type('P3', '2');  // ระบบ 0 → +2
    expect(screen.getByText('ต่าง +3')).toBeTruthy();
    expect(view.container.querySelector('.cc-sum').textContent).toContain('นับแล้ว 3 · ต่างจากระบบ 2 รายการ');
    const rows = view.container.querySelectorAll('table tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('ABCDE-001');
    type('P1', '8');
    expect(screen.getByText('ต่าง -2')).toBeTruthy();
    type('P1', ''); // ล้างช่อง → ไม่นับ
    expect(view.container.querySelector('.cc-sum').textContent).toContain('นับแล้ว 2');
  });

  it('ปุ่มยืนยันถูกปิดเมื่อยังไม่ได้นับ', async () => {
    await ready();
    expect(confirmBtn().disabled).toBe(true);
  });

  it('ส่งออกสรุป Excel ตามรายการที่นับ', async () => {
    await ready();
    type('P1', '13');
    fireEvent.click(screen.getByRole('button', { name: 'ส่งออกสรุป Excel' }));
    expect(h.exportRows).toHaveBeenCalledWith('cycle-count', 'สรุปการนับ', [
      ['รหัส', 'ชื่อสินค้า', 'หน่วย', 'ยอดในระบบ', 'นับได้', 'ส่วนต่าง'],
      ['ABCDE-001', 'ลูกปืน', 'ตัว', 10, 13, 3],
    ]);
  });
});

describe('CycleCountPage: ร่างที่ค้างไว้ในเครื่อง', () => {
  it('เก็บร่างแยกตามคลัง กู้คืนเมื่อเปิดใหม่ และไม่ปนกันเมื่อสลับคลัง', async () => {
    h.tables.warehouses = ok([{ id: 'W1', name: 'คลัง 1' }, { id: 'W2', name: 'คลัง 2' }]);
    view = render(<CycleCountPage />);
    await waitFor(() => expect(selects()[0].querySelectorAll('option').length).toBe(3));
    fireEvent.change(selects()[0], { target: { value: 'W1' } });
    await screen.findByText(/ในระบบ 10 ตัว/);
    type('P1', '7');
    expect(draft('W1').counts.P1.qty).toBe('7');
    fireEvent.change(selects()[0], { target: { value: 'W2' } });
    await screen.findByText(/ในระบบ 99 ตัว/);
    expect(countInput('P1').value).toBe('');
    expect(draft('W2').counts).toEqual({});
    expect(draft('W1').counts.P1.qty).toBe('7'); // ร่างของ W1 ไม่ถูกเขียนทับ
    fireEvent.change(selects()[0], { target: { value: 'W1' } });
    await screen.findByText(/ในระบบ 10 ตัว/);
    expect(countInput('P1').value).toBe('7');
    cleanup();
    h.tables.warehouses = ok([{ id: 'W1', name: 'คลัง 1' }]);
    await ready();
    expect(countInput('P1').value).toBe('7');
  });

  it('จำข้อความ "รายการ" และ "เลขที่อ้างอิง" ล่าสุด', async () => {
    await ready();
    fireEvent.change(screen.getByLabelText(/^รายการ \(แสดง/), { target: { value: 'นับปลายปี' } });
    fireEvent.change(screen.getByLabelText(/^เลขที่อ้างอิง/), { target: { value: 'REF-9' } });
    expect(JSON.parse(localStorage.getItem('toms-cycle-count-labels'))).toEqual({ label: 'นับปลายปี', ref: 'REF-9' });
    cleanup();
    await ready();
    expect(screen.getByLabelText(/^รายการ \(แสดง/).value).toBe('นับปลายปี');
    expect(screen.getByLabelText(/^เลขที่อ้างอิง/).value).toBe('REF-9');
  });
});

describe('CycleCountPage: สแกน', () => {
  it('สแกนเจอ → ค้นหาและเปิดช่องนับของสินค้านั้น; ไม่เจอ → แจ้งเตือน', async () => {
    await ready();
    act(() => h.scan(' abcde-002 '));
    await waitFor(() => expect(view.container.querySelector('input[type="search"]').value).toBe('ABCDE-002'));
    expect(draft('W1').counts.P2.qty).toBe('');
    act(() => h.scan('NOPE'));
    expect(h.notify.error).toHaveBeenCalledWith('ไม่พบสินค้ารหัส NOPE');
    expect(view.container.querySelector('input[type="search"]').value).toBe('NOPE');
  });
});

describe('CycleCountPage: ตรวจก่อนยืนยัน (ต้องไม่ถามยืนยัน/ไม่เรียก RPC)', () => {
  const blocked = async (message) => {
    fireEvent.click(confirmBtn());
    expect(await alertText()).toContain(message);
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  };

  it('ช่อง "รายการ" ว่าง', async () => {
    await ready();
    type('P1', '8');
    fireEvent.change(screen.getByLabelText(/^รายการ \(แสดง/), { target: { value: '  ' } });
    await blocked('กรุณากรอกช่อง "รายการ"');
  });
  it('ไม่ได้เลือกวันที่นับ', async () => {
    await ready();
    type('P1', '8');
    fireEvent.change(dateInput(), { target: { value: '' } });
    await blocked('กรุณาเลือกวันที่นับ');
  });
  it('จำนวนที่นับติดลบ', async () => {
    await ready();
    type('P1', '-3');
    await blocked('จำนวนที่นับของ ABCDE-001 ติดลบไม่ได้');
  });
  it('โหลดยอดในระบบไม่สำเร็จ → ยืนยันไม่ได้ (ไม่ใช้ยอดระบบ 0 ที่ผิด)', async () => {
    h.tables.stock_balances = () => ({ data: null, error: { message: 'denied' } });
    await ready({ systemWait: false });
    expect(await alertText()).toContain('โหลดยอดในระบบไม่สำเร็จ: denied');
    type('P1', '8');
    await blocked('ยังไม่ได้โหลดยอดในระบบของคลังนี้');
  });
  it('เปลี่ยนคลังแล้วยอดของคลังใหม่ยังโหลดไม่เสร็จ → ยืนยันไม่ได้ และไม่ใช้ยอดคลังเดิม', async () => {
    h.tables.warehouses = ok([{ id: 'W1', name: 'คลัง 1' }, { id: 'W2', name: 'คลัง 2' }]);
    view = render(<CycleCountPage />);
    await waitFor(() => expect(selects()[0].querySelectorAll('option').length).toBe(3));
    fireEvent.change(selects()[0], { target: { value: 'W1' } });
    await screen.findByText(/ในระบบ 10 ตัว/);
    let release;
    h.tables.stock_balances = () => new Promise((r) => { release = () => r({ data: SYSTEM.W2, error: null }); });
    fireEvent.change(selects()[0], { target: { value: 'W2' } });
    await waitFor(() => expect(screen.queryByText(/ในระบบ 10 ตัว/)).toBeNull()); // ไม่โชว์ยอดของ W1 ใต้ W2
    type('P1', '8');
    await blocked('ยังไม่ได้โหลดยอดในระบบของคลังนี้');
    await act(async () => { release(); });
    await screen.findByText(/ในระบบ 99 ตัว/);
  });
  it('คำตอบยอดของคลังเดิมที่มาช้า ไม่เขียนทับคลังที่เลือกทีหลัง', async () => {
    h.tables.warehouses = ok([{ id: 'W1', name: 'คลัง 1' }, { id: 'W2', name: 'คลัง 2' }]);
    let releaseW1;
    h.tables.stock_balances = (state) => {
      if (whOf(state) === 'W1') return new Promise((r) => { releaseW1 = () => r({ data: SYSTEM.W1, error: null }); });
      return { data: SYSTEM.W2, error: null };
    };
    view = render(<CycleCountPage />);
    await waitFor(() => expect(selects()[0].querySelectorAll('option').length).toBe(3));
    fireEvent.change(selects()[0], { target: { value: 'W1' } });
    fireEvent.change(selects()[0], { target: { value: 'W2' } });
    await screen.findByText(/ในระบบ 99 ตัว/);
    await act(async () => { releaseW1(); await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.getByText(/ในระบบ 99 ตัว/)).toBeTruthy();
    expect(screen.queryByText(/ในระบบ 10 ตัว/)).toBeNull();
  });
  it('ยกเลิกในหน้าต่างยืนยัน → ไม่เรียก RPC และข้อความยืนยันบอกจำนวนรายการ/ส่วนต่าง', async () => {
    confirmSpy.mockReturnValue(false);
    await ready();
    type('P1', '8');
    type('P2', '5');
    fireEvent.click(confirmBtn());
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy.mock.calls[0][0]).toContain('ยืนยันผลนับ 2 รายการ (ยอดต่างจากระบบ 1 รายการ)');
    expect(confirmSpy.mock.calls[0][0]).toContain('วันที่นับ: 2026-12-17');
    expect(h.rpc).not.toHaveBeenCalled();
  });
});

describe('CycleCountPage: ยืนยันผลนับ', () => {
  const LABEL = 'Annual Assesment (Sudarath)';

  it('ยอดต่าง → adjust_stock · ยอดตรง → record_stock_count และใช้ key เดียวกับที่เก็บในร่าง', async () => {
    await ready();
    type('P1', '8');  // ระบบ 10 → ต่าง
    type('P2', '5');  // ตรง
    const keys = { P1: draft('W1').counts.P1.key, P2: draft('W1').counts.P2.key };
    fireEvent.click(confirmBtn());
    await screen.findByRole('status');
    expect(h.rpc).toHaveBeenCalledWith('adjust_stock', {
      p_part_id: 'P1', p_warehouse_id: 'W1', p_mode: 'adjust', p_quantity: 8,
      p_reference_no: 'Stock List', p_note: countNote(LABEL, '10', '8', '2026-12-17'), p_idempotency_key: keys.P1,
    });
    expect(h.rpc).toHaveBeenCalledWith('record_stock_count', {
      p_part_id: 'P2', p_warehouse_id: 'W1', p_reference_no: 'Stock List',
      p_note: countNote(LABEL, '5', '5', '2026-12-17'), p_idempotency_key: keys.P2,
    });
    expect(h.rpc).toHaveBeenCalledTimes(2);
  });

  it('เลขที่อ้างอิงว่าง → ส่ง null', async () => {
    await ready();
    fireEvent.change(screen.getByLabelText(/^เลขที่อ้างอิง/), { target: { value: '  ' } });
    type('P1', '8');
    fireEvent.click(confirmBtn());
    await screen.findByRole('status');
    expect(h.rpc.mock.calls[0][1].p_reference_no).toBeNull();
  });

  it('สำเร็จ → สรุปผล ล้างเฉพาะรายการที่สำเร็จ โหลดยอดใหม่ และแจ้งผล', async () => {
    await ready();
    const before = h.balanceCalls;
    type('P1', '8');
    fireEvent.click(confirmBtn());
    expect((await screen.findByRole('status')).textContent).toBe('สำเร็จ 1 รายการ');
    expect(h.notify.success).toHaveBeenCalledWith('บันทึกผลนับสำเร็จ 1 รายการ');
    expect(countInput('P1').value).toBe('');
    // ร่างใน localStorage เขียนใน useEffect หลัง render จึงต้องรอ (เดิมตรวจทันที ทำให้ล้มเป็นบางครั้งตอนเครื่องหนัก)
    await waitFor(() => expect(draft('W1').counts).toEqual({}));
    await waitFor(() => expect(h.balanceCalls).toBeGreaterThan(before));
  });

  it('ฐานข้อมูลตอบว่า "เท่ากับยอดในระบบ" → บันทึกเป็นผลนับยอดตรงแทน นับเป็นสำเร็จ', async () => {
    h.rpc = vi.fn(async (fn) => (fn === 'adjust_stock' ? { data: null, error: { message: 'ยอดที่นับเท่ากับยอดในระบบอยู่แล้ว' } } : { data: null, error: null }));
    await ready();
    type('P1', '8');
    fireEvent.click(confirmBtn());
    expect((await screen.findByRole('status')).textContent).toBe('สำเร็จ 1 รายการ');
    expect(h.rpc.mock.calls.map(([f]) => f)).toEqual(['adjust_stock', 'record_stock_count']);
  });

  it('บางรายการพลาด → รายงานรายการที่พลาด เก็บไว้ในร่างให้กดซ้ำด้วย key เดิม', async () => {
    h.rpc = vi.fn(async (fn, args) => (args.p_part_id === 'P2' ? { data: null, error: { message: 'timeout' } } : { data: null, error: null }));
    await ready();
    type('P1', '8');
    type('P2', '3');
    const keyP2 = draft('W1').counts.P2.key;
    fireEvent.click(confirmBtn());
    expect((await screen.findByRole('status')).textContent).toBe('สำเร็จ 1 รายการ · ไม่สำเร็จ 1: ABCDE-002 (timeout)');
    expect(countInput('P1').value).toBe('');
    expect(countInput('P2').value).toBe('3');
    expect(draft('W1').counts.P2.key).toBe(keyP2);
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(h.rpc).toHaveBeenCalledTimes(3));
    expect(h.rpc.mock.calls[2][1].p_idempotency_key).toBe(keyP2);
  });

  it('ยังไม่ได้รัน migration record_stock_count → บอกชื่อไฟล์ที่ต้องรัน', async () => {
    h.rpc = vi.fn(async () => ({ data: null, error: { message: 'Could not find the function public.record_stock_count in the schema cache' } }));
    await ready();
    type('P2', '5');
    fireEvent.click(confirmBtn());
    expect((await screen.findByRole('status')).textContent).toContain('20261221_stock_count_records.sql');
  });

  it('ปุ่มถูกปิดระหว่างบันทึก', async () => {
    let release;
    h.rpc = vi.fn(() => new Promise((r) => { release = () => r({ data: null, error: null }); }));
    await ready();
    type('P1', '8');
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(screen.getByRole('button', { name: 'กำลังบันทึก...' }).disabled).toBe(true));
    release();
    await screen.findByRole('status');
    await flush();
  });
});

describe('CycleCountPage: มือถือ', () => {
  beforeEach(() => {
    window.matchMedia = (query) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} });
  });
  afterEach(() => { delete window.matchMedia; });

  it('สแกนแล้วกรอกจำนวนในจอสแกนได้ และรายการแสดงเฉพาะที่สแกน', async () => {
    await ready();
    act(() => h.scan('abcde-002'));
    fireEvent.change(screen.getByLabelText('จำนวนที่นับได้ ABCDE-002'), { target: { value: '7' } });
    expect(draft('W1').counts.P2.qty).toBe('7');
    expect(countInput('P2').value).toBe('7');
    expect(countInput('P1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ทั้งหมด' }));
    expect(countInput('P1')).toBeTruthy();
  });

  it('สแกนรหัสที่ไม่มี → ไม่เหลือช่องกรอกของรายการก่อนหน้า', async () => {
    await ready();
    act(() => h.scan('ABCDE-002'));
    act(() => h.scan('NOPE'));
    expect(screen.queryByLabelText('จำนวนที่นับได้ ABCDE-002')).toBeNull();
    expect(screen.getByText('ไม่พบสินค้ารหัส NOPE')).toBeTruthy();
  });

  it('เปิดหน้าใหม่แล้วกลับมาที่คลังและวันที่เดิม', async () => {
    h.tables.warehouses = ok([{ id: 'W1', name: 'คลัง 1' }, { id: 'W2', name: 'คลัง 2' }]);
    view = render(<CycleCountPage />);
    await screen.findByText('เลือกคลังก่อนเริ่มนับ');
    fireEvent.change(selects()[0], { target: { value: 'W1' } });
    await screen.findByText(/ในระบบ 10 ตัว/);
    fireEvent.change(dateInput(), { target: { value: '2026-12-17' } });
    type('P1', '3');
    cleanup();
    view = render(<CycleCountPage />);
    await screen.findByText(/ในระบบ 10 ตัว/);
    expect(selects()[0].value).toBe('W1');
    expect(dateInput().value).toBe('2026-12-17');
    expect(countInput('P1').value).toBe('3');
  });
});
