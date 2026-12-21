// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  parts: [], partsError: null, balances: [], balancesError: null, balanceCalls: 0, rangeCalls: [],
  exportRows: vi.fn(), exportPdf: vi.fn(), prefetch: vi.fn(),
}));

vi.mock('../../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  return {
    supabase: {
      from: (table) => queryBuilder((state) => {
        if (table !== 'stock_balances') return { data: [], error: null };
        h.balanceCalls += 1;
        if (h.balancesError) return { data: null, error: h.balancesError };
        const range = state.filters.find(([m]) => m === 'range');
        if (!range) return { data: h.balances, error: null };
        h.rangeCalls.push([range[1], range[2]]);
        return { data: h.balances.slice(range[1], range[2] + 1), count: h.balances.length, error: null };
      }),
    },
  };
});
vi.mock('../../lib/stock/parts.js', async (importActual) => ({
  ...(await importActual()),
  loadAllActiveParts: async () => {
    if (h.partsError) throw h.partsError;
    return h.parts;
  },
}));
// ช่องค้นหาดึงยอดคงเหลือของรายการแนะนำเอง ไม่เกี่ยวกับหน้านี้ จึงตัดออก
vi.mock('../../components/stock/PartStockInfo.jsx', async (importActual) => ({
  ...(await importActual()),
  usePartStock: () => ({ stockMap: {}, stockLoading: false, stockError: '' }),
}));
vi.mock('../../lib/export/exportPdfLazy.js', () => ({
  prefetchPdfExport: (...a) => h.prefetch(...a),
  exportLowStockPdf: (...a) => h.exportPdf(...a),
}));
vi.mock('../../lib/export/excel.js', () => ({ exportRowsToXlsx: (...a) => h.exportRows(...a) }));

import LowStockPage from './LowStockPage.jsx';

const PARTS = [
  { id: 'P1', part_code: 'CS-BE0010001', part_name: 'Bearing 6204', unit: 'ตัว' }, // ไม่มียอด 0 → หมด
  { id: 'P2', part_code: 'CS-BE0010002', part_name: 'น็อต M8', unit: 'ตัว' }, // มี 5 → ไม่แสดง
  { id: 'P3', part_code: 'CS-BE0010010', part_name: 'สายไฟ', unit: 'เมตร' }, // ไม่มีแถวยอดเลย → หมด
  { id: 'P4', part_code: 'EL-SW0010001', part_name: 'สวิตช์', unit: 'อัน' }, // 3 + (-3) = 0 → หมด
  { id: 'P5', part_code: 'EL-SW0010002', part_name: 'ฟิวส์', unit: 'อัน' }, // มี 3 (จอง 3) → ไม่แสดง
  { id: 'P6', part_code: 'ZZ-ZZ0000001', part_name: 'กาว', unit: '' }, // -2 → หมด
];
const BALANCES = [
  { part_id: 'P1', quantity_on_hand: 0, quantity_reserved: 0 },
  { part_id: 'P2', quantity_on_hand: 2, quantity_reserved: 0 },
  { part_id: 'P2', quantity_on_hand: 3, quantity_reserved: 0 },
  { part_id: 'P4', quantity_on_hand: 3, quantity_reserved: 0 },
  { part_id: 'P4', quantity_on_hand: -3, quantity_reserved: 1 },
  { part_id: 'P5', quantity_on_hand: 3, quantity_reserved: 3 },
  { part_id: 'P6', quantity_on_hand: -2, quantity_reserved: 0 },
];

let view;
let openPage;

beforeEach(() => {
  h.parts = PARTS;
  h.partsError = null;
  h.balances = BALANCES;
  h.balancesError = null;
  h.balanceCalls = 0;
  h.rangeCalls = [];
  h.exportRows.mockReset();
  h.exportRows.mockResolvedValue(undefined);
  h.exportPdf.mockReset();
  h.exportPdf.mockResolvedValue(undefined);
  h.prefetch.mockReset();
  openPage = vi.fn();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function ready(props = {}) {
  view = render(<LowStockPage openPage={openPage} {...props} />);
  await waitFor(() => expect(screen.queryByText('กำลังโหลด...')).toBeNull());
}
const rowEls = () => [...view.container.querySelectorAll('tbody tr')];
const rowCodes = () => rowEls().map((tr) => tr.querySelector('td[data-label="รหัส"]').textContent);
const kpi = (name) => screen.getByRole('button', { name });
const kpiValue = (name) => kpi(name).querySelector('b').textContent;
const categorySelect = () => view.container.querySelector('#ls-category-select');
const productSelect = () => view.container.querySelector('#ls-product-select');
const searchBox = () => view.container.querySelector('#ls-search');
const excelBtn = () => screen.getByRole('button', { name: /ดาวน์โหลด Excel/ });
const pdfBtn = () => screen.getByRole('button', { name: /PDF/ });
const refreshBtn = () => screen.getByRole('button', { name: /รีเฟรช/ });
const typeSearch = (value) => fireEvent.change(searchBox(), { target: { value } });

describe('LowStockPage: โหลดและคำนวณรายการ', () => {
  it('แสดงเฉพาะสินค้าที่ยอดรวมทุกคลัง ≤ 0 (รวมไม่มีแถวยอด, ยอดติดลบ, บวกลบหักกันเป็น 0) เรียงตามรหัส', async () => {
    await ready();
    expect(rowCodes()).toEqual(['CS-BE0010001', 'CS-BE0010010', 'EL-SW0010001', 'ZZ-ZZ0000001']);
  });

  it('ยอดที่จองไม่ทำให้นับว่าหมด (คงเหลือ 3 จอง 3 ยังไม่แสดง) และแถวแสดงยอดคงเหลือ/จองรวมของสินค้านั้น', async () => {
    await ready();
    expect(rowCodes()).not.toContain('EL-SW0010002');
    const p4 = rowEls().find((tr) => tr.textContent.includes('EL-SW0010001'));
    expect(p4.querySelector('td[data-label="คงเหลือ"]').textContent).toBe('0');
    expect(p4.querySelector('td[data-label="จอง"]').textContent).toBe('1');
    const p6 = rowEls().find((tr) => tr.textContent.includes('ZZ-ZZ0000001'));
    expect(p6.querySelector('td[data-label="คงเหลือ"]').textContent).toBe('-2');
    expect(p6.querySelector('td[data-label="หน่วย"]').textContent).toBe('-'); // ไม่มีหน่วย
  });

  it('ตัวเลขสรุป: ต้องสั่งซื้อ = จำนวนรายการ, หมดสต็อก = นับสถานะหมด', async () => {
    await ready();
    expect(kpiValue(/ต้องสั่งซื้อ/)).toBe('4');
    expect(kpiValue(/หมดสต็อก/)).toBe('4');
  });

  it('เรียงรหัสแบบตัวเลข (…2 ก่อน …10)', async () => {
    h.parts = [
      { id: 'A10', part_code: 'AB-CD10', part_name: 'ก' },
      { id: 'A2', part_code: 'AB-CD2', part_name: 'ข' },
    ];
    h.balances = [];
    await ready();
    expect(rowCodes()).toEqual(['AB-CD2', 'AB-CD10']);
  });

  it('ทุกสินค้ามียอด → แสดงข้อความไม่มีสินค้าหมดสต็อก', async () => {
    h.balances = PARTS.map((p) => ({ part_id: p.id, quantity_on_hand: 1, quantity_reserved: 0 }));
    await ready();
    expect(screen.getByText(/ไม่มีสินค้าที่หมดสต็อก/)).toBeTruthy();
    expect(rowEls()).toHaveLength(0);
    expect(excelBtn().disabled).toBe(true);
    expect(pdfBtn().disabled).toBe(true);
  });

  it('ยอดคงเหลือเกิน 1,000 แถว: ดึงครบทุกหน้า สินค้าที่มียอดอยู่หน้าหลังไม่ถูกนับว่าหมด', async () => {
    const filler = Array.from({ length: 1200 }, () => ({ part_id: 'P2', quantity_on_hand: 1, quantity_reserved: 0 }));
    // P1 มียอดอยู่แถวที่ 1,100 (หน้า 2) ถ้าดึงไม่ครบ P1 จะขึ้นเป็นหมดผิด
    filler[1100] = { part_id: 'P1', quantity_on_hand: 7, quantity_reserved: 0 };
    h.balances = filler;
    await ready();
    expect(h.rangeCalls.length).toBe(2);
    expect(rowCodes()).not.toContain('CS-BE0010001');
    expect(rowCodes()).toContain('CS-BE0010010');
  });
});

describe('LowStockPage: โหลดพลาด', () => {
  it('โหลดยอดพลาด → แจ้ง error และไม่แสดงรายการหมดผิด ๆ (ไม่ใช่ทุกสินค้า "หมด" และไม่ขึ้น 🎉)', async () => {
    h.balancesError = new Error('permission denied');
    await ready();
    expect(screen.getByText(/โหลดข้อมูลสต็อกไม่สำเร็จ: permission denied/)).toBeTruthy();
    expect(rowEls()).toHaveLength(0);
    expect(screen.getByText('ไม่พบสินค้าตามเงื่อนไข')).toBeTruthy();
    expect(screen.queryByText(/ไม่มีสินค้าที่หมดสต็อก/)).toBeNull();
  });

  it('โหลดรายการสินค้าพลาด → แจ้ง error (ไม่มี message ใช้ข้อความแนะนำ RLS)', async () => {
    h.partsError = {};
    await ready();
    expect(screen.getByText(/โหลดข้อมูลสต็อกไม่สำเร็จ: กรุณาตรวจสอบสิทธิ์ RLS/)).toBeTruthy();
    expect(rowEls()).toHaveLength(0);
  });

  it('กดรีเฟรชหลังพลาด → โหลดใหม่ ข้อความ error หาย และได้รายการ', async () => {
    h.balancesError = new Error('network');
    await ready();
    expect(screen.getByText(/network/)).toBeTruthy();
    h.balancesError = null;
    fireEvent.click(refreshBtn());
    await waitFor(() => expect(rowEls()).toHaveLength(4));
    expect(screen.queryByText(/โหลดข้อมูลสต็อกไม่สำเร็จ/)).toBeNull();
  });

  it('โหลดสำเร็จแล้วรีเฟรชพลาด → รายการเก่าถูกล้าง ไม่ค้างข้อมูลที่อาจไม่ตรงความจริง', async () => {
    await ready();
    expect(rowEls()).toHaveLength(4);
    h.balancesError = new Error('timeout');
    fireEvent.click(refreshBtn());
    expect(await screen.findByText(/timeout/)).toBeTruthy();
    expect(rowEls()).toHaveLength(0);
    expect(kpiValue(/ต้องสั่งซื้อ/)).toBe('0');
  });

  it('ระหว่างโหลด: ปุ่มรีเฟรช/ส่งออก/ตัวกรองปิดอยู่ แล้วเปิดเมื่อโหลดเสร็จ; รีเฟรชแล้วเห็นยอดใหม่', async () => {
    view = render(<LowStockPage openPage={openPage} />);
    expect(screen.getByText('กำลังโหลด...')).toBeTruthy();
    expect(refreshBtn().disabled).toBe(true);
    expect(excelBtn().disabled).toBe(true);
    expect(categorySelect().disabled).toBe(true);
    expect(searchBox().disabled).toBe(true);
    await waitFor(() => expect(screen.queryByText('กำลังโหลด...')).toBeNull());
    expect(refreshBtn().disabled).toBe(false);
    expect(categorySelect().disabled).toBe(false);

    h.balances = [...BALANCES, { part_id: 'P1', quantity_on_hand: 9, quantity_reserved: 0 }]; // P1 มียอดแล้ว
    fireEvent.click(refreshBtn());
    await waitFor(() => expect(rowCodes()).not.toContain('CS-BE0010001'));
    expect(kpiValue(/ต้องสั่งซื้อ/)).toBe('3');
  });

  it('ตอนเปิดหน้าโหลดตัวส่งออก PDF ล่วงหน้า', async () => {
    await ready();
    expect(h.prefetch).toHaveBeenCalled();
  });
});

describe('LowStockPage: ตัวกรอง', () => {
  it('ประเภทหลักในรายการเลือก = เฉพาะประเภทของสินค้าที่หมด (ไม่รวมประเภทที่ไม่มีสินค้าหมด)', async () => {
    await ready();
    const opts = [...categorySelect().querySelectorAll('option')].map((o) => o.value);
    expect(opts).toEqual(['', 'CS-BE', 'EL-SW', 'ZZ-ZZ']);
  });

  it('เลือกประเภทหลัก → แสดงเฉพาะประเภทนั้น และรายการสินค้าให้เลือกเฉพาะที่หมดในประเภทนั้น', async () => {
    await ready();
    expect(productSelect().disabled).toBe(true);
    fireEvent.change(categorySelect(), { target: { value: 'CS-BE' } });
    expect(rowCodes()).toEqual(['CS-BE0010001', 'CS-BE0010010']);
    expect(productSelect().disabled).toBe(false);
    const opts = [...productSelect().querySelectorAll('option')].map((o) => o.textContent);
    expect(opts).toEqual(['-- แสดงสินค้าทั้งหมดในประเภทนี้ --', 'CS-BE0010001 - Bearing 6204', 'CS-BE0010010 - สายไฟ']);
  });

  it('เลือกรายการสินค้า → เหลือแถวเดียว; เปลี่ยนประเภทแล้วล้างสินค้าที่เลือกไว้', async () => {
    await ready();
    fireEvent.change(categorySelect(), { target: { value: 'CS-BE' } });
    fireEvent.change(productSelect(), { target: { value: 'P3' } });
    expect(rowCodes()).toEqual(['CS-BE0010010']);
    fireEvent.change(categorySelect(), { target: { value: 'EL-SW' } });
    expect(productSelect().value).toBe('');
    expect(rowCodes()).toEqual(['EL-SW0010001']);
    fireEvent.change(categorySelect(), { target: { value: 'CS-BE' } }); // กลับมาประเภทเดิม สินค้าที่เลือกไว้ต้องไม่โผล่กลับ
    expect(productSelect().value).toBe('');
    expect(rowCodes()).toEqual(['CS-BE0010001', 'CS-BE0010010']);
    fireEvent.change(categorySelect(), { target: { value: '' } });
    expect(rowCodes()).toHaveLength(4);
    expect(productSelect().disabled).toBe(true);
  });

  it('ค้นหาด้วยรหัสหรือชื่อ (หลายคำต้องตรงทุกคำ) และไม่พบ → ข้อความไม่พบสินค้าตามเงื่อนไข', async () => {
    await ready();
    typeSearch('สายไฟ');
    expect(rowCodes()).toEqual(['CS-BE0010010']);
    typeSearch('el-sw');
    expect(rowCodes()).toEqual(['EL-SW0010001']);
    typeSearch('cs-be เมตร');
    expect(rowCodes()).toEqual([]); // "เมตร" เป็นหน่วย ไม่ได้อยู่ในข้อความที่ค้น
    expect(screen.getByText('ไม่พบสินค้าตามเงื่อนไข')).toBeTruthy();
    typeSearch('xyz-ไม่มี');
    expect(screen.getByText('ไม่พบสินค้าตามเงื่อนไข')).toBeTruthy();
  });

  it('การ์ดสรุป "หมดสต็อก" กรองเฉพาะหมด กดซ้ำเพื่อยกเลิก; "ต้องสั่งซื้อ" กลับมาทั้งหมด', async () => {
    await ready();
    fireEvent.click(kpi(/หมดสต็อก/));
    expect(kpi(/หมดสต็อก/).className).toContain('on');
    expect(kpi(/ต้องสั่งซื้อ/).className).not.toContain('on');
    expect(rowEls()).toHaveLength(4); // ทุกแถวเป็นสถานะหมดอยู่แล้ว
    fireEvent.click(kpi(/หมดสต็อก/));
    expect(kpi(/ต้องสั่งซื้อ/).className).toContain('on');
    fireEvent.click(kpi(/หมดสต็อก/));
    fireEvent.click(kpi(/ต้องสั่งซื้อ/));
    expect(kpi(/ต้องสั่งซื้อ/).className).toContain('on');
  });

  it('เลือกสินค้าจากรายการแนะนำของช่องค้นหา → ตั้งประเภท+สินค้าให้ตรง ล้างคำค้น แสดงแถวเดียว', async () => {
    await ready();
    typeSearch('สวิตช์');
    fireEvent.click(await screen.findByRole('option', { name: /EL-SW0010001/ }));
    expect(categorySelect().value).toBe('EL-SW');
    expect(productSelect().value).toBe('P4');
    expect(searchBox().value).toBe('');
    expect(rowCodes()).toEqual(['EL-SW0010001']);
  });

  it('กด Enter ในช่องค้นหา → เลือกรายการแรกที่ตรง', async () => {
    await ready();
    typeSearch('cs-be');
    fireEvent.keyDown(searchBox(), { key: 'Enter' });
    expect(productSelect().value).toBe('P1');
    expect(rowCodes()).toEqual(['CS-BE0010001']);
  });

  it('เลือกสินค้าที่ไม่มีรหัสและไม่มีประเภทหลักจากช่องค้นหา → ยังต้องเหลือเฉพาะสินค้านั้น (ไม่เด้งกลับเป็นทุกรายการ)', async () => {
    h.parts = [
      { id: 'N1', part_code: '', part_name: 'สินค้าไม่มีรหัส', unit: 'ชิ้น' },
      { id: 'N2', part_code: '', part_name: 'อีกอย่างหนึ่ง', unit: 'ชิ้น' },
      { id: 'P1', part_code: 'CS-BE0010001', part_name: 'Bearing', unit: 'ตัว' },
    ];
    h.balances = [];
    await ready();
    expect(rowEls()).toHaveLength(3);
    typeSearch('ไม่มีรหัส');
    fireEvent.click(await screen.findByRole('option', { name: /สินค้าไม่มีรหัส/ }));
    expect(rowEls()).toHaveLength(1);
    expect(rowEls()[0].textContent).toContain('สินค้าไม่มีรหัส');
  });
});

describe('LowStockPage: เปิดสต็อคการ์ด', () => {
  it('คลิกแถว → เปิดสต็อคการ์ดของสินค้านั้น', async () => {
    await ready();
    fireEvent.click(rowEls()[1]);
    expect(openPage).toHaveBeenCalledTimes(1);
    expect(openPage).toHaveBeenCalledWith('stock-card', 'P3');
  });

  it('กดปุ่ม "ดู" → เปิดครั้งเดียว (ไม่ซ้ำกับการคลิกแถว)', async () => {
    await ready();
    fireEvent.click(within(rowEls()[0]).getByRole('button', { name: 'ดู' }));
    expect(openPage).toHaveBeenCalledTimes(1);
    expect(openPage).toHaveBeenCalledWith('stock-card', 'P1');
  });

  it('กด Enter ที่แถว → เปิดสต็อคการ์ด', async () => {
    await ready();
    fireEvent.keyDown(rowEls()[2], { key: 'Enter' });
    expect(openPage).toHaveBeenCalledWith('stock-card', 'P4');
  });

  it('ไม่มี openPage → คลิกแล้วไม่พัง', async () => {
    await ready({ openPage: undefined });
    expect(() => fireEvent.click(rowEls()[0])).not.toThrow();
  });
});

describe('LowStockPage: ส่งออก Excel', () => {
  it('ส่งเฉพาะแถวที่กรองอยู่ พร้อมหัวตาราง สถานะ และพร้อมเบิก = คงเหลือ − จอง', async () => {
    await ready();
    fireEvent.change(categorySelect(), { target: { value: 'EL-SW' } });
    fireEvent.click(excelBtn());
    await waitFor(() => expect(h.exportRows).toHaveBeenCalledTimes(1));
    const [file, sheet, rows] = h.exportRows.mock.calls[0];
    expect(file).toBe('สินค้าใกล้หมด');
    expect(sheet).toBe('สินค้าใกล้หมด');
    expect(rows[0]).toEqual(['สถานะ', 'รหัสสินค้า', 'ชื่อสินค้า', 'ประเภทหลัก', 'หน่วย', 'คงเหลือ', 'จอง', 'พร้อมเบิก']);
    expect(rows.slice(1)).toEqual([['หมด', 'EL-SW0010001', 'สวิตช์', 'EL-SW', 'อัน', 0, 1, -1]]);
  });

  it('สินค้าไม่มีหน่วยส่งเป็นข้อความว่าง', async () => {
    await ready();
    typeSearch('กาว');
    fireEvent.click(excelBtn());
    await waitFor(() => expect(h.exportRows).toHaveBeenCalled());
    expect(h.exportRows.mock.calls[0][2][1]).toEqual(['หมด', 'ZZ-ZZ0000001', 'กาว', 'ZZ-ZZ', '', -2, 0, -2]);
  });

  it('ไม่มีแถวที่แสดง → ปุ่มส่งออกกดไม่ได้', async () => {
    await ready();
    typeSearch('xyz-ไม่มี');
    expect(excelBtn().disabled).toBe(true);
    expect(pdfBtn().disabled).toBe(true);
  });

  it('ส่งออกพลาด → แจ้งข้อความ error (มี message ใช้ message / ไม่มีใช้ข้อความมาตรฐาน)', async () => {
    h.exportRows.mockRejectedValueOnce(new Error('disk full'));
    await ready();
    fireEvent.click(excelBtn());
    expect(await screen.findByText('disk full')).toBeTruthy();
    h.exportRows.mockRejectedValueOnce({});
    fireEvent.click(excelBtn());
    expect(await screen.findByText('ดาวน์โหลด Excel ไม่สำเร็จ')).toBeTruthy();
  });
});

describe('LowStockPage: ส่งออก PDF', () => {
  it('ส่งแถวที่กรองอยู่ + เงื่อนไขกรอง (ประเภท, สินค้า, สถานะ, คำค้นตัดช่องว่าง)', async () => {
    await ready();
    fireEvent.change(categorySelect(), { target: { value: 'CS-BE' } });
    fireEvent.change(productSelect(), { target: { value: 'P3' } });
    fireEvent.click(kpi(/หมดสต็อก/));
    fireEvent.click(pdfBtn());
    await waitFor(() => expect(h.exportPdf).toHaveBeenCalledTimes(1));
    const arg = h.exportPdf.mock.calls[0][0];
    expect(arg.rows.map((r) => r.part_code)).toEqual(['CS-BE0010010']);
    expect(arg.filters).toEqual({ category: 'CS-BE', productLabel: 'CS-BE0010010 - สายไฟ', status: 'out', search: '' });
  });

  it('คำค้นที่พิมพ์ค้างอยู่ถูกตัดช่องว่างและส่งไปด้วย; ไม่เลือกสินค้า → productLabel ว่าง', async () => {
    await ready();
    typeSearch('  สวิตช์  ');
    fireEvent.click(pdfBtn());
    await waitFor(() => expect(h.exportPdf).toHaveBeenCalled());
    expect(h.exportPdf.mock.calls[0][0].filters).toEqual({ category: '', productLabel: '', status: 'all', search: 'สวิตช์' });
    expect(h.exportPdf.mock.calls[0][0].rows).toHaveLength(1);
  });

  it('ระหว่างสร้าง PDF ปุ่มปิดและขึ้นข้อความกำลังสร้าง แล้วกลับมากดได้', async () => {
    let finish;
    h.exportPdf.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    await ready();
    fireEvent.click(pdfBtn());
    await screen.findByText('กำลังสร้าง PDF...');
    expect(pdfBtn().disabled).toBe(true);
    fireEvent.click(pdfBtn());
    expect(h.exportPdf).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); });
    await waitFor(() => expect(screen.queryByText('กำลังสร้าง PDF...')).toBeNull());
    expect(pdfBtn().disabled).toBe(false);
  });

  it('สร้าง PDF พลาด → แจ้ง error และปุ่มกลับมากดได้', async () => {
    h.exportPdf.mockRejectedValueOnce(new Error('render failed'));
    await ready();
    fireEvent.click(pdfBtn());
    expect(await screen.findByText('render failed')).toBeTruthy();
    expect(pdfBtn().disabled).toBe(false);
    h.exportPdf.mockRejectedValueOnce({});
    fireEvent.click(pdfBtn());
    expect(await screen.findByText('ดาวน์โหลด PDF ไม่สำเร็จ')).toBeTruthy();
  });
});

describe('LowStockPage: ยอดคงเหลือเกินเพดาน 50,000 แถว (REV.80)', () => {
  it('อ่านไม่ครบ → แจ้ง error ไม่แสดงรายการหมดผิด ๆ (สินค้าที่ยอดอยู่นอกเพดานต้องไม่ถูกนับว่าหมด)', async () => {
    h.balances = Array.from({ length: 50001 }, (_, i) => ({ part_id: `X${i}`, quantity_on_hand: 1, quantity_reserved: 0 }));
    await ready();
    expect(screen.getByText(/โหลดข้อมูลสต็อกไม่สำเร็จ: ข้อมูลมีมากกว่า 50,000 แถว/)).toBeTruthy();
    expect(rowEls()).toHaveLength(0);
    expect(screen.queryByText(/ไม่มีสินค้าที่หมดสต็อก/)).toBeNull();
  });
});
