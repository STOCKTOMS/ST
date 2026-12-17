import { beforeEach, describe, expect, it, vi } from 'vitest';

// supabase จำลองในหน่วยความจำ: from(table).select(cols).in(col, values) กรองแถวตามค่า และจดทุกคำสั่งไว้ตรวจ
const state = { tables: {}, errors: {}, log: [] };

vi.mock('../core/supabase.js', () => ({
  supabase: {
    from: (table) => ({
      select: (cols) => ({
        in: (col, values) => {
          state.log.push({ table, cols, col, values });
          if (state.errors[table]) return Promise.resolve({ data: null, error: { message: state.errors[table] } });
          const rows = (state.tables[table] ?? []).filter((r) => values.includes(r[col]));
          return Promise.resolve({ data: rows, error: null });
        },
      }),
    }),
  },
}));

import { applyRequestRefs, extraDetail } from './requestRefs.js';

const queriesTo = (table) => state.log.filter((q) => q.table === table);

beforeEach(() => {
  state.tables = {};
  state.errors = {};
  state.log = [];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

// ข้อมูลตั้งต้น: ใบเบิก REQ-1 ของ u1 พร้อมรายการวัสดุที่มีรายละเอียดเพิ่มเติม
function seedRequest() {
  state.tables.stock_requests = [{ id: 'r1', request_no: 'REQ-1', requester_id: 'u1', customer_name: 'ลูกค้า A', job_no: 'J-7' }];
  state.tables.stock_request_items = [{ id: 'i1', request_id: 'r1', part_id: 'p1', description: 'สายไฟ — ยาว 3 เมตร' }];
  state.tables.profiles = [{ user_id: 'u1', full_name: 'สมชาย' }];
}

describe('extraDetail', () => {
  it.each([
    [null, ''],
    [undefined, ''],
    ['', ''],
    ['สายไฟ', ''],
    ['สายไฟ — ยาว 3 เมตร', 'ยาว 3 เมตร'],
    ['สายไฟ —   ยาว  ', 'ยาว'],
    ['สายไฟ — ยาว — สีแดง', 'ยาว — สีแดง'],
    ['สายไฟ—ยาว', ''],
  ])('%j → %j', (input, expected) => {
    expect(extraDetail(input)).toBe(expected);
  });
});

describe('applyRequestRefs (โหมดทั่วไป)', () => {
  it('ไม่มีแถว → ผลว่างโดยไม่คิวรี', async () => {
    expect(await applyRequestRefs([])).toEqual([]);
    expect(await applyRequestRefs([], { stockCard: true })).toEqual([]);
    expect(state.log).toEqual([]);
  });

  it('หาใบเบิกจาก request_item_id: เลขอ้างอิง, รายการ (ผู้เบิก/ลูกค้า/งาน) และหมายเหตุ = รายละเอียดเพิ่มเติม + หมายเหตุจ่าย', async () => {
    seedRequest();
    state.tables.stock_issues = [{ id: 's1', note: 'จ่ายครบ', request_id: 'r1' }];
    const [row] = await applyRequestRefs([{ id: 1, request_item_id: 'i1', issue_id: 's1', part_id: 'p1', note: 'เดิม', reference_no: 'x' }]);
    expect(row).toMatchObject({
      reference_no: 'REQ-1',
      note: 'ยาว 3 เมตร · จ่ายครบ',
      list_label: 'สมชาย / ลูกค้า A / J-7',
      from_request: true,
    });
  });

  it('ช่องที่ไม่มีข้อมูลในรายการแสดง N/A และคงรายการที่มีอยู่แล้วไว้', async () => {
    seedRequest();
    state.tables.stock_requests[0].customer_name = '  ';
    state.tables.stock_requests[0].job_no = null;
    const [a] = await applyRequestRefs([{ request_item_id: 'i1' }]);
    expect(a.list_label).toBe('สมชาย / N/A / N/A');
    const [b] = await applyRequestRefs([{ request_item_id: 'i1', list_label: 'ตั้งเอง' }]);
    expect(b.list_label).toBe('ตั้งเอง');
  });

  it('ไม่มี request_item_id: หาใบเบิกจาก issue_id แล้วจับคู่รายการด้วย (ใบเบิก, สินค้า)', async () => {
    seedRequest();
    state.tables.stock_issues = [{ id: 's1', note: '', request_id: 'r1' }];
    const [row] = await applyRequestRefs([{ issue_id: 's1', part_id: 'p1' }]);
    expect(row).toMatchObject({ reference_no: 'REQ-1', note: 'ยาว 3 เมตร', from_request: true });
  });

  it('ไม่มีทั้งรายการและ issue: อ่านเลขที่ใบเบิกจากหมายเหตุ "จ่ายวัสดุตามใบเบิก <เลขที่>"', async () => {
    seedRequest();
    const [row] = await applyRequestRefs([{ part_id: 'p1', note: 'จ่ายวัสดุตามใบเบิก REQ-1' }]);
    expect(row).toMatchObject({ reference_no: 'REQ-1', from_request: true, note: 'ยาว 3 เมตร' });
    expect(queriesTo('stock_requests')[0]).toMatchObject({ col: 'request_no', values: ['REQ-1'] });
  });

  it('แถวที่ไม่เกี่ยวกับใบเบิก (รับเข้า/ปรับยอด) คงเดิมทุกฟิลด์', async () => {
    seedRequest();
    const row = { id: 9, transaction_type: 'receive', note: 'รับเข้าจาก Vendor', reference_no: 'PO-1' };
    const out = await applyRequestRefs([row]);
    expect(out[0]).toEqual(row);
  });

  it('ใบเบิกที่ไม่มีเลขที่ใบเบิก (request_no ว่าง) → แถวคงเดิม ไม่เขียนเลขอ้างอิงว่างทับ', async () => {
    seedRequest();
    state.tables.stock_requests[0].request_no = '';
    const row = { request_item_id: 'i1', reference_no: 'old', note: 'เดิม' };
    expect((await applyRequestRefs([row]))[0]).toEqual(row);
  });

  it('ใบเบิกที่อ้างถึงไม่มีในฐานข้อมูล → แถวคงเดิม', async () => {
    state.tables.stock_request_items = [{ id: 'i1', request_id: 'gone', part_id: 'p1', description: '' }];
    const row = { request_item_id: 'i1', reference_no: 'old' };
    expect((await applyRequestRefs([row]))[0]).toEqual(row);
  });

  it('หมายเหตุที่แก้เองในการ์ด (card_note) ใช้แทนอย่างเดียว ล้าง vendor และเก็บหมายเหตุเดิมไว้ใน orig_note', async () => {
    const [row] = await applyRequestRefs([{ note: 'ระบบ', card_note: '  แก้เอง ', vendor_name: 'V' }]);
    expect(row).toMatchObject({ note: 'แก้เอง', orig_note: 'ระบบ', vendor_name: null, from_request: true });
  });

  it('card_note ว่าง/เว้นวรรค → ไม่แตะแถว และ orig_note เดิมไม่ถูกทับ', async () => {
    const a = { note: 'ระบบ', card_note: '   ' };
    expect((await applyRequestRefs([a]))[0]).toEqual(a);
    const [b] = await applyRequestRefs([{ note: 'x', card_note: 'y', orig_note: 'เดิมสุด' }]);
    expect(b.orig_note).toBe('เดิมสุด');
  });

  it('แบ่งคิวรีทีละ 150 id (151 รายการ → 2 คิวรี)', async () => {
    seedRequest();
    const rows = Array.from({ length: 151 }, (_, i) => ({ request_item_id: `i${i}` }));
    await applyRequestRefs(rows);
    const q = queriesTo('stock_request_items');
    expect(q.map((x) => x.values.length)).toEqual([150, 1]);
  });

  it('ตารางใดอ่านพลาด → เตือนใน console แล้วทำต่อโดยไม่ล้ม', async () => {
    seedRequest();
    state.errors.stock_issues = 'denied';
    const [row] = await applyRequestRefs([{ request_item_id: 'i1', issue_id: 's1', part_id: 'p1' }]);
    expect(row).toMatchObject({ reference_no: 'REQ-1', note: 'ยาว 3 เมตร' });
    expect(console.warn).toHaveBeenCalledWith('Load stock_issues failed:', 'denied');
  });
});

describe('applyRequestRefs (โหมดสต็อคการ์ด)', () => {
  it('หมายเหตุมีเฉพาะที่ผู้จ่ายของกรอก ไม่ใส่รายละเอียดเพิ่มเติมของผู้เบิก', async () => {
    seedRequest();
    state.tables.stock_issues = [{ id: 's1', note: 'จ่ายครบ', request_id: 'r1' }];
    const [row] = await applyRequestRefs([{ request_item_id: 'i1', issue_id: 's1' }], { stockCard: true });
    expect(row.note).toBe('จ่ายครบ');
    expect(row.reference_no).toBe('REQ-1');
  });

  it('แถวรับคืนของ: เลขอ้างอิง = เลขใบคืนของ, หมายเหตุ = response_note, รายการจากใบเบิกต้นทาง', async () => {
    seedRequest();
    state.tables.stock_return_requests = [{ id: 'q1', return_request_no: 'RT-1', response_note: ' รับครบ ', request_id: 'r1', requester_id: null }];
    const [row] = await applyRequestRefs(
      [{ transaction_type: 'RETURN', note: 'ตามใบคืนของ RT-1: ใช้ไม่หมด', reference_no: 'REQ-1', vendor_name: 'V' }],
      { stockCard: true }
    );
    expect(row).toMatchObject({
      reference_no: 'RT-1',
      note: 'รับครบ',
      orig_note: 'ตามใบคืนของ RT-1: ใช้ไม่หมด',
      list_label: 'สมชาย / ลูกค้า A / J-7',
      vendor_name: null,
      from_request: true,
    });
  });

  it('แถวรับคืนที่ไม่มีเลขในหมายเหตุ ใช้ reference_no เป็นเลขใบคืน', async () => {
    seedRequest();
    state.tables.stock_return_requests = [{ id: 'q1', return_request_no: 'RT-2', response_note: 'ok', request_id: 'r1' }];
    const [row] = await applyRequestRefs([{ transaction_type: 'return', note: '', reference_no: 'RT-2' }], { stockCard: true });
    expect(row).toMatchObject({ reference_no: 'RT-2', note: 'ok' });
  });

  it('ผู้ขอคืน (requester_id ของใบคืน) มาก่อนผู้เบิกของใบเบิก', async () => {
    seedRequest();
    state.tables.profiles.push({ user_id: 'u2', full_name: 'สมหญิง' });
    state.tables.stock_return_requests = [{ id: 'q1', return_request_no: 'RT-1', response_note: '', request_id: 'r1', requester_id: 'u2' }];
    const [row] = await applyRequestRefs([{ transaction_type: 'return', note: 'ใบคืนของ RT-1' }], { stockCard: true });
    expect(row.list_label).toBe('สมหญิง / ลูกค้า A / J-7');
  });

  it('ไม่พบใบคืนในฐานข้อมูล → คงเลขเดิม หมายเหตุว่าง ไม่ล้ม', async () => {
    const [row] = await applyRequestRefs([{ transaction_type: 'return', note: 'ใบคืนของ RT-404', list_label: '' }], { stockCard: true });
    expect(row).toMatchObject({ reference_no: 'RT-404', note: '', from_request: true, list_label: '' });
  });

  it('แถวใบคืนของเปล่า: หมายเหตุระบบถูกล้าง เก็บไว้ใน orig_note และรายการ = ผู้ทำใบ / ลูกค้า / งาน', async () => {
    state.tables.blank_return_slips = [{ slip_no: 'BR-1', created_by: 'u3', customer_name: 'ลูกค้า B', job_no: 'J-9' }];
    state.tables.profiles = [{ user_id: 'u3', full_name: 'มานะ' }];
    const [row] = await applyRequestRefs(
      [{ transaction_type: 'receive', note: 'รับคืนของ (ใบคืนเปล่า) BR-1', reference_no: 'BR-1', vendor_name: 'V' }],
      { stockCard: true }
    );
    expect(row).toMatchObject({
      note: '',
      orig_note: 'รับคืนของ (ใบคืนเปล่า) BR-1',
      vendor_name: null,
      from_request: true,
      list_label: 'มานะ / ลูกค้า B / J-9',
    });
  });

  it('แถวใบคืนของเปล่าที่หมายเหตุระบุเพียง "ใบคืนเปล่า" (ไม่มีคำว่ารับคืนของ) ก็ถือเป็นใบคืนเปล่า', async () => {
    state.tables.blank_return_slips = [{ slip_no: 'BR-2', created_by: 'u3', customer_name: 'ลูกค้า B', job_no: 'J-9' }];
    state.tables.profiles = [{ user_id: 'u3', full_name: 'มานะ' }];
    const [row] = await applyRequestRefs([{ transaction_type: 'receive', note: 'ใบคืนเปล่า BR-2', reference_no: 'BR-2' }], { stockCard: true });
    expect(row).toMatchObject({ note: '', list_label: 'มานะ / ลูกค้า B / J-9' });
  });

  it('รับเข้าปกติ (receive ที่ไม่ใช่รับคืนของ) และแถวชนิดอื่นคงเดิม', async () => {
    const a = { transaction_type: 'receive', note: 'รับเข้าจาก Vendor', reference_no: 'PO-1' };
    const b = { transaction_type: 'adjust', note: 'ปรับยอด' };
    const out = await applyRequestRefs([a, b], { stockCard: true });
    expect(out).toEqual([a, b]);
  });

  it('ไม่คิวรีตารางใบคืน/ใบเปล่าเมื่อไม่มีแถวชนิดนั้น', async () => {
    seedRequest();
    await applyRequestRefs([{ request_item_id: 'i1' }], { stockCard: true });
    expect(queriesTo('stock_return_requests')).toEqual([]);
    expect(queriesTo('blank_return_slips')).toEqual([]);
  });
});
