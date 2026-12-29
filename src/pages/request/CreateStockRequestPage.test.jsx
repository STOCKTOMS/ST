// @vitest-environment jsdom
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  user: null,
  tables: {},
  rpc: null,
  parts: [],
  stock: {},
  navigate: null,
  exportPdf: vi.fn(),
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
  loadAllActiveParts: async () => h.parts,
  loadStockByPart: async () => h.stock,
}));
vi.mock('../../lib/export/exportPdfLazy.js', () => ({ exportStockRequestPdf: (...a) => h.exportPdf(...a) }));
vi.mock('../../lib/core/features.js', () => ({ AI_DRAFT_ENABLED: false, PHOTO_ATTACH_ENABLED: true }));
vi.mock('../../components/request/PhotoAttach.jsx', () => ({
  default: ({ onChange }) => <button type="button" onClick={() => onChange([{ path: 'u1/a.jpg' }])}>เพิ่มรูปทดสอบ</button>,
  savePhotoLinks: (...a) => h.savePhotoLinks(...a),
}));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal()),
  useNavigate: () => h.navigate,
}));

import CreateStockRequestPage from './CreateStockRequestPage.jsx';

const PARTS = [
  { id: 'p1', part_code: 'BRG-001', part_name: 'Bearing', unit: 'ตัว', 'ประเภทหลัก': 'ลูกปืน' },
  { id: 'p2', part_code: 'WIR-001', part_name: 'สายไฟ 2.5 sq', unit: 'เมตร', 'ประเภทหลัก': 'ไฟฟ้า' },
  { id: 'p3', part_code: 'MSC-001', part_name: 'ถุงมือ', unit: '', 'ประเภทหลัก': '  ' },
];
// p1: คงเหลือ 3 จอง 1 → เบิกได้ 2 · p2: คงเหลือ 50 · p3: ไม่มีสต็อก
const STOCK = { p1: { onHand: 3, reserved: 1 }, p2: { onHand: 50, reserved: 0 } };
const DEPT = { id: 'd1', name: 'ซ่อมบำรุง', is_active: true };
const ok = (data) => () => ({ data, error: null });

let confirmSpy;

beforeEach(() => {
  window.history.replaceState(null, '', '/request-create');
  h.user = async () => ({ data: { user: { id: 'u1' } }, error: null });
  h.parts = PARTS;
  h.stock = STOCK;
  h.navigate = vi.fn();
  h.exportPdf.mockReset();
  h.savePhotoLinks.mockReset();
  h.tables = {
    profiles: ok({ user_id: 'u1', full_name: 'ทดสอบ', department_id: 'd1' }),
    warehouses: ok([{ id: 'w1', name: 'คลังหลัก' }]),
    employee_department_access: ok([{ department_id: 'd1', departments: DEPT }]),
    departments: ok(DEPT),
    stock_requests: ok(null),
    stock_request_items: ok([]),
  };
  h.rpc = vi.fn(async () => ({ data: { id: 'r1', request_no: 'REQ-001' }, error: null }));
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function renderPage(props = {}, wrap = (node) => node) {
  render(wrap(<MemoryRouter><CreateStockRequestPage {...props} /></MemoryRouter>));
  await waitFor(() => expect(screen.queryByText(/กำลังโหลดข้อมูล/)).toBeNull());
}
const qtyInput = () => screen.getByPlaceholderText('เช่น 2 หรือ 1.25');
const field = (name) => screen.getByLabelText(new RegExp(name));
const fill = (name, value) => fireEvent.change(field(name), { target: { value } });
const fillJob = () => {
  fill('ชื่องาน', '  ซ่อมปั๊ม  ');
  fill('เลขที่งาน', ' J-100 ');
  fill('ชื่อลูกค้า', ' บริษัท เอ ');
};
function addPart(query, quantity) {
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: query } });
  fireEvent.keyDown(search, { key: 'Enter' });
  fireEvent.change(qtyInput(), { target: { value: quantity } });
  fireEvent.click(screen.getByRole('button', { name: /เพิ่มลงใบเบิก/ }));
}
const submitButton = () => screen.getByRole('button', { name: 'ส่งใบเบิกเพื่อขออนุมัติ' });
const draftButton = () => screen.getByRole('button', { name: 'บันทึกฉบับร่าง' });
const alertText = () => screen.getByRole('alert').textContent;

describe('โหลดข้อมูลเริ่มต้น', () => {
  it('แสดงฟอร์มเมื่อโหลดสำเร็จ และแยกประเภทหลักเรียงตามไทย พร้อมกลุ่ม "ไม่ระบุประเภท" สำหรับสินค้าที่ประเภทว่าง', async () => {
    await renderPage();
    const select = screen.getByLabelText('ประเภทหลัก');
    const options = within(select).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['— เลือกประเภทหลัก —', 'ไฟฟ้า', 'ไม่ระบุประเภท', 'ลูกปืน']);
    expect(screen.queryByLabelText(/แผนกที่ต้องการเบิก/)).toBeNull();
  });

  it('ยังไม่ได้เข้าสู่ระบบ → แจ้งให้เข้าสู่ระบบใหม่ และไม่แสดงฟอร์ม', async () => {
    h.user = async () => ({ data: { user: null }, error: null });
    await renderPage();
    expect(alertText()).toBe('กรุณาเข้าสู่ระบบใหม่');
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('ไม่พบโปรไฟล์ → แจ้งข้อผิดพลาด', async () => {
    h.tables.profiles = ok(null);
    await renderPage();
    expect(alertText()).toBe('ไม่พบข้อมูลโปรไฟล์ผู้ใช้งาน');
  });

  it('ไม่มีคลัง → แจ้งข้อผิดพลาด', async () => {
    h.tables.warehouses = ok([]);
    await renderPage();
    expect(alertText()).toMatch(/ไม่พบข้อมูลคลังสินค้า/);
  });

  it('ไม่มีสิทธิ์แผนกเลย (ไม่มีแถวสิทธิ์ ไม่มีแผนกหลัก) → แจ้งให้ติดต่อผู้ดูแลระบบ', async () => {
    h.tables.employee_department_access = ok([]);
    h.tables.profiles = ok({ user_id: 'u1', department_id: null });
    await renderPage();
    expect(alertText()).toMatch(/ยังไม่ได้รับสิทธิ์แผนก/);
  });

  it('แผนกในตารางสิทธิ์ที่ปิดใช้งานไม่นับ', async () => {
    h.tables.employee_department_access = ok([{ department_id: 'd9', departments: { id: 'd9', name: 'เลิกแล้ว', is_active: false } }]);
    h.tables.profiles = ok({ user_id: 'u1', department_id: null });
    await renderPage();
    expect(alertText()).toMatch(/ยังไม่ได้รับสิทธิ์แผนก/);
  });

  it('ข้อมูลเดิมที่ไม่มีแถวสิทธิ์ → ใช้แผนกหลักจากโปรไฟล์ และส่งใบเบิกด้วยแผนกนั้น', async () => {
    h.tables.employee_department_access = ok([]);
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    fireEvent.click(submitButton());
    await waitFor(() => expect(h.rpc).toHaveBeenCalled());
    expect(h.rpc.mock.calls[0][1]).toMatchObject({ p_department_id: 'd1', p_warehouse_id: 'w1' });
  });

  it('มีหลายแผนก → ให้เลือกแผนก และส่งใบเบิกด้วยแผนกที่เลือก', async () => {
    h.tables.employee_department_access = ok([
      { department_id: 'd1', departments: DEPT },
      { department_id: 'd2', departments: { id: 'd2', name: 'ผลิต', is_active: true } },
    ]);
    await renderPage();
    fireEvent.change(screen.getByLabelText(/แผนกที่ต้องการเบิก/), { target: { value: 'd2' } });
    fillJob();
    addPart('BRG', '1');
    fireEvent.click(submitButton());
    await waitFor(() => expect(h.rpc).toHaveBeenCalled());
    expect(h.rpc.mock.calls[0][1].p_department_id).toBe('d2');
  });
});

describe('ค้นหาและเพิ่มรายการ', () => {
  it('ค้นหาแล้วกด Enter ย้ายไปช่องจำนวน และ Enter อีกครั้งเพิ่มรายการแล้วกลับมาช่องค้นหา', async () => {
    await renderPage();
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'BRG' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(document.activeElement).toBe(qtyInput());
    fireEvent.change(qtyInput(), { target: { value: '2' } });
    fireEvent.keyDown(qtyInput(), { key: 'Enter' });
    expect(screen.getByText('รายการในใบเบิก (1)')).toBeTruthy();
    expect(document.activeElement).toBe(search);
    expect(screen.getByText('ยังต้องกรอก: ชื่องาน, เลขที่งาน, ชื่อลูกค้า')).toBeTruthy();
  });

  it('รายการค้นหาแสดงรหัส ชื่อ ประเภท หน่วย และยอดเบิกได้ (คงเหลือ − จอง)', async () => {
    await renderPage();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'BRG' } });
    const option = within(screen.getByRole('listbox')).getByRole('option');
    expect(option.textContent).toContain('BRG-001');
    expect(option.textContent).toContain('ลูกปืน · หน่วย ตัว');
    expect(option.textContent).toContain('คงเหลือ 3 ตัว · พร้อมเบิก 2 ตัว');
  });

  it('ค้นหาไม่เจอ → แจ้งว่าไม่พบ และ Enter ไม่เลือกอะไร', async () => {
    await renderPage();
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'zzzz-ไม่มี' } });
    expect(screen.getByText('ไม่พบสินค้าที่ตรงกับคำค้น')).toBeTruthy();
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(screen.getByText('ค้นหาแล้วกด Enter เพื่อเลือกสินค้า')).toBeTruthy();
  });

  it('คลิกเลือกจากรายการค้นหา → แสดงสินค้าที่เลือกและตั้งประเภทหลักตาม', async () => {
    await renderPage();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'สายไฟ' } });
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option'));
    expect(screen.getByLabelText('ประเภทหลัก').value).toBe('ไฟฟ้า');
    expect(screen.getByLabelText('รายการสินค้า').value).toBe('p2');
    expect(screen.getByText('จำนวนเบิก (เมตร)')).toBeTruthy();
  });

  it('เลือกจากประเภทหลัก/รายการสินค้าได้ และเปลี่ยนประเภทแล้วล้างสินค้าที่เลือก', async () => {
    await renderPage();
    fireEvent.change(screen.getByLabelText('ประเภทหลัก'), { target: { value: 'ลูกปืน' } });
    fireEvent.change(screen.getByLabelText('รายการสินค้า'), { target: { value: 'p1' } });
    fireEvent.change(qtyInput(), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: /เพิ่มลงใบเบิก/ }));
    expect(screen.getByText('รายการในใบเบิก (1)')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('ประเภทหลัก'), { target: { value: 'ไฟฟ้า' } });
    expect(screen.getByLabelText('รายการสินค้า').value).toBe('');
  });

  it('ปุ่มเพิ่มกดไม่ได้จนกว่าจะเลือกสินค้าและใส่จำนวน', async () => {
    await renderPage();
    const add = screen.getByRole('button', { name: /เพิ่มลงใบเบิก/ });
    expect(add.disabled).toBe(true);
    fireEvent.change(qtyInput(), { target: { value: '2' } });
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'BRG' } });
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });
    expect(add.disabled).toBe(false);
  });

  it('ช่องจำนวนรับเฉพาะตัวเลข: ตัดตัวอักษร เปลี่ยนจุลภาคเป็นจุด และเหลือทศนิยมไม่เกิน 2 ตำแหน่ง', async () => {
    await renderPage();
    fireEvent.change(qtyInput(), { target: { value: 'a1,2b5.9.9' } });
    expect(qtyInput().value).toBe('1.25');
  });

  it('จำนวนเป็น 0 → ไม่เพิ่ม แจ้งข้อผิดพลาด', async () => {
    await renderPage();
    addPart('BRG', '0');
    expect(alertText()).toMatch(/จำนวนเป็นตัวเลขมากกว่า 0/);
    expect(screen.getByText('รายการในใบเบิก (0)')).toBeTruthy();
  });

  it('เพิ่มสินค้าเดิมซ้ำ → รวมจำนวนในแถวเดิม (ปัดทศนิยม 2 ตำแหน่ง)', async () => {
    await renderPage();
    addPart('BRG', '2.1');
    addPart('BRG', '1.2');
    expect(screen.getByText('รายการในใบเบิก (1)')).toBeTruthy();
    expect(screen.getByLabelText('จำนวนเบิก BRG-001').value).toBe('3.3');
  });

  it('เตือนเมื่อขอเบิกเกินยอดที่เบิกได้ (ใช้คงเหลือ − จอง) และไม่เตือนเมื่อพอดี', async () => {
    await renderPage();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'BRG' } });
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });
    fireEvent.change(qtyInput(), { target: { value: '2' } });
    expect(screen.queryByText('จำนวนที่ขอมากกว่ายอดที่เบิกได้ตอนนี้')).toBeNull();
    fireEvent.change(qtyInput(), { target: { value: '3' } });
    expect(screen.getByText('จำนวนที่ขอมากกว่ายอดที่เบิกได้ตอนนี้')).toBeTruthy();
  });

  it('เตือนเมื่อจำนวนรวมกับที่เพิ่มลงใบเบิกไว้แล้วเกินยอดที่เบิกได้ (เบิกได้ 2: เพิ่ม 2 แล้วเพิ่มอีก 1)', async () => {
    await renderPage();
    addPart('BRG', '2');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'BRG' } });
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });
    fireEvent.change(qtyInput(), { target: { value: '1' } });
    expect(screen.getByText(/รวมกับที่อยู่ในใบเบิกแล้ว 2 ตัว เป็น 3 ตัว มากกว่ายอดที่เบิกได้ \(2 ตัว\)/)).toBeTruthy();
    fireEvent.change(qtyInput(), { target: { value: '0.5' } });
    expect(screen.getByText(/รวมกับที่อยู่ในใบเบิกแล้ว 2 ตัว เป็น 2.5 ตัว/)).toBeTruthy();
  });

  it('สินค้าอื่นในใบเบิกไม่ถูกนับรวมกับยอดของสินค้าที่กำลังเลือก', async () => {
    await renderPage();
    addPart('WIR', '40');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'BRG' } });
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });
    fireEvent.change(qtyInput(), { target: { value: '2' } });
    expect(screen.queryByText(/มากกว่ายอดที่เบิกได้/)).toBeNull();
  });

  it('สินค้าที่ไม่มีสต็อกยังเพิ่มลงใบเบิกได้ (แต่เตือน)', async () => {
    await renderPage();
    addPart('MSC', '1');
    expect(screen.getByText('รายการในใบเบิก (1)')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'MSC' } });
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });
    fireEvent.change(qtyInput(), { target: { value: '1' } });
    expect(screen.getByText(/รวมกับที่อยู่ในใบเบิกแล้ว 1 ชิ้น เป็น 2 ชิ้น มากกว่ายอดที่เบิกได้ \(0 ชิ้น\)/)).toBeTruthy();
  });

  it('แก้จำนวน/รายละเอียดเพิ่มเติม/หมายเหตุในแถว และลบแถวได้', async () => {
    await renderPage();
    addPart('BRG', '1');
    addPart('WIR', '5');
    fireEvent.change(screen.getByLabelText('จำนวนเบิก WIR-001'), { target: { value: '7x' } });
    expect(screen.getByLabelText('จำนวนเบิก WIR-001').value).toBe('7');
    fireEvent.change(screen.getByLabelText('หมายเหตุ BRG-001'), { target: { value: 'ด่วน' } });
    expect(screen.getByLabelText('หมายเหตุ BRG-001').value).toBe('ด่วน');
    fireEvent.click(screen.getAllByRole('button', { name: 'ลบ' })[0]);
    expect(screen.getByText('รายการในใบเบิก (1)')).toBeTruthy();
    expect(screen.queryByLabelText('จำนวนเบิก BRG-001')).toBeNull();
    expect(screen.getByLabelText('จำนวนเบิก WIR-001').value).toBe('7');
  });
});

describe('ส่งใบเบิก', () => {
  it('ตรวจข้อมูลที่ต้องกรอกตามลำดับ: ชื่องาน → เลขที่งาน → ชื่อลูกค้า (ไม่เรียกฐานข้อมูล)', async () => {
    await renderPage();
    addPart('BRG', '1');
    const form = submitButton().closest('form');
    fireEvent.submit(form);
    expect(alertText()).toBe('กรุณาระบุชื่องาน');
    fill('ชื่องาน', 'งาน');
    fireEvent.submit(form);
    expect(alertText()).toBe('กรุณาระบุเลขที่งาน');
    fill('เลขที่งาน', 'J1');
    fireEvent.submit(form);
    expect(alertText()).toBe('กรุณาระบุชื่อลูกค้า');
    fill('ชื่อลูกค้า', '   ');
    fireEvent.submit(form);
    expect(alertText()).toBe('กรุณาระบุชื่อลูกค้า');
    expect(h.rpc).not.toHaveBeenCalled();
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('ไม่มีรายการสินค้า → ปุ่มส่งกดไม่ได้ และส่งฟอร์มตรง ๆ ก็แจ้งให้เพิ่มรายการ', async () => {
    await renderPage();
    fillJob();
    expect(submitButton().disabled).toBe(true);
    expect(draftButton().disabled).toBe(true);
    fireEvent.submit(submitButton().closest('form'));
    expect(alertText()).toBe('กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ');
  });

  it('จำนวนในแถวถูกแก้เป็นค่าว่าง → ไม่ส่ง และบอกรหัสสินค้าที่ผิด', async () => {
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    fireEvent.change(screen.getByLabelText('จำนวนเบิก BRG-001'), { target: { value: '' } });
    fireEvent.click(submitButton());
    expect(alertText()).toMatch(/จำนวนเบิกของ BRG-001/);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('จำนวนในแถวเป็น "." "5." หรือ "0.00" → ไม่ผ่านการตรวจ', async () => {
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    for (const bad of ['.', '5.', '0.00']) {
      fireEvent.change(screen.getByLabelText('จำนวนเบิก BRG-001'), { target: { value: bad } });
      fireEvent.click(submitButton());
      expect(alertText()).toMatch(/จำนวนเบิกของ BRG-001/);
    }
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('ยกเลิกในหน้าต่างยืนยัน → ไม่ส่ง และข้อมูลในฟอร์มยังอยู่', async () => {
    confirmSpy.mockReturnValue(false);
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    fireEvent.click(submitButton());
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy.mock.calls[0][0]).toContain('ยืนยันส่งใบเบิก 1 รายการ');
    expect(h.rpc).not.toHaveBeenCalled();
    expect(field('ชื่องาน').value).toBe('  ซ่อมปั๊ม  ');
    expect(screen.getByText('รายการในใบเบิก (1)')).toBeTruthy();
  });

  it('ส่งสำเร็จ: payload ถูกต้อง (ตัดช่องว่าง รวมรายละเอียดเพิ่มเติม หมายเหตุว่าง→null) แล้วล้างฟอร์ม เรียก onCreated', async () => {
    const onCreated = vi.fn();
    await renderPage({ onCreated });
    fillJob();
    fill('เหตุผลอื่นๆ', '  ');
    addPart('BRG', '2');
    addPart('WIR', '1.5');
    fireEvent.change(screen.getByLabelText('รายละเอียดเพิ่มเติม BRG-001'), { target: { value: ' 6204 ' } });
    fireEvent.change(screen.getByLabelText('หมายเหตุ WIR-001'), { target: { value: ' เร่งด่วน ' } });
    fireEvent.click(submitButton());

    await screen.findByText(/ส่งใบเบิกสำเร็จ เลขที่ REQ-001/);
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc.mock.calls[0]).toEqual([
      'create_stock_request',
      {
        p_department_id: 'd1',
        p_warehouse_id: 'w1',
        p_job_name: 'ซ่อมปั๊ม',
        p_job_no: 'J-100',
        p_customer_name: 'บริษัท เอ',
        p_other_reason: null,
        p_items: [
          { part_id: 'p1', description: 'Bearing — 6204', quantity_requested: 2, note: null },
          { part_id: 'p2', description: 'สายไฟ 2.5 sq', quantity_requested: 1.5, note: 'เร่งด่วน' },
        ],
      },
    ]);
    expect(onCreated).toHaveBeenCalledWith({ id: 'r1', request_no: 'REQ-001' });
    expect(field('ชื่องาน').value).toBe('');
    expect(screen.getByText('รายการในใบเบิก (0)')).toBeTruthy();
  });

  it('RPC ตอบเป็นอาร์เรย์ และใช้ request_id แทน id ได้', async () => {
    h.rpc = vi.fn(async () => ({ data: [{ request_id: 'r7', request_no: 'REQ-007' }], error: null }));
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    fireEvent.click(submitButton());
    await screen.findByText(/เลขที่ REQ-007/);
    fireEvent.click(screen.getByRole('button', { name: /ดาวน์โหลด PDF/ }));
    await waitFor(() => expect(h.exportPdf).toHaveBeenCalledWith({ id: 'r7', requestNo: 'REQ-007' }));
  });

  it('ส่งสำเร็จแล้วมีปุ่มดาวน์โหลด PDF และปุ่มดูใบเบิกทั้งหมด (เมื่อมี onViewRequests)', async () => {
    const onViewRequests = vi.fn();
    await renderPage({ onViewRequests });
    fillJob();
    addPart('BRG', '1');
    fireEvent.click(submitButton());
    await screen.findByText(/ส่งใบเบิกสำเร็จ/);
    fireEvent.click(screen.getByRole('button', { name: 'ดูใบเบิกทั้งหมด' }));
    expect(onViewRequests).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /ดาวน์โหลด PDF/ }));
    await waitFor(() => expect(h.exportPdf).toHaveBeenCalledWith({ id: 'r1', requestNo: 'REQ-001' }));
  });

  it('ไม่มี onViewRequests → ไม่แสดงปุ่มดูใบเบิกทั้งหมด', async () => {
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    fireEvent.click(submitButton());
    await screen.findByText(/ส่งใบเบิกสำเร็จ/);
    expect(screen.queryByRole('button', { name: 'ดูใบเบิกทั้งหมด' })).toBeNull();
  });

  it('ดาวน์โหลด PDF ไม่สำเร็จ → แจ้งข้อผิดพลาดและกดใหม่ได้', async () => {
    h.exportPdf.mockRejectedValueOnce(new Error('ฟอนต์โหลดไม่ได้'));
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    fireEvent.click(submitButton());
    await screen.findByText(/ส่งใบเบิกสำเร็จ/);
    fireEvent.click(screen.getByRole('button', { name: /ดาวน์โหลด PDF/ }));
    await waitFor(() => expect(alertText()).toBe('ดาวน์โหลด PDF ไม่สำเร็จ: ฟอนต์โหลดไม่ได้'));
    expect(screen.getByRole('button', { name: /ดาวน์โหลด PDF/ }).disabled).toBe(false);
  });

  it('RPC ล้มเหลว → แจ้งข้อความจากฐานข้อมูล เก็บข้อมูลไว้ ไม่เรียก onCreated และส่งซ้ำได้', async () => {
    const onCreated = vi.fn();
    h.rpc = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { message: 'สต็อกไม่พอ' } })
      .mockResolvedValueOnce({ data: { id: 'r2', request_no: 'REQ-002' }, error: null });
    await renderPage({ onCreated });
    fillJob();
    addPart('BRG', '1');
    fireEvent.click(submitButton());
    await waitFor(() => expect(alertText()).toBe('สต็อกไม่พอ'));
    expect(onCreated).not.toHaveBeenCalled();
    expect(screen.getByText('รายการในใบเบิก (1)')).toBeTruthy();
    expect(submitButton().disabled).toBe(false);
    fireEvent.click(submitButton());
    await screen.findByText(/เลขที่ REQ-002/);
    expect(onCreated).toHaveBeenCalledTimes(1);
  });

  it('ระหว่างส่ง: ปุ่มถูกล็อก กดซ้ำไม่ส่งซ้ำ และปลดล็อกเมื่อเสร็จ', async () => {
    let finish;
    h.rpc = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    fireEvent.click(submitButton());
    await screen.findByText('กำลังส่งใบเบิก...');
    fireEvent.submit(screen.getByText('กำลังส่งใบเบิก...').closest('form'));
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(screen.getByText('กำลังส่งใบเบิก...').disabled).toBe(true);
    await act(async () => finish({ data: { id: 'r1', request_no: 'REQ-001' }, error: null }));
    await screen.findByText(/ส่งใบเบิกสำเร็จ/);
    expect(screen.getByText('ส่งใบเบิกเพื่อขออนุมัติ')).toBeTruthy();
  });

  it('สถานะใต้ฟอร์ม: บอกว่ายังขาดอะไร และ "พร้อมส่ง" เมื่อครบ', async () => {
    await renderPage();
    expect(screen.getByText('ยังต้องกรอก: ชื่องาน, เลขที่งาน, ชื่อลูกค้า, รายการวัสดุ')).toBeTruthy();
    fillJob();
    addPart('BRG', '1');
    expect(screen.getByText('พร้อมส่ง 1 รายการ')).toBeTruthy();
  });

  it('ปุ่มล้างแบบฟอร์ม: ล้างข้อมูลทั้งหมดและปิดปุ่ม', async () => {
    await renderPage();
    const clear = screen.getByRole('button', { name: 'ล้างแบบฟอร์ม' });
    expect(clear.disabled).toBe(true);
    fillJob();
    addPart('BRG', '1');
    expect(clear.disabled).toBe(false);
    fireEvent.click(clear);
    expect(field('ชื่องาน').value).toBe('');
    expect(field('ชื่อลูกค้า').value).toBe('');
    expect(screen.getByText('รายการในใบเบิก (0)')).toBeTruthy();
    expect(clear.disabled).toBe(true);
  });
});

describe('บันทึกฉบับร่าง', () => {
  it('บันทึกได้แม้ยังไม่กรอกชื่องาน/เลขที่งาน/ลูกค้า โดยไม่ถามยืนยัน และส่งค่าว่างเป็น null', async () => {
    await renderPage();
    addPart('BRG', '1');
    fireEvent.click(draftButton());
    await screen.findByText(/บันทึกฉบับร่างสำเร็จ เลขที่ REQ-001/);
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(h.rpc.mock.calls[0][0]).toBe('create_stock_request_draft');
    expect(h.rpc.mock.calls[0][1]).toMatchObject({
      p_job_name: null, p_job_no: null, p_customer_name: null, p_other_reason: null,
      p_items: [{ part_id: 'p1', quantity_requested: 1 }],
    });
    expect(screen.getByText('รายการในใบเบิก (0)')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /ดาวน์โหลด PDF/ })).toBeNull();
  });

  it('จำนวนในแถวผิด → ไม่บันทึก', async () => {
    await renderPage();
    addPart('BRG', '1');
    fireEvent.change(screen.getByLabelText('จำนวนเบิก BRG-001'), { target: { value: '0' } });
    fireEvent.click(draftButton());
    expect(alertText()).toMatch(/จำนวนเบิกของ BRG-001/);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('RPC ล้มเหลว → แจ้งข้อผิดพลาด และไม่ล้างฟอร์ม', async () => {
    h.rpc = vi.fn(async () => ({ data: null, error: { message: 'ฐานข้อมูลไม่ตอบสนอง' } }));
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    fireEvent.click(draftButton());
    await waitFor(() => expect(alertText()).toBe('ฐานข้อมูลไม่ตอบสนอง'));
    expect(screen.getByText('รายการในใบเบิก (1)')).toBeTruthy();
    expect(field('ชื่องาน').value).toBe('  ซ่อมปั๊ม  ');
  });
});

describe('แนบรูป', () => {
  it('ส่งสำเร็จ → ผูกรูปกับใบเบิกที่สร้าง', async () => {
    h.savePhotoLinks.mockResolvedValue(undefined);
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    fireEvent.click(screen.getByRole('button', { name: 'เพิ่มรูปทดสอบ' }));
    fireEvent.click(submitButton());
    await screen.findByText(/ส่งใบเบิกสำเร็จ/);
    expect(h.savePhotoLinks).toHaveBeenCalledWith('stock_request', 'r1', [{ path: 'u1/a.jpg' }]);
    expect(screen.queryByText(/แนบรูปไม่สำเร็จ/)).toBeNull();
  });

  it('ผูกรูปไม่สำเร็จ → ใบเบิกยังสำเร็จ แต่แจ้งเตือนเรื่องรูป', async () => {
    h.savePhotoLinks.mockRejectedValue(new Error('storage'));
    const onCreated = vi.fn();
    await renderPage({ onCreated });
    fillJob();
    addPart('BRG', '1');
    fireEvent.click(screen.getByRole('button', { name: 'เพิ่มรูปทดสอบ' }));
    fireEvent.click(submitButton());
    await screen.findByText(/ส่งใบเบิกสำเร็จ.*แนบรูปไม่สำเร็จ/);
    expect(onCreated).toHaveBeenCalled();
  });

  it('ไม่ได้แนบรูป → ไม่เรียกบันทึกรูป', async () => {
    await renderPage();
    fillJob();
    addPart('BRG', '1');
    fireEvent.click(submitButton());
    await screen.findByText(/ส่งใบเบิกสำเร็จ/);
    expect(h.savePhotoLinks).not.toHaveBeenCalled();
  });

  it('ฉบับร่าง → ผูกรูปกับฉบับร่างด้วย', async () => {
    h.savePhotoLinks.mockResolvedValue(undefined);
    await renderPage();
    addPart('BRG', '1');
    fireEvent.click(screen.getByRole('button', { name: 'เพิ่มรูปทดสอบ' }));
    fireEvent.click(draftButton());
    await screen.findByText(/บันทึกฉบับร่างสำเร็จ/);
    expect(h.savePhotoLinks).toHaveBeenCalledWith('stock_request', 'r1', [{ path: 'u1/a.jpg' }]);
  });
});

describe('เบิกซ้ำจากใบเดิม (?copy=)', () => {
  const OLD_HEADER = { id: 'old1', request_no: 'REQ-OLD', job_name: 'งานเดิม', job_no: 'J-9', customer_name: 'ลูกค้าเดิม', other_reason: 'เหตุผลเดิม' };

  beforeEach(() => {
    window.history.replaceState(null, '', '/request-create?copy=old1');
    h.navigate = vi.fn(() => window.history.replaceState(null, '', '/request-create'));
    h.tables.stock_requests = ok(OLD_HEADER);
    h.tables.stock_request_items = ok([
      { part_id: 'p1', quantity_requested: 2, note: 'ของเดิม' },
      { part_id: 'p2', quantity_requested: 4, note: null },
    ]);
  });

  it('เติมงานและรายการจากใบเดิมให้ตรวจแก้ก่อนส่ง แล้วล้างพารามิเตอร์ใน URL', async () => {
    await renderPage();
    await screen.findByText(/คัดลอก 2 รายการจากใบเบิก REQ-OLD แล้ว/);
    expect(field('ชื่องาน').value).toBe('งานเดิม');
    expect(field('เลขที่งาน').value).toBe('J-9');
    expect(field('ชื่อลูกค้า').value).toBe('ลูกค้าเดิม');
    expect(field('เหตุผลอื่นๆ').value).toBe('เหตุผลเดิม');
    expect(screen.getByLabelText('จำนวนเบิก BRG-001').value).toBe('2');
    expect(screen.getByLabelText('หมายเหตุ BRG-001').value).toBe('ของเดิม');
    expect(screen.getByLabelText('จำนวนเบิก WIR-001').value).toBe('4');
    expect(h.navigate).toHaveBeenCalledWith('/request-create', { replace: true });
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('สินค้าเดียวกันซ้ำในใบเดิม → รวมจำนวน และข้ามสินค้าที่ไม่มีในรายการใช้งาน (พร้อมแจ้งจำนวนที่ข้าม)', async () => {
    h.tables.stock_request_items = ok([
      { part_id: 'p1', quantity_requested: 1.1, note: 'a' },
      { part_id: 'p1', quantity_requested: 2.2, note: 'b' },
      { part_id: 'gone', quantity_requested: 9, note: null },
    ]);
    await renderPage();
    await screen.findByText(/คัดลอก 1 รายการ.*ข้าม 1 รายการ/);
    expect(screen.getByLabelText('จำนวนเบิก BRG-001').value).toBe('3.3');
    expect(screen.getByLabelText('หมายเหตุ BRG-001').value).toBe('a');
  });

  it('ใบเดิมไม่มีรายการที่คัดลอกได้ → แจ้งข้อผิดพลาด ไม่แตะฟอร์ม', async () => {
    h.tables.stock_request_items = ok([{ part_id: 'gone', quantity_requested: 1, note: null }]);
    await renderPage();
    await waitFor(() => expect(alertText()).toBe('ไม่พบรายการสินค้าที่คัดลอกได้จากใบเดิม'));
    expect(field('ชื่องาน').value).toBe('');
    expect(screen.getByText('รายการในใบเบิก (0)')).toBeTruthy();
  });

  it('อ่านใบเดิมไม่สำเร็จ → แจ้งข้อผิดพลาด', async () => {
    h.tables.stock_requests = () => ({ data: null, error: { message: 'ไม่มีสิทธิ์' } });
    await renderPage();
    await waitFor(() => expect(alertText()).toBe('คัดลอกใบเบิกไม่สำเร็จ: ไม่มีสิทธิ์'));
    expect(h.navigate).toHaveBeenCalledWith('/request-create', { replace: true });
  });

  it('ไม่มีพารามิเตอร์ copy → ไม่อ่านใบเดิมเลย', async () => {
    window.history.replaceState(null, '', '/request-create');
    const spy = vi.fn(ok(null));
    h.tables.stock_requests = spy;
    await renderPage();
    expect(spy).not.toHaveBeenCalled();
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it('เปิดใน StrictMode (โหมดพัฒนา) ก็ต้องเติมข้อมูลจากใบเดิมได้', async () => {
    await renderPage({}, (node) => <StrictMode>{node}</StrictMode>);
    await screen.findByText(/คัดลอก 2 รายการจากใบเบิก REQ-OLD แล้ว/);
    expect(field('ชื่องาน').value).toBe('งานเดิม');
    expect(screen.getByLabelText('จำนวนเบิก WIR-001').value).toBe('4');
  });
});

describe('มือถือ: กรอกเป็นขั้นตอน', () => {
  afterEach(() => { delete window.matchMedia; });

  it('ต้องกรอกข้อมูลงานครบก่อนไปขั้นเลือกวัสดุ และกด Enter ไม่ส่งใบเบิก', async () => {
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    await renderPage();
    const next = await screen.findByRole('button', { name: 'ถัดไป' });
    const form = next.closest('form');
    expect(next.disabled).toBe(true);
    for (const name of ['ชื่องาน', 'เลขที่งาน', 'ชื่อลูกค้า']) {
      fireEvent.change(screen.getByLabelText(new RegExp(`^${name}`)), { target: { value: 'ก' } });
    }
    fireEvent.submit(form);
    expect(form.dataset.step).toBe('2');
    expect(h.rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'ขั้นก่อนหน้า' }));
    expect(form.dataset.step).toBe('1');
  });
});

describe('สแกนรหัสสินค้า', () => {
  // jsdom ไม่มีกล้อง จึงส่งรหัสผ่านช่องพิมพ์ในหน้าต่างสแกน (เส้นทางเดียวกับผลจากกล้อง)
  const scan = (code) => {
    fireEvent.click(screen.getByRole('button', { name: /สแกนรหัสสินค้า/ }));
    const dialog = screen.getByRole('dialog', { name: 'สแกนบาร์โค้ด' });
    fireEvent.change(within(dialog).getByPlaceholderText('หรือพิมพ์รหัสสินค้า'), { target: { value: code } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'ตกลง' }));
  };

  it('รหัสตรง (ไม่สนตัวพิมพ์) → เลือกสินค้าและเพิ่มลงใบได้เลย', async () => {
    await renderPage();
    scan('brg-001');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('searchbox').value).toBe('');
    fireEvent.change(qtyInput(), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: /เพิ่มลงใบเบิก/ }));
    expect(screen.queryByText('กรุณาเลือกรายการสินค้า')).toBeNull();
    expect(screen.getAllByText(/BRG-001/).length).toBeGreaterThan(0);
  });

  it('รหัสไม่ตรง → ใส่ในช่องค้นหาและแจ้งว่าไม่พบ', async () => {
    await renderPage();
    scan('XXX-999');
    expect(screen.getByRole('searchbox').value).toBe('XXX-999');
    expect(screen.getByText('ไม่พบสินค้าที่ตรงกับคำค้น')).toBeTruthy();
  });
});

describe('มือถือ: เก็บแบบฟอร์มไว้ในเครื่อง', () => {
  const KEY = 'toms_req_autosave:u1';
  const asMobile = () => {
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  };
  afterEach(() => {
    delete window.matchMedia;
    window.localStorage.clear();
  });

  it('กรอกแล้วเปิดหน้าใหม่ ข้อมูลและรายการกลับมา และล้างได้', async () => {
    asMobile();
    await renderPage();
    fillJob();
    addPart('WIR-001', '5');
    cleanup();
    await renderPage();
    expect(field('ชื่องาน').value).toBe('  ซ่อมปั๊ม  ');
    expect(JSON.parse(window.localStorage.getItem(KEY)).items).toMatchObject([{ partId: 'p2', quantity: '5' }]);
    fireEvent.click(screen.getByRole('button', { name: 'เริ่มใบใหม่' }));
    expect(field('ชื่องาน').value).toBe('');
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it('บันทึกฉบับร่างสำเร็จแล้วลบของที่เก็บไว้', async () => {
    asMobile();
    await renderPage();
    fillJob();
    addPart('WIR-001', '5');
    fireEvent.click(draftButton());
    await waitFor(() => expect(window.localStorage.getItem(KEY)).toBeNull());
  });

  it('เก่าเกิน 3 วันไม่นำกลับมา', async () => {
    asMobile();
    window.localStorage.setItem(KEY, JSON.stringify({ jobName: 'เก่า', items: [], savedAt: 0 }));
    await renderPage();
    expect(field('ชื่องาน').value).toBe('');
  });

  it('จอคอมไม่เก็บ', async () => {
    await renderPage();
    fillJob();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });
});

describe('มือถือ: สแกนหลายรายการ', () => {
  afterEach(() => {
    delete window.matchMedia;
    window.localStorage.clear();
  });
  const scan = (code) => {
    fireEvent.change(screen.getByPlaceholderText('หรือพิมพ์รหัสสินค้า'), { target: { value: code } });
    fireEvent.click(screen.getByRole('button', { name: 'ตกลง' }));
  };

  it('ใส่รายการละ 1 โดยกล้องไม่ปิด ; รหัสซ้ำไม่บวกจำนวน ; รหัสไม่พบแจ้งให้ทราบ', async () => {
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: /สแกนหลายรายการ/ }));
    const dialog = screen.getByRole('dialog', { name: 'สแกนบาร์โค้ด' });
    scan('wir-001');
    scan('BRG-001');
    scan('WIR-001');
    expect(within(dialog).getByRole('status').textContent).toContain('อยู่ในใบเบิกแล้ว');
    scan('ZZZ');
    expect(within(dialog).getByRole('status').textContent).toBe('ไม่พบสินค้ารหัส ZZZ');
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem('toms_req_autosave:u1')).items)
      .toMatchObject([{ partId: 'p2', quantity: '1' }, { partId: 'p1', quantity: '1' }]));
  });

  it('จอคอมไม่มีปุ่มนี้', async () => {
    await renderPage();
    expect(screen.queryByRole('button', { name: /สแกนหลายรายการ/ })).toBeNull();
  });
});

it('พิมพ์รหัสในจอสแกนแล้วกดตกลง ไม่ส่งฟอร์มใบเบิก', async () => {
  await renderPage();
  fillJob();
  addPart('WIR-001', '5');
  fireEvent.click(screen.getByRole('button', { name: /สแกนรหัสสินค้า/ }));
  const dialog = screen.getByRole('dialog', { name: 'สแกนบาร์โค้ด' });
  expect(dialog.closest('form')).toBeNull();
  fireEvent.change(screen.getByPlaceholderText('หรือพิมพ์รหัสสินค้า'), { target: { value: 'BRG-001' } });
  fireEvent.click(screen.getByRole('button', { name: 'ตกลง' }));
  expect(confirmSpy).not.toHaveBeenCalled();
  expect(h.rpc).not.toHaveBeenCalled();
});
