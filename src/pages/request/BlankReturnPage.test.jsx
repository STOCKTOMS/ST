// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  user: null,
  tables: {},
  rpc: null,
  parts: null,
  scanCode: '',
  photoEnabled: true,
  savePhotoLinks: vi.fn(),
}));

vi.mock('../../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  return {
    supabase: {
      auth: { getUser: async () => h.user() },
      from: (table) => queryBuilder((state) => h.tables[table](state)),
      rpc: (...args) => h.rpc(...args),
    },
  };
});
vi.mock('../../lib/stock/parts.js', async (importOriginal) => ({
  ...(await importOriginal()),
  loadAllActiveParts: async () => h.parts(),
}));
vi.mock('../../lib/core/features.js', () => ({
  AI_DRAFT_ENABLED: false,
  get PHOTO_ATTACH_ENABLED() { return h.photoEnabled; },
}));
vi.mock('../../components/request/PhotoAttach.jsx', () => ({
  default: ({ onChange }) => <button type="button" onClick={() => onChange([{ path: 'u1/a.jpg' }])}>เพิ่มรูปทดสอบ</button>,
  savePhotoLinks: (...a) => h.savePhotoLinks(...a),
}));
vi.mock('../../components/stock/BarcodeScanner.jsx', () => ({
  ScanButton: ({ onDetected, continuous, note }) => (continuous
    ? <><button type="button" onClick={() => onDetected(h.scanCode)}>สแกนต่อเนื่องทดสอบ</button><p data-testid="batch-note">{note}</p></>
    : <button type="button" onClick={() => onDetected(h.scanCode)}>สแกนทดสอบ</button>),
}));

import BlankReturnPage from './BlankReturnPage.jsx';
import { PHOTO_ATTACH_FAILED_NOTE } from '../../lib/stock/photoLinks.js';

const PARTS = [
  { id: 'p1', part_code: 'BRG-001', part_name: 'Bearing', unit: 'ตัว', 'ประเภทหลัก': 'ลูกปืน' },
  { id: 'p2', part_code: 'WIR-001', part_name: 'สายไฟ 2.5 sq', unit: 'เมตร', 'ประเภทหลัก': 'ไฟฟ้า' },
  { id: 'p3', part_code: 'MSC-001', part_name: 'ถุงมือ', unit: '', 'ประเภทหลัก': '  ' },
];
const D1 = { id: 'd1', name: 'ซ่อมบำรุง', is_active: true };
const D2 = { id: 'd2', name: 'ผลิต', is_active: true };
const ok = (data) => () => ({ data, error: null });

let confirmSpy;

beforeEach(() => {
  h.user = async () => ({ data: { user: { id: 'u1' } }, error: null });
  h.parts = async () => PARTS;
  h.scanCode = '';
  h.photoEnabled = true;
  h.savePhotoLinks.mockReset();
  h.savePhotoLinks.mockResolvedValue(undefined);
  h.tables = {
    employee_department_access: ok([{ department_id: 'd1', departments: D1 }]),
    profiles: ok({ department_id: 'd1' }),
    departments: ok(D1),
    stock_balances: ok([]),
  };
  h.rpc = vi.fn(async () => ({ data: { out_slip_id: 's1', out_slip_no: 'BR-001' }, error: null }));
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function renderPage() {
  render(<BlankReturnPage />);
  await waitFor(() => expect(screen.queryByText(/กำลังโหลดรายการสินค้า/)).toBeNull());
  await waitFor(() => expect(screen.queryByRole('button', { name: /กำลังโหลดแผนก/ })).toBeNull());
}
const qtyInput = () => screen.getByPlaceholderText('เช่น 2 หรือ 1.25');
const field = (name) => screen.getByLabelText(new RegExp(name));
const fill = (name, value) => fireEvent.change(field(name), { target: { value } });
const fillJob = () => {
  fill('เหตุผลในการคืนของ', '  ใช้ไม่หมด  ');
  fill('ชื่องาน', '  ซ่อมปั๊ม  ');
  fill('เลขที่งาน', ' J-100 ');
  fill('ชื่อลูกค้า', ' บริษัท เอ ');
};
const addButton = () => screen.getByRole('button', { name: /เพิ่มลงใบคืนของ/ });
function addPart(query, quantity) {
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: query } });
  fireEvent.keyDown(search, { key: 'Enter' });
  fireEvent.change(qtyInput(), { target: { value: quantity } });
  fireEvent.click(addButton());
}
const submitButton = () => screen.getByRole('button', { name: /ส่งใบคืนของให้ผู้อนุมัติ|กำลังส่งใบคืนของ/ });
const resetButton = () => screen.getByRole('button', { name: 'ล้างแบบฟอร์ม' });
const alertText = () => screen.getByRole('alert').textContent;
const statusText = () => screen.getByRole('status').textContent;
const rowQty = (code) => screen.getByLabelText(`จำนวนคืน ${code}`);
const rowNote = (code) => screen.getByLabelText(`หมายเหตุ ${code}`);
async function submit() {
  await act(async () => { fireEvent.click(submitButton()); });
}

describe('โหลดข้อมูลเริ่มต้น', () => {
  it('แสดงหัวเรื่องและฟอร์ม เมื่อโหลดสำเร็จ', async () => {
    await renderPage();
    expect(screen.getByRole('heading', { name: 'สร้างใบคืนของเปล่า' })).toBeTruthy();
    expect(screen.getByText(/ยังไม่มีรายการ/)).toBeTruthy();
    expect(screen.getByText('รายการในใบคืนของ (0)')).toBeTruthy();
  });

  it('ระหว่างโหลดแสดงข้อความกำลังโหลด และยังไม่แสดงฟอร์ม', async () => {
    let release;
    h.parts = () => new Promise((resolve) => { release = resolve; });
    render(<BlankReturnPage />);
    expect(screen.getByText(/กำลังโหลดรายการสินค้า/)).toBeTruthy();
    expect(screen.queryByRole('searchbox')).toBeNull();
    await act(async () => { release(PARTS); });
    expect(screen.getByRole('searchbox')).toBeTruthy();
  });

  it('ยังโหลดแผนกไม่เสร็จ → ปุ่มส่งล็อกและบอกว่ากำลังโหลดแผนก พอโหลดเสร็จใบส่งพร้อมแผนก', async () => {
    let release;
    h.user = () => new Promise((resolve) => { release = resolve; });
    render(<BlankReturnPage />);
    await waitFor(() => expect(screen.queryByText(/กำลังโหลดรายการสินค้า/)).toBeNull());
    fillJob();
    addPart('BRG', '1');
    const waiting = screen.getByRole('button', { name: 'กำลังโหลดแผนก...' });
    expect(waiting.disabled).toBe(true);
    // กดส่งด้วย Enter ในฟอร์ม (ข้ามปุ่มที่ล็อก) ต้องไม่ถามยืนยันและไม่เรียก RPC
    await act(async () => { fireEvent.submit(waiting.closest('form')); });
    expect(alertText()).toMatch(/กำลังโหลดแผนก/);
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
    await act(async () => { release({ data: { user: { id: 'u1' } }, error: null }); });
    await waitFor(() => expect(submitButton().disabled).toBe(false));
    await submit();
    expect(confirmSpy.mock.calls[0][0]).toContain('ของแผนก ซ่อมบำรุง');
    expect(h.rpc.mock.calls[0][1].p_department_id).toBe('d1');
  });

  it('โหลดรายการสินค้าพลาด → แจ้ง error และฟอร์มยังเปิดได้', async () => {
    h.parts = async () => { throw new Error('network down'); };
    await renderPage();
    expect(alertText()).toBe('โหลดรายการสินค้าไม่สำเร็จ: network down');
    expect(screen.getByRole('searchbox')).toBeTruthy();
  });

  it('โหลดรายการสินค้าพลาดโดยไม่มีข้อความ → ใช้ข้อความมาตรฐาน', async () => {
    h.parts = async () => { throw {}; };
    await renderPage();
    expect(alertText()).toBe('โหลดรายการสินค้าไม่สำเร็จ: เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง');
  });

  it('ประเภทหลักเรียงตามไทย และสินค้าที่ประเภทว่างอยู่กลุ่ม "ไม่ระบุประเภท"', async () => {
    await renderPage();
    const options = within(field('1\\) ประเภทหลัก')).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['— เลือกประเภทหลัก —', 'ไฟฟ้า', 'ไม่ระบุประเภท', 'ลูกปืน']);
  });
});

describe('แผนกที่ส่งให้ผู้อนุมัติ', () => {
  it('มีแผนกเดียว → ไม่แสดงช่องเลือกแผนก', async () => {
    await renderPage();
    expect(screen.queryByLabelText(/แผนกที่ส่งให้ผู้อนุมัติ/)).toBeNull();
  });

  it('หลายแผนก → แสดงช่องเลือก ค่าเริ่มต้นเป็นแผนกหลักของโปรไฟล์ และส่งแผนกที่เลือกไปกับใบคืน', async () => {
    h.tables.employee_department_access = ok([{ departments: D1 }, { departments: D2 }]);
    h.tables.profiles = ok({ department_id: 'd2' });
    await renderPage();
    await waitFor(() => expect(screen.getByLabelText(/แผนกที่ส่งให้ผู้อนุมัติ/)).toBeTruthy());
    const select = screen.getByLabelText(/แผนกที่ส่งให้ผู้อนุมัติ/);
    expect(select.value).toBe('d2');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['ซ่อมบำรุง', 'ผลิต']);

    fireEvent.change(select, { target: { value: 'd1' } });
    fillJob();
    addPart('BRG', '1');
    await submit();
    expect(h.rpc.mock.calls[0][1].p_department_id).toBe('d1');
    expect(confirmSpy.mock.calls[0][0]).toContain('ของแผนก ซ่อมบำรุง');
  });

  it('แผนกหลักของโปรไฟล์ไม่อยู่ในรายการสิทธิ์ → ใช้แผนกแรก', async () => {
    h.tables.employee_department_access = ok([{ departments: D1 }, { departments: D2 }]);
    h.tables.profiles = ok({ department_id: 'dX' });
    await renderPage();
    await waitFor(() => expect(screen.getByLabelText(/แผนกที่ส่งให้ผู้อนุมัติ/)).toBeTruthy());
    expect(screen.getByLabelText(/แผนกที่ส่งให้ผู้อนุมัติ/).value).toBe('d1');
  });

  it('ข้ามแผนกที่ปิดใช้งานหรือไม่มีข้อมูล', async () => {
    h.tables.employee_department_access = ok([
      { departments: { id: 'd9', name: 'เก่า', is_active: false } },
      { departments: null },
      { departments: D1 },
      { departments: D2 },
    ]);
    await renderPage();
    await waitFor(() => expect(screen.getByLabelText(/แผนกที่ส่งให้ผู้อนุมัติ/)).toBeTruthy());
    const names = within(screen.getByLabelText(/แผนกที่ส่งให้ผู้อนุมัติ/)).getAllByRole('option').map((o) => o.textContent);
    expect(names).toEqual(['ซ่อมบำรุง', 'ผลิต']);
  });

  it('ไม่มีแถวสิทธิ์ → ใช้แผนกหลักจากโปรไฟล์ และส่งแผนกนั้นไปกับใบคืน', async () => {
    h.tables.employee_department_access = ok([]);
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    await waitFor(() => expect(confirmSpy).not.toHaveBeenCalled());
    await submit();
    await waitFor(() => expect(h.rpc).toHaveBeenCalled());
    expect(h.rpc.mock.calls[0][1].p_department_id).toBe('d1');
  });

  it('ไม่มีแถวสิทธิ์และหาแผนกหลักไม่เจอ → ส่ง p_department_id เป็น null (ให้ฐานข้อมูลเลือกให้)', async () => {
    h.tables.employee_department_access = ok([]);
    h.tables.departments = ok(null);
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    await submit();
    expect(h.rpc.mock.calls[0][1].p_department_id).toBeNull();
    expect(confirmSpy.mock.calls[0][0]).not.toContain('ของแผนก');
  });

  it('ยังไม่ได้เข้าสู่ระบบ → ไม่โหลดแผนก แต่ฟอร์มยังใช้ได้', async () => {
    h.user = async () => ({ data: { user: null }, error: null });
    await renderPage();
    expect(screen.getByRole('searchbox')).toBeTruthy();
    fillJob();
    addPart('BRG', '1');
    await submit();
    expect(h.rpc.mock.calls[0][1].p_department_id).toBeNull();
  });

  it('โหลดแผนกพลาด → เตือนในคอนโซลเท่านั้น หน้าไม่ขึ้น error', async () => {
    h.user = async () => { throw new Error('auth down'); };
    await renderPage();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(console.warn).toHaveBeenCalled();
  });
});

describe('เพิ่มรายการสินค้า', () => {
  it('ค้นหา + Enter เลือกสินค้าแรก ตั้งประเภทหลักให้ตรง แล้วเพิ่มลงใบคืนของ ช่องกรอกถูกล้าง', async () => {
    await renderPage();
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'BRG' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(search.value).toBe('BRG-001 — Bearing');
    expect(field('1\\) ประเภทหลัก').value).toBe('ลูกปืน');
    expect(field('2\\) รายการสินค้า').value).toBe('p1');
    expect(screen.getByText('3) จำนวนที่คืน (ตัว)')).toBeTruthy();

    fireEvent.change(qtyInput(), { target: { value: '2' } });
    fireEvent.click(addButton());
    expect(screen.getByText('รายการในใบคืนของ (1)')).toBeTruthy();
    expect(rowQty('BRG-001').value).toBe('2');
    expect(search.value).toBe('');
    expect(qtyInput().value).toBe('');
    expect(addButton().disabled).toBe(true);
  });

  it('เลือกจากรายการแบบ drop down: ต้องเลือกประเภทหลักก่อน และเปลี่ยนประเภทแล้วล้างสินค้าที่เลือก', async () => {
    await renderPage();
    expect(field('2\\) รายการสินค้า').disabled).toBe(true);
    expect(within(field('2\\) รายการสินค้า')).getByText('เลือกประเภทหลักก่อน')).toBeTruthy();

    fireEvent.change(field('1\\) ประเภทหลัก'), { target: { value: 'ไฟฟ้า' } });
    const parts = field('2\\) รายการสินค้า');
    expect(parts.disabled).toBe(false);
    expect(within(parts).getAllByRole('option').map((o) => o.textContent)).toEqual(['— เลือกรายการสินค้า —', 'WIR-001 — สายไฟ 2.5 sq']);
    fireEvent.change(parts, { target: { value: 'p2' } });
    expect(screen.getByRole('searchbox').value).toBe('WIR-001 — สายไฟ 2.5 sq');

    fireEvent.change(field('1\\) ประเภทหลัก'), { target: { value: 'ลูกปืน' } });
    expect(field('2\\) รายการสินค้า').value).toBe('');
    expect(screen.getByRole('searchbox').value).toBe('');
    fireEvent.change(qtyInput(), { target: { value: '1' } });
    expect(addButton().disabled).toBe(true);
  });

  it('สินค้าที่ไม่มีหน่วย → ป้ายจำนวนไม่มีวงเล็บหน่วย และตารางแสดง —', async () => {
    await renderPage();
    addPart('MSC', '3');
    expect(screen.queryByText(/3\) จำนวนที่คืน \(/)).toBeNull();
    const row = screen.getByLabelText('จำนวนคืน MSC-001').closest('tr');
    expect(within(row).getByText('—')).toBeTruthy();
  });

  it('ปุ่มเพิ่มกดไม่ได้เมื่อยังไม่เลือกสินค้า หรือจำนวนไม่ถูกต้อง (0 / ข้อความ / ทศนิยมค้าง)', async () => {
    await renderPage();
    fireEvent.change(qtyInput(), { target: { value: '2' } });
    expect(addButton().disabled).toBe(true);

    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'BRG' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    for (const bad of ['0', '0.00', 'abc', '1.', '.', '']) {
      fireEvent.change(qtyInput(), { target: { value: bad } });
      expect(addButton().disabled).toBe(true);
    }
    fireEvent.change(qtyInput(), { target: { value: '0.5' } });
    expect(addButton().disabled).toBe(false);
  });

  it('ช่องจำนวนกรองตัวอักษร: จุลภาคเป็นจุด, ตัดตัวอักษร, ทศนิยมไม่เกิน 2 ตำแหน่ง, มีจุดเดียว', async () => {
    await renderPage();
    const cases = [['1,5', '1.5'], ['a2b', '2'], ['1.234', '1.23'], ['1.2.3', '1.23'], ['-4', '4']];
    for (const [typed, shown] of cases) {
      fireEvent.change(qtyInput(), { target: { value: typed } });
      expect(qtyInput().value).toBe(shown);
    }
  });

  it('กด Enter ในช่องจำนวนเพิ่มรายการได้ (ไม่ส่งฟอร์ม)', async () => {
    await renderPage();
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'WIR' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    fireEvent.change(qtyInput(), { target: { value: '4' } });
    fireEvent.keyDown(qtyInput(), { key: 'Enter' });
    expect(rowQty('WIR-001').value).toBe('4');
    expect(h.rpc).not.toHaveBeenCalled();
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('เพิ่มสินค้าเดิมซ้ำ → รวมจำนวนในแถวเดิม (ปัดทศนิยม 2 ตำแหน่ง ไม่เกิดแถวซ้ำ)', async () => {
    await renderPage();
    addPart('BRG', '0.1');
    addPart('BRG', '0.2');
    expect(screen.getByText('รายการในใบคืนของ (1)')).toBeTruthy();
    expect(rowQty('BRG-001').value).toBe('0.3');
  });

  it('แก้จำนวนในตารางจนว่าง/เหลือแค่จุด แล้วเพิ่มสินค้าเดิมอีก → ไม่กลายเป็น NaN', async () => {
    await renderPage();
    addPart('BRG', '2');
    fireEvent.change(rowQty('BRG-001'), { target: { value: '.' } });
    addPart('BRG', '1.5');
    expect(rowQty('BRG-001').value).toBe('1.5');
    fireEvent.change(rowQty('BRG-001'), { target: { value: '' } });
    addPart('BRG', '2');
    expect(rowQty('BRG-001').value).toBe('2');
  });

  it('แก้จำนวน/หมายเหตุรายแถวได้ และลบรายการได้', async () => {
    await renderPage();
    addPart('BRG', '1');
    addPart('WIR', '2');
    expect(screen.getByText('รายการในใบคืนของ (2)')).toBeTruthy();
    fireEvent.change(rowQty('WIR-001'), { target: { value: '7,5' } });
    expect(rowQty('WIR-001').value).toBe('7.5');
    fireEvent.change(rowNote('BRG-001'), { target: { value: 'ชำรุด' } });
    expect(rowNote('BRG-001').value).toBe('ชำรุด');
    expect(rowNote('WIR-001').value).toBe('');

    const wireRow = rowQty('WIR-001').closest('tr');
    fireEvent.click(within(wireRow).getByRole('button', { name: 'ลบ' }));
    expect(screen.getByText('รายการในใบคืนของ (1)')).toBeTruthy();
    expect(screen.queryByLabelText('จำนวนคืน WIR-001')).toBeNull();
    expect(rowNote('BRG-001').value).toBe('ชำรุด');
  });

  it('พิมพ์แก้ช่องค้นหาหลังเลือกแล้ว → ยกเลิกสินค้าที่เลือก ต้องเลือกใหม่ก่อนเพิ่ม', async () => {
    await renderPage();
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'BRG' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    fireEvent.change(qtyInput(), { target: { value: '1' } });
    expect(addButton().disabled).toBe(false);
    fireEvent.change(search, { target: { value: 'BRG-001 — Bearin' } });
    expect(addButton().disabled).toBe(true);
    expect(field('2\\) รายการสินค้า').value).toBe('');
  });
});

describe('สแกนบาร์โค้ด', () => {
  it('รหัสตรงกับสินค้า (ไม่สนตัวพิมพ์/ช่องว่าง) → เลือกสินค้าและตั้งประเภทหลัก', async () => {
    await renderPage();
    h.scanCode = '  wir-001 ';
    fireEvent.click(screen.getByRole('button', { name: 'สแกนทดสอบ' }));
    expect(screen.getByRole('searchbox').value).toBe('WIR-001 — สายไฟ 2.5 sq');
    expect(field('1\\) ประเภทหลัก').value).toBe('ไฟฟ้า');
    fireEvent.change(qtyInput(), { target: { value: '3' } });
    fireEvent.click(addButton());
    expect(rowQty('WIR-001').value).toBe('3');
  });

  it('รหัสที่ไม่พบ → ใส่รหัสในช่องค้นหา แจ้งว่าไม่พบ และเพิ่มรายการไม่ได้', async () => {
    await renderPage();
    h.scanCode = 'XXX-999';
    fireEvent.click(screen.getByRole('button', { name: 'สแกนทดสอบ' }));
    expect(screen.getByRole('searchbox').value).toBe('XXX-999');
    expect(screen.getByText(/ไม่พบสินค้ารหัส XXX-999/)).toBeTruthy();
    fireEvent.change(qtyInput(), { target: { value: '1' } });
    expect(addButton().disabled).toBe(true);
  });

  it('เลือกสินค้า A ไว้แล้วสแกนรหัสที่ไม่พบ → ต้องไม่เพิ่ม A ลงใบคืนของโดยที่ช่องค้นหาแสดงรหัสอื่น', async () => {
    await renderPage();
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'BRG' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    fireEvent.change(qtyInput(), { target: { value: '1' } });
    expect(addButton().disabled).toBe(false);

    h.scanCode = 'XXX-999';
    fireEvent.click(screen.getByRole('button', { name: 'สแกนทดสอบ' }));
    expect(addButton().disabled).toBe(true);
    expect(field('2\\) รายการสินค้า').value).toBe('');
    expect(screen.getByText('รายการในใบคืนของ (0)')).toBeTruthy();
  });

  it('ข้อความไม่พบหายไปเมื่อสแกนเจอ พิมพ์ค้นหา หรือเพิ่มรายการ', async () => {
    await renderPage();
    h.scanCode = 'XXX-999';
    fireEvent.click(screen.getByRole('button', { name: 'สแกนทดสอบ' }));
    expect(screen.getByText(/ไม่พบสินค้ารหัส/)).toBeTruthy();

    h.scanCode = 'BRG-001';
    fireEvent.click(screen.getByRole('button', { name: 'สแกนทดสอบ' }));
    expect(screen.queryByText(/ไม่พบสินค้ารหัส/)).toBeNull();

    h.scanCode = 'XXX-999';
    fireEvent.click(screen.getByRole('button', { name: 'สแกนทดสอบ' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'WIR' } });
    expect(screen.queryByText(/ไม่พบสินค้ารหัส/)).toBeNull();
  });
});

describe('ตรวจข้อมูลก่อนส่ง', () => {
  it('ยังไม่มีรายการ → ปุ่มส่งกดไม่ได้ (ส่งฟอร์มด้วยแป้น Enter แล้วแจ้งให้เพิ่มรายการ)', async () => {
    await renderPage();
    expect(submitButton().disabled).toBe(true);
    fireEvent.submit(submitButton().closest('form'));
    expect(alertText()).toBe('กรุณาเพิ่มรายการสินค้าที่ต้องการคืนอย่างน้อย 1 รายการ');
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('แจ้งทีละข้อตามลำดับ: เหตุผล → ชื่องาน → เลขที่งาน → ชื่อลูกค้า (ช่องที่มีแต่ช่องว่างถือว่าว่าง)', async () => {
    await renderPage();
    addPart('BRG', '1');
    await submit();
    expect(alertText()).toBe('กรุณาระบุเหตุผลในการคืนของ');
    fill('เหตุผลในการคืนของ', '   ');
    await submit();
    expect(alertText()).toBe('กรุณาระบุเหตุผลในการคืนของ');
    fill('เหตุผลในการคืนของ', 'สั่งเกิน');
    await submit();
    expect(alertText()).toBe('กรุณาระบุชื่องาน');
    fill('ชื่องาน', 'งาน A');
    await submit();
    expect(alertText()).toBe('กรุณาระบุเลขที่งาน');
    fill('เลขที่งาน', 'J-1');
    await submit();
    expect(alertText()).toBe('กรุณาระบุชื่อลูกค้า');
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('จำนวนในแถวที่แก้เป็นค่าไม่ถูกต้อง → บอกรหัสสินค้า และไม่ส่ง', async () => {
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    addPart('WIR', '2');
    for (const bad of ['', '0', '1.']) {
      fireEvent.change(rowQty('WIR-001'), { target: { value: bad } });
      await submit();
      expect(alertText()).toContain('จำนวนคืนของ WIR-001 ไม่ถูกต้อง');
    }
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('ข้อความ error เดิมหายไปเมื่อกดส่งอีกครั้งและผ่านการตรวจ', async () => {
    await renderPage();
    addPart('BRG', '1');
    await submit();
    expect(alertText()).toBe('กรุณาระบุเหตุผลในการคืนของ');
    fillJob();
    await submit();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('ส่งใบคืนของ', () => {
  it('สำเร็จ: ส่ง payload ที่ตัดช่องว่าง/แปลงจำนวน, ถามยืนยันพร้อมสรุปรายการ, แจ้งเลขที่ใบ และล้างฟอร์ม', async () => {
    await renderPage();
    fillJob();
    addPart('BRG', '2');
    addPart('WIR', '1.25');
    fireEvent.change(rowNote('BRG-001'), { target: { value: '  ชำรุด  ' } });
    await submit();

    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith('create_blank_return', {
      p_reason: 'ใช้ไม่หมด',
      p_items: [
        { part_id: 'p1', quantity: 2, note: 'ชำรุด' },
        { part_id: 'p2', quantity: 1.25, note: null },
      ],
      p_job_name: 'ซ่อมปั๊ม',
      p_job_no: 'J-100',
      p_customer_name: 'บริษัท เอ',
      p_department_id: 'd1',
    });
    const message = confirmSpy.mock.calls[0][0];
    expect(message).toContain('ยืนยันสร้างใบคืนของเปล่า?');
    expect(message).toContain('• BRG-001 Bearing: 2 ตัว');
    expect(message).toContain('• WIR-001 สายไฟ 2.5 sq: 1.25 เมตร');
    expect(message).toContain('เหตุผล: ใช้ไม่หมด');
    expect(message).toContain('ของแผนก ซ่อมบำรุง');

    expect(statusText()).toContain('เลขที่ BR-001');
    expect(screen.getByText('รายการในใบคืนของ (0)')).toBeTruthy();
    expect(field('เหตุผลในการคืนของ').value).toBe('');
    expect(field('ชื่องาน').value).toBe('');
    expect(field('เลขที่งาน').value).toBe('');
    expect(field('ชื่อลูกค้า').value).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ฐานข้อมูลตอบเป็นอาร์เรย์ → ใช้แถวแรก · ไม่มีเลขที่ใบ → แสดง —', async () => {
    h.rpc = vi.fn(async () => ({ data: [{ out_slip_id: 's2', out_slip_no: 'BR-002' }], error: null }));
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    await submit();
    expect(statusText()).toContain('เลขที่ BR-002');

    h.rpc = vi.fn(async () => ({ data: null, error: null }));
    fillJob();
    addPart('BRG', '1');
    await submit();
    expect(statusText()).toContain('เลขที่ —');
  });

  it('กดยกเลิกในหน้าต่างยืนยัน → ไม่เรียกฐานข้อมูล และข้อมูลที่กรอกยังอยู่', async () => {
    confirmSpy.mockReturnValue(false);
    await renderPage();
    fillJob();
    addPart('BRG', '2');
    await submit();
    expect(h.rpc).not.toHaveBeenCalled();
    expect(screen.getByText('รายการในใบคืนของ (1)')).toBeTruthy();
    expect(field('ชื่องาน').value).toBe('  ซ่อมปั๊ม  ');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('ฐานข้อมูลตอบ error → แสดงข้อความ เก็บรายการไว้ แล้วกดส่งซ้ำได้', async () => {
    h.rpc = vi.fn(async () => ({ data: null, error: { message: 'ไม่มีสิทธิ์สร้างใบคืนของ' } }));
    await renderPage();
    fillJob();
    addPart('BRG', '2');
    await submit();
    expect(alertText()).toBe('ไม่มีสิทธิ์สร้างใบคืนของ');
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('รายการในใบคืนของ (1)')).toBeTruthy();
    expect(submitButton().disabled).toBe(false);

    h.rpc = vi.fn(async () => ({ data: { out_slip_id: 's1', out_slip_no: 'BR-009' }, error: null }));
    await submit();
    expect(statusText()).toContain('เลขที่ BR-009');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('เรียกฐานข้อมูลแล้วพัง (throw ไม่มีข้อความ) → ใช้ข้อความมาตรฐาน', async () => {
    h.rpc = vi.fn(async () => { throw {}; });
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    await submit();
    expect(alertText()).toBe('เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง');
  });

  it('ระหว่างส่ง: ปุ่มเปลี่ยนข้อความ ช่องทั้งหมดถูกล็อก และกดซ้ำไม่ส่งซ้ำ', async () => {
    let finish;
    h.rpc = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    await submit();
    expect(submitButton().textContent).toBe('กำลังส่งใบคืนของ...');
    expect(submitButton().disabled).toBe(true);
    expect(field('ชื่องาน').disabled).toBe(true);
    expect(rowQty('BRG-001').disabled).toBe(true);
    expect(resetButton().disabled).toBe(true);
    expect(addButton().disabled).toBe(true);

    fireEvent.submit(submitButton().closest('form'));
    await act(async () => {});
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(confirmSpy).toHaveBeenCalledTimes(1);

    await act(async () => { finish({ data: { out_slip_id: 's1', out_slip_no: 'BR-001' }, error: null }); });
    expect(statusText()).toContain('BR-001');
    expect(field('ชื่องาน').disabled).toBe(false);
  });
});

describe('แนบรูป', () => {
  it('ปิดฟีเจอร์แนบรูป → ไม่แสดงปุ่มแนบ และไม่บันทึกรูป', async () => {
    h.photoEnabled = false;
    await renderPage();
    expect(screen.queryByText('เพิ่มรูปทดสอบ')).toBeNull();
    fillJob();
    addPart('BRG', '1');
    await submit();
    expect(h.savePhotoLinks).not.toHaveBeenCalled();
    expect(statusText()).not.toContain('แนบรูปไม่สำเร็จ');
  });

  it('ไม่ได้แนบรูป → ไม่เรียกบันทึกรูป', async () => {
    await renderPage();
    expect(screen.getByText(/แนบรูปวัสดุที่คืน/)).toBeTruthy();
    fillJob();
    addPart('BRG', '1');
    await submit();
    expect(h.savePhotoLinks).not.toHaveBeenCalled();
  });

  it('แนบรูปแล้วส่งสำเร็จ → ผูกรูปกับใบที่สร้าง (blank_return) และล้างรูป', async () => {
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    fireEvent.click(screen.getByText('เพิ่มรูปทดสอบ'));
    expect(resetButton().disabled).toBe(false);
    await submit();
    expect(h.savePhotoLinks).toHaveBeenCalledWith('blank_return', 's1', [{ path: 'u1/a.jpg' }]);
    expect(statusText()).not.toContain('แนบรูปไม่สำเร็จ');
    expect(resetButton().disabled).toBe(true);
  });

  it('ผูกรูปพลาด → ใบคืนของยังสำเร็จ แต่ต่อท้ายข้อความเตือน', async () => {
    h.savePhotoLinks.mockRejectedValue(new Error('rls'));
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    fireEvent.click(screen.getByText('เพิ่มรูปทดสอบ'));
    await submit();
    expect(statusText()).toContain('เลขที่ BR-001');
    expect(statusText().endsWith(PHOTO_ATTACH_FAILED_NOTE)).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('รายการในใบคืนของ (0)')).toBeTruthy();
  });

  it('ฐานข้อมูลไม่ส่งรหัสใบกลับมา → ไม่ผูกรูป แต่เตือนว่าแนบรูปไม่สำเร็จ', async () => {
    h.rpc = vi.fn(async () => ({ data: { out_slip_no: 'BR-001' }, error: null }));
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    fireEvent.click(screen.getByText('เพิ่มรูปทดสอบ'));
    await submit();
    expect(h.savePhotoLinks).not.toHaveBeenCalled();
    expect(statusText().endsWith(PHOTO_ATTACH_FAILED_NOTE)).toBe(true);
  });
});

describe('ล้างแบบฟอร์ม', () => {
  it('กดไม่ได้เมื่อฟอร์มว่าง และกดได้เมื่อกรอกอะไรก็ตาม (แม้แต่ช่องเดียว)', async () => {
    await renderPage();
    expect(resetButton().disabled).toBe(true);
    for (const name of ['เหตุผลในการคืนของ', 'ชื่องาน', 'เลขที่งาน', 'ชื่อลูกค้า']) {
      fill(name, 'x');
      expect(resetButton().disabled).toBe(false);
      fill(name, '');
      expect(resetButton().disabled).toBe(true);
    }
  });

  it('ล้างทั้งหมด: รายการ ช่องกรอก ประเภท สินค้า จำนวน และรูป', async () => {
    await renderPage();
    fillJob();
    addPart('BRG', '2');
    fireEvent.change(field('1\\) ประเภทหลัก'), { target: { value: 'ไฟฟ้า' } });
    fireEvent.change(qtyInput(), { target: { value: '5' } });
    fireEvent.click(screen.getByText('เพิ่มรูปทดสอบ'));
    fireEvent.click(resetButton());

    expect(screen.getByText('รายการในใบคืนของ (0)')).toBeTruthy();
    expect(field('เหตุผลในการคืนของ').value).toBe('');
    expect(field('ชื่องาน').value).toBe('');
    expect(field('1\\) ประเภทหลัก').value).toBe('');
    expect(qtyInput().value).toBe('');
    expect(screen.getByRole('searchbox').value).toBe('');
    expect(resetButton().disabled).toBe(true);
  });
});

describe('BlankReturnPage บนมือถือ', () => {
  afterEach(() => { delete window.matchMedia; });

  it('แบ่ง 3 ขั้นเหมือนใบเบิก และ Enter ไม่ส่งใบก่อนขั้นตรวจสอบ', async () => {
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    await renderPage();
    const form = document.querySelector('form');
    const next = () => screen.getByRole('button', { name: 'ถัดไป' });
    expect(form.dataset.step).toBe('1');
    expect(next().disabled).toBe(true);
    fillJob();
    fireEvent.submit(form);
    expect(form.dataset.step).toBe('2');
    expect(h.rpc).not.toHaveBeenCalled();
    expect(next().disabled).toBe(true);
  });
});

describe('มือถือ: เก็บแบบฟอร์มใบคืนของเปล่าไว้ในเครื่อง', () => {
  const KEY = 'toms_blank_autosave:u1';
  afterEach(() => {
    delete window.matchMedia;
    window.localStorage.clear();
  });

  it('เติมข้อมูลที่ค้างไว้กลับมา และกดเริ่มใบใหม่แล้วลบ', async () => {
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    window.localStorage.setItem(KEY, JSON.stringify({ reason: 'ใช้ไม่หมด', jobName: 'ซ่อมปั๊ม', jobNo: '', customerName: '', departmentId: '', items: [], savedAt: Date.now() }));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<BlankReturnPage />);
    const discard = await screen.findByRole('button', { name: 'เริ่มใบใหม่' });
    expect(screen.getByLabelText(/เหตุผลในการคืนของ/).value).toBe('ใช้ไม่หมด');
    fireEvent.click(discard);
    expect(screen.getByLabelText(/เหตุผลในการคืนของ/).value).toBe('');
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });
});

it('มือถือ: สแกนหลายรายการใส่จำนวน 1 และรหัสซ้ำไม่บวกเพิ่ม', async () => {
  window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  try {
    render(<BlankReturnPage />);
    const scan = await screen.findByRole('button', { name: 'สแกนต่อเนื่องทดสอบ' });
    h.scanCode = 'wir-001';
    fireEvent.click(scan);
    fireEvent.click(scan);
    expect(screen.getByTestId('batch-note').textContent).toContain('อยู่ในใบคืนแล้ว');
    expect(screen.getByLabelText('จำนวนคืน WIR-001').value).toBe('1');
    h.scanCode = 'ZZZ';
    fireEvent.click(scan);
    expect(screen.getByTestId('batch-note').textContent).toBe('ไม่พบสินค้ารหัส ZZZ');
  } finally {
    delete window.matchMedia;
    window.localStorage.clear();
  }
});
