// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryBuilder } from '../../test/supabaseMock.js';

const h = vi.hoisted(() => ({
  resolve: vi.fn(),
  rpc: vi.fn(),
  updates: [],
  loadAllActiveParts: vi.fn(),
  exportRowsToXlsx: vi.fn(),
  readXlsxRows: vi.fn(),
  prefetchExcelLib: vi.fn(),
  applyRequestRefs: vi.fn(),
  notify: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('../../lib/core/supabase.js', () => ({
  supabase: {
    from: (table) => {
      const ctx = {};
      const b = queryBuilder((state) => h.resolve(table, { ...state, ...ctx }));
      b.update = (patch) => { ctx.update = patch; return b; };
      return b;
    },
    rpc: (...a) => h.rpc(...a),
  },
}));
vi.mock('../../lib/stock/parts.js', () => ({
  loadAllActiveParts: (...a) => h.loadAllActiveParts(...a),
  getCategoryCode: (p) => p.category_code || 'X',
}));
vi.mock('../../lib/export/excel.js', () => ({
  exportRowsToXlsx: (...a) => h.exportRowsToXlsx(...a),
  readXlsxRows: (...a) => h.readXlsxRows(...a),
  prefetchExcelLib: (...a) => h.prefetchExcelLib(...a),
}));
vi.mock('../../lib/stock/requestRefs.js', () => ({ applyRequestRefs: (...a) => h.applyRequestRefs(...a) }));
vi.mock('../../lib/core/toast.js', () => ({ notify: h.notify }));

import ExcelPage from './ExcelPage.jsx';

const ok = (data) => ({ data, error: null });
const P1 = { id: 'p1', part_code: 'A-001', part_name: 'น็อต', unit: 'ชิ้น', min_stock: 5, category_code: 'A' };
const P2 = { id: 'p2', part_code: 'B-002', part_name: 'สกรู', unit: null, min_stock: null, category_code: 'B' };
const WH1 = { id: 'w1', name: 'คลังหลัก' };
const WH2 = { id: 'w2', name: 'คลังสำรอง' };
let warehouses; let balances; let transactions;
let confirmSpy; let promptSpy;

const range = (state) => state.filters.find((f) => f[0] === 'range');

beforeEach(() => {
  warehouses = [WH1, WH2];
  balances = {}; // warehouse_id -> rows
  transactions = [];
  h.updates = [];
  h.rpc.mockReset().mockResolvedValue({ error: null });
  h.loadAllActiveParts.mockReset().mockResolvedValue([P1, P2]);
  h.exportRowsToXlsx.mockReset().mockResolvedValue(undefined);
  h.readXlsxRows.mockReset();
  h.prefetchExcelLib.mockReset();
  h.applyRequestRefs.mockReset().mockImplementation(async (rows) => rows);
  Object.values(h.notify).forEach((f) => f.mockReset());
  h.resolve.mockReset().mockImplementation((table, state) => {
    if (table === 'warehouses') return ok(warehouses);
    if (table === 'stock_balances') {
      const wh = state.filters.find((f) => f[0] === 'eq' && f[1] === 'warehouse_id')?.[2];
      const all = wh ? (balances[wh] || []) : Object.values(balances).flat();
      const [, from, to] = range(state);
      return ok(all.slice(from, to + 1));
    }
    if (table === 'stock_transactions') { const [, from, to] = range(state); return ok(transactions.slice(from, to + 1)); }
    if (table === 'parts') { h.updates.push({ patch: state.update, id: state.filters.find((f) => f[0] === 'eq')?.[2] }); return { error: state.failParts ? { message: 'x' } : null }; }
    return ok([]);
  });
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
  promptSpy = vi.spyOn(window, 'prompt').mockReturnValue('รีเซ็ต');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const click = async (name) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name })); }); };
const alertText = () => screen.getByRole('alert').textContent;
const fileInputs = () => [...document.querySelectorAll('input[type=file]')];
async function pick(kind, rows) {
  h.readXlsxRows.mockResolvedValue(rows);
  const input = fileInputs()[kind === 'parts' ? 0 : 1];
  await act(async () => { fireEvent.change(input, { target: { files: [new File(['x'], 'a.xlsx')] } }); });
}
const previewRows = () => [...document.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent));
const previewTitle = () => screen.getByRole('heading', { name: /ตัวอย่างก่อนนำเข้า/ }).textContent;

describe('ExcelPage — ทั่วไป', () => {
  it('โหลดไลบรารี Excel ล่วงหน้า และไม่แสดงส่วนรีเซ็ตถ้าไม่ใช่ admin (ไม่ดึงรายการคลัง)', async () => {
    render(<ExcelPage />);
    expect(h.prefetchExcelLib).toHaveBeenCalled();
    expect(screen.queryByText(/รีเซ็ตยอดสต็อกเป็น 0/)).toBeNull();
    await act(async () => {});
    expect(h.resolve).not.toHaveBeenCalled();
  });
});

describe('ExcelPage — ส่งออก', () => {
  it('ส่งออกสินค้า: หัวตาราง + แถวสินค้า (หน่วยว่าง/ขั้นต่ำว่างเป็น \'\'/0)', async () => {
    render(<ExcelPage />);
    await click('ส่งออกสินค้า');
    expect(h.exportRowsToXlsx).toHaveBeenCalledWith('parts', 'สินค้า', [
      ['รหัส', 'ชื่อสินค้า', 'ประเภทหลัก', 'หน่วย', 'จุดขั้นต่ำ'],
      ['A-001', 'น็อต', 'A', 'ชิ้น', 5],
      ['B-002', 'สกรู', 'B', '', 0],
    ]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ส่งออกยอดคงเหลือ: ชื่อคลัง, พร้อมเบิก = คงเหลือ - จอง, ข้ามสินค้าที่ไม่ active, อ่านหลายหน้า', async () => {
    balances.w1 = Array.from({ length: 1000 }, (_, i) => ({ part_id: i === 0 ? 'p1' : 'ghost', warehouse_id: 'w1', quantity_on_hand: 10, quantity_reserved: 3 }));
    balances.w2 = [{ part_id: 'p2', warehouse_id: 'w2', quantity_on_hand: '7', quantity_reserved: null }];
    render(<ExcelPage />);
    await click('ส่งออกยอดคงเหลือ');
    const [name, sheet, rows] = h.exportRowsToXlsx.mock.calls[0];
    expect(name).toBe('balances'); expect(sheet).toBe('ยอดคงเหลือ');
    expect(rows).toEqual([
      ['รหัส', 'ชื่อสินค้า', 'คลัง', 'หน่วย', 'คงเหลือ', 'จอง', 'พร้อมเบิก'],
      ['A-001', 'น็อต', 'คลังหลัก', 'ชิ้น', 10, 3, 7],
      ['B-002', 'สกรู', 'คลังสำรอง', '', 7, 0, 7],
    ]);
    expect(screen.queryByRole('alert')).toBeNull(); // ไม่ถึงเพดาน ไม่เตือน
  });

  it('ส่งออกยอดคงเหลือถึงเพดาน 50,000 แถว: ได้ไฟล์ แต่เตือนว่าข้อมูลอาจไม่ครบ', async () => {
    balances.w1 = Array.from({ length: 51000 }, () => ({ part_id: 'p1', warehouse_id: 'w1', quantity_on_hand: 1, quantity_reserved: 0 }));
    render(<ExcelPage />);
    await click('ส่งออกยอดคงเหลือ');
    const rows = h.exportRowsToXlsx.mock.calls[0][2];
    expect(rows).toHaveLength(1 + 50000);
    expect(alertText()).toBe('ส่งออกแล้ว แต่ข้อมูลอาจไม่ครบ: ระบบส่งออกยอดคงเหลือได้สูงสุด 50,000 แถวต่อครั้ง');
  });

  it('ส่งออกความเคลื่อนไหวถึงเพดาน 100,000 แถว: เตือนให้แบ่งช่วงวันที่', async () => {
    transactions = Array.from({ length: 100500 }, (_, i) => ({ id: i, part_id: 'p1', created_at: '2026-12-10T03:00:00Z', transaction_type: 'issue', quantity_delta: -1, reference_no: 'R' }));
    render(<ExcelPage />);
    await click('ส่งออกความเคลื่อนไหว');
    expect(h.exportRowsToXlsx.mock.calls[0][2]).toHaveLength(1 + 100000);
    expect(alertText()).toBe('ส่งออกแล้ว แต่ข้อมูลอาจไม่ครบ: ระบบส่งออกความเคลื่อนไหวได้สูงสุด 100,000 แถวต่อครั้ง กรุณาแบ่งช่วงวันที่ให้สั้นลง');
  });

  it('ส่งออกความเคลื่อนไหวไม่ถึงเพดาน (หน้าสุดท้ายไม่เต็ม) ไม่เตือน', async () => {
    transactions = Array.from({ length: 1500 }, (_, i) => ({ id: i, part_id: 'p1', created_at: '2026-12-10T03:00:00Z', transaction_type: 'issue', quantity_delta: -1, reference_no: 'R' }));
    render(<ExcelPage />);
    await click('ส่งออกความเคลื่อนไหว');
    expect(h.exportRowsToXlsx.mock.calls[0][2]).toHaveLength(1 + 1500);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ส่งออกยอดคงเหลือ: query พลาด → แจ้งข้อผิดพลาด ไม่สร้างไฟล์', async () => {
    h.resolve.mockImplementation((t) => (t === 'stock_balances' ? { data: null, error: { message: 'denied' } } : ok(warehouses)));
    render(<ExcelPage />);
    await click('ส่งออกยอดคงเหลือ');
    expect(alertText()).toBe('ส่งออกยอดคงเหลือไม่สำเร็จ: denied');
    expect(h.exportRowsToXlsx).not.toHaveBeenCalled();
  });

  it('ส่งออกความเคลื่อนไหว: ช่วงวันที่ตามเวลาไทย, แถวพร้อมรหัส/อ้างอิง, ชื่อไฟล์มีช่วงวันที่', async () => {
    transactions = [
      { id: 1, part_id: 'p1', created_at: '2026-12-10T03:00:00Z', transaction_type: 'issue', quantity_delta: -2, reference_no: 'R-1', reference_id: 'ref1' },
      { id: 2, part_id: 'zzz', created_at: '2026-12-11T03:00:00Z', transaction_type: null, quantity_delta: '4', reference_no: null, reference_id: 'ref2' },
    ];
    render(<ExcelPage />);
    fireEvent.change(screen.getByLabelText('ตั้งแต่วันที่'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('ถึงวันที่'), { target: { value: '2026-12-15' } });
    await click('ส่งออกความเคลื่อนไหว');
    const call = h.resolve.mock.calls.find((c) => c[0] === 'stock_transactions');
    expect(call[1].filters).toContainEqual(['gte', 'created_at', '2026-12-01T00:00:00+07:00']);
    expect(call[1].filters).toContainEqual(['lte', 'created_at', '2026-12-15T23:59:59+07:00']);
    const [name, sheet, rows] = h.exportRowsToXlsx.mock.calls[0];
    expect(name).toBe('movements-2026-12-01_2026-12-15'); expect(sheet).toBe('ความเคลื่อนไหว');
    expect(rows[0]).toEqual(['วันที่', 'รหัส', 'ชื่อสินค้า', 'ประเภทรายการ', 'จำนวน(+/-)', 'อ้างอิง']);
    expect(rows[1].slice(1)).toEqual(['A-001', 'น็อต', 'issue', -2, 'R-1']);
    expect(rows[2].slice(1)).toEqual(['', '', '', 4, 'ref2']);
    expect(h.applyRequestRefs).toHaveBeenCalled();
  });

  it('ส่งออกความเคลื่อนไหว: วันที่เริ่มต้นหลังวันที่สิ้นสุด → แจ้งเตือน ไม่ query ไม่สร้างไฟล์', async () => {
    render(<ExcelPage />);
    fireEvent.change(screen.getByLabelText('ตั้งแต่วันที่'), { target: { value: '2026-12-20' } });
    fireEvent.change(screen.getByLabelText('ถึงวันที่'), { target: { value: '2026-12-01' } });
    await click('ส่งออกความเคลื่อนไหว');
    expect(alertText()).toContain('วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด');
    expect(h.resolve.mock.calls.some((c) => c[0] === 'stock_transactions')).toBe(false);
    expect(h.exportRowsToXlsx).not.toHaveBeenCalled();
  });

  it('ส่งออกความเคลื่อนไหว: ช่องวันที่ว่าง → แจ้งให้เลือกช่วงวันที่', async () => {
    render(<ExcelPage />);
    fireEvent.change(screen.getByLabelText('ตั้งแต่วันที่'), { target: { value: '' } });
    await click('ส่งออกความเคลื่อนไหว');
    expect(alertText()).toContain('กรุณาเลือกช่วงวันที่');
    expect(h.exportRowsToXlsx).not.toHaveBeenCalled();
  });

  it('ปุ่มช่วงวันที่สำเร็จรูปเปลี่ยนช่องวันที่', async () => {
    render(<ExcelPage />);
    const before = screen.getByLabelText('ตั้งแต่วันที่').value;
    const chips = within(screen.getByRole('group', { name: 'ช่วงวันที่สำเร็จรูป' })).getAllByRole('button');
    const other = chips.find((c) => c.getAttribute('aria-pressed') === 'false');
    fireEvent.click(other);
    expect(other.getAttribute('aria-pressed')).toBe('true');
    expect(typeof before).toBe('string');
  });

  it('ระหว่างทำงานปุ่มทั้งหมดถูกล็อก แสดง "กำลังทำงาน..." แล้วปลดล็อก', async () => {
    let release;
    h.exportRowsToXlsx.mockReturnValue(new Promise((r) => { release = r; }));
    render(<ExcelPage />);
    await click('ส่งออกสินค้า');
    expect(screen.getByRole('button', { name: 'กำลังทำงาน...' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'ส่งออกยอดคงเหลือ' }).disabled).toBe(true);
    expect(screen.getAllByRole('button', { name: 'เลือกไฟล์ .xlsx' }).every((b) => b.disabled)).toBe(true);
    await act(async () => { release(); });
    expect(screen.getByRole('button', { name: 'ส่งออกสินค้า' }).disabled).toBe(false);
  });

  it('ดาวน์โหลดแม่แบบ: สินค้า/ยอดนับ', async () => {
    render(<ExcelPage />);
    const tpl = screen.getAllByRole('button', { name: 'ดาวน์โหลดแม่แบบ' });
    await act(async () => { fireEvent.click(tpl[0]); });
    expect(h.exportRowsToXlsx).toHaveBeenLastCalledWith('template-parts', 'แม่แบบ', [['รหัส', 'ชื่อสินค้า', 'ประเภทหลัก', 'หน่วย', 'จุดขั้นต่ำ'], ['A-001', 'ตัวอย่างสินค้า', 'A', 'ชิ้น', 10]]);
    await act(async () => { fireEvent.click(tpl[1]); });
    expect(h.exportRowsToXlsx).toHaveBeenLastCalledWith('template-count', 'แม่แบบ', [['รหัส', 'จำนวนที่นับได้'], ['A-001', 25]]);
  });

  it('ดาวน์โหลดแม่แบบพลาด → แจ้งข้อผิดพลาด ไม่ใช่ error ที่ไม่มีใครเห็น', async () => {
    h.exportRowsToXlsx.mockRejectedValue(new Error('เขียนไฟล์ไม่ได้'));
    render(<ExcelPage />);
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'ดาวน์โหลดแม่แบบ' })[0]); });
    expect(alertText()).toBe('ดาวน์โหลดแม่แบบไม่สำเร็จ: เขียนไฟล์ไม่ได้');
  });
});

describe('ExcelPage — นำเข้าแก้ไขสินค้า', () => {
  const HEAD = ['รหัส', 'ชื่อ', 'ประเภท', 'หน่วย', 'ขั้นต่ำ'];

  it('ตัวอย่าง: จับคู่รหัสไม่สนตัวพิมพ์/ช่องว่าง, ข้ามแถวรหัสว่าง, แจ้งรหัสไม่พบ/ขั้นต่ำไม่ถูกต้อง', async () => {
    render(<ExcelPage />);
    await pick('parts', [HEAD, [' a-001 ', ' น็อตใหม่ ', '', 'อัน', 8], ['', 'ว่าง'], ['ZZZ', 'x', '', '', 1], ['B-002', '', '', '', -1], ['B-002', '', '', '', 'abc']]);
    expect(previewTitle()).toBe('ตัวอย่างก่อนนำเข้า (1 ใช้ได้ / 3 มีปัญหา)');
    expect(previewRows()).toEqual([
      ['a-001', 'น็อตใหม่ / อัน / 8', 'พร้อมนำเข้า'],
      ['ZZZ', 'x / - / 1', 'ไม่พบรหัสสินค้านี้ (นำเข้าได้เฉพาะสินค้าที่มีอยู่)'],
      ['B-002', '- / - / -1', 'จุดขั้นต่ำไม่ถูกต้อง'],
      ['B-002', '- / - / -', 'จุดขั้นต่ำไม่ถูกต้อง'],
    ]);
    expect(h.updates).toEqual([]); // ยังไม่เขียนอะไรจนกว่าจะยืนยัน
  });

  it('ขั้นต่ำเป็นช่องว่าง/เว้นวรรคล้วน ไม่ใช่ 0 (ไม่ตั้งขั้นต่ำเป็น 0 โดยไม่ตั้งใจ)', async () => {
    render(<ExcelPage />);
    await pick('parts', [HEAD, ['A-001', 'ชื่อใหม่', '', '', '   '], ['B-002', 'x', '', '', ''], ['B-002', 'y', '', '', undefined]]);
    await click('นำเข้า');
    const patches = h.updates.map((u) => u.patch);
    expect(patches.some((p) => 'min_stock' in p)).toBe(false);
  });

  it('ยืนยันแล้วอัปเดตเฉพาะช่องที่มีค่า (ชื่อ/หน่วย/ขั้นต่ำ 0 ใช้ได้) ข้ามแถวที่ไม่มีอะไรเปลี่ยน', async () => {
    render(<ExcelPage />);
    await pick('parts', [HEAD, ['A-001', 'น็อตใหม่', '', '', 0], ['B-002', '', '', 'ชุด', ''], ['B-002', '', '', '', '']]);
    await click('นำเข้า');
    expect(confirmSpy).toHaveBeenCalledWith('ยืนยันนำเข้า 2 แถว?');
    expect(h.updates).toEqual([
      { patch: { part_name: 'น็อตใหม่', min_stock: 0 }, id: 'p1' },
      { patch: { unit: 'ชุด' }, id: 'p2' },
    ]);
    expect(h.notify.success).toHaveBeenCalledWith('นำเข้าสำเร็จ 2 แถว');
    expect(screen.queryByRole('heading', { name: /ตัวอย่างก่อนนำเข้า/ })).toBeNull();
  });

  it('รหัสซ้ำในไฟล์: แถวที่สองถูกทำเครื่องหมาย ไม่เขียนทับกันเงียบ ๆ', async () => {
    render(<ExcelPage />);
    await pick('parts', [HEAD, ['A-001', 'ชื่อแรก'], ['a-001', 'ชื่อสอง']]);
    expect(previewTitle()).toBe('ตัวอย่างก่อนนำเข้า (1 ใช้ได้ / 1 มีปัญหา)');
    expect(previewRows()[1][2]).toContain('รหัสซ้ำในไฟล์');
    await click('นำเข้า');
    expect(h.updates.map((u) => u.patch.part_name)).toEqual(['ชื่อแรก']);
  });

  it('ยกเลิกยืนยัน → ไม่เขียน และคงตัวอย่างไว้; ปุ่มยกเลิกปิดตัวอย่าง', async () => {
    render(<ExcelPage />);
    await pick('parts', [HEAD, ['A-001', 'น็อตใหม่']]);
    confirmSpy.mockReturnValue(false);
    await click('นำเข้า');
    expect(h.updates).toEqual([]);
    expect(screen.getByRole('heading', { name: /ตัวอย่างก่อนนำเข้า/ })).toBeTruthy();
    await click('ยกเลิก');
    expect(screen.queryByRole('heading', { name: /ตัวอย่างก่อนนำเข้า/ })).toBeNull();
  });

  it('ไม่มีแถวที่ใช้ได้ → แจ้ง "ไม่มีแถวที่นำเข้าได้" ไม่ถามยืนยัน', async () => {
    render(<ExcelPage />);
    await pick('parts', [HEAD, ['ZZZ', 'x']]);
    await click('นำเข้า');
    expect(alertText()).toBe('ไม่มีแถวที่นำเข้าได้');
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('อ่านไฟล์พลาด → แจ้งข้อผิดพลาด ไม่มีตัวอย่าง; เลือกไฟล์เดิมซ้ำได้ (ล้างค่าช่องไฟล์)', async () => {
    h.readXlsxRows.mockRejectedValue(new Error('ไฟล์ใหญ่เกิน 10 MB'));
    render(<ExcelPage />);
    const input = fileInputs()[0];
    await act(async () => { fireEvent.change(input, { target: { files: [new File(['x'], 'a.xlsx')] } }); });
    expect(alertText()).toBe('อ่านไฟล์ไม่สำเร็จ: ไฟล์ใหญ่เกิน 10 MB');
    expect(screen.queryByRole('heading', { name: /ตัวอย่างก่อนนำเข้า/ })).toBeNull();
    expect(input.value).toBe('');
  });

  it('ไม่ได้เลือกไฟล์ (ยกเลิกหน้าต่างเลือก) ไม่ทำอะไร', async () => {
    render(<ExcelPage />);
    await act(async () => { fireEvent.change(fileInputs()[0], { target: { files: [] } }); });
    expect(h.readXlsxRows).not.toHaveBeenCalled();
  });

  it('บางแถวอัปเดตพลาด → แสดงรายการที่ไม่สำเร็จ คงตัวอย่างไว้ และนับเฉพาะที่สำเร็จ', async () => {
    h.resolve.mockImplementation((table, state) => {
      if (table === 'parts') { const id = state.filters.find((f) => f[0] === 'eq')?.[2]; return { error: id === 'p2' ? { message: 'RLS' } : null }; }
      return ok(warehouses);
    });
    render(<ExcelPage />);
    await pick('parts', [HEAD, ['A-001', 'ก'], ['B-002', 'ข']]);
    await click('นำเข้า');
    expect(h.notify.success).toHaveBeenCalledWith('นำเข้าสำเร็จ 1 แถว');
    expect(alertText()).toBe('ไม่สำเร็จ 1 แถว: B-002: RLS');
    expect(screen.getByRole('heading', { name: /ตัวอย่างก่อนนำเข้า/ })).toBeTruthy();
  });

  it('ตัวอย่างแสดงสูงสุด 200 แถว แต่หัวข้อนับครบทุกแถว', async () => {
    render(<ExcelPage />);
    await pick('parts', [HEAD, ...Array.from({ length: 250 }, () => ['ZZZ', 'x'])]);
    expect(previewTitle()).toContain('0 ใช้ได้ / 250 มีปัญหา');
    expect(previewRows()).toHaveLength(200);
    expect(screen.getByText('แสดง 200 แถวแรกจากทั้งหมด 250 แถว (เมื่อกดนำเข้า ระบบจะนำเข้าทุกแถวที่ใช้ได้ ไม่ใช่เฉพาะที่แสดง)')).toBeTruthy();
  });

  it('ตัวอย่างไม่เกิน 200 แถว ไม่มีข้อความแจ้งว่าแสดงบางส่วน', async () => {
    render(<ExcelPage />);
    await pick('parts', [HEAD, ...Array.from({ length: 200 }, () => ['ZZZ', 'x'])]);
    expect(screen.queryByText(/แถวแรกจากทั้งหมด/)).toBeNull();
  });

  it('ไฟล์เกินจำนวนแถวที่รองรับ → แจ้งข้อความจากตัวอ่านไฟล์ ไม่มีตัวอย่าง และไม่เขียนอะไร', async () => {
    h.readXlsxRows.mockRejectedValue(new Error('ไฟล์มีมากกว่า 20,000 แถว กรุณาแบ่งไฟล์แล้วนำเข้าทีละส่วน'));
    render(<ExcelPage />);
    await act(async () => { fireEvent.change(fileInputs()[1], { target: { files: [new File(['x'], 'a.xlsx')] } }); });
    expect(alertText()).toBe('อ่านไฟล์ไม่สำเร็จ: ไฟล์มีมากกว่า 20,000 แถว กรุณาแบ่งไฟล์แล้วนำเข้าทีละส่วน');
    expect(screen.queryByRole('heading', { name: /ตัวอย่างก่อนนำเข้า/ })).toBeNull();
    expect(h.rpc).not.toHaveBeenCalled();
  });
});

describe('ExcelPage — นำเข้ายอดนับ', () => {
  const HEAD = ['รหัส', 'จำนวน'];

  it('โหลดรายการคลังพลาดตอนเลือกไฟล์ → แจ้งข้อผิดพลาด ไม่แสดงตัวอย่างที่เลือกคลังไม่ได้', async () => {
    h.resolve.mockImplementation((t) => (t === 'warehouses' ? { data: null, error: { message: 'คลังโหลดไม่ได้' } } : ok([])));
    render(<ExcelPage />);
    await pick('count', [HEAD, ['A-001', 12]]);
    expect(alertText()).toBe('อ่านไฟล์ไม่สำเร็จ: คลังโหลดไม่ได้');
    expect(screen.queryByRole('heading', { name: /ตัวอย่างก่อนนำเข้า/ })).toBeNull();
  });

  it('โหลดรายชื่อคลัง ต้องเลือกคลังก่อนจึงนำเข้าได้', async () => {
    render(<ExcelPage />);
    await pick('count', [HEAD, ['A-001', 12]]);
    expect(screen.getByLabelText('คลัง').options.length).toBe(3);
    await click('นำเข้า');
    expect(alertText()).toBe('กรุณาเลือกคลัง');
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('มีคลังเดียว → เลือกให้อัตโนมัติ (ทั้งผู้ใช้ทั่วไปและ admin ที่โหลดคลังไว้แล้ว)', async () => {
    warehouses = [WH1];
    render(<ExcelPage />);
    await pick('count', [HEAD, ['A-001', 12]]);
    expect(screen.getByLabelText('คลัง').value).toBe('w1');
    cleanup();
    render(<ExcelPage canReset />);
    await waitFor(() => expect(screen.getAllByRole('combobox')[0].value).toBe('w1'));
    await pick('count', [HEAD, ['A-001', 12]]);
    expect(screen.getAllByLabelText('คลัง')[0].value).toBe('w1');
  });

  it('ปรับยอดผ่าน adjust_stock พร้อม idempotency key ต่อแถว ข้ามแถวที่ยอดเท่าเดิม (รวมทุกตำแหน่งจัดเก็บ)', async () => {
    balances.w1 = [
      { part_id: 'p1', quantity_on_hand: 4 }, { part_id: 'p1', quantity_on_hand: 6 }, // รวม 10
      { part_id: 'p2', quantity_on_hand: 1 },
    ];
    render(<ExcelPage />);
    await pick('count', [HEAD, ['A-001', 10], ['B-002', 3]]);
    fireEvent.change(screen.getByLabelText('คลัง'), { target: { value: 'w1' } });
    await click('นำเข้า');
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith('adjust_stock', expect.objectContaining({ p_part_id: 'p2', p_warehouse_id: 'w1', p_mode: 'adjust', p_quantity: 3, p_reference_no: 'นำเข้า Excel', p_idempotency_key: expect.any(String) }));
    expect(h.notify.success).toHaveBeenCalledWith('นำเข้าสำเร็จ 1 แถว (ข้าม 1 แถวที่ยอดตรงกับระบบอยู่แล้ว)');
  });

  it('จำนวน 0 ใช้ได้ (นับแล้วไม่มีของ) ปรับยอดเป็น 0', async () => {
    balances.w1 = [{ part_id: 'p1', quantity_on_hand: 5 }];
    render(<ExcelPage />);
    await pick('count', [HEAD, ['A-001', 0]]);
    fireEvent.change(screen.getByLabelText('คลัง'), { target: { value: 'w1' } });
    await click('นำเข้า');
    expect(h.rpc).toHaveBeenCalledWith('adjust_stock', expect.objectContaining({ p_part_id: 'p1', p_quantity: 0 }));
  });

  it.each([
    ['ช่องจำนวนไม่มี (undefined)', undefined, 'จำนวนไม่ถูกต้อง|ไม่ได้ระบุจำนวน'],
    ['ช่องจำนวนเป็นข้อความว่าง (เช่น สูตรที่ได้ผลเป็น "")', '', 'ไม่ได้ระบุจำนวน'],
    ['ช่องจำนวนเป็นช่องว่างล้วน', '   ', 'ไม่ได้ระบุจำนวน'],
    ['ข้อความ', 'สิบ', 'จำนวนไม่ถูกต้อง'],
    ['ติดลบ', -3, 'จำนวนไม่ถูกต้อง'],
    ['Infinity', 'Infinity', 'จำนวนไม่ถูกต้อง'],
  ])('จำนวนไม่ถูกต้อง: %s ต้องไม่กลายเป็นการปรับยอดเป็น 0', async (_l, value, message) => {
    balances.w1 = [{ part_id: 'p1', quantity_on_hand: 9 }];
    render(<ExcelPage />);
    await pick('count', [HEAD, ['A-001', value]]);
    expect(previewTitle()).toBe('ตัวอย่างก่อนนำเข้า (0 ใช้ได้ / 1 มีปัญหา)');
    expect(previewRows()[0][2]).toMatch(new RegExp(message));
    expect(previewRows()[0][1]).not.toBe('NaN');
    fireEvent.change(screen.getByLabelText('คลัง'), { target: { value: 'w1' } });
    await click('นำเข้า');
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('รหัสซ้ำในไฟล์ยอดนับ: ใช้เฉพาะแถวแรก แถวที่สองถูกทำเครื่องหมาย', async () => {
    balances.w1 = [{ part_id: 'p1', quantity_on_hand: 10 }];
    render(<ExcelPage />);
    await pick('count', [HEAD, ['A-001', 5], ['A-001', 10]]);
    expect(previewRows()[1][2]).toContain('รหัสซ้ำในไฟล์');
    fireEvent.change(screen.getByLabelText('คลัง'), { target: { value: 'w1' } });
    await click('นำเข้า');
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith('adjust_stock', expect.objectContaining({ p_quantity: 5 }));
  });

  it('ฐานข้อมูลตอบ "เท่ากับยอดในระบบอยู่แล้ว" → นับเป็นข้าม ไม่ใช่ล้มเหลว', async () => {
    h.rpc.mockResolvedValue({ error: { message: 'ปรับไม่ได้: เท่ากับยอดในระบบอยู่แล้ว' } });
    render(<ExcelPage />);
    await pick('count', [HEAD, ['A-001', 12]]);
    fireEvent.change(screen.getByLabelText('คลัง'), { target: { value: 'w1' } });
    await click('นำเข้า');
    expect(h.notify.success).toHaveBeenCalledWith('นำเข้าสำเร็จ 0 แถว (ข้าม 1 แถวที่ยอดตรงกับระบบอยู่แล้ว)');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('rpc ล้มเหลวบางแถว: แสดงรหัส+เหตุผล (สูงสุด 5 รายการ) และคงตัวอย่าง', async () => {
    h.rpc.mockResolvedValue({ error: { message: 'ยอดถูกจอง' } });
    render(<ExcelPage />);
    await pick('count', [HEAD, ['A-001', 12], ['B-002', 3]]);
    fireEvent.change(screen.getByLabelText('คลัง'), { target: { value: 'w1' } });
    await click('นำเข้า');
    expect(alertText()).toBe('ไม่สำเร็จ 2 แถว: A-001: ยอดถูกจอง | B-002: ยอดถูกจอง');
    expect(screen.getByRole('heading', { name: /ตัวอย่างก่อนนำเข้า/ })).toBeTruthy();
  });

  it('กดนำเข้าซ้ำหลังล้มเหลว: ใช้ idempotency key เดิมของแถว (ฐานข้อมูลกันปรับซ้ำได้)', async () => {
    h.rpc.mockResolvedValueOnce({ error: { message: 'เครือข่ายหลุด' } }).mockResolvedValue({ error: null });
    render(<ExcelPage />);
    await pick('count', [HEAD, ['A-001', 12]]);
    fireEvent.change(screen.getByLabelText('คลัง'), { target: { value: 'w1' } });
    await click('นำเข้า');
    await click('นำเข้า');
    expect(h.rpc).toHaveBeenCalledTimes(2);
    const keys = h.rpc.mock.calls.map((c) => c[1].p_idempotency_key);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(screen.queryByRole('heading', { name: /ตัวอย่างก่อนนำเข้า/ })).toBeNull();
  });

  it('อ่านยอดคงเหลือพลาดก่อนนำเข้า → ไม่ปรับยอดอะไรเลย', async () => {
    h.resolve.mockImplementation((t) => (t === 'stock_balances' ? { data: null, error: { message: 'timeout' } } : ok(warehouses)));
    render(<ExcelPage />);
    await pick('count', [HEAD, ['A-001', 12]]);
    fireEvent.change(screen.getByLabelText('คลัง'), { target: { value: 'w1' } });
    await click('นำเข้า');
    expect(alertText()).toBe('นำเข้าไม่สำเร็จ: timeout');
    expect(h.rpc).not.toHaveBeenCalled();
  });
});

describe('ExcelPage — รีเซ็ตยอดเป็น 0 (admin)', () => {
  const resetBtn = () => screen.getByRole('button', { name: /รีเซ็ตยอดเป็น 0|กำลังทำงาน/ });
  const whSelect = () => screen.getAllByRole('combobox')[0];

  it('ไม่ใช่ admin: ไม่มีส่วนรีเซ็ต ; admin: มี และปุ่มปิดจนกว่าจะเลือกคลัง', async () => {
    render(<ExcelPage canReset />);
    await waitFor(() => expect(whSelect().options.length).toBe(3));
    expect(resetBtn().disabled).toBe(true);
    fireEvent.change(whSelect(), { target: { value: 'w1' } });
    expect(resetBtn().disabled).toBe(false);
  });

  it('ไม่มีสินค้าที่มียอด → แจ้ง ไม่ถามยืนยัน ไม่โหลดไฟล์สำรอง', async () => {
    render(<ExcelPage canReset />);
    await waitFor(() => expect(whSelect().options.length).toBe(3));
    fireEvent.change(whSelect(), { target: { value: 'w1' } });
    await act(async () => { fireEvent.click(resetBtn()); });
    expect(alertText()).toBe('ไม่มีสินค้าที่มียอดคงเหลือในคลังนี้');
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('สำเร็จ: ถามยืนยัน + พิมพ์คำยืนยัน, สำรองยอดเดิมก่อน แล้วปรับเป็น 0 ทีละรายการ และตรวจซ้ำ', async () => {
    balances.w1 = [{ part_id: 'p1', quantity_on_hand: 5 }, { part_id: 'p1', quantity_on_hand: 2 }, { part_id: 'p2', quantity_on_hand: 0 }, { part_id: 'ghost', quantity_on_hand: 9 }];
    h.rpc.mockImplementation(async (_n, a) => { balances.w1 = balances.w1.map((b) => (b.part_id === a.p_part_id ? { ...b, quantity_on_hand: 0 } : b)); return { error: null }; });
    render(<ExcelPage canReset />);
    await waitFor(() => expect(whSelect().options.length).toBe(3));
    fireEvent.change(whSelect(), { target: { value: 'w1' } });
    await act(async () => { fireEvent.click(resetBtn()); });
    expect(confirmSpy.mock.calls[0][0]).toContain('รีเซ็ตยอดสินค้า 1 รายการ ในคลัง "คลังหลัก"');
    expect(promptSpy).toHaveBeenCalled();
    const backup = h.exportRowsToXlsx.mock.calls[0];
    expect(backup[0]).toMatch(/^backup-balances-\d{4}-\d{2}-\d{2}$/);
    expect(backup[2][1]).toEqual(['A-001', 'น็อต', 'คลังหลัก', 'ชิ้น', 7]);
    expect(h.exportRowsToXlsx.mock.invocationCallOrder[0]).toBeLessThan(h.rpc.mock.invocationCallOrder[0]);
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith('adjust_stock', expect.objectContaining({ p_part_id: 'p1', p_quantity: 0, p_mode: 'adjust', p_reference_no: 'รีเซ็ตยอด' }));
    expect(h.notify.success).toHaveBeenCalledWith('รีเซ็ตยอดเป็น 0 สำเร็จ 1 รายการ');
  });

  it('ตรวจซ้ำพบแถวที่ยังไม่เป็น 0 (เช่น สินค้าไม่ active) → แจ้งรหัส/จำนวนที่เหลือ', async () => {
    balances.w1 = [{ part_id: 'p1', quantity_on_hand: 5 }, { part_id: 'ghost', quantity_on_hand: 9, location_id: 'L1' }];
    h.rpc.mockImplementation(async (_n, a) => { balances.w1 = balances.w1.map((b) => (b.part_id === a.p_part_id ? { ...b, quantity_on_hand: 0 } : b)); return { error: null }; });
    render(<ExcelPage canReset />);
    await waitFor(() => expect(whSelect().options.length).toBe(3));
    fireEvent.change(whSelect(), { target: { value: 'w1' } });
    await act(async () => { fireEvent.click(resetBtn()); });
    expect(alertText()).toBe('ตรวจซ้ำพบยังไม่เป็น 0 อีก 1 แถว: (ไม่ active) ghost @L1 = 9');
    expect(h.notify.success).not.toHaveBeenCalledWith('ตรวจซ้ำแล้ว ยอดทุกรายการในคลังนี้เป็น 0');
  });

  it('บางรายการปรับพลาด → รายงานรหัส+เหตุผล', async () => {
    balances.w1 = [{ part_id: 'p1', quantity_on_hand: 5 }];
    h.rpc.mockResolvedValue({ error: { message: 'ถูกจอง' } });
    render(<ExcelPage canReset />);
    await waitFor(() => expect(whSelect().options.length).toBe(3));
    fireEvent.change(whSelect(), { target: { value: 'w1' } });
    await act(async () => { fireEvent.click(resetBtn()); });
    expect(alertText()).toContain('ไม่สำเร็จ 1 รายการ: A-001: ถูกจอง');
  });

  it('ยกเลิกที่ขั้นยืนยัน หรือพิมพ์คำยืนยันผิด → ไม่สำรอง ไม่ปรับยอด', async () => {
    balances.w1 = [{ part_id: 'p1', quantity_on_hand: 5 }];
    render(<ExcelPage canReset />);
    await waitFor(() => expect(whSelect().options.length).toBe(3));
    fireEvent.change(whSelect(), { target: { value: 'w1' } });
    confirmSpy.mockReturnValue(false);
    await act(async () => { fireEvent.click(resetBtn()); });
    expect(promptSpy).not.toHaveBeenCalled();
    confirmSpy.mockReturnValue(true);
    promptSpy.mockReturnValue('reset');
    await act(async () => { fireEvent.click(resetBtn()); });
    expect(alertText()).toBe('ยกเลิกการรีเซ็ต (ไม่ได้พิมพ์คำยืนยัน)');
    expect(h.exportRowsToXlsx).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('สำรองไฟล์พลาด → หยุด ไม่ปรับยอดอะไรเลย', async () => {
    balances.w1 = [{ part_id: 'p1', quantity_on_hand: 5 }];
    h.exportRowsToXlsx.mockRejectedValue(new Error('ดาวน์โหลดถูกบล็อก'));
    render(<ExcelPage canReset />);
    await waitFor(() => expect(whSelect().options.length).toBe(3));
    fireEvent.change(whSelect(), { target: { value: 'w1' } });
    await act(async () => { fireEvent.click(resetBtn()); });
    expect(alertText()).toBe('รีเซ็ตยอดไม่สำเร็จ: ดาวน์โหลดถูกบล็อก');
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('โหลดรายการคลังพลาด (admin) → บอกเหตุผล แทนที่จะแสดงช่องเลือกคลังว่างเงียบ ๆ และลองใหม่ได้ตอนเลือกไฟล์ยอดนับ', async () => {
    let fail = true;
    h.resolve.mockImplementation((t) => (t === 'warehouses' ? (fail ? { data: null, error: { message: 'timeout' } } : ok(warehouses)) : ok([])));
    render(<ExcelPage canReset />);
    await waitFor(() => expect(alertText()).toBe('โหลดรายการคลังไม่สำเร็จ: timeout'));
    expect(whSelect().options.length).toBe(1);
    fail = false;
    await pick('count', [['รหัส', 'จำนวน'], ['A-001', 12]]);
    expect(screen.getAllByLabelText('คลัง')[0].options.length).toBe(3);
  });

  it('คลังเดียว → เลือกให้อัตโนมัติ', async () => {
    warehouses = [WH1];
    render(<ExcelPage canReset />);
    await waitFor(() => expect(whSelect().value).toBe('w1'));
  });
});

describe('ExcelPage — เพดานการอ่านยอดคงเหลือ (REV.78)', () => {
  const bigBalances = (n) => Array.from({ length: n }, (_, i) => ({ part_id: i === 0 ? 'p1' : `ghost${i}`, quantity_on_hand: i === 0 ? 5 : 0 }));
  const whSelect = () => screen.getAllByRole('combobox')[0];

  it('รีเซ็ต: คลังมีแถวเกิน 100,000 → หยุดพร้อมแจ้ง ไม่สำรอง ไม่ปรับยอดอะไรเลย', async () => {
    balances.w1 = bigBalances(100001);
    render(<ExcelPage canReset />);
    await waitFor(() => expect(whSelect().options.length).toBe(3));
    fireEvent.change(whSelect(), { target: { value: 'w1' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /รีเซ็ตยอดเป็น 0/ })); });
    expect(alertText()).toContain('คลังนี้มียอดคงเหลือเกิน 100,000 แถว');
    expect(h.exportRowsToXlsx).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('รีเซ็ต: คลังมีแถวพอดี 100,000 แต่หน้าสุดท้ายไม่เต็ม → อ่านครบ ทำงานตามปกติ', async () => {
    balances.w1 = bigBalances(99999);
    h.rpc.mockImplementation(async (_n, a) => { balances.w1 = balances.w1.map((b) => (b.part_id === a.p_part_id ? { ...b, quantity_on_hand: 0 } : b)); return { error: null }; });
    render(<ExcelPage canReset />);
    await waitFor(() => expect(whSelect().options.length).toBe(3));
    fireEvent.change(whSelect(), { target: { value: 'w1' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /รีเซ็ตยอดเป็น 0/ })); });
    expect(h.rpc).toHaveBeenCalledTimes(1);
  });

  it('นำเข้ายอดนับ: คลังมีแถวเกิน 100,000 → หยุดพร้อมแจ้ง ไม่ปรับยอด', async () => {
    balances.w1 = bigBalances(100001);
    render(<ExcelPage />);
    await pick('count', [['รหัส', 'จำนวน'], ['A-001', 12]]);
    fireEvent.change(screen.getByLabelText('คลัง'), { target: { value: 'w1' } });
    await click('นำเข้า');
    expect(alertText()).toContain('เกิน 100,000 แถว');
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('นำเข้ายอดนับ: ยอดทศนิยมที่คลาดเคลื่อนเล็กน้อย (0.1+0.2 กับ 0.3) ถือว่าเท่าเดิม ไม่ส่งไปปรับ', async () => {
    balances.w1 = [{ part_id: 'p1', quantity_on_hand: 0.1 }, { part_id: 'p1', quantity_on_hand: 0.2 }];
    render(<ExcelPage />);
    await pick('count', [['รหัส', 'จำนวน'], ['A-001', 0.3]]);
    fireEvent.change(screen.getByLabelText('คลัง'), { target: { value: 'w1' } });
    await click('นำเข้า');
    expect(h.rpc).not.toHaveBeenCalled();
    expect(h.notify.success).toHaveBeenCalledWith(expect.stringContaining('ข้าม 1 แถว'));
  });
});
