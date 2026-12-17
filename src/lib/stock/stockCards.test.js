import { beforeEach, describe, expect, it, vi } from 'vitest';

// ฐานข้อมูลจำลอง: ตาราง → แถว, และ errors['ตาราง'] = ข้อผิดพลาดที่ให้คิวรีตารางนั้นตอบ
const db = { tables: {}, errors: {}, calls: [] };

vi.mock('../core/supabase.js', () => {
  function builder(table) {
    const state = { inFilter: null, range: null };
    const b = {
      select: () => b,
      order: () => b,
      in: (col, values) => { state.inFilter = [col, values]; return b; },
      range: (from, to) => { state.range = [from, to]; return b; },
      then(resolve, reject) {
        db.calls.push({ table, inFilter: state.inFilter, range: state.range });
        if (db.errors[table]) return Promise.resolve({ data: null, error: db.errors[table] }).then(resolve, reject);
        let rows = db.tables[table] ?? [];
        if (state.inFilter) rows = rows.filter((r) => state.inFilter[1].includes(r[state.inFilter[0]]));
        if (state.range) rows = rows.slice(state.range[0], state.range[1] + 1);
        return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
      },
    };
    return b;
  }
  return { supabase: { from: builder } };
});
// ไม่เกี่ยวกับสิ่งที่ทดสอบ: ไม่เติมเลขที่ใบเบิก และไม่ดึงคอมโพเนนต์ UI เข้ามา
vi.mock('./requestRefs.js', () => ({ applyRequestRefs: async (rows) => rows }));
vi.mock('../../components/stock/PartStockInfo.jsx', () => ({ TYPE_LABELS: { issue: 'เบิก' } }));

const {
  COUNT_NOTE_PREFIX, applyOpening, computeExtraBalances, countNote, countRecordToRow,
  isCardRow, isCountRow, loadStockCards, markCountRow, parseQty, progressText,
} = await import('./stockCards.js');

beforeEach(() => {
  db.tables = {};
  db.errors = {};
  db.calls = [];
});

const NOTE = countNote('ฝาครอบ', '10', '12', '2026-12-01');

describe('parseQty', () => {
  it.each([
    ['1,234.5', 1234.5], ['+3', 3], ['-2', -2], [' 7 ', 7], ['0', 0], [5, 5], ['0.25', 0.25],
  ])('%j → %j', (input, expected) => expect(parseQty(input)).toBe(expected));
  it.each(['', '   ', null, undefined, 'N/A', '1.', '.5', '1e3', '1 2', '--1'])('%j → null', (input) => {
    expect(parseQty(input)).toBeNull();
  });
});

describe('computeExtraBalances', () => {
  it('คำนวณต่อจากยอดเริ่มต้น: รับเข้าบวก จ่ายออกลบ', () => {
    expect(computeExtraBalances([{ qty_in: '10' }, { qty_out: '5' }], 100)).toEqual(['110', '105']);
  });
  it('กรอกคงเหลือเองเป็นตัวเลข → แสดงตามที่กรอกและใช้เป็นฐานของแถวถัดไป', () => {
    expect(computeExtraBalances([{ balance: '50' }, { qty_in: '1' }], 100)).toEqual(['50', '51']);
  });
  it('คงเหลือที่กรอกเองเป็นข้อความ (N/A) → แสดงตามนั้นและไม่เปลี่ยนยอดสะสม', () => {
    expect(computeExtraBalances([{ balance: 'N/A' }, { qty_in: '2' }], 10)).toEqual(['N/A', '12']);
  });
  it('ช่องจำนวนที่ไม่ใช่ตัวเลขข้ามไป แต่ถ้ามีช่องใดไม่ว่างยังแสดงยอด', () => {
    expect(computeExtraBalances([{ qty_in: 'N/A', qty_out: '1' }], 10)).toEqual(['9']);
    expect(computeExtraBalances([{ qty_in: 'N/A' }], 10)).toEqual(['10']);
  });
  it('แถวไม่มีจำนวนเลยแสดงว่าง และไม่กระทบยอด', () => {
    expect(computeExtraBalances([{}, { qty_in: '1' }], 5)).toEqual(['', '6']);
  });
  it('ปัดเศษทศนิยม 3 ตำแหน่งกัน 0.1+0.2', () => {
    expect(computeExtraBalances([{ qty_in: '0.1' }, { qty_in: '0.2' }], 0)).toEqual(['0.1', '0.3']);
  });
  it('ยอดเริ่มต้นไม่ใช่ตัวเลข ถือเป็น 0', () => {
    expect(computeExtraBalances([{ qty_in: '4' }], undefined)).toEqual(['4']);
    expect(computeExtraBalances([{ qty_in: '4' }], 'abc')).toEqual(['4']);
  });
});

describe('applyOpening', () => {
  it('คำนวณยอดก่อน/หลังต่อเนื่องจากยอดยกมา', () => {
    const out = applyOpening([{ delta: 5 }, { delta: -3 }], 10);
    expect(out.map((r) => [r.balanceBefore, r.balanceAfter])).toEqual([[10, 15], [15, 12]]);
  });
  it('แถวนับสต็อก: ยอดหลังนับ = จำนวนที่นับได้ แล้วแถวถัดไปคิดต่อจากนั้น (รวมนับได้ 0)', () => {
    const rows = [{ delta: 5 }, { count_row: true, count_qty: 20, delta: 0 }, { delta: 1 }, { count_row: true, count_qty: 0, delta: 0 }, { delta: 2 }];
    expect(applyOpening(rows, 10).map((r) => r.balanceAfter)).toEqual([15, 20, 21, 0, 2]);
  });
  it('count_row แต่ไม่มี count_qty → คิดตาม delta ปกติ', () => {
    expect(applyOpening([{ count_row: true, count_qty: null, delta: 3 }], 4)[0].balanceAfter).toBe(7);
  });
  it('ไม่แก้แถวเดิม และยอดยกมาไม่ใช่ตัวเลขถือเป็น 0', () => {
    const rows = [{ delta: 2 }];
    const out = applyOpening(rows, undefined);
    expect(out[0].balanceAfter).toBe(2);
    expect(rows[0]).toEqual({ delta: 2 });
  });
});

describe('countNote / isCountRow', () => {
  it('รูปแบบหมายเหตุมีวันที่นับเมื่อเป็นรูปแบบ YYYY-MM-DD เท่านั้น', () => {
    expect(countNote('A', '1', '2', '2026-12-01')).toBe(`${COUNT_NOTE_PREFIX}A (ระบบ 1 → นับได้ 2 · วันที่นับ 2026-12-01)`);
    expect(countNote('A', '1', '2', '1/12/2026')).toBe(`${COUNT_NOTE_PREFIX}A (ระบบ 1 → นับได้ 2)`);
    expect(countNote('A', '1', '2', null)).toBe(`${COUNT_NOTE_PREFIX}A (ระบบ 1 → นับได้ 2)`);
  });
  it('ต้องเป็น adjust/adjustment (ไม่สนตัวพิมพ์) และหมายเหตุขึ้นต้นด้วยคำนำหน้านับสต็อก', () => {
    expect(isCountRow({ transaction_type: 'adjust', note: NOTE })).toBe(true);
    expect(isCountRow({ transaction_type: 'ADJUSTMENT', note: NOTE })).toBe(true);
    expect(isCountRow({ transaction_type: 'issue', note: NOTE })).toBe(false);
    expect(isCountRow({ transaction_type: 'adjust', note: 'ปรับยอดทั่วไป' })).toBe(false);
    expect(isCountRow(null)).toBe(false);
  });
  it('orig_note มาก่อน note (แถวที่แก้หมายเหตุในการ์ดแล้วยังเป็นแถวนับ)', () => {
    expect(isCountRow({ transaction_type: 'adjust', orig_note: NOTE, note: 'แก้เป็นอย่างอื่น' })).toBe(true);
    expect(isCountRow({ transaction_type: 'adjust', orig_note: 'x', note: NOTE })).toBe(false);
  });
});

describe('isCardRow', () => {
  it('เบิก/คืน แสดงในการ์ด', () => {
    expect(isCardRow({ transaction_type: 'issue' })).toBe(true);
    expect(isCardRow({ transaction_type: 'Return' })).toBe(true);
  });
  it('รับเข้าแสดงเฉพาะที่เป็นรับคืนของ/ใบคืนเปล่า', () => {
    expect(isCardRow({ transaction_type: 'receive', note: 'รับคืนของ ใบคืน RT-1' })).toBe(true);
    expect(isCardRow({ transaction_type: 'receive', note: 'รับคืนของ (ใบคืนเปล่า)' })).toBe(true);
    expect(isCardRow({ transaction_type: 'receive', note: 'ใบคืนเปล่า' })).toBe(true);
    expect(isCardRow({ transaction_type: 'receive', note: 'รับเข้าจากซัพพลายเออร์' })).toBe(false);
  });
  it('ปรับยอดทั่วไปไม่แสดง แต่แถวนับสต็อกแสดง', () => {
    expect(isCardRow({ transaction_type: 'adjust', note: 'ปรับยอด' })).toBe(false);
    expect(isCardRow({ transaction_type: 'adjust', note: NOTE })).toBe(true);
  });
  it('card_hidden ซ่อนเสมอ แม้เป็นเบิกหรือแถวนับ', () => {
    expect(isCardRow({ transaction_type: 'issue', card_hidden: true })).toBe(false);
    expect(isCardRow({ transaction_type: 'adjust', note: NOTE, card_hidden: true })).toBe(false);
  });
  it('ไม่มีข้อมูล/ชนิดไม่รู้จัก → ไม่แสดง', () => {
    expect(isCardRow(null)).toBe(false);
    expect(isCardRow({})).toBe(false);
    expect(isCardRow({ transaction_type: 'transfer' })).toBe(false);
  });
});

describe('markCountRow', () => {
  const base = { transaction_type: 'adjust', note: NOTE, created_at: '2026-12-05T08:30:15', reference_no: 'REF-1' };

  it('แถวที่ไม่ใช่แถวนับคืนออบเจ็กต์เดิม', () => {
    const row = { transaction_type: 'issue' };
    expect(markCountRow(row)).toBe(row);
  });
  it('อ่านรายการ ยอดที่นับได้ และวันที่นับจากหมายเหตุ', () => {
    const out = markCountRow(base);
    expect(out).toMatchObject({
      count_row: true, count_qty: 12, count_date: '2026-12-01', count_default_label: 'ฝาครอบ',
      list_label: 'ฝาครอบ', count_default_ref: 'REF-1', reference_no: 'REF-1', qtyIn: 0, qtyOut: 0,
      count_in: null, count_out: null, count_bal: null, count_note: null,
    });
  });
  it('วันที่แสดงเป็นวันที่นับ แต่คงเวลาเดิมของรายการ', () => {
    const shown = new Date(markCountRow(base).created_at);
    const orig = new Date(base.created_at);
    expect([shown.getFullYear(), shown.getMonth(), shown.getDate()]).toEqual([2026, 11, 1]);
    expect([shown.getHours(), shown.getMinutes(), shown.getSeconds()]).toEqual([orig.getHours(), orig.getMinutes(), orig.getSeconds()]);
  });
  it('ยอดที่นับได้มีคอมมาและทศนิยม', () => {
    const row = { ...base, note: countNote('A', '1', '1,200.5', '2026-12-01') };
    expect(markCountRow(row).count_qty).toBe(1200.5);
  });
  it('ช่องที่แก้ในการ์ดมาก่อนค่าจากหมายเหตุ', () => {
    const out = markCountRow({
      ...base, card_balance: '15', card_date: '2026-12-03T00:00:00Z', card_ref: 'NEW', card_qty_in: '3', card_qty_out: 'N/A',
      card_note: 'หมายเหตุใหม่', list_label: 'ป้ายใหม่',
    });
    expect(out).toMatchObject({
      count_qty: 15, count_date: '2026-12-03', reference_no: 'NEW', count_in: '3', count_out: 'N/A',
      count_bal: '15', count_note: 'หมายเหตุใหม่', list_label: 'ป้ายใหม่',
    });
  });
  it('ช่องแก้ที่เป็นข้อความว่างถือเป็น N/A และอ้างอิงตกกลับเป็นค่าเดิม', () => {
    const out = markCountRow({ ...base, card_ref: '  ', card_qty_in: '', card_note: ' ' });
    expect(out).toMatchObject({ reference_no: 'REF-1', count_in: null, count_note: null });
  });
  it('หมายเหตุไม่มี "นับได้" และไม่ได้พิมพ์คงเหลือ → count_qty เป็น null', () => {
    const out = markCountRow({ ...base, note: `${COUNT_NOTE_PREFIX}อะไรสักอย่าง` });
    expect(out.count_qty).toBeNull();
    expect(out.count_default_label).toBe('อะไรสักอย่าง');
  });
});

describe('countRecordToRow / progressText', () => {
  it('ผลนับยอดตรง: ไม่มีการเปลี่ยนยอด และยอดคงเหลือเท่ากับที่นับ', () => {
    expect(countRecordToRow({ id: 1, part_id: 'p', quantity: 12 })).toEqual({
      id: 1, part_id: 'p', quantity: 12, count_record: true, transaction_type: 'adjust',
      quantity_delta: 0, balance_after: 12, quantity_after: 12,
    });
  });
  it('ข้อความความคืบหน้า', () => {
    expect(progressText(null)).toBe('กำลังสร้าง PDF...');
    expect(progressText(null, 'xlsx')).toBe('กำลังสร้าง Excel...');
    expect(progressText({ stage: 'load', done: 1500, total: 3000 })).toBe('กำลังโหลดข้อมูล 1,500/3,000 รายการ...');
    expect(progressText({ stage: 'prepare', done: 200, total: 500 })).toBe('กำลังโหลดข้อมูล 200/500 รายการ...');
    expect(progressText({ stage: 'save', done: 1, total: 1 })).toBe('กำลังบันทึกไฟล์...');
    expect(progressText({ stage: 'save', done: 2, total: 5 })).toBe('กำลังบันทึกไฟล์ที่ 2/5...');
    expect(progressText({ stage: 'build', done: 3, total: 9 })).toBe('กำลังสร้าง PDF 3/9 รายการ...');
    expect(progressText({ stage: 'build', done: 3, total: 9 }, 'xlsx')).toBe('กำลังสร้าง Excel 3/9 รายการ...');
  });
});

/* ---------- loadStockCards: ยอดคงเหลือทั้งเส้นทาง ---------- */
const part = { id: 'p1', part_code: 'A-1' };
const tx = (n, over) => ({ id: n, part_id: 'p1', created_at: `2026-11-${String(n).padStart(2, '0')}T09:00:00Z`, ...over });
const card = async (stockMap = {}, parts = [part]) => (await loadStockCards(parts, stockMap))[0];

describe('loadStockCards', () => {
  it('ใช้ยอดที่บันทึกไว้ในแต่ละรายการเมื่อมีครบ', async () => {
    db.tables.stock_transactions = [
      tx(1, { transaction_type: 'issue', quantity_delta: -5, balance_after: 95 }),
      tx(2, { transaction_type: 'return', quantity_delta: 2, balance_after: 97 }),
    ];
    const c = await card({ p1: { onHand: 999 } });
    expect(c.rows.map((r) => [r.balanceBefore, r.balanceAfter])).toEqual([[100, 95], [95, 97]]);
    expect(c.summary).toMatchObject({ opening: 100, totalIn: 2, totalOut: 5, closing: 97, onHand: 999 });
  });

  it('ไม่มียอดบันทึกไว้ → คำนวณย้อนจากยอดคงเหลือปัจจุบัน', async () => {
    db.tables.stock_transactions = [
      tx(1, { transaction_type: 'issue', quantity_delta: -5 }),
      tx(2, { transaction_type: 'return', quantity_delta: 2 }),
    ];
    const c = await card({ p1: { onHand: 10, reserved: 4 } });
    expect(c.rows.map((r) => [r.balanceBefore, r.balanceAfter])).toEqual([[13, 8], [8, 10]]);
    expect(c.summary).toMatchObject({ opening: 13, closing: 10, totalIn: 2, totalOut: 5, reserved: 4 });
  });

  it('มียอดบันทึกไว้ไม่ครบทุกแถว → ถือว่าไม่มี และคำนวณย้อนจากยอดปัจจุบัน', async () => {
    db.tables.stock_transactions = [
      tx(1, { transaction_type: 'issue', quantity_delta: -5, balance_after: 999 }),
      tx(2, { transaction_type: 'return', quantity_delta: 2 }),
    ];
    const c = await card({ p1: { onHand: 10 } });
    expect(c.rows.map((r) => r.balanceAfter)).toEqual([8, 10]);
  });

  it('ไม่มีทั้งยอดบันทึกและยอดปัจจุบัน → สะสมจาก 0', async () => {
    db.tables.stock_transactions = [
      tx(1, { transaction_type: 'return', quantity_delta: 4 }),
      tx(2, { transaction_type: 'issue', quantity_delta: -1 }),
    ];
    const c = await card({});
    expect(c.rows.map((r) => r.balanceAfter)).toEqual([4, 3]);
    expect(c.summary).toMatchObject({ opening: 0, closing: 3, onHand: null });
  });

  it('เรียงเก่า → ใหม่ตามเวลา แม้ข้อมูลมาสลับลำดับ', async () => {
    db.tables.stock_transactions = [
      tx(2, { transaction_type: 'return', quantity_delta: 2 }),
      tx(1, { transaction_type: 'issue', quantity_delta: -5 }),
    ];
    const c = await card({ p1: { onHand: 10 } });
    expect(c.rows.map((r) => r.id)).toEqual([1, 2]);
    expect(c.rows.map((r) => r.balanceAfter)).toEqual([8, 10]);
  });

  it('แถวที่ไม่แสดงในการ์ดยังนับในยอดคงเหลือ (คำนวณก่อนกรอง)', async () => {
    db.tables.stock_transactions = [
      tx(1, { transaction_type: 'receive', quantity_delta: 20, note: 'รับเข้าจากซัพพลายเออร์' }),
      tx(2, { transaction_type: 'issue', quantity_delta: -5 }),
    ];
    const c = await card({ p1: { onHand: 15 } });
    expect(c.rows).toHaveLength(1);
    expect(c.summary).toMatchObject({ opening: 20, closing: 15, totalIn: 0, totalOut: 5 });
  });

  it('แถว card_hidden ไม่แสดง แต่ยังนับในยอด', async () => {
    db.tables.stock_transactions = [
      tx(1, { transaction_type: 'issue', quantity_delta: -3, card_hidden: true }),
      tx(2, { transaction_type: 'issue', quantity_delta: -2 }),
    ];
    const c = await card({ p1: { onHand: 10 } });
    expect(c.rows).toHaveLength(1);
    expect(c.summary).toMatchObject({ opening: 12, closing: 10, totalOut: 2 });
  });

  it('แถวที่ซ่อนอยู่ "หลัง" แถวที่แสดง ต้องถูกนับในยอดคงเหลือย้อนหลังด้วย', async () => {
    // เบิก 5 (แสดง) แล้วรับเข้า 20 (ซ่อน) ยอดปัจจุบัน 30: ก่อนเบิกต้องเป็น 15 ถ้ากรองก่อนคำนวณจะผิดเป็น 35
    db.tables.stock_transactions = [
      tx(1, { transaction_type: 'issue', quantity_delta: -5 }),
      tx(2, { transaction_type: 'receive', quantity_delta: 20, note: 'รับเข้าจากซัพพลายเออร์' }),
    ];
    const c = await card({ p1: { onHand: 30 } });
    expect(c.rows).toHaveLength(1);
    expect(c.rows[0]).toMatchObject({ balanceBefore: 15, balanceAfter: 10 });
    expect(c.summary).toMatchObject({ opening: 15, closing: 10 });
  });

  it('แถว card_hidden ที่อยู่หลังแถวที่แสดงก็ถูกนับในยอดย้อนหลัง', async () => {
    db.tables.stock_transactions = [
      tx(1, { transaction_type: 'issue', quantity_delta: -2 }),
      tx(2, { transaction_type: 'issue', quantity_delta: -3, card_hidden: true }),
    ];
    const c = await card({ p1: { onHand: 10 } });
    expect(c.rows).toHaveLength(1);
    expect(c.rows[0]).toMatchObject({ balanceBefore: 15, balanceAfter: 13 });
  });

  it('ยอดยกมาที่ตั้งเอง: ใช้คิดทุกแถวใหม่ตั้งแต่ต้น', async () => {
    db.tables.stock_transactions = [tx(1, { transaction_type: 'issue', quantity_delta: -5 })];
    db.tables.stock_card_openings = [{ part_id: 'p1', opening_qty: 100 }];
    const c = await card({ p1: { onHand: 10 } });
    expect(c.rows[0]).toMatchObject({ balanceBefore: 100, balanceAfter: 95 });
    expect(c.summary).toMatchObject({ opening: 100, closing: 95 });
  });

  it('ยังไม่ได้รัน migration ยอดยกมา (ตารางไม่มี) → ใช้ยอดที่ระบบคำนวณ ไม่ล้ม', async () => {
    db.tables.stock_transactions = [tx(1, { transaction_type: 'issue', quantity_delta: -5 })];
    db.errors.stock_card_openings = { message: 'relation "stock_card_openings" does not exist' };
    const c = await card({ p1: { onHand: 10 } });
    expect(c.summary).toMatchObject({ opening: 15, closing: 10 });
  });

  it('ข้อผิดพลาดอื่นของตารางยอดยกมาต้อง throw ไม่กลืน', async () => {
    db.errors.stock_card_openings = { message: 'permission denied' };
    await expect(loadStockCards([part], {})).rejects.toMatchObject({ message: 'permission denied' });
  });

  it('สินค้าไม่มีรายการเคลื่อนไหว: ยอดยกมา = ยอดตั้งเอง ถ้าไม่มีใช้ยอดปัจจุบัน ถ้าไม่มีอีกเป็น 0', async () => {
    expect((await card({ p1: { onHand: 7 } })).summary).toMatchObject({ opening: 7, closing: 7, totalIn: 0, totalOut: 0 });
    expect((await card({})).summary).toMatchObject({ opening: 0, closing: 0 });
    db.tables.stock_card_openings = [{ part_id: 'p1', opening_qty: 3 }];
    expect((await card({ p1: { onHand: 7 } })).summary).toMatchObject({ opening: 3, closing: 3 });
  });

  it('ผลนับยอดตรง (stock_count_records) แสดงเป็นแถวนับ ไม่นับเป็นรับเข้า/จ่ายออก และเป็นยอดปิด', async () => {
    db.tables.stock_transactions = [tx(1, { transaction_type: 'issue', quantity_delta: -5, balance_after: 10 })];
    db.tables.stock_count_records = [{ id: 50, part_id: 'p1', quantity: 12, note: NOTE, created_at: '2026-12-02T09:00:00Z' }];
    const c = await card({ p1: { onHand: 12 } });
    expect(c.rows).toHaveLength(2);
    expect(c.rows[1]).toMatchObject({ count_row: true, count_qty: 12, qtyIn: 0, qtyOut: 0, balanceAfter: 12 });
    expect(c.summary).toMatchObject({ totalIn: 0, totalOut: 5, closing: 12 });
  });

  it('ยังไม่ได้รัน migration ผลนับ (ตารางไม่มี) → ไม่ล้ม', async () => {
    db.tables.stock_transactions = [tx(1, { transaction_type: 'issue', quantity_delta: -1 })];
    db.errors.stock_count_records = { message: 'Could not find the table stock_count_records in the schema cache' };
    expect((await card({ p1: { onHand: 5 } })).rows).toHaveLength(1);
  });

  it('โหลดรายการเคลื่อนไหวพลาด → throw', async () => {
    db.errors.stock_transactions = new Error('rls');
    await expect(loadStockCards([part], {})).rejects.toThrow('rls');
  });

  it('หลายสินค้า: แยกการ์ดและยอดของแต่ละสินค้า ตามลำดับที่ส่งมา', async () => {
    db.tables.stock_transactions = [
      tx(1, { part_id: 'p1', transaction_type: 'issue', quantity_delta: -1 }),
      tx(2, { part_id: 'p2', transaction_type: 'issue', quantity_delta: -7 }),
    ];
    const cards = await loadStockCards([{ id: 'p2' }, { id: 'p1' }], { p1: { onHand: 4 }, p2: { onHand: 3 } });
    expect(cards.map((c) => c.part.id)).toEqual(['p2', 'p1']);
    expect(cards[0].summary).toMatchObject({ opening: 10, closing: 3, totalOut: 7 });
    expect(cards[1].summary).toMatchObject({ opening: 5, closing: 4, totalOut: 1 });
  });

  it('ดึงทีละ 1,000 แถว: ประวัติ 1,001 รายการต้องไม่ตกหล่น', async () => {
    db.tables.stock_transactions = Array.from({ length: 1001 }, (_, i) => ({
      id: i + 1, part_id: 'p1', transaction_type: 'issue', quantity_delta: -1,
      created_at: new Date(Date.UTC(2026, 0, 1) + i * 60000).toISOString(),
    }));
    const c = await card({ p1: { onHand: 0 } });
    expect(c.rows).toHaveLength(1001);
    expect(c.summary).toMatchObject({ opening: 1001, closing: 0, totalOut: 1001 });
    expect(db.calls.filter((x) => x.table === 'stock_transactions')).toHaveLength(2);
  });

  it('สินค้าทุก 200 รายการรายงานขั้น prepare (ให้หน้าจอไม่ค้าง)', async () => {
    const parts = Array.from({ length: 200 }, (_, i) => ({ id: `r${i}` }));
    const progress = [];
    await loadStockCards(parts, {}, (p) => progress.push(p));
    expect(progress.filter((p) => p.stage === 'prepare')).toEqual([{ stage: 'prepare', done: 200, total: 200 }]);
  });

  it('สินค้าเกิน 80 รายการแบ่งคำสั่ง .in() เป็นชุด และรายงานความคืบหน้า', async () => {
    const parts = Array.from({ length: 81 }, (_, i) => ({ id: `q${i}` }));
    const progress = [];
    await loadStockCards(parts, {}, (p) => progress.push(p));
    const ids = db.calls.filter((x) => x.table === 'stock_transactions').map((x) => x.inFilter[1].length);
    expect(ids).toEqual([80, 1]);
    expect(progress).toEqual([{ stage: 'load', done: 80, total: 81 }, { stage: 'load', done: 81, total: 81 }]);
  });
});
