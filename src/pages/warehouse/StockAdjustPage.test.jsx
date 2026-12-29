// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ parts: [], tables: {}, rpc: null, createPart: null, seen: {}, notify: { success: vi.fn() } }));

vi.mock('../../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  return {
    supabase: {
      from: (table) => queryBuilder((state) => {
        h.seen[table] = state.filters;
        return h.tables[table](state);
      }),
      rpc: (...args) => h.rpc(...args),
    },
  };
});
vi.mock('../../lib/stock/parts.js', async (importActual) => ({
  ...(await importActual()),
  loadAllActiveParts: async () => h.parts,
  createPart: (...args) => h.createPart(...args),
}));
vi.mock('../../lib/core/toast.js', () => ({ notify: h.notify }));
vi.mock('../../components/stock/BarcodeScanner.jsx', () => ({ ScanButton: () => null }));
vi.mock('../../components/stock/PartSearchBox.jsx', () => ({ default: () => null }));

import StockAdjustPage from './StockAdjustPage.jsx';

const PARTS = [
  { id: 'P1', part_code: 'ABCDE-001', part_name: 'ลูกปืน', unit: 'ตัว' },
  { id: 'P2', part_code: 'ABCDE-002', part_name: 'น็อต', unit: 'ตัว' },
];
const BAL = { P1: [{ quantity_on_hand: 10, quantity_reserved: 3, location_id: null }], P2: [{ quantity_on_hand: 50, quantity_reserved: 0, location_id: null }] };
const ok = (data) => () => ({ data, error: null });
let confirmSpy;

beforeEach(() => {
  h.seen = {};
  h.parts = PARTS;
  h.notify.success.mockReset();
  h.tables = {
    warehouses: ok([{ id: 'W1', name: 'คลังหลัก' }]),
    stock_transactions: ok([{ vendor_name: 'บ.เอ' }, { vendor_name: ' บ.เอ ' }, { vendor_name: 'บ.บี' }]),
    stock_balances: (state) => {
      const pid = state.filters.find(([m, c]) => m === 'eq' && c === 'part_id')?.[2];
      return { data: BAL[pid] || [], error: null };
    },
  };
  h.rpc = vi.fn(async (fn) => (fn === 'adjust_stock' ? { data: { delta: 5, balance: 15 }, error: null } : { data: null, error: null }));
  h.createPart = vi.fn(async ({ code, name, unit }) => ({ id: 'NEW', part_code: code, part_name: name, unit }));
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

let view;
const selects = () => view.container.querySelectorAll('select'); // [ประเภทหลัก, สินค้า, คลัง]
const qtyInput = () => view.container.querySelector('input[type="number"]');
const note = () => view.container.querySelector('textarea');
const choose = (el, value) => fireEvent.change(el, { target: { value } });
const submitBtn = () => view.container.querySelector('button[type="submit"]');
const alertText = async () => (await screen.findByRole('alert')).textContent;

async function ready({ pick = 'P1' } = {}) {
  view = render(<StockAdjustPage />);
  await waitFor(() => expect(selects()[1].disabled).toBe(false));
  await waitFor(() => expect(selects()[2].value).toBe('W1')); // มีคลังเดียว → เลือกให้เอง
  if (pick) {
    choose(selects()[1], pick);
    await screen.findByText(/คงเหลือในระบบ/);
    await waitFor(() => expect(view.container.querySelector('.sa-balance strong').textContent).not.toBe('...'));
  }
}
const adjustTab = () => fireEvent.click(screen.getByRole('radio', { name: /ปรับยอด/ }));

describe('StockAdjustPage: โหลดและแสดงยอด', () => {
  it('มีคลังเดียวเลือกให้เอง และแสดงยอดคงเหลือ/จองไว้รวมทุกตำแหน่ง', async () => {
    h.tables.stock_balances = ok([
      { quantity_on_hand: 4, quantity_reserved: 1, location_id: 'L1' },
      { quantity_on_hand: 6, quantity_reserved: 2, location_id: 'L2' },
    ]);
    await ready();
    const [onHand, reserved] = view.container.querySelectorAll('.sa-balance strong');
    expect(onHand.textContent).toBe('10 ตัว');
    expect(reserved.textContent).toBe('3');
    expect(h.seen.stock_balances).toContainEqual(['eq', 'warehouse_id', 'W1']);
  });

  it('คลังหลายแห่ง → ต้องเลือกเอง', async () => {
    h.tables.warehouses = ok([{ id: 'W1', name: 'คลัง 1' }, { id: 'W2', name: 'คลัง 2' }]);
    view = render(<StockAdjustPage />);
    await waitFor(() => expect(selects()[2].querySelectorAll('option').length).toBe(3));
    expect(selects()[2].value).toBe('');
  });

  it('รายชื่อ Vendor ไม่ซ้ำ (ตัดช่องว่าง) เรียงตามตัวอักษร', async () => {
    await ready({ pick: null });
    await waitFor(() => expect([...view.container.querySelectorAll('#sa-vendors option')].map((o) => o.value)).toEqual(['บ.เอ', 'บ.บี'].sort((a, b) => a.localeCompare(b, 'th'))));
  });

  it('โหลดสินค้าไม่สำเร็จ → แสดงข้อผิดพลาด', async () => {
    h.tables.warehouses = () => { throw new Error('boom'); };
    view = render(<StockAdjustPage />);
    expect(await alertText()).toContain('โหลดข้อมูลไม่สำเร็จ');
  });

  it('โหลดยอดคงเหลือไม่สำเร็จ → แจ้งข้อผิดพลาด', async () => {
    h.tables.stock_balances = () => ({ data: null, error: { message: 'denied' } });
    view = render(<StockAdjustPage />);
    await waitFor(() => expect(selects()[2].value).toBe('W1'));
    choose(selects()[1], 'P1');
    expect(await alertText()).toContain('โหลดยอดคงเหลือไม่สำเร็จ: denied');
  });
});

describe('StockAdjustPage: ตรวจข้อมูลก่อนบันทึก (ต้องไม่ถามยืนยัน/ไม่เรียก RPC)', () => {
  const blocked = async (message) => {
    // ส่ง submit ตรง ๆ เพื่อทดสอบตัวตรวจในโค้ด (การคลิกปุ่มจะถูก min="0" ของช่องตัวเลขกั้นก่อนในเบราว์เซอร์/jsdom)
    fireEvent.submit(view.container.querySelector('form'));
    expect(await alertText()).toContain(message);
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  };

  it('ยังไม่เลือกสินค้า', async () => {
    await ready({ pick: null });
    await blocked('กรุณาเลือกสินค้า');
  });
  it('ยังไม่เลือกคลัง', async () => {
    h.tables.warehouses = ok([{ id: 'W1', name: 'คลัง 1' }, { id: 'W2', name: 'คลัง 2' }]);
    view = render(<StockAdjustPage />);
    await waitFor(() => expect(selects()[2].querySelectorAll('option').length).toBe(3));
    choose(selects()[1], 'P1');
    await blocked('กรุณาเลือกคลัง');
  });
  it('ไม่กรอกจำนวน', async () => {
    await ready();
    await blocked('กรุณากรอกจำนวน');
  });
  it('รับเข้า 0 หรือติดลบ', async () => {
    await ready();
    fireEvent.change(qtyInput(), { target: { value: '0' } });
    await blocked('จำนวนรับเข้าต้องมากกว่า 0');
    fireEvent.change(qtyInput(), { target: { value: '-2' } });
    await blocked('จำนวนรับเข้าต้องมากกว่า 0');
  });
  it('ปรับยอด: ติดลบ / เท่ายอดเดิม / ไม่ระบุเหตุผล', async () => {
    await ready();
    adjustTab();
    fireEvent.change(qtyInput(), { target: { value: '-1' } });
    await blocked('ยอดที่นับได้ต้องไม่ติดลบ');
    fireEvent.change(qtyInput(), { target: { value: '10' } });
    await blocked('ยอดที่นับได้เท่ากับยอดในระบบอยู่แล้ว');
    fireEvent.change(qtyInput(), { target: { value: '8' } });
    await blocked('การปรับยอดต้องระบุเหตุผล');
  });
  it('ปรับยอดลงต่ำกว่ายอดจอง', async () => {
    await ready(); // คงเหลือ 10 จอง 3
    adjustTab();
    fireEvent.change(qtyInput(), { target: { value: '2' } });
    fireEvent.change(note(), { target: { value: 'นับใหม่' } });
    await blocked('ยอดใหม่ (2) ต่ำกว่ายอดที่ถูกจองไว้ (3)');
  });
  it('สินค้าใหม่: ต้องมีรหัส ชื่อ และรหัสยาวพอ', async () => {
    await ready({ pick: null });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.change(qtyInput() || view.container.querySelectorAll('input[type="number"]')[2], { target: { value: '5' } });
    await blocked('กรุณากรอกรหัสสินค้าใหม่');
    const [code, unit, name] = view.container.querySelectorAll('.sa-new input[type="text"]:not([readonly])');
    fireEvent.change(code, { target: { value: 'AB' } });
    await blocked('กรุณากรอกชื่อสินค้าใหม่');
    fireEvent.change(name, { target: { value: 'ของใหม่' } });
    await blocked('รหัสสินค้าต้องยาวอย่างน้อย 5 ตัวอักษร');
    expect(unit).toBeTruthy();
  });
});

describe('StockAdjustPage: บันทึกรับเข้า', () => {
  const fillReceive = async () => {
    await ready();
    fireEvent.change(qtyInput(), { target: { value: '5' } });
  };

  it('แสดงส่วนต่างและยอดใหม่ก่อนบันทึก', async () => {
    await fillReceive();
    expect(view.container.querySelector('.sa-preview').textContent).toContain('+5');
    expect(view.container.querySelector('.sa-preview').textContent).toContain('15');
  });

  it('ยกเลิกในหน้าต่างยืนยัน → ไม่เรียก RPC', async () => {
    confirmSpy.mockReturnValue(false);
    await fillReceive();
    fireEvent.click(submitBtn());
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('ส่ง adjust_stock ด้วยโหมด receive, PO/ใบส่งของรวมเป็นเลขอ้างอิง, Vendor อยู่ในหมายเหตุ', async () => {
    await fillReceive();
    fireEvent.change(screen.getByLabelText(/เลขที่ PO/), { target: { value: ' PO-9 ' } });
    fireEvent.change(screen.getByLabelText(/เลขที่ใบส่งของ/), { target: { value: 'DN-1' } });
    fireEvent.change(screen.getByLabelText(/ชื่อ Vendor/), { target: { value: ' บ.ซี ' } });
    fireEvent.change(note(), { target: { value: 'ครบ' } });
    fireEvent.click(submitBtn());
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('adjust_stock', expect.objectContaining({
      p_part_id: 'P1', p_warehouse_id: 'W1', p_mode: 'receive', p_quantity: 5,
      p_reference_no: 'PO PO-9 / ใบส่งของ DN-1', p_note: 'Vendor: บ.ซี · ครบ',
    })));
    const key = h.rpc.mock.calls[0][1].p_idempotency_key;
    expect(key).toBeTruthy();
    expect(h.rpc).toHaveBeenCalledWith('record_receive_details', {
      p_idempotency_key: key, p_po_no: 'PO-9', p_delivery_note_no: 'DN-1', p_vendor_name: 'บ.ซี',
    });
    expect(confirmSpy.mock.calls[0][0]).toContain('รับเข้า 5 ตัว');
    expect(confirmSpy.mock.calls[0][0]).toContain('Vendor: บ.ซี');
  });

  it('สำเร็จ → แจ้งผล ล้างฟอร์ม โหลดยอดใหม่ และเปลี่ยน idempotency key สำหรับรายการถัดไป', async () => {
    await fillReceive();
    h.seen.stock_balances = null;
    fireEvent.click(submitBtn());
    expect((await screen.findByRole('status')).textContent).toContain('บันทึกรับเข้าสำเร็จ: ABCDE-001 (+5) คงเหลือใหม่ 15 ตัว');
    expect(h.notify.success).toHaveBeenCalledWith('บันทึกรับเข้าสำเร็จ');
    expect(qtyInput().value).toBe('');
    await waitFor(() => expect(h.seen.stock_balances).not.toBeNull());
    fireEvent.change(qtyInput(), { target: { value: '1' } });
    fireEvent.click(submitBtn());
    await waitFor(() => expect(h.rpc.mock.calls.filter(([f]) => f === 'adjust_stock')).toHaveLength(2));
    const keys = h.rpc.mock.calls.filter(([f]) => f === 'adjust_stock').map(([, a]) => a.p_idempotency_key);
    expect(keys[0]).not.toBe(keys[1]);
  });

  it('ไม่กรอก PO/ใบส่งของ/Vendor → ไม่เรียก record_receive_details และส่ง null', async () => {
    await fillReceive();
    fireEvent.click(submitBtn());
    await screen.findByRole('status');
    expect(h.rpc.mock.calls.map(([f]) => f)).toEqual(['adjust_stock']);
    expect(h.rpc.mock.calls[0][1]).toMatchObject({ p_reference_no: null, p_note: null });
  });

  it('record_receive_details ล้ม (ยังไม่รัน migration) → รับเข้าสำเร็จตามปกติ', async () => {
    h.rpc = vi.fn(async (fn) => (fn === 'adjust_stock' ? { data: { delta: 5, balance: 15 }, error: null } : { data: null, error: { message: 'no function' } }));
    await fillReceive();
    fireEvent.change(screen.getByLabelText(/เลขที่ PO/), { target: { value: 'PO-1' } });
    fireEvent.click(submitBtn());
    expect((await screen.findByRole('status')).textContent).toContain('สำเร็จ');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('adjust_stock ล้ม → แสดงข้อผิดพลาด ไม่ล้างฟอร์ม และกดซ้ำใช้ key เดิม', async () => {
    h.rpc = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { message: 'timeout' } })
      .mockResolvedValue({ data: { delta: 5, balance: 15 }, error: null });
    await fillReceive();
    fireEvent.click(submitBtn());
    expect(await alertText()).toBe('บันทึกไม่สำเร็จ: timeout');
    expect(qtyInput().value).toBe('5');
    fireEvent.click(submitBtn());
    await waitFor(() => expect(h.rpc.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(h.rpc.mock.calls[1][1].p_idempotency_key).toBe(h.rpc.mock.calls[0][1].p_idempotency_key);
  });

  it('ปุ่มถูกปิดและเรียก RPC ครั้งเดียวระหว่างบันทึก', async () => {
    let release;
    h.rpc = vi.fn(() => new Promise((r) => { release = () => r({ data: { delta: 5, balance: 15 }, error: null }); }));
    await fillReceive();
    fireEvent.click(submitBtn());
    await waitFor(() => expect(submitBtn().disabled).toBe(true));
    expect(submitBtn().textContent).toBe('กำลังบันทึก...');
    fireEvent.click(submitBtn());
    expect(h.rpc).toHaveBeenCalledTimes(1);
    release();
    await screen.findByRole('status');
  });
});

describe('StockAdjustPage: ปรับยอด', () => {
  it('ส่ง mode adjust พร้อมยอดที่นับได้ เหตุผล และเลขที่ PO (ถ้ามี)', async () => {
    await ready();
    adjustTab();
    fireEvent.change(qtyInput(), { target: { value: '8' } });
    fireEvent.change(note(), { target: { value: ' นับใหม่ ' } });
    fireEvent.change(screen.getByLabelText(/เลขที่ PO/), { target: { value: 'R-1' } });
    expect(view.container.querySelector('.sa-preview').textContent).toContain('-2');
    fireEvent.click(submitBtn());
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('adjust_stock', expect.objectContaining({
      p_mode: 'adjust', p_quantity: 8, p_reference_no: 'R-1', p_note: 'นับใหม่',
    })));
    expect(confirmSpy.mock.calls[0][0]).toContain('ปรับยอด 10 → 8 (-2)');
    expect(h.rpc.mock.calls.map(([f]) => f)).toEqual(['adjust_stock']);
  });

  it('สลับเป็นปรับยอดแล้วปิดโหมดสินค้าใหม่', async () => {
    await ready({ pick: null });
    fireEvent.click(screen.getByRole('checkbox'));
    expect(view.container.querySelector('.sa-new')).toBeTruthy();
    adjustTab();
    expect(view.container.querySelector('.sa-new')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});

describe('StockAdjustPage: รับเข้าสินค้าใหม่', () => {
  const fillNew = async () => {
    await ready({ pick: null });
    fireEvent.click(screen.getByRole('checkbox'));
    const [code, unit, name] = view.container.querySelectorAll('.sa-new input[type="text"]:not([readonly])');
    fireEvent.change(code, { target: { value: 'NEWCD-001' } });
    fireEvent.change(unit, { target: { value: 'กล่อง' } });
    fireEvent.change(name, { target: { value: 'ของใหม่' } });
    fireEvent.change(view.container.querySelectorAll('input[type="number"]')[2], { target: { value: '7' } });
  };

  it('สร้างสินค้าก่อน แล้วรับเข้าด้วย id ของสินค้าที่สร้าง ยอดเริ่มต้น 0', async () => {
    await fillNew();
    expect(view.container.querySelector('.sa-preview').textContent).toContain('7');
    fireEvent.click(submitBtn());
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('adjust_stock', expect.objectContaining({ p_part_id: 'NEW', p_mode: 'receive', p_quantity: 7 })));
    expect(h.createPart).toHaveBeenCalledWith(expect.objectContaining({ code: 'NEWCD-001', name: 'ของใหม่', unit: 'กล่อง' }));
    expect(confirmSpy.mock.calls[0][0]).toContain('สินค้าใหม่');
    expect((await screen.findByRole('status')).textContent).toContain('NEWCD-001');
  });

  it('สร้างสินค้าไม่สำเร็จ → ไม่เรียก adjust_stock', async () => {
    h.createPart = vi.fn(async () => { throw new Error('รหัสซ้ำ'); });
    await fillNew();
    fireEvent.click(submitBtn());
    expect(await alertText()).toBe('บันทึกไม่สำเร็จ: รหัสซ้ำ');
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('สร้างสินค้าแล้วแต่รับเข้าพลาด → บอกชัดว่าสร้างแล้ว และกดซ้ำรับเข้าสินค้าเดิม ไม่สร้างซ้ำ', async () => {
    h.rpc = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { message: 'timeout' } })
      .mockResolvedValue({ data: { delta: 7, balance: 7 }, error: null });
    await fillNew();
    fireEvent.click(submitBtn());
    expect(await alertText()).toContain('สร้างสินค้าใหม่แล้ว (NEWCD-001) แต่บันทึกรับเข้าไม่สำเร็จ: timeout');
    fireEvent.click(submitBtn());
    await waitFor(() => expect(h.rpc.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(h.createPart).toHaveBeenCalledTimes(1);
    expect(h.rpc.mock.calls[1][1].p_part_id).toBe('NEW');
    expect(h.rpc.mock.calls[1][1].p_idempotency_key).toBe(h.rpc.mock.calls[0][1].p_idempotency_key);
  });
});

describe('StockAdjustPage: ยืนยันต้องใช้ยอดของสินค้าที่เลือกจริง', () => {
  it('ระหว่างโหลดยอดของสินค้าใหม่ ห้ามใช้ยอดของสินค้าตัวก่อนหน้า', async () => {
    await ready({ pick: 'P1' }); // P1 คงเหลือ 10
    adjustTab();
    fireEvent.change(qtyInput(), { target: { value: '8' } });
    fireEvent.change(note(), { target: { value: 'นับใหม่' } });
    let release;
    h.tables.stock_balances = () => new Promise((r) => { release = () => r({ data: BAL.P2, error: null }); });
    // queryBuilder รอผลแบบ thenable: ทำให้ค้างด้วย promise ที่ยังไม่ resolve
    choose(selects()[1], 'P2');
    await waitFor(() => expect(view.container.querySelector('.sa-balance strong').textContent).toBe('...'));
    fireEvent.click(submitBtn());
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
    release?.();
  });

  it('โหลดยอดไม่สำเร็จ (ไม่ทราบยอดเดิม) → ห้ามปรับยอด ไม่แสดงยืนยัน "0 → X"', async () => {
    h.tables.stock_balances = () => ({ data: null, error: { message: 'denied' } });
    view = render(<StockAdjustPage />);
    await waitFor(() => expect(selects()[2].value).toBe('W1'));
    choose(selects()[1], 'P1');
    await alertText();
    adjustTab();
    fireEvent.change(qtyInput(), { target: { value: '8' } });
    fireEvent.change(note(), { target: { value: 'นับใหม่' } });
    fireEvent.click(submitBtn());
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });
});

describe('StockAdjustPage: คำตอบยอดที่มาช้า', () => {
  it('คำตอบยอดของสินค้าเดิมที่มาช้า ไม่เขียนทับยอดของสินค้าที่เลือกทีหลัง', async () => {
    let releaseP1;
    h.tables.stock_balances = (state) => {
      const pid = state.filters.find(([m, c]) => m === 'eq' && c === 'part_id')?.[2];
      if (pid === 'P1') return new Promise((resolve) => { releaseP1 = () => resolve({ data: BAL.P1, error: null }); });
      return { data: BAL.P2, error: null };
    };
    view = render(<StockAdjustPage />);
    await waitFor(() => expect(selects()[2].value).toBe('W1'));
    choose(selects()[1], 'P1');
    choose(selects()[1], 'P2');
    await waitFor(() => expect(view.container.querySelector('.sa-balance strong').textContent).toBe('50 ตัว'));
    await act(async () => { releaseP1(); await new Promise((r) => setTimeout(r, 20)); });
    expect(view.container.querySelector('.sa-balance strong').textContent).toBe('50 ตัว');
    expect(submitBtn().disabled).toBe(false);
  });
});

describe('StockAdjustPage: มือถือ รับหลายรายการจากใบส่งของเดียว', () => {
  beforeEach(() => {
    sessionStorage.clear();
    window.matchMedia = (query) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} });
  });
  afterEach(() => { delete window.matchMedia; sessionStorage.clear(); });

  const field = (name) => screen.getByLabelText(name);

  it('บันทึกแล้วคง PO/ใบส่งของ/Vendor ไว้ โหลดใหม่ก็ยังอยู่ และกดเริ่มใบใหม่เพื่อล้าง', async () => {
    await ready();
    choose(field('เลขที่ PO'), 'PO-1');
    choose(field('ชื่อ Vendor'), 'บ.เอ');
    choose(qtyInput(), '5');
    fireEvent.click(submitBtn());
    await screen.findByRole('note');
    expect(field('เลขที่ PO').value).toBe('PO-1');
    expect(qtyInput().value).toBe('');
    cleanup();
    await ready({ pick: null });
    expect(field('ชื่อ Vendor').value).toBe('บ.เอ');
    expect(qtyInput().value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'เริ่มใบใหม่' }));
    expect(field('เลขที่ PO').value).toBe('');
    expect(sessionStorage.getItem('toms-receive-header')).toBeNull();
  });
});
