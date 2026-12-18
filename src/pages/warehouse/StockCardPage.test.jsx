// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  parts: [], partsError: null,
  tx: {}, txError: null, txCalls: 0, gates: {}, balances: {}, balancesError: null,
  warehouses: [], profiles: [], items: {}, requests: [], requestStatusFilters: [],
  countRecords: {}, opening: {}, openingError: null, extra: {}, extraError: null,
  saveOpening: vi.fn(), addExtraRow: vi.fn(), updateExtraRow: vi.fn(), deleteExtraRow: vi.fn(),
  updateLabel: vi.fn(), updateNote: vi.fn(), deleteRow: vi.fn(), updateCountRow: vi.fn(), hideCountRecord: vi.fn(),
  updateLevels: vi.fn(), loadStockByPart: vi.fn(),
  exportCardPdf: vi.fn(), exportCardXlsx: vi.fn(), exportRequestPdf: vi.fn(), exportAllPdf: vi.fn(), exportAllXlsx: vi.fn(), prefetch: vi.fn(),
}));

vi.mock('../../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  const filter = (state, method, column) => state.filters.find(([m, c]) => m === method && c === column);
  return {
    supabase: {
      from: (table) => queryBuilder((state) => {
        if (table === 'stock_transactions') {
          const partId = filter(state, 'eq', 'part_id')[2];
          h.txCalls += 1;
          if (h.txError) return { data: null, error: h.txError };
          const range = state.filters.find(([m]) => m === 'range');
          const rows = (h.tx[partId] ?? []).slice(range[1], range[2] + 1);
          const result = { data: rows, error: null };
          return h.gates[partId] ? h.gates[partId].then(() => result) : result;
        }
        if (table === 'stock_balances') {
          if (h.balancesError) return { data: null, error: h.balancesError };
          return { data: h.balances[filter(state, 'eq', 'part_id')[2]] ?? [], error: null };
        }
        if (table === 'warehouses') return { data: h.warehouses, error: null };
        if (table === 'profiles') return { data: h.profiles, error: null };
        if (table === 'stock_request_items') return { data: h.items[filter(state, 'eq', 'part_id')[2]] ?? [], error: null };
        if (table === 'stock_requests') {
          const ids = filter(state, 'in', 'id')[2];
          const statuses = filter(state, 'in', 'status')[2];
          h.requestStatusFilters.push(statuses);
          return { data: h.requests.filter((r) => ids.includes(r.id) && statuses.includes(r.status)), error: null };
        }
        return { data: [], error: null };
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
  loadStockByPart: (...a) => h.loadStockByPart(...a),
  updatePartLevels: (...a) => h.updateLevels(...a),
}));
vi.mock('../../lib/stock/stockCards.js', async (importActual) => ({
  ...(await importActual()),
  loadCountRecords: async (ids) => new Map(ids.map((id) => [id, h.countRecords[id] ?? []])),
  loadOpening: async (id) => {
    if (h.openingError) throw h.openingError;
    return h.opening[id] ?? null;
  },
  loadExtraRows: async (id) => {
    if (h.extraError) throw h.extraError;
    return h.extra[id] ?? [];
  },
  saveOpening: (...a) => h.saveOpening(...a),
  addExtraRow: (...a) => h.addExtraRow(...a),
  updateExtraRow: (...a) => h.updateExtraRow(...a),
  deleteExtraRow: (...a) => h.deleteExtraRow(...a),
  updateTransactionLabel: (...a) => h.updateLabel(...a),
  updateTransactionNote: (...a) => h.updateNote(...a),
  deleteTransactionRow: (...a) => h.deleteRow(...a),
  updateCountRow: (...a) => h.updateCountRow(...a),
  hideCountRecord: (...a) => h.hideCountRecord(...a),
}));
vi.mock('../../lib/stock/requestRefs.js', () => ({ applyRequestRefs: async (rows) => rows }));
vi.mock('../../components/stock/PartStockInfo.jsx', async (importActual) => ({
  ...(await importActual()),
  usePartStock: () => ({ stockMap: {}, stockLoading: false, stockError: '' }),
}));
vi.mock('../../lib/export/exportPdfLazy.js', () => ({
  prefetchPdfExport: (...a) => h.prefetch(...a),
  exportStockCardPdf: (...a) => h.exportCardPdf(...a),
  exportStockRequestPdf: (...a) => h.exportRequestPdf(...a),
  exportAllProductsPdf: (...a) => h.exportAllPdf(...a),
}));
vi.mock('../../lib/export/exportForms.js', () => ({
  exportStockCardXlsx: (...a) => h.exportCardXlsx(...a),
  exportAllProductsXlsx: (...a) => h.exportAllXlsx(...a),
}));

import StockCardPage, { buildLedger } from './StockCardPage.jsx';
import { TYPE_LABELS } from '../../components/stock/PartStockInfo.jsx';

const PARTS = [
  { id: 'P1', part_code: 'CS-BE0010001', part_name: 'Bearing 6204', unit: 'ตัว', min_stock: 5, max_stock: 20 },
  { id: 'P2', part_code: 'CS-BE0010002', part_name: 'น็อต M8', unit: 'ตัว', min_stock: 0, max_stock: null },
  { id: 'P3', part_code: 'EL-SW0010001', part_name: 'สวิตช์', unit: 'อัน', min_stock: 0, max_stock: null },
];
const issue = (id, partId, delta, day, ref, extra = {}) => ({
  id, part_id: partId, transaction_type: 'issue', quantity_delta: delta, created_at: `2026-12-${day}T09:00:00Z`, reference_no: ref, ...extra,
});
// P1: ยอดจริง 10 → หลัง T3 = 10, หลัง T2 = 12, หลัง T1 = 11, ยอดยกมา = 14
const TX_P1 = () => [
  issue('T1', 'P1', -3, '01', 'REQ-001', { list_label: 'เบิกซ่อมเครื่อง', note: 'ใบเบิกซ่อม', performed_by: 'U1' }),
  { id: 'T2', part_id: 'P1', transaction_type: 'return', quantity_delta: 1, created_at: '2026-12-02T09:00:00Z', reference_no: 'RET-001', list_label: '', note: '' },
  issue('T3', 'P1', -2, '03', 'REQ-002'),
];
const bal = (partId, onHand, reserved = 0, extra = {}) => ({ part_id: partId, quantity_on_hand: onHand, quantity_reserved: reserved, ...extra });

let view;
let openPage;

beforeEach(() => {
  h.parts = PARTS;
  h.partsError = null;
  h.tx = { P1: TX_P1(), P2: [issue('S1', 'P2', -4, '05', 'REQ-P2')], P3: [] };
  h.txError = null;
  h.txCalls = 0;
  h.gates = {};
  h.balances = { P1: [bal('P1', 10, 2)], P2: [bal('P2', 36)], P3: [] };
  h.balancesError = null;
  h.warehouses = [];
  h.profiles = [{ user_id: 'U1', full_name: 'สมชาย' }];
  h.items = {};
  h.requests = [];
  h.requestStatusFilters = [];
  h.countRecords = {};
  h.opening = {};
  h.openingError = null;
  h.extra = {};
  h.extraError = null;
  for (const key of ['saveOpening', 'addExtraRow', 'updateExtraRow', 'deleteExtraRow', 'updateLabel', 'updateNote', 'deleteRow', 'updateCountRow', 'hideCountRecord', 'updateLevels', 'loadStockByPart', 'exportCardPdf', 'exportCardXlsx', 'exportRequestPdf', 'exportAllPdf', 'exportAllXlsx', 'prefetch']) h[key].mockReset();
  h.saveOpening.mockImplementation(async (_id, qty) => (qty == null ? null : Number(qty)));
  h.updateLevels.mockImplementation(async (_id, min, max) => ({ min_stock: Number(min || 0), max_stock: max === '' ? null : Number(max) }));
  h.loadStockByPart.mockResolvedValue({});
  for (const key of ['updateLabel', 'updateNote', 'deleteRow', 'updateCountRow', 'hideCountRecord', 'deleteExtraRow', 'exportCardPdf', 'exportCardXlsx', 'exportRequestPdf', 'exportAllPdf', 'exportAllXlsx']) h[key].mockResolvedValue(undefined);
  openPage = vi.fn();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const partSelect = () => view.container.querySelector('#sc-part');
const categorySelect = () => view.container.querySelector('#sc-category');
const searchBox = () => view.container.querySelector('#sc-search');
const loadingGone = () => waitFor(() => expect(screen.queryByText('กำลังโหลดสต็อคการ์ด...')).toBeNull());

async function ready(props = {}) {
  view = render(<StockCardPage openPage={openPage} {...props} />);
  await waitFor(() => expect(partSelect().disabled).toBe(false));
}
async function pick(id, code) {
  fireEvent.change(partSelect(), { target: { value: id } });
  await screen.findByText(new RegExp(`${code} · `));
  await loadingGone();
}
async function open(id = 'P1', code = 'CS-BE0010001') {
  await ready();
  await pick(id, code);
}
const card = (label) => {
  const el = [...view.container.querySelectorAll('.sc-card')].find((c) => c.querySelector('span').textContent.startsWith(label));
  return el.querySelector('strong').textContent;
};
const dataRows = () => [...view.container.querySelectorAll('tbody tr')].filter((tr) => !tr.classList.contains('sc-open'));
const cell = (tr, label) => tr.querySelector(`td[data-label="${label}"]`).textContent.trim();
const rowLabels = () => dataRows().map((tr) => cell(tr, 'รายการ'));
const openingRow = () => view.container.querySelector('tr.sc-open');
const pencil = (name, index = 0) => screen.getAllByRole('button', { name })[index];
const settle = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

describe('buildLedger', () => {
  it('ย้อนยอดคงเหลือจากยอดจริงปัจจุบัน เรียงเก่า → ใหม่', () => {
    const rows = [
      { id: 'b', quantity_delta: -2, created_at: '2026-12-03' },
      { id: 'a', quantity_delta: -3, created_at: '2026-12-01' },
    ];
    const out = buildLedger(rows, 10);
    expect(out.map((r) => [r.id, r.balanceBefore, r.balanceAfter])).toEqual([['a', 15, 12], ['b', 12, 10]]);
  });
  it('ไม่มียอดจริง → สะสมจาก 0 · ถ้าทุกแถวมี balance_after ใช้ค่านั้น', () => {
    const rows = [{ id: 'a', quantity_delta: 4, created_at: '2026-12-01' }, { id: 'b', quantity_delta: -1, created_at: '2026-12-02' }];
    expect(buildLedger(rows, null).map((r) => r.balanceAfter)).toEqual([4, 3]);
    const stored = rows.map((r, i) => ({ ...r, balance_after: [7, 9][i] }));
    expect(buildLedger(stored, 100).map((r) => r.balanceAfter)).toEqual([7, 9]);
  });
});

describe('StockCardPage: เลือกสินค้าและแสดงผล', () => {
  it('ก่อนเลือกสินค้า: โหลดรายการแล้วบอกจำนวน ขึ้นข้อความให้เลือก และโหลดตัวส่งออก PDF ล่วงหน้า', async () => {
    await ready();
    expect(screen.getByText(/พบสินค้า 3 รายการ/)).toBeTruthy();
    expect(screen.getByText('เลือกสินค้าเพื่อดูสต็อคการ์ด')).toBeTruthy();
    expect(h.prefetch).toHaveBeenCalled();
  });

  it('โหลดรายการสินค้าพลาด → แจ้งข้อผิดพลาด ไม่ขึ้นข้อความให้เลือก', async () => {
    h.partsError = new Error('permission denied');
    await ready();
    expect(screen.getByText(/โหลดรายการสินค้าไม่สำเร็จ: permission denied/)).toBeTruthy();
    expect(screen.queryByText('เลือกสินค้าเพื่อดูสต็อคการ์ด')).toBeNull();
  });

  it('เลือกสินค้า: หัวการ์ด ยอดยกมา/รับเข้า/จ่ายออก/คงเหลือ และแถวเรียงเก่า → ใหม่พร้อมยอดคงเหลือหลังแต่ละแถว', async () => {
    await open();
    expect(screen.getByText('CS-BE0010001 · Bearing 6204')).toBeTruthy();
    expect(card('ยอดยกมา')).toBe('14');
    expect(card('รับเข้ารวม')).toBe('+1');
    expect(card('จ่ายออกรวม')).toBe('-5');
    expect(card('คงเหลือ')).toBe('10');
    const rows = dataRows();
    expect(rows.map((tr) => cell(tr, 'เลขที่อ้างอิง'))).toEqual(['REQ-001', 'RET-001', 'REQ-002']);
    expect(rows.map((tr) => cell(tr, 'คงเหลือ'))).toEqual(['11', '12', '10']);
    expect(rows.map((tr) => [cell(tr, 'รับเข้า'), cell(tr, 'จ่ายออก')])).toEqual([['N/A', '-3'], ['+1', 'N/A'], ['N/A', '-2']]);
  });

  it('ชื่อรายการ: ใช้ที่ตั้งไว้ → ถ้าไม่มีใช้ชื่อตามประเภท · หมายเหตุว่าง = N/A · แถวรับเข้าเป็นสีแดง', async () => {
    await open();
    const rows = dataRows();
    expect(cell(rows[0], 'รายการ')).toBe('เบิกซ่อมเครื่อง');
    expect(cell(rows[1], 'รายการ')).toBe(TYPE_LABELS.return || 'เพิ่มสต็อก');
    expect(cell(rows[0], 'หมายเหตุ')).toBe('ใบเบิกซ่อม');
    expect(cell(rows[1], 'หมายเหตุ')).toBe('N/A');
    expect(rows[0].classList.contains('sc-recv')).toBe(false);
    expect(rows[1].classList.contains('sc-recv')).toBe(true);
  });

  it('เปิดจากลิงก์ (focusId) → โหลดสต็อคการ์ดของสินค้านั้นทันที', async () => {
    view = render(<StockCardPage openPage={openPage} focusId="P2" />);
    await screen.findByText(/CS-BE0010002 · /);
    await loadingGone();
    expect(rowLabels()).toHaveLength(1);
    expect(card('คงเหลือ')).toBe('36');
  });

  it('แถวที่ไม่ใช่เบิก/รับคืน (เช่น ปรับยอด) ไม่แสดง แต่ยังนับในยอดคงเหลือหลังแต่ละแถว; แถวที่ถูกซ่อน (card_hidden) ไม่แสดง', async () => {
    h.tx.P1 = [
      ...TX_P1(),
      { id: 'T4', part_id: 'P1', transaction_type: 'adjust', quantity_delta: 5, created_at: '2026-12-04T09:00:00Z', note: 'ปรับยอดทั่วไป' },
      issue('T5', 'P1', -1, '02', 'REQ-HIDDEN', { card_hidden: true }),
    ];
    await open();
    expect(dataRows().map((tr) => cell(tr, 'เลขที่อ้างอิง'))).toEqual(['REQ-001', 'RET-001', 'REQ-002']);
    // ยอดจริง 10 · เรียงเวลา: T1, T2, T5(ซ่อน -1), T3, T4(+5) → ย้อนจากท้าย: หลัง T3 = 5, หลัง T2 = 8, หลัง T1 = 7
    expect(dataRows().map((tr) => cell(tr, 'คงเหลือ'))).toEqual(['7', '8', '5']);
    expect(card('ยอดยกมา')).toBe('10');
    expect(card('จ่ายออกรวม')).toBe('-5');
  });

  it('แถวนับสต็อก: แสดงชื่อรายการที่ตั้งไว้ ช่องรับเข้า/จ่ายออก/หมายเหตุเป็น N/A และไม่นับในยอดรับเข้า/จ่ายออกรวม', async () => {
    h.tx.P1 = [...TX_P1(), { id: 'C1', part_id: 'P1', transaction_type: 'adjust', quantity_delta: 0, created_at: '2026-12-05T09:00:00Z', reference_no: 'CNT-1', note: 'นับสต็อกประจำงวด: ตรวจนับประจำปี (ระบบ 10 นับได้ 10)' }];
    await open();
    const row = dataRows().find((tr) => cell(tr, 'เลขที่อ้างอิง') === 'CNT-1');
    expect(cell(row, 'รายการ')).toBe('ตรวจนับประจำปี');
    expect([cell(row, 'รับเข้า'), cell(row, 'จ่ายออก'), cell(row, 'หมายเหตุ')]).toEqual(['N/A', 'N/A', 'N/A']);
    expect(card('รับเข้ารวม')).toBe('+1');
    expect(card('จ่ายออกรวม')).toBe('-5');
  });

  it('ใบเบิกที่ค้างอยู่: ถามเฉพาะสถานะค้าง, รวมจำนวนต่อใบ, เรียงใหม่สุดก่อน, กดแล้วเปิดใบเบิก (ครั้งเดียว)', async () => {
    h.items.P1 = [
      { request_id: 'R1', quantity_requested: 2 }, { request_id: 'R1', quantity_requested: 3 }, { request_id: 'R2', quantity_requested: 1 }, { request_id: 'R3', quantity_requested: 9 },
    ];
    h.requests = [
      { id: 'R1', request_no: 'REQ-101', status: 'pending_issue', created_at: '2026-12-10T00:00:00Z' },
      { id: 'R2', request_no: 'REQ-102', status: 'approved', created_at: '2026-12-12T00:00:00Z' },
      { id: 'R3', request_no: 'REQ-103', status: 'issued', created_at: '2026-12-13T00:00:00Z' },
    ];
    await open();
    const rows = [...view.container.querySelectorAll('.sc-pending-row')];
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('REQ-102');
    expect(rows[1].textContent).toContain('REQ-101');
    expect(rows[1].textContent).toContain('รอคลังจ่าย');
    expect(rows[1].textContent).toContain('5 ตัว');
    expect(h.requestStatusFilters[0]).toContain('pending_issue');
    expect(h.requestStatusFilters[0]).not.toContain('issued');
    fireEvent.click(within(rows[1]).getByRole('button', { name: 'REQ-101' }));
    expect(openPage).toHaveBeenCalledTimes(1);
    expect(openPage).toHaveBeenCalledWith('requests', 'R1');
    fireEvent.click(rows[0]);
    expect(openPage).toHaveBeenLastCalledWith('requests', 'R2');
  });

  it('ไม่มีใบเบิกค้าง → ขึ้นข้อความ · ปุ่ม PDF ของใบเบิกเรียกส่งออกของใบนั้น และถ้าพลาดแจ้ง error', async () => {
    await open();
    expect(screen.getByText('ไม่มีใบเบิกค้าง')).toBeTruthy();
    cleanup();
    h.items.P1 = [{ request_id: 'R1', quantity_requested: 2 }];
    h.requests = [{ id: 'R1', request_no: 'REQ-101', status: 'approved', created_at: '2026-12-10T00:00:00Z' }];
    await open();
    const row = view.container.querySelector('.sc-pending-row');
    fireEvent.click(within(row).getByRole('button', { name: /PDF/ }));
    await waitFor(() => expect(h.exportRequestPdf).toHaveBeenCalledWith({ id: 'R1' }));
    h.exportRequestPdf.mockRejectedValueOnce(new Error('สร้าง PDF ไม่ได้'));
    fireEvent.click(within(row).getByRole('button', { name: /PDF/ }));
    expect(await screen.findByText('สร้าง PDF ไม่ได้')).toBeTruthy();
  });
});

describe('StockCardPage: ตัวเลือกสินค้า', () => {
  it('เลือกประเภทหลักแล้วเหลือเฉพาะสินค้าในประเภท · เปลี่ยนประเภทแล้วล้างสินค้าที่เลือก', async () => {
    await open();
    fireEvent.change(categorySelect(), { target: { value: 'CS-BE' } });
    expect(screen.getByText(/พบสินค้า 2 รายการ/)).toBeTruthy();
    expect([...partSelect().options].map((o) => o.textContent)).toEqual(['-- เลือกสินค้าเพื่อดูสต็อคการ์ด --', 'CS-BE0010001 - Bearing 6204', 'CS-BE0010002 - น็อต M8']);
    expect(partSelect().value).toBe('');
    expect(screen.getByText('เลือกสินค้าเพื่อดูสต็อคการ์ด')).toBeTruthy();
  });

  it('ค้นหาด้วยรหัส + Enter → ตั้งประเภทหลักและสินค้าให้ตรง แล้วล้างคำค้น', async () => {
    await ready();
    fireEvent.change(searchBox(), { target: { value: 'EL-SW0010001' } });
    fireEvent.keyDown(searchBox(), { key: 'Enter' });
    await screen.findByText(/EL-SW0010001 · /);
    await loadingGone();
    expect(categorySelect().value).toBe('EL-SW');
    expect(partSelect().value).toBe('P3');
    expect(searchBox().value).toBe('');
    expect(screen.getByText('ไม่มีใบเบิกค้าง')).toBeTruthy();
  });
});

describe('StockCardPage: ข้อผิดพลาดและข้อมูลไม่ครบ', () => {
  it('โหลดความเคลื่อนไหวพลาด → แจ้งข้อผิดพลาด ไม่ค้างหน้ากำลังโหลด และไม่แสดงแถวเก่า', async () => {
    await open();
    expect(dataRows()).toHaveLength(3);
    h.txError = new Error('rls denied');
    fireEvent.click(screen.getByRole('button', { name: /รีเฟรช/ }));
    expect(await screen.findByText(/โหลดสต็อคการ์ดไม่สำเร็จ: rls denied/)).toBeTruthy();
    await loadingGone();
    expect(dataRows()).toHaveLength(0);
  });

  it('โหลดพลาดแล้วยอดคงเหลือ/บรรทัดเพิ่มของรอบก่อนต้องไม่ค้างในการ์ดสรุป', async () => {
    h.extra.P1 = [{ id: 'E1', row_date: '2026-12-06', list_label: 'ยอดเดิม', reference_no: '', qty_in: '4', qty_out: null, balance: '', performer_name: '', note: '' }];
    await open();
    expect(card('คงเหลือ')).toBe('14');
    h.txError = new Error('boom');
    fireEvent.click(screen.getByRole('button', { name: /รีเฟรช/ }));
    await screen.findByText(/โหลดสต็อคการ์ดไม่สำเร็จ/);
    await loadingGone();
    expect(card('รับเข้ารวม')).toBe('+0');
    expect(card('คงเหลือ')).toBe('0');
  });

  it('โหลดยอดคงเหลือพลาด → คำนวณสะสมจาก 0 จากรายการเคลื่อนไหว', async () => {
    h.balancesError = new Error('no balances');
    await open();
    expect(dataRows().map((tr) => cell(tr, 'คงเหลือ'))).toEqual(['-3', '-2', '-4']);
    expect(card('ยอดยกมา')).toBe('0');
  });

  it('ส่วนเสริม (ยอดยกมาที่แก้เอง / บรรทัดเพิ่ม) โหลดพลาดไม่ทำให้การ์ดพัง', async () => {
    h.openingError = new Error('x');
    h.extraError = new Error('y');
    await open();
    expect(card('คงเหลือ')).toBe('10');
    expect(dataRows()).toHaveLength(3);
  });

  it('คลัง: แสดงตัวกรองเมื่อมีหลายคลัง และกรองยอด/แถวตามคลังที่เลือก (แถวไม่ระบุคลังนับทุกคลัง)', async () => {
    h.warehouses = [{ id: 'W1', name: 'คลังหลัก' }, { id: 'W2', name: 'คลังสำรอง' }];
    h.tx.P1 = [
      issue('T1', 'P1', -3, '01', 'REQ-001', { warehouse_id: 'W1' }),
      { id: 'T2', part_id: 'P1', transaction_type: 'return', quantity_delta: 1, created_at: '2026-12-02T09:00:00Z', reference_no: 'RET-001', warehouse_id: 'W2' },
      issue('T3', 'P1', -2, '03', 'REQ-002', { warehouse_id: 'W1' }),
    ];
    h.balances.P1 = [bal('P1', 6, 1, { warehouse_id: 'W1' }), bal('P1', 4, 0, { warehouse_id: 'W2' })];
    await open();
    expect(card('คงเหลือ')).toBe('10');
    const select = screen.getByRole('combobox', { name: /คลัง/ });
    fireEvent.change(select, { target: { value: 'W1' } });
    expect(dataRows().map((tr) => cell(tr, 'เลขที่อ้างอิง'))).toEqual(['REQ-001', 'REQ-002']);
    expect(card('ยอดยกมา')).toBe('11');
    expect(card('คงเหลือ')).toBe('6');
    expect(screen.getByText(/คลังหลัก/, { selector: 'small' })).toBeTruthy();
  });

  it('มีคลังเดียว → ไม่แสดงตัวกรองคลัง', async () => {
    h.warehouses = [{ id: 'W1', name: 'คลังหลัก' }];
    h.tx.P1 = TX_P1().map((r) => ({ ...r, warehouse_id: 'W1' }));
    h.balances.P1 = [bal('P1', 10, 0, { warehouse_id: 'W1' })];
    await open();
    expect(screen.queryByRole('combobox', { name: /คลัง/ })).toBeNull();
  });
});

describe('StockCardPage: เปลี่ยนสินค้าเร็ว ๆ (คำตอบเก่ามาช้า)', () => {
  it('คำตอบของสินค้าเก่าที่มาถึงทีหลังต้องไม่เขียนทับสินค้าที่เลือกล่าสุด', async () => {
    let release;
    h.gates.P1 = new Promise((resolve) => { release = resolve; });
    await ready();
    fireEvent.change(partSelect(), { target: { value: 'P1' } });
    fireEvent.change(partSelect(), { target: { value: 'P2' } });
    await screen.findByText(/CS-BE0010002 · /);
    await loadingGone();
    expect(card('คงเหลือ')).toBe('36');
    release();
    await settle();
    expect(screen.getByText(/CS-BE0010002 · /)).toBeTruthy();
    expect(card('คงเหลือ')).toBe('36');
    expect(dataRows().map((tr) => cell(tr, 'เลขที่อ้างอิง'))).toEqual(['REQ-P2']);
  });

  it('คำตอบเก่ามาก่อนคำตอบใหม่ → ยังขึ้น "กำลังโหลด" จนกว่าสินค้าล่าสุดจะเสร็จ', async () => {
    let releaseP2;
    h.gates.P2 = new Promise((resolve) => { releaseP2 = resolve; });
    await ready();
    fireEvent.change(partSelect(), { target: { value: 'P2' } });
    fireEvent.change(partSelect(), { target: { value: 'P1' } });
    await screen.findByText(/CS-BE0010001 · /);
    await loadingGone();
    releaseP2();
    await settle();
    expect(card('คงเหลือ')).toBe('10');
    expect(dataRows()).toHaveLength(3);
  });

  it('คำตอบเก่าเสร็จก่อนขณะที่สินค้าล่าสุดยังโหลดอยู่ → ต้องยังขึ้น "กำลังโหลด" (คำตอบเก่าห้ามปิดสถานะโหลด)', async () => {
    let releaseP2;
    h.gates.P2 = new Promise((resolve) => { releaseP2 = resolve; });
    await ready();
    fireEvent.change(partSelect(), { target: { value: 'P1' } });
    fireEvent.change(partSelect(), { target: { value: 'P2' } });
    await settle(); // P1 (ไม่มีตัวหน่วง) เสร็จไปแล้ว แต่ P2 ยังรออยู่
    expect(screen.getByText('กำลังโหลดสต็อคการ์ด...')).toBeTruthy();
    expect(view.container.querySelector('td[data-label="เลขที่อ้างอิง"]')).toBeNull(); // ยังไม่มีแถวข้อมูล
    releaseP2();
    await loadingGone();
    expect(dataRows().map((tr) => cell(tr, 'เลขที่อ้างอิง'))).toEqual(['REQ-P2']);
  });

  it('เลือกสินค้าแล้วล้างตัวเลือกก่อนโหลดเสร็จ → ข้อผิดพลาดของสินค้าเก่าที่มาช้าต้องไม่โผล่ขึ้นมา', async () => {
    let release;
    h.gates.P1 = new Promise((resolve) => { release = resolve; });
    h.txError = new Error('late failure');
    await ready();
    fireEvent.change(partSelect(), { target: { value: 'P1' } });
    fireEvent.change(partSelect(), { target: { value: '' } });
    release();
    await settle();
    expect(screen.queryByText(/โหลดสต็อคการ์ดไม่สำเร็จ/)).toBeNull();
    expect(screen.getByText('เลือกสินค้าเพื่อดูสต็อคการ์ด')).toBeTruthy();
  });

  it('ระหว่างโหลดสินค้าใหม่ การ์ดสรุปต้องไม่แสดงตัวเลขของสินค้าตัวก่อนหน้า', async () => {
    await open();
    expect(card('คงเหลือ')).toBe('10');
    let release;
    h.gates.P2 = new Promise((resolve) => { release = resolve; });
    fireEvent.change(partSelect(), { target: { value: 'P2' } });
    await screen.findByText(/CS-BE0010002 · /);
    expect(screen.getByText('กำลังโหลดสต็อคการ์ด...')).toBeTruthy();
    expect(card('ยอดยกมา')).not.toBe('14');
    expect(card('รับเข้ารวม')).toBe('+0');
    expect(card('จ่ายออกรวม')).toBe('-0');
    expect(card('คงเหลือ')).not.toBe('10');
    release();
    await loadingGone();
    expect(card('คงเหลือ')).toBe('36');
  });

  it('เลือกสินค้าแล้วเปลี่ยนใจกลับเป็นว่างระหว่างโหลด → ไม่ค้าง "กำลังโหลด" และไม่โผล่ข้อมูลทีหลัง', async () => {
    let release;
    h.gates.P1 = new Promise((resolve) => { release = resolve; });
    await ready();
    fireEvent.change(partSelect(), { target: { value: 'P1' } });
    fireEvent.change(partSelect(), { target: { value: '' } });
    release();
    await settle();
    expect(screen.queryByText('กำลังโหลดสต็อคการ์ด...')).toBeNull();
    expect(screen.getByText('เลือกสินค้าเพื่อดูสต็อคการ์ด')).toBeTruthy();
    fireEvent.change(partSelect(), { target: { value: 'P2' } });
    await screen.findByText(/CS-BE0010002 · /);
    await loadingGone();
    expect(dataRows().map((tr) => cell(tr, 'เลขที่อ้างอิง'))).toEqual(['REQ-P2']);
  });
});

describe('StockCardPage: แก้ไขช่องรายการ / หมายเหตุ', () => {
  it('แก้ชื่อรายการ: ตัดช่องว่าง บันทึกแล้วแสดงชื่อใหม่ในแถวนั้น', async () => {
    await open();
    fireEvent.click(pencil('แก้ไขช่องรายการ', 0));
    const input = view.container.querySelector('.sc-edit input');
    expect(input.value).toBe('เบิกซ่อมเครื่อง');
    fireEvent.change(input, { target: { value: '  เบิกไปห้องช่าง  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(h.updateLabel).toHaveBeenCalledWith('T1', 'เบิกไปห้องช่าง'));
    await waitFor(() => expect(rowLabels()[0]).toBe('เบิกไปห้องช่าง'));
    expect(view.container.querySelector('.sc-edit')).toBeNull();
  });

  it('Escape/ยกเลิกไม่บันทึก · ล้างข้อความแล้วบันทึก → โหลดการ์ดใหม่เพื่อกลับไปใช้ค่าอัตโนมัติ', async () => {
    await open();
    fireEvent.click(pencil('แก้ไขช่องรายการ', 0));
    fireEvent.keyDown(view.container.querySelector('.sc-edit input'), { key: 'Escape' });
    expect(h.updateLabel).not.toHaveBeenCalled();
    expect(view.container.querySelector('.sc-edit')).toBeNull();
    h.tx.P1[0].list_label = ''; // ฐานข้อมูลหลังล้างชื่อ: โหลดใหม่จะได้ค่าว่าง
    fireEvent.click(pencil('แก้ไขช่องรายการ', 0));
    const input = view.container.querySelector('.sc-edit input');
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(h.updateLabel).toHaveBeenCalledWith('T1', ''));
    await waitFor(() => expect(rowLabels()[0]).toBe(TYPE_LABELS.issue || 'ตัดสต็อก'));
  });

  it('บันทึกชื่อรายการพลาด → แจ้ง error คงช่องแก้ไขไว้ให้ลองใหม่', async () => {
    h.updateLabel.mockRejectedValueOnce(new Error('ไม่มีสิทธิ์'));
    await open();
    fireEvent.click(pencil('แก้ไขช่องรายการ', 1));
    fireEvent.keyDown(view.container.querySelector('.sc-edit input'), { key: 'Enter' });
    expect(await screen.findByText(/แก้ไขช่องรายการไม่สำเร็จ: ไม่มีสิทธิ์/)).toBeTruthy();
    expect(view.container.querySelector('.sc-edit')).toBeTruthy();
  });

  it('แก้หมายเหตุ: ค่าเริ่มต้นว่างเมื่อเป็น N/A, บันทึกแล้วแสดงค่าใหม่', async () => {
    await open();
    fireEvent.click(pencil('แก้ไขหมายเหตุ', 1));
    const input = view.container.querySelector('.sc-edit input');
    expect(input.value).toBe('');
    fireEvent.change(input, { target: { value: ' รับคืนจากช่าง ' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
    await waitFor(() => expect(h.updateNote).toHaveBeenCalledWith('T2', 'รับคืนจากช่าง'));
    await waitFor(() => expect(cell(dataRows()[1], 'หมายเหตุ')).toBe('รับคืนจากช่าง'));
  });
});

describe('StockCardPage: ลบแถว', () => {
  it('ยกเลิกยืนยัน → ไม่ลบ · ยืนยัน → ซ่อนแถวนั้นออกจากการ์ด', async () => {
    await open();
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(pencil('ลบแถวนี้ออกจากสต็อคการ์ด', 0));
    expect(h.deleteRow).not.toHaveBeenCalled();
    expect(dataRows()).toHaveLength(3);
    fireEvent.click(pencil('ลบแถวนี้ออกจากสต็อคการ์ด', 0));
    await waitFor(() => expect(h.deleteRow).toHaveBeenCalledWith('T1'));
    await waitFor(() => expect(dataRows()).toHaveLength(2));
  });

  it('ผลนับที่ยอดตรง (count_record) ใช้ hideCountRecord แทน · ลบพลาดแจ้ง error และคงแถวไว้', async () => {
    h.countRecords.P1 = [{ id: 'CR1', part_id: 'P1', transaction_type: 'adjust', quantity_delta: 0, count_record: true, created_at: '2026-12-06T09:00:00Z', reference_no: 'CNT-9', note: 'นับสต็อกประจำงวด: นับตรง (ระบบ 10 นับได้ 10)' }];
    await open();
    const idx = dataRows().findIndex((tr) => cell(tr, 'เลขที่อ้างอิง') === 'CNT-9');
    h.hideCountRecord.mockRejectedValueOnce(new Error('hide fail'));
    fireEvent.click(pencil('ลบแถวนี้ออกจากสต็อคการ์ด', idx));
    expect(await screen.findByText(/ลบแถวไม่สำเร็จ: hide fail/)).toBeTruthy();
    expect(dataRows()).toHaveLength(4);
    fireEvent.click(pencil('ลบแถวนี้ออกจากสต็อคการ์ด', idx));
    await waitFor(() => expect(h.hideCountRecord).toHaveBeenLastCalledWith('CR1'));
    expect(h.deleteRow).not.toHaveBeenCalled();
    await waitFor(() => expect(dataRows()).toHaveLength(3));
  });

  it('แก้แถวนับสต็อก: เปิดฟอร์มพร้อมค่าเดิม บันทึกแล้วโหลดการ์ดใหม่ · พลาดแจ้ง error', async () => {
    h.tx.P1 = [...TX_P1(), { id: 'C1', part_id: 'P1', transaction_type: 'adjust', quantity_delta: 0, created_at: '2026-12-05T09:00:00Z', reference_no: 'CNT-1', note: 'นับสต็อกประจำงวด: ตรวจนับประจำปี (ระบบ 10 นับได้ 10)' }];
    await open();
    fireEvent.click(pencil('แก้ไขแถวนับสต็อก'));
    expect(screen.getByText('แก้ไขแถวนับสต็อก', { selector: 'strong' })).toBeTruthy();
    expect(screen.getByLabelText('รายการ').value).toBe('ตรวจนับประจำปี');
    h.updateCountRow.mockRejectedValueOnce(new Error('นับไม่ได้'));
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกการแก้ไข' }));
    expect(await screen.findByText(/แก้ไขแถวนับสต็อกไม่สำเร็จ: นับไม่ได้/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('รายการ'), { target: { value: 'ตรวจนับสิ้นปี' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกการแก้ไข' }));
    await waitFor(() => expect(h.updateCountRow).toHaveBeenLastCalledWith('C1', expect.objectContaining({ id: 'C1', list_label: 'ตรวจนับสิ้นปี', isRecord: false }), false));
    await waitFor(() => expect(screen.queryByText('แก้ไขแถวนับสต็อก', { selector: 'strong' })).toBeNull());
  });
});

describe('StockCardPage: บรรทัดเพิ่มเติมและยอดยกมาที่แก้เอง', () => {
  const EXTRA = { id: 'E1', row_date: '2026-12-06', list_label: 'ยอดนำเข้าจากระบบเก่า', reference_no: 'OLD-1', qty_in: '4', qty_out: null, balance: '', performer_name: '', note: 'หมายเหตุเสริม' };

  it('บรรทัดเพิ่ม: ต่อท้ายตาราง คำนวณคงเหลือต่อจากยอดจริง และรวมในรับเข้ารวม/คงเหลือบนการ์ด', async () => {
    h.extra.P1 = [EXTRA];
    await open();
    const last = view.container.querySelector('tr.sc-extra');
    expect(cell(last, 'รายการ')).toBe('ยอดนำเข้าจากระบบเก่า');
    expect(cell(last, 'คงเหลือ')).toBe('14');
    expect(last.classList.contains('sc-recv')).toBe(true);
    expect(card('รับเข้ารวม')).toBe('+5');
    expect(card('คงเหลือ')).toBe('14');
  });

  it('เพิ่มบรรทัด: ส่งค่าในฟอร์มให้ addExtraRow แล้วแสดงต่อท้าย · พลาดแจ้ง error คงฟอร์มไว้', async () => {
    h.addExtraRow.mockRejectedValueOnce(new Error('กรุณากรอกข้อมูลอย่างน้อย 1 ช่อง'));
    await open();
    fireEvent.click(screen.getByRole('button', { name: /เพิ่มบรรทัดล่าง/ }));
    fireEvent.change(screen.getByLabelText('รายการ'), { target: { value: 'ของแถม' } });
    fireEvent.change(screen.getByLabelText('รับเข้า'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'เพิ่มบรรทัด' }));
    expect(await screen.findByText(/บันทึกบรรทัดเพิ่มไม่สำเร็จ: กรุณากรอกข้อมูลอย่างน้อย 1 ช่อง/)).toBeTruthy();
    h.addExtraRow.mockResolvedValueOnce({ id: 'E9', row_date: null, list_label: 'ของแถม', reference_no: '', qty_in: '2', qty_out: null, balance: '', performer_name: '', note: '' });
    fireEvent.click(screen.getByRole('button', { name: 'เพิ่มบรรทัด' }));
    await waitFor(() => expect(h.addExtraRow).toHaveBeenLastCalledWith('P1', expect.objectContaining({ list_label: 'ของแถม', qty_in: '2' })));
    await waitFor(() => expect(view.container.querySelector('tr.sc-extra')).toBeTruthy());
    expect(card('รับเข้ารวม')).toBe('+3');
    expect(screen.getByRole('button', { name: /เพิ่มบรรทัดล่าง/ })).toBeTruthy();
  });

  it('แก้บรรทัดเพิ่ม: ฟอร์มมีค่าเดิม บันทึกผ่าน updateExtraRow · ลบต้องยืนยัน', async () => {
    h.extra.P1 = [EXTRA];
    h.updateExtraRow.mockResolvedValue({ ...EXTRA, list_label: 'แก้แล้ว' });
    await open();
    fireEvent.click(pencil('แก้ไขบรรทัดนี้'));
    expect(screen.getByLabelText('รายการ').value).toBe('ยอดนำเข้าจากระบบเก่า');
    fireEvent.change(screen.getByLabelText('รายการ'), { target: { value: 'แก้แล้ว' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกการแก้ไข' }));
    await waitFor(() => expect(h.updateExtraRow).toHaveBeenCalledWith('E1', expect.objectContaining({ id: 'E1', list_label: 'แก้แล้ว' })));
    await waitFor(() => expect(cell(view.container.querySelector('tr.sc-extra'), 'รายการ')).toBe('แก้แล้ว'));
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(pencil('ลบบรรทัดนี้'));
    expect(h.deleteExtraRow).not.toHaveBeenCalled();
    fireEvent.click(pencil('ลบบรรทัดนี้'));
    await waitFor(() => expect(h.deleteExtraRow).toHaveBeenCalledWith('E1'));
    await waitFor(() => expect(view.container.querySelector('tr.sc-extra')).toBeNull());
  });

  it('แก้ยอดยกมา: คำนวณยอดคงเหลือต่อจากค่าที่ตั้ง · "ใช้ค่าอัตโนมัติ" ล้างกลับ', async () => {
    await open();
    fireEvent.click(pencil('แก้ไขยอดยกมา'));
    const input = within(openingRow()).getByRole('spinbutton');
    expect(input.value).toBe('14');
    fireEvent.change(input, { target: { value: '20' } });
    fireEvent.click(within(openingRow()).getByRole('button', { name: 'บันทึก' }));
    await waitFor(() => expect(h.saveOpening).toHaveBeenCalledWith('P1', '20'));
    await waitFor(() => expect(card('ยอดยกมา')).toBe('20'));
    expect(dataRows().map((tr) => cell(tr, 'คงเหลือ'))).toEqual(['17', '18', '16']);
    expect(card('คงเหลือ')).toBe('16');
    fireEvent.click(pencil('แก้ไขยอดยกมา'));
    fireEvent.click(screen.getByRole('button', { name: 'ใช้ค่าอัตโนมัติ' }));
    await waitFor(() => expect(h.saveOpening).toHaveBeenLastCalledWith('P1', null));
    await waitFor(() => expect(card('ยอดยกมา')).toBe('14'));
  });

  it('ยอดยกมาที่เคยแก้ไว้ถูกโหลดกลับมาใช้ · บันทึกพลาดแจ้ง error', async () => {
    h.opening.P1 = 30;
    await open();
    expect(card('ยอดยกมา')).toBe('30');
    h.saveOpening.mockRejectedValueOnce(new Error('ห้ามแก้'));
    fireEvent.click(pencil('แก้ไขยอดยกมา'));
    fireEvent.click(within(openingRow()).getByRole('button', { name: 'บันทึก' }));
    expect(await screen.findByText(/แก้ไขยอดยกมาไม่สำเร็จ: ห้ามแก้/)).toBeTruthy();
    expect(card('ยอดยกมา')).toBe('30');
  });
});

describe('StockCardPage: Min / Max Level', () => {
  const minInput = () => screen.getByLabelText('Min Level');
  const maxInput = () => screen.getByLabelText('Max Level');

  it('แสดงค่าปัจจุบัน (ไม่มี = ว่าง) และยังไม่มีปุ่มบันทึกจนกว่าจะแก้', async () => {
    await open();
    expect([minInput().value, maxInput().value]).toEqual(['5', '20']);
    expect(screen.queryByRole('button', { name: 'บันทึก' })).toBeNull();
    cleanup();
    await open('P2', 'CS-BE0010002');
    expect([minInput().value, maxInput().value]).toEqual(['', '']);
  });

  it('บันทึก: ส่งค่าให้ updatePartLevels แล้วแสดงข้อความ "บันทึก Min / Max Level แล้ว" ค้างไว้ให้เห็น', async () => {
    await open();
    const loadsBefore = h.txCalls;
    fireEvent.change(minInput(), { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
    await waitFor(() => expect(h.updateLevels).toHaveBeenCalledWith('P1', '6', '20'));
    expect(await screen.findByText('บันทึก Min / Max Level แล้ว')).toBeTruthy();
    await settle(); // รอให้ effect หลังอัปเดตสินค้าทำงานครบ ข้อความต้องยังอยู่
    expect(screen.getByText('บันทึก Min / Max Level แล้ว')).toBeTruthy();
    expect(minInput().value).toBe('6');
    expect(screen.queryByRole('button', { name: 'บันทึก' })).toBeNull();
    expect(h.txCalls).toBe(loadsBefore); // แก้แค่ Min/Max ไม่ต้องโหลดความเคลื่อนไหวใหม่
  });

  it('Enter บันทึก · Escape คืนค่าเดิม · บันทึกพลาดแสดงข้อความสีแดงและคงค่าที่พิมพ์', async () => {
    await open();
    fireEvent.change(maxInput(), { target: { value: '50' } });
    fireEvent.keyDown(maxInput(), { key: 'Escape' });
    expect(maxInput().value).toBe('20');
    h.updateLevels.mockRejectedValueOnce(new Error('Max Level ต้องไม่น้อยกว่า Min Level'));
    fireEvent.change(maxInput(), { target: { value: '1' } });
    fireEvent.keyDown(maxInput(), { key: 'Enter' });
    const msg = await screen.findByText(/บันทึกไม่สำเร็จ: Max Level ต้องไม่น้อยกว่า Min Level/);
    expect(msg.style.color).toBe('rgb(185, 28, 28)');
    expect(maxInput().value).toBe('1');
  });
});

describe('StockCardPage: ส่งออก', () => {
  it('PDF / Excel ของสินค้า: ส่งสินค้า แถว (รวมบรรทัดเพิ่ม) ชื่อผู้ทำรายการ และสรุปตัวเลขให้ตัวส่งออก', async () => {
    h.extra.P1 = [{ id: 'E1', row_date: '2026-12-06', list_label: 'เสริม', reference_no: '', qty_in: '4', qty_out: null, balance: '', performer_name: '', note: '' }];
    await open();
    fireEvent.click(screen.getByRole('button', { name: /ดาวน์โหลด PDF/ }));
    await waitFor(() => expect(h.exportCardPdf).toHaveBeenCalledTimes(1));
    const args = h.exportCardPdf.mock.calls[0][0];
    expect(args.part.id).toBe('P1');
    expect(args.rows).toHaveLength(4);
    expect(args.rows[3]).toMatchObject({ extra: true, list_label: 'เสริม' });
    expect(args.names).toEqual({ U1: 'สมชาย' });
    expect(args.summary).toEqual({ opening: 14, totalIn: 5, totalOut: 5, closing: 14, reserved: 2, onHand: 10 });
    fireEvent.click(screen.getByRole('button', { name: /ดาวน์โหลด Excel/ }));
    await waitFor(() => expect(h.exportCardXlsx).toHaveBeenCalledTimes(1));
    expect(h.exportCardXlsx.mock.calls[0][0].summary).toEqual(args.summary);
  });

  it('ส่งออกสินค้าพลาด → แจ้ง error แล้วกดใหม่ได้', async () => {
    h.exportCardPdf.mockRejectedValueOnce(new Error('PDF พัง'));
    await open();
    fireEvent.click(screen.getByRole('button', { name: /ดาวน์โหลด PDF/ }));
    expect(await screen.findByText('PDF พัง')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: /ดาวน์โหลด PDF/ }).disabled).toBe(false));
    h.exportCardXlsx.mockRejectedValueOnce(new Error('Excel พัง'));
    fireEvent.click(screen.getByRole('button', { name: /ดาวน์โหลด Excel/ }));
    expect(await screen.findByText('Excel พัง')).toBeTruthy();
  });

  it('ส่งออกสินค้าทั้งหมด: ทุกประเภทเมื่อไม่ได้เลือก · เฉพาะประเภทที่เลือก · ไม่มีสินค้าแจ้งข้อความ', async () => {
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /ส่งออกรายการสินค้าทั้งหมด PDF/ }));
    await waitFor(() => expect(h.exportAllPdf).toHaveBeenCalledTimes(1));
    expect(h.exportAllPdf.mock.calls[0][0]).toMatchObject({ categoryLabel: '', stockMap: {} });
    expect(h.exportAllPdf.mock.calls[0][0].parts).toHaveLength(3);
    fireEvent.change(categorySelect(), { target: { value: 'EL-SW' } });
    fireEvent.click(screen.getByRole('button', { name: /ส่งออกรายการสินค้าทั้งหมด Excel/ }));
    await waitFor(() => expect(h.exportAllXlsx).toHaveBeenCalledTimes(1));
    expect(h.exportAllXlsx.mock.calls[0][0].parts.map((p) => p.id)).toEqual(['P3']);
    expect(h.exportAllXlsx.mock.calls[0][0].categoryLabel).toBe('EL-SW');
    cleanup();
    h.parts = [];
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /ส่งออกรายการสินค้าทั้งหมด PDF/ }));
    expect(await screen.findByText('ไม่มีสินค้าให้ส่งออก')).toBeTruthy();
  });

  it('ส่งออกทั้งหมดพลาด (โหลดยอดไม่ได้) → แจ้ง error และปุ่มกลับมากดได้', async () => {
    h.loadStockByPart.mockRejectedValueOnce(new Error('โหลดยอดไม่สำเร็จ'));
    await ready();
    const btn = () => screen.getByRole('button', { name: /ส่งออกรายการสินค้าทั้งหมด PDF/ });
    fireEvent.click(btn());
    expect(await screen.findByText('โหลดยอดไม่สำเร็จ')).toBeTruthy();
    await waitFor(() => expect(btn().disabled).toBe(false));
    expect(h.exportAllPdf).not.toHaveBeenCalled();
  });
});
