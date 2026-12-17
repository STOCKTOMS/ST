import { beforeEach, describe, expect, it, vi } from 'vitest';

// ทดสอบ exportStockCardXlsx / exportAllProductsXlsx / buildAllProductsWorkbook ของ exportForms.js
// จำลอง loadStockCards (ไม่แตะฐานข้อมูล), saveWorkbook (ไม่ดาวน์โหลดจริง) และ localYmd (ชื่อไฟล์คงที่)
// ไม่แก้โค้ดในไฟล์ที่ทดสอบ

const h = vi.hoisted(() => ({
  saved: [],
  loadStockCards: vi.fn(),
}));

vi.mock('../core/supabase.js', () => ({ supabase: { from: () => ({}), rpc: async () => ({}) } }));

vi.mock('../core/localDate.js', () => ({ localYmd: () => '2026-12-17' }));

vi.mock('./excel.js', async (importOriginal) => ({
  ...(await importOriginal()),
  saveWorkbook: async (wb, name) => { h.saved.push({ wb, name }); },
}));

vi.mock('../stock/stockCards.js', () => ({
  loadStockCards: (...args) => h.loadStockCards(...args),
}));

import {
  buildAllProductsWorkbook,
  exportAllProductsXlsx,
  exportStockCardXlsx,
} from './exportForms.js';

// ตำแหน่งในชีตตามแบบฟอร์ม: หน้าแรกเริ่มที่แถว 1, แถวข้อมูลเริ่มที่แถว 6 (แถวแรก = ยอดยกมา),
// แถว Min/Max อยู่ที่แถว 21, แต่ละหน้าสูง 22 แถว, หนึ่งหน้าใส่ได้ 15 แถว (รวมยอดยกมา)
const DATA_ROW = 6;
const MINMAX_ROW = 21;
const PAGE_HEIGHT = 22;

const card = (code, { n = 2, min = 1, max = 9 } = {}) => ({
  part: { id: `id-${code}`, part_name: `สินค้า ${code}`, part_code: code, unit: 'ตัว', min_stock: min, max_stock: max },
  rows: Array.from({ length: n }, (_, i) => ({
    transaction_type: 'issue',
    created_at: '2026-12-01T03:00:00Z',
    qtyOut: 1,
    qtyIn: 0,
    balanceAfter: 9 - i,
    reference_no: `REQ-${i + 1}`,
  })),
  summary: { opening: 10 },
  typeLabels: { issue: 'จ่ายของ' },
  names: {},
});

const cellText = (ws, r, c) => {
  const v = ws.getCell(r, c).value;
  if (v && typeof v === 'object' && Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
  return v;
};

const allTexts = (wb) => wb.worksheets.flatMap((ws) => {
  const out = [];
  ws.eachRow((row) => row.eachCell((cell) => out.push(String(cellText(ws, cell.row, cell.col) ?? ''))));
  return out;
});

beforeEach(() => {
  h.saved.length = 0;
  h.loadStockCards.mockReset();
});

/* ---------------------------- exportStockCardXlsx ---------------------------- */
describe('exportStockCardXlsx', () => {
  it('บันทึกไฟล์ชื่อ สต็อคการ์ด-<รหัสสินค้า> หนึ่งไฟล์ และไม่โหลดข้อมูลซ้ำจากฐานข้อมูล', async () => {
    await exportStockCardXlsx(card('A-1'));
    expect(h.saved).toHaveLength(1);
    expect(h.saved[0].name).toBe('สต็อคการ์ด-A-1');
    expect(h.loadStockCards).not.toHaveBeenCalled();
  });

  it('ชีต "Stock Card" มีชื่อ/รหัส/หน่วยสินค้า ยอดยกมา และรายการเคลื่อนไหวตามข้อมูลที่ส่งเข้ามา', async () => {
    await exportStockCardXlsx(card('A-1'));
    const ws = h.saved[0].wb.getWorksheet('Stock Card');
    expect(ws).toBeTruthy();
    expect(cellText(ws, 1, 7)).toBe('หน้า/ Page : 1/1');
    expect(cellText(ws, 2, 2)).toBe('สินค้า A-1');
    expect(cellText(ws, 2, 6)).toBe('A-1');
    expect(cellText(ws, 2, 7)).toContain('ตัว');

    // แถวแรกของข้อมูล = ยอดยกมา
    expect(cellText(ws, DATA_ROW, 2)).toBe('ยอดยกมา');
    expect(cellText(ws, DATA_ROW, 6)).toBe(10);
    // แถวถัดมา = รายการจ่ายของ: ช่องจ่ายออกมียอด ช่องรับเข้าไม่มีข้อมูลเป็น N/A
    expect(cellText(ws, DATA_ROW + 1, 2)).toBe('จ่ายของ');
    expect(cellText(ws, DATA_ROW + 1, 3)).toBe('REQ-1');
    expect(cellText(ws, DATA_ROW + 1, 4)).toBe('N/A');
    expect(cellText(ws, DATA_ROW + 1, 5)).toBe(1);
    expect(cellText(ws, DATA_ROW + 1, 6)).toBe(9);
    expect(cellText(ws, DATA_ROW + 2, 6)).toBe(8);
  });

  it('แสดง Min/Max Level ตามที่ตั้งไว้ และเป็น N/A เมื่อไม่ได้ตั้ง', async () => {
    await exportStockCardXlsx(card('A-1', { min: 3, max: 20 }));
    let ws = h.saved[0].wb.getWorksheet('Stock Card');
    expect(cellText(ws, MINMAX_ROW, 5)).toBe(3);
    expect(cellText(ws, MINMAX_ROW, 7)).toBe(20);

    h.saved.length = 0;
    await exportStockCardXlsx(card('B-2', { min: 0, max: null }));
    ws = h.saved[0].wb.getWorksheet('Stock Card');
    expect(cellText(ws, MINMAX_ROW, 5)).toBe('N/A');
    expect(cellText(ws, MINMAX_ROW, 7)).toBe('N/A');
  });

  it('สินค้าที่ไม่มีรายการเคลื่อนไหวยังออกเป็น 1 หน้า มีแต่ยอดยกมา', async () => {
    await exportStockCardXlsx(card('A-1', { n: 0 }));
    const ws = h.saved[0].wb.getWorksheet('Stock Card');
    expect(cellText(ws, 1, 7)).toBe('หน้า/ Page : 1/1');
    expect(cellText(ws, DATA_ROW, 2)).toBe('ยอดยกมา');
    expect(cellText(ws, DATA_ROW + 1, 2)).toBe('');
  });

  it('รายการเกิน 15 แถว (รวมยอดยกมา) ขึ้นหน้าที่ 2 และใส่ตัวแบ่งหน้า', async () => {
    await exportStockCardXlsx(card('A-1', { n: 15 })); // ยอดยกมา 1 + 15 = 16 แถว → 2 หน้า
    const ws = h.saved[0].wb.getWorksheet('Stock Card');
    expect(cellText(ws, 1, 7)).toBe('หน้า/ Page : 1/2');
    expect(cellText(ws, 1 + PAGE_HEIGHT, 7)).toBe('หน้า/ Page : 2/2');
    // แถวที่ 16 ไปอยู่แถวแรกของหน้า 2
    expect(cellText(ws, 1 + PAGE_HEIGHT + 5, 3)).toBe('REQ-15');
    expect(ws.rowBreaks?.length ?? 0).toBeGreaterThanOrEqual(1);
  });

  it('รายการพอดี 15 แถว (รวมยอดยกมา) ยังอยู่หน้าเดียว', async () => {
    await exportStockCardXlsx(card('A-1', { n: 14 }));
    const ws = h.saved[0].wb.getWorksheet('Stock Card');
    expect(cellText(ws, 1, 7)).toBe('หน้า/ Page : 1/1');
    expect(cellText(ws, 1 + PAGE_HEIGHT, 7)).toBeNull();
  });

  it('ข้อความที่ขึ้นต้นด้วยเครื่องหมายสูตรถูกกัน formula injection', async () => {
    const c = card('A-1');
    c.part.part_name = '=HYPERLINK("http://x")';
    await exportStockCardXlsx(c);
    const ws = h.saved[0].wb.getWorksheet('Stock Card');
    expect(String(cellText(ws, 2, 2)).startsWith("'=")).toBe(true);
  });

  it('ไม่ส่งข้อมูลมา (ไม่มี part) → throw และไม่บันทึกไฟล์', async () => {
    await expect(exportStockCardXlsx({ rows: [], summary: { opening: 0 } })).rejects.toThrow();
    expect(h.saved).toHaveLength(0);
  });
});

/* ---------------------------- buildAllProductsWorkbook ---------------------------- */
describe('buildAllProductsWorkbook', () => {
  it('ส่ง parts / stockMap / onProgress ให้ loadStockCards ตามที่รับมา', async () => {
    h.loadStockCards.mockResolvedValue([card('A-1')]);
    const parts = [{ id: 'p1' }];
    const stockMap = { p1: { onHand: 5 } };
    const onProgress = vi.fn();
    await buildAllProductsWorkbook({ parts, stockMap, onProgress });
    expect(h.loadStockCards).toHaveBeenCalledTimes(1);
    expect(h.loadStockCards).toHaveBeenCalledWith(parts, stockMap, onProgress);
  });

  it('รวมทุกสินค้าในชีตเดียว สินค้าละอย่างน้อย 1 หน้า (หน้าละ 22 แถว) และรายงานความคืบหน้าขั้น build ครบ', async () => {
    h.loadStockCards.mockResolvedValue([card('A-1'), card('B-2', { n: 15 }), card('C-3')]);
    const seen = [];
    const wb = await buildAllProductsWorkbook({ parts: [{}, {}, {}], stockMap: {}, onProgress: (p) => seen.push(p) });
    expect(wb.worksheets).toHaveLength(1);
    const ws = wb.worksheets[0];
    // A-1 = หน้า 1, B-2 = หน้า 2-3, C-3 = หน้า 4
    expect(cellText(ws, 2, 6)).toBe('A-1');
    expect(cellText(ws, 1 + PAGE_HEIGHT, 7)).toBe('หน้า/ Page : 1/2');
    expect(cellText(ws, 2 + PAGE_HEIGHT, 6)).toBe('B-2');
    expect(cellText(ws, 2 + PAGE_HEIGHT * 3, 6)).toBe('C-3');
    expect(seen.at(-1)).toEqual({ stage: 'build', done: 3, total: 3 });
  });

  it('ไม่มีสินค้า → ได้ workbook ว่างที่ไม่ล้ม', async () => {
    h.loadStockCards.mockResolvedValue([]);
    const wb = await buildAllProductsWorkbook({ parts: [], stockMap: {} });
    expect(allTexts(wb)).toEqual([]);
  });

  it('loadStockCards พลาด → ส่งต่อ error', async () => {
    h.loadStockCards.mockRejectedValue(new Error('โหลดไม่ได้'));
    await expect(buildAllProductsWorkbook({ parts: [{}], stockMap: {} })).rejects.toThrow('โหลดไม่ได้');
  });

  it('เรียกโดยไม่ส่ง argument (หรือส่ง {}) → ไม่ throw TypeError ใช้รายการสินค้าว่าง', async () => {
    h.loadStockCards.mockResolvedValue([]);
    await expect(buildAllProductsWorkbook()).resolves.toBeTruthy();
    expect(h.loadStockCards.mock.calls[0][0]).toEqual([]);
    await expect(buildAllProductsWorkbook({})).resolves.toBeTruthy();
    expect(h.loadStockCards.mock.calls[1][0]).toEqual([]);
  });
});

/* ---------------------------- exportAllProductsXlsx ---------------------------- */
describe('exportAllProductsXlsx', () => {
  it('บันทึกไฟล์ชื่อ สต็อคการ์ด-รายการสินค้าทั้งหมด-<วันที่> พร้อมเนื้อหาทุกสินค้า', async () => {
    h.loadStockCards.mockResolvedValue([card('A-1'), card('B-2')]);
    await exportAllProductsXlsx({ parts: [{}, {}], stockMap: {} });
    expect(h.saved).toHaveLength(1);
    expect(h.saved[0].name).toBe('สต็อคการ์ด-รายการสินค้าทั้งหมด-2026-12-17');
    const texts = allTexts(h.saved[0].wb).join('|');
    expect(texts).toContain('A-1');
    expect(texts).toContain('B-2');
  });

  it('รายงานขั้น save (1/1) เป็นอันสุดท้าย หลังสร้างไฟล์เสร็จและก่อนบันทึก', async () => {
    h.loadStockCards.mockResolvedValue([card('A-1')]);
    const order = [];
    const onProgress = (p) => order.push(p.stage);
    await exportAllProductsXlsx({ parts: [{}], stockMap: {}, onProgress });
    expect(order.at(-1)).toBe('save');
    expect(order.filter((s) => s === 'save')).toHaveLength(1);
    expect(order.indexOf('build')).toBeLessThan(order.indexOf('save'));
    expect(h.saved).toHaveLength(1);
  });

  it('ขั้น save ส่ง { done: 1, total: 1 }', async () => {
    h.loadStockCards.mockResolvedValue([card('A-1')]);
    const seen = [];
    await exportAllProductsXlsx({ parts: [{}], stockMap: {}, onProgress: (p) => seen.push(p) });
    expect(seen.at(-1)).toEqual({ stage: 'save', done: 1, total: 1 });
  });

  it('ไม่ส่ง onProgress ก็ทำงานได้', async () => {
    h.loadStockCards.mockResolvedValue([card('A-1')]);
    await expect(exportAllProductsXlsx({ parts: [{}], stockMap: {} })).resolves.toBeUndefined();
    expect(h.saved).toHaveLength(1);
  });

  it('เรียกโดยไม่ส่ง argument → ไม่ throw และบันทึกไฟล์ว่าง 1 ไฟล์', async () => {
    h.loadStockCards.mockResolvedValue([]);
    await expect(exportAllProductsXlsx()).resolves.toBeUndefined();
    expect(h.saved).toHaveLength(1);
  });

  it('โหลดข้อมูลพลาด → throw, ไม่บันทึกไฟล์ และไม่รายงานขั้น save', async () => {
    h.loadStockCards.mockRejectedValue(new Error('โหลดไม่ได้'));
    const onProgress = vi.fn();
    await expect(exportAllProductsXlsx({ parts: [{}], stockMap: {}, onProgress })).rejects.toThrow('โหลดไม่ได้');
    expect(h.saved).toHaveLength(0);
    expect(onProgress.mock.calls.some(([p]) => p.stage === 'save')).toBe(false);
  });
});
