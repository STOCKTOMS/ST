import { describe, expect, it, vi } from 'vitest';

// ไฟล์นี้ import supabase ตอนโหลด จึงจำลองไว้ (ฟังก์ชันที่ทดสอบเป็นฟังก์ชันล้วน ไม่แตะฐานข้อมูล)
vi.mock('../core/supabase.js', () => ({ supabase: { from: () => ({}), rpc: async () => ({}) } }));

import {
  FORM_MIN_ROWS,
  blankReturnModel,
  buildRequestWorkbook,
  buildStockCardsWorkbook,
  requestFormHtml,
  requestModel,
  returnModel,
  stockCardBlocksHtml,
  stockCardCss,
  stockCardFormHtml,
  stockCardRows,
} from './exportForms.js';

const PNG = 'data:image/png;base64,AAAA';

/* ---------------------------- requestModel ---------------------------- */
describe('requestModel', () => {
  const baseDoc = (over = {}) => ({
    request: {
      request_no: 'REQ-1',
      requester: { full_name: 'สมชาย' },
      requester_id: 'u1',
      department: { name: 'ซ่อมบำรุง' },
      submitted_at: '2026-12-01T00:00:00Z',
      job_name: 'งาน A',
      job_no: 'JT-1',
      customer_name: 'ลูกค้า',
      other_reason: '',
      purpose: 'เหตุผลเก่า',
      requester_signature_data: PNG,
      ...over.request,
    },
    items: over.items ?? [],
    actions: over.actions ?? [],
    issues: over.issues ?? [],
    returnedByItem: over.returnedByItem ?? {},
  });

  it('ดึงข้อมูลหัวเอกสารครบ', () => {
    const m = requestModel(baseDoc());
    expect(m).toMatchObject({ kind: 'request', docNo: 'REQ-1', name: 'สมชาย', division: 'ซ่อมบำรุง', jobName: 'งาน A', jobNo: 'JT-1', customer: 'ลูกค้า' });
    expect(m.date).not.toBe('');
  });

  it('remark: ใช้ other_reason ก่อน, ใบเก่า (ไม่มีงาน/ลูกค้า) ใช้ purpose, ใบใหม่ไม่ใช้ purpose', () => {
    expect(requestModel(baseDoc({ request: { other_reason: 'อื่น ๆ' } })).remark).toBe('อื่น ๆ');
    expect(requestModel(baseDoc({ request: { job_name: '', job_no: '', customer_name: '' } })).remark).toBe('เหตุผลเก่า');
    expect(requestModel(baseDoc()).remark).toBe('');
  });

  it('วันที่: ใช้ submitted_at ก่อน created_at และวันที่เสียเป็นว่าง', () => {
    const a = requestModel(baseDoc({ request: { submitted_at: null, created_at: '2026-12-05T00:00:00Z' } }));
    expect(a.date).not.toBe('');
    expect(requestModel(baseDoc({ request: { submitted_at: 'ไม่ใช่วันที่' } })).date).toBe('');
    expect(requestModel(baseDoc({ request: { submitted_at: null, created_at: null } })).date).toBe('');
  });

  it('รายการ: จ่ายจริงต่างจากที่ขอ → ต่อท้ายหมายเหตุ, เท่ากัน/ยังไม่จ่าย → ไม่ต่อ', () => {
    const part = { part_code: 'P1', part_name: 'น็อต', unit: 'ตัว' };
    const m = requestModel(
      baseDoc({
        items: [
          { id: 'a', part, quantity_requested: 10, quantity_issued: 8, note: 'ด่วน' },
          { id: 'b', part, quantity_requested: 5, quantity_issued: 5 },
          { id: 'c', part, quantity_requested: 5, quantity_issued: 0 },
        ],
      })
    );
    expect(m.items[0].note).toBe('ด่วน · จ่ายจริง 8');
    expect(m.items[1].note).toBe('');
    expect(m.items[2].note).toBe('');
    expect(m.items[0]).toMatchObject({ code: 'P1', desc: 'น็อต', qty: 10, unit: 'ตัว' });
  });

  it('รายการ: description ของแถวมาก่อนชื่อสินค้า, ไม่มีสินค้าไม่ล้ม', () => {
    const m = requestModel(baseDoc({ items: [{ id: 'a', description: 'ระบุเอง', part: { part_name: 'ชื่อ' }, quantity_requested: 1 }, { id: 'b', quantity_requested: 2 }] }));
    expect(m.items[0].desc).toBe('ระบุเอง');
    expect(m.items[1]).toMatchObject({ code: '', desc: '', unit: '', qty: 2 });
  });

  it('จำนวนที่คืนแล้ว: แสดงเฉพาะ > 0 พร้อมหน่วย', () => {
    const part = { unit: 'ชิ้น' };
    const m = requestModel(
      baseDoc({
        items: [{ id: 'a', part, quantity_requested: 3 }, { id: 'b', part, quantity_requested: 3 }],
        returnedByItem: { a: 2, b: 0 },
      })
    );
    expect(m.items[0]).toMatchObject({ retQty: 2, retUnit: 'ชิ้น' });
    expect(m.items[1]).toMatchObject({ retQty: null, retUnit: '' });
  });

  it('ลายเซ็น: ผู้ขอจากใบเบิก, ผู้อนุมัติ/ผู้จ่ายใช้รายการล่าสุด, ไม่มี → ว่าง', () => {
    const m = requestModel(
      baseDoc({
        actions: [
          { action: 'approved', approver: { full_name: 'คนแรก' }, signature_data: 's1' },
          { action: 'rejected', approver: { full_name: 'ปฏิเสธ' }, signature_data: 'x' },
          { action: 'approved', approver: { full_name: 'คนหลัง' }, signature_data: 's2' },
        ],
        issues: [{ issuer: { full_name: 'ผู้จ่าย 1' }, signature_data: 'i1' }, { issuer: { full_name: 'ผู้จ่าย 2' }, signature_data: 'i2' }],
      })
    );
    expect(m.sigs.receiver).toEqual({ name: 'สมชาย', image: PNG });
    expect(m.sigs.approver).toEqual({ name: 'คนหลัง', image: 's2' });
    expect(m.sigs.issuer).toEqual({ name: 'ผู้จ่าย 2', image: 'i2' });
    const empty = requestModel(baseDoc());
    expect(empty.sigs.approver).toEqual({ name: '', image: null });
    expect(empty.sigs.issuer).toEqual({ name: '', image: null });
  });

  it('ไม่มีชื่อผู้ขอ → ใช้ป้ายจาก id ย่อ', () => {
    const m = requestModel(baseDoc({ request: { requester: null, requester_id: 'abcdef123456' } }));
    expect(m.name).toBe('');
    expect(m.sigs.receiver.name).toBe('ผู้ใช้ abcdef12…');
  });
});

/* ---------------------------- returnModel ---------------------------- */
describe('returnModel', () => {
  const ret = (over = {}) => ({
    header: { id: 9, return_request_no: 'RET-1', reason: 'เหลือใช้', created_at: '2026-12-02T00:00:00Z', ...over.header },
    request: { request_no: 'REQ-1', department: { name: 'ผลิต' }, job_name: 'J', job_no: 'N', customer_name: 'C', ...over.request },
    lines: over.lines ?? [{ request_item_id: 'i1', quantity: 2 }],
    itemById: over.itemById ?? { i1: { description: '', part: { part_code: 'P1', part_name: 'สกรู', unit: 'ตัว' }, quantity_issued: 5 } },
    returner: { full_name: 'ผู้คืน' },
    returnerId: 'r1',
    signature: PNG,
    approver: over.approver ?? { id: 'a1', profile: { full_name: 'ผู้อนุมัติ' }, signature: 'sa' },
    receiver: 'receiver' in over ? over.receiver : { id: 'v1', profile: { full_name: 'ผู้รับคืน' }, signature: 'sv' },
  });

  it('เลขที่เอกสาร: return_request_no → request_no → return_no → id', () => {
    expect(returnModel(ret()).docNo).toBe('RET-1');
    expect(returnModel(ret({ header: { return_request_no: '', request_no: 'RQ' } })).docNo).toBe('RQ');
    expect(returnModel(ret({ header: { return_request_no: '', return_no: 'RN' } })).docNo).toBe('RN');
    expect(returnModel(ret({ header: { return_request_no: '' } })).docNo).toBe('9');
  });

  it('เลขที่เอกสาร: มีหลายฟิลด์พร้อมกัน ใช้ตามลำดับความสำคัญ', () => {
    expect(returnModel(ret({ header: { return_request_no: 'A', request_no: 'B', return_no: 'C' } })).docNo).toBe('A');
    expect(returnModel(ret({ header: { return_request_no: '', request_no: 'B', return_no: 'C' } })).docNo).toBe('B');
  });

  it('หัวเอกสาร + หมายเหตุ (เหตุผล · อ้างอิงใบเบิก)', () => {
    const m = returnModel(ret());
    expect(m).toMatchObject({ kind: 'return', refNo: 'REQ-1', name: 'ผู้คืน', division: 'ผลิต', jobName: 'J', jobNo: 'N', customer: 'C' });
    expect(m.remark).toBe('เหลือใช้ · อ้างอิงใบเบิก REQ-1');
    expect(returnModel(ret({ header: { reason: '' } })).remark).toBe('อ้างอิงใบเบิก REQ-1');
    expect(returnModel({ ...ret(), request: null }).remark).toBe('เหลือใช้');
  });

  it('รายการ: จำนวนเบิก = จ่ายจริงของใบเบิกเดิม, จำนวนคืน = จำนวนในใบคืน, ไม่พบรายการเดิมไม่ล้ม', () => {
    const m = returnModel(ret({ lines: [{ request_item_id: 'i1', quantity: 2 }, { request_item_id: 'zz', quantity: 1 }] }));
    expect(m.items[0]).toMatchObject({ code: 'P1', desc: 'สกรู', qty: 5, unit: 'ตัว', retQty: 2, retUnit: 'ตัว', note: '' });
    expect(m.items[1]).toMatchObject({ code: '', desc: '', qty: 0, retQty: 1 });
  });

  it('ลายเซ็น: ผู้อนุมัติ/ผู้รับคืนที่ยังไม่มี id → ว่าง', () => {
    const m = returnModel(ret());
    expect(m.sigs.approver).toEqual({ name: 'ผู้อนุมัติ', image: 'sa' });
    expect(m.sigs.issuer).toEqual({ name: 'ผู้รับคืน', image: 'sv' });
    expect(m.sigs.receiver).toEqual({ name: 'ผู้คืน', image: PNG });
    const none = returnModel(ret({ approver: { id: null }, receiver: null }));
    expect(none.sigs.approver).toEqual({ name: '', image: null });
    expect(none.sigs.issuer).toEqual({ name: '', image: null });
  });
});

/* -------------------------- blankReturnModel -------------------------- */
describe('blankReturnModel', () => {
  const doc = (over = {}) => ({
    header: {
      slip_no: 'BR-1',
      department: { name: 'คลัง' },
      created_at: '2026-12-03T00:00:00Z',
      job_name: 'J',
      job_no: 'N',
      customer_name: 'C',
      reason: 'ของเหลือ',
      items: [{ part: { part_code: 'P1', part_name: 'ท่อ', unit: 'เส้น' }, quantity: '3', note: 'สภาพดี' }],
      ...over.header,
    },
    returner: { id: 'r1', profile: { full_name: 'ผู้คืน' }, signature: PNG },
    approver: over.approver ?? { id: 'a1', profile: { full_name: 'ผู้อนุมัติ' }, signature: 'sa' },
    receiver: over.receiver ?? { id: null },
  });

  it('ไม่มีใบเบิกอ้างอิง: refNo ว่าง, จำนวนเบิกว่าง, จำนวนคืนเป็นตัวเลข', () => {
    const m = blankReturnModel(doc());
    expect(m).toMatchObject({ kind: 'return', docNo: 'BR-1', refNo: '', name: 'ผู้คืน', division: 'คลัง' });
    expect(m.remark).toBe('ของเหลือ · ใบคืนของเปล่า (ไม่อ้างอิงใบเบิก)');
    expect(m.items[0]).toEqual({ code: 'P1', desc: 'ท่อ', qty: '', unit: 'เส้น', retQty: 3, retUnit: 'เส้น', note: 'สภาพดี' });
  });

  it('ไม่มีเหตุผล → หมายเหตุมีเฉพาะข้อความระบบ, ไม่มีรายการไม่ล้ม', () => {
    expect(blankReturnModel(doc({ header: { reason: '' } })).remark).toBe('ใบคืนของเปล่า (ไม่อ้างอิงใบเบิก)');
    expect(blankReturnModel(doc({ header: { items: undefined } })).items).toEqual([]);
  });

  it('ลายเซ็น: ผู้รับคืนที่ยังไม่มี id → ว่าง (ใบที่ยังไม่ผ่านขั้นนั้น)', () => {
    const m = blankReturnModel(doc());
    expect(m.sigs.approver.name).toBe('ผู้อนุมัติ');
    expect(m.sigs.issuer).toEqual({ name: '', image: null });
    const done = blankReturnModel(doc({ receiver: { id: 'v1', profile: { full_name: 'คลัง' }, signature: 'sv' } }));
    expect(done.sigs.issuer).toEqual({ name: 'คลัง', image: 'sv' });
  });
});

/* ---------------------------- stockCardRows ---------------------------- */
describe('stockCardRows', () => {
  const summary = { opening: 10 };

  it('แถวแรกเป็นยอดยกมา ช่องอื่นว่าง (ไม่ใส่ N/A)', () => {
    const [first] = stockCardRows({ rows: [], summary });
    expect(first).toMatchObject({ blank: true, list: 'ยอดยกมา', ref: '', qin: '', qout: '', bal: 10, note: '' });
  });

  it('แถวปกติ: ช่องไม่มีข้อมูลเป็น N/A, ชื่อรายการจาก typeLabels, ตัด/เพิ่มสต็อกเมื่อไม่มีป้าย', () => {
    const rows = [
      { transaction_type: 'issue', created_at: '2026-12-01T00:00:00Z', qtyOut: 2, balanceAfter: 8 },
      { transaction_type: 'x', created_at: '2026-12-01T00:00:00Z', delta: -1, balanceAfter: 7 },
      { transaction_type: 'y', created_at: '2026-12-01T00:00:00Z', delta: 1, balanceAfter: 8 },
    ];
    const out = stockCardRows({ rows, summary, typeLabels: { issue: 'จ่ายของ' } });
    expect(out[1]).toMatchObject({ list: 'จ่ายของ', ref: 'N/A', qin: 'N/A', qout: 2, bal: 8, note: 'N/A', recv: false });
    expect(out[2].list).toBe('ตัดสต็อก');
    expect(out[3].list).toBe('เพิ่มสต็อก');
  });

  it('รับเข้า (receive) หรือมียอดรับเข้า → recv (พิมพ์สีแดง), N/A ไม่นับ', () => {
    const out = stockCardRows({
      rows: [
        { transaction_type: 'RECEIVE', created_at: '2026-12-01', balanceAfter: 1 },
        { transaction_type: 'adjust', created_at: '2026-12-01', qtyIn: 5, balanceAfter: 1 },
        { transaction_type: 'adjust', created_at: '2026-12-01', qtyIn: 0, balanceAfter: 1 },
      ],
      summary,
    });
    expect(out.slice(1).map((r) => r.recv)).toEqual([true, true, false]);
  });

  it('หมายเหตุ: Vendor + หมายเหตุ + โดยผู้ทำ (ไม่ซ้ำ vendor ที่อยู่ในหมายเหตุแล้ว)', () => {
    const base = { transaction_type: 'receive', created_at: '2026-12-01', qtyIn: 1, balanceAfter: 1, performed_by: 'u1' };
    const names = { u1: 'สมหญิง' };
    const [, a, b, c] = stockCardRows({
      rows: [
        { ...base, vendor_name: 'ABC', note: 'PO-1' },
        { ...base, vendor_name: 'ABC', note: 'ซื้อจาก ABC' },
        { ...base, performed_by: 'ไม่รู้จัก' },
      ],
      summary,
      names,
    });
    expect(a.note).toBe('Vendor: ABC · PO-1 · โดย สมหญิง');
    expect(b.note).toBe('ซื้อจาก ABC · โดย สมหญิง');
    expect(c.note).toBe('N/A');
  });

  it('แถวที่มาจากใบเบิก ใช้หมายเหตุตามที่ได้มา ไม่ต่อ Vendor/ผู้ทำ', () => {
    const [, r] = stockCardRows({
      rows: [{ transaction_type: 'issue', created_at: '2026-12-01', qtyOut: 1, balanceAfter: 1, from_request: true, note: 'งาน A', vendor_name: 'V', performed_by: 'u1' }],
      summary,
      names: { u1: 'X' },
    });
    expect(r.note).toBe('งาน A');
  });

  it('แถวนับสต็อก: ใช้ค่านับ count_* (คงเหลือ 0 ไม่ถูกแทนด้วยยอดคำนวณ), ไม่มีหมายเหตุ → N/A', () => {
    const [, r] = stockCardRows({
      rows: [{ count_row: true, created_at: '2026-12-01', count_in: 3, count_out: 1, count_bal: 0, balanceAfter: 99 }],
      summary,
    });
    expect(r).toMatchObject({ qin: 3, qout: 1, bal: 0, note: 'N/A', recv: true });
    const [, s] = stockCardRows({ rows: [{ count_row: true, created_at: '2026-12-01', count_bal: null, balanceAfter: 7, count_note: 'นับแล้ว' }], summary });
    expect(s.bal).toBe(7);
    expect(s.note).toBe('นับแล้ว');
  });

  it('บรรทัดที่เพิ่มเอง: ช่องที่ไม่กรอกเว้นว่าง ไม่ใส่ N/A, มียอดรับเข้า → สีแดง, หมายเหตุต่อ "โดย"', () => {
    const [, a, b] = stockCardRows({
      rows: [
        { extra: true, created_at: '2026-12-01', list_label: 'ซื้อเพิ่ม', extra_ref: 'PO', extra_qin: '5', extra_bal: 15, extra_note: 'ด่วน', extra_by: 'แอดมิน' },
        { extra: true, extra_qin: 'N/A', extra_qout: '' },
      ],
      summary,
    });
    expect(a).toMatchObject({ blank: true, recv: true, list: 'ซื้อเพิ่ม', ref: 'PO', qin: '5', qout: '', bal: '15', note: 'ด่วน · โดย แอดมิน' });
    expect(b).toMatchObject({ blank: true, recv: false, date: '', list: '', qin: 'N/A', qout: '', note: '' });
  });
});

/* ------------------------------ PDF (HTML) ------------------------------ */
describe('requestFormHtml', () => {
  const model = (over = {}) => ({
    kind: 'request',
    docNo: 'REQ-1',
    name: 'ชื่อ',
    division: 'แผนก',
    date: '01/12/2569',
    jobName: 'งาน',
    jobNo: 'JT',
    customer: 'ลูกค้า',
    remark: '',
    items: [{ code: 'P1', desc: 'ของ', qty: 1234.5, unit: 'ตัว', retQty: null, retUnit: '', note: '' }],
    sigs: { receiver: { name: '', image: null }, approver: { name: '', image: null }, issuer: { name: '', image: null } },
    ...over,
  });
  const rowCount = (html) => (html.match(/<tr class="it">/g) || []).length;

  it('มีแถวรายการอย่างน้อย FORM_MIN_ROWS แถว และเพิ่มตามจำนวนรายการ', () => {
    expect(rowCount(requestFormHtml(model()))).toBe(FORM_MIN_ROWS);
    const many = Array.from({ length: FORM_MIN_ROWS + 3 }, (_, i) => ({ code: `P${i}`, desc: 'x', qty: 1, unit: 'u', retQty: null, retUnit: '', note: '' }));
    expect(rowCount(requestFormHtml(model({ items: many })))).toBe(FORM_MIN_ROWS + 3);
  });

  it('ใบเบิกติ๊ก "เบิก" และกากบาทช่องจำนวนคืน; ใบคืนกลับกัน (เฉพาะแถวที่มีรายการ)', () => {
    const req = requestFormHtml(model());
    expect(req).toContain('☒ เบิก /Requisition');
    expect(req).toContain('☐ คืน /Return');
    expect((req.match(/class="c b xx"/g) || []).length).toBe(2); // 1 รายการ × (Qty+Unit)
    const ret = requestFormHtml(model({ kind: 'return', items: [{ code: 'P1', desc: 'x', qty: 5, unit: 'u', retQty: 2, retUnit: 'u', note: '' }] }));
    expect(ret).toContain('☐ เบิก /Requisition');
    expect(ret).toContain('☒ คืน /Return');
    expect((ret.match(/class="c b xx"/g) || []).length).toBe(2);
    expect(requestFormHtml(model({ items: [] }))).not.toContain('xx"');
  });

  it('จำนวนจัดรูปแบบไทย และ escape ข้อความทุกช่อง (กัน HTML แทรก)', () => {
    const html = requestFormHtml(model({ name: '<b>"x"&</b>', items: [{ code: '<i>', desc: '<script>1</script>', qty: 1234.5, unit: 'u', retQty: null, retUnit: '', note: '"q"' }] }));
    expect(html).toContain('1,234.5');
    expect(html).not.toContain('<script>1</script>');
    expect(html).not.toContain('<b>"x"');
    expect(html).toContain('&lt;b&gt;&quot;x&quot;&amp;&lt;/b&gt;');
    expect(html).toContain('&lt;script&gt;');
  });

  it('ลายเซ็น: ใส่รูปเฉพาะ data URL png/jpeg/gif, ชื่อว่าง → ใช้ป้ายตำแหน่ง', () => {
    const ok = requestFormHtml(model({ sigs: { receiver: { name: 'ก', image: PNG }, approver: { name: '', image: 'javascript:alert(1)' }, issuer: { name: '', image: 'data:image/svg+xml;base64,AA' } } }));
    expect(ok).toContain(`<img src="${PNG}"`);
    expect((ok.match(/<img /g) || []).length).toBe(1);
    expect(ok).toContain('ผู้อนุมัติ');
    expect(ok).toContain('ผู้จ่ายของ');
    const jpg = requestFormHtml(model({ sigs: { receiver: { name: '', image: 'data:image/jpg;base64,AA' }, approver: { name: '', image: null }, issuer: { name: '', image: null } } }));
    expect(jpg).toContain('<img ');
  });

  it('ใส่เลขที่เอกสารในชื่อหน้า และ fontCss ลงใน style', () => {
    const html = requestFormHtml(model({ docNo: 'A&B' }), '@font-face{font-family:T}');
    expect(html).toContain('<title>A&amp;B</title>');
    expect(html).toContain('@font-face{font-family:T}');
  });
});

describe('stockCardBlocksHtml / stockCardFormHtml', () => {
  const part = { part_name: 'น็อต', part_code: 'P-1', unit: 'ตัว', min_stock: 5, max_stock: 50 };
  const mkRows = (n) => Array.from({ length: n }, (_, i) => ({ transaction_type: 'issue', created_at: '2026-12-01', qtyOut: 1, balanceAfter: 100 - i }));
  const card = (n, over = {}) => ({ part, rows: mkRows(n), summary: { opening: 100 }, typeLabels: {}, names: {}, ...over });
  const pages = (html) => (html.match(/<div class="pg">/g) || []).length;
  const bodyRows = (html) => (html.match(/<tr class="d/g) || []).length;

  it('แบ่งหน้า: ยอดยกมา + รายการ ≤ 15 แถว = 1 หน้า, เกินแล้วขึ้นหน้าใหม่ (เติมแถวว่างให้ครบหน้า)', () => {
    expect(pages(stockCardBlocksHtml(card(0)))).toBe(1);
    expect(pages(stockCardBlocksHtml(card(14)))).toBe(1); // 1 + 14 = 15
    const two = stockCardBlocksHtml(card(15)); // 1 + 15 = 16
    expect(pages(two)).toBe(2);
    expect(bodyRows(two)).toBe(30);
    expect(two).toContain('หน้า / Page : 1 / 2');
    expect(two).toContain('หน้า / Page : 2 / 2');
  });

  it('Min/Max: แสดงค่า, ไม่ตั้ง (0 / ว่าง / null) → N/A, max = 0 ยังแสดง 0', () => {
    const html = stockCardBlocksHtml(card(0));
    expect(html).toMatch(/class="val c">5</);
    expect(html).toMatch(/class="val c">50</);
    const na = stockCardBlocksHtml(card(0, { part: { ...part, min_stock: 0, max_stock: '' } }));
    expect(na.match(/class="val c">N\/A</g)).toHaveLength(2);
    expect(stockCardBlocksHtml(card(0, { part: { ...part, max_stock: 0 } }))).toMatch(/class="val c">0</);
  });

  it('ข้อมูลสินค้าว่างแสดง N/A และ escape ชื่อสินค้า', () => {
    const html = stockCardBlocksHtml(card(0, { part: { part_name: '<x>', part_code: '', unit: null } }));
    expect(html).toContain('&lt;x&gt;');
    expect(html.match(/N\/A/g).length).toBeGreaterThanOrEqual(3);
  });

  it('แถวรับเข้าใส่ class recv และแถวสุดท้ายของหน้าใส่ last', () => {
    const html = stockCardBlocksHtml(card(0, { rows: [{ transaction_type: 'receive', created_at: '2026-12-01', qtyIn: 3, balanceAfter: 103 }] }));
    expect(html).toContain('<tr class="d recv">');
    expect(html).toContain('<tr class="d last">');
  });

  it('จำนวนที่เป็นตัวเลขจัดรูปแบบ ข้อความ (เช่น N/A) แสดงตามเดิม', () => {
    const html = stockCardBlocksHtml(card(0, { rows: [{ transaction_type: 'issue', created_at: '2026-12-01', qtyOut: 1500, balanceAfter: 98500 }] }));
    expect(html).toContain('1,500');
    expect(html).toContain('98,500');
    expect(html).toContain('>N/A<');
  });

  it('stockCardFormHtml ห่อเป็นเอกสารเต็ม (ชื่อเรื่องมีรหัสสินค้า, CSS สีแดง/ดำ, ฟอนต์)', () => {
    const html = stockCardFormHtml(card(0), '@font-face{font-family:T}');
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<title>Stock Card P-1</title>');
    expect(html).toContain('@font-face{font-family:T}');
    expect(html).toContain('.val { color: #000; }');
    expect(stockCardCss()).toContain('@page { size: A4 portrait; margin: 6mm; }');
  });
});

/* ------------------------------ Excel ------------------------------ */
const cellTexts = (ws) => {
  const out = [];
  ws.eachRow((row) => row.eachCell((cell) => out.push(String(cell.value?.richText ? cell.value.richText.map((t) => t.text).join('') : (cell.value ?? '')))));
  return out;
};

describe('buildRequestWorkbook', () => {
  const m = (over = {}) => ({
    kind: 'request',
    docNo: 'REQ-77',
    name: 'ผู้เบิก',
    division: 'แผนก',
    date: '01/12/2569',
    jobName: 'ชื่องาน',
    jobNo: 'JT-9',
    customer: 'ลูกค้า',
    remark: '',
    items: [{ code: 'P-1', desc: 'น็อต', qty: 4, unit: 'ตัว', retQty: null, retUnit: '', note: '' }],
    sigs: { receiver: { name: 'ก', image: null }, approver: { name: 'ข', image: null }, issuer: { name: 'ค', image: null } },
    ...over,
  });

  it('ใบเบิก → ชีต "ใบเบิก", ใบคืน → ชีต "ใบคืน" (ชีตเดียว)', async () => {
    const a = await buildRequestWorkbook(m());
    expect(a.worksheets.map((w) => w.name)).toEqual(['ใบเบิก']);
    const b = await buildRequestWorkbook(m({ kind: 'return' }));
    expect(b.worksheets.map((w) => w.name)).toEqual(['ใบคืน']);
  });

  it('ใส่เลขที่เอกสาร ชื่องาน รหัสและรายละเอียดสินค้าลงในชีต', async () => {
    const wb = await buildRequestWorkbook(m());
    const texts = cellTexts(wb.worksheets[0]).join('|');
    for (const want of ['REQ-77', 'ชื่องาน', 'JT-9', 'P-1', 'น็อต']) expect(texts).toContain(want);
  });

  it('รายการเกินจำนวนแถวขั้นต่ำ → แถวรายการเพิ่มตาม (รายการสุดท้ายยังอยู่ในชีต)', async () => {
    const items = Array.from({ length: FORM_MIN_ROWS + 4 }, (_, i) => ({ code: `CODE-${i}`, desc: 'x', qty: 1, unit: 'u', retQty: null, retUnit: '', note: '' }));
    const wb = await buildRequestWorkbook(m({ items }));
    expect(cellTexts(wb.worksheets[0]).join('|')).toContain(`CODE-${FORM_MIN_ROWS + 3}`);
  });

  it('ตั้งค่าพิมพ์: A4 แนวตั้ง กว้างพอดีหน้า', async () => {
    const ws = (await buildRequestWorkbook(m())).worksheets[0];
    expect(ws.pageSetup).toMatchObject({ paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 });
  });
});

describe('buildStockCardsWorkbook', () => {
  const card = (code, n = 2) => ({
    part: { part_name: `สินค้า ${code}`, part_code: code, unit: 'ตัว', min_stock: 1, max_stock: 9 },
    rows: Array.from({ length: n }, (_, i) => ({ transaction_type: 'issue', created_at: '2026-12-01', qtyOut: 1, balanceAfter: 9 - i })),
    summary: { opening: 10 },
    typeLabels: { issue: 'จ่ายของ' },
    names: {},
  });

  it('รวมหลายสินค้าไว้ไฟล์เดียว และรายงานความคืบหน้า', async () => {
    const seen = [];
    const wb = await buildStockCardsWorkbook([card('A-1'), card('B-2')], { onProgress: (p) => seen.push(p) });
    const texts = wb.worksheets.flatMap((w) => cellTexts(w)).join('|');
    expect(texts).toContain('A-1');
    expect(texts).toContain('B-2');
    expect(texts).toContain('จ่ายของ');
    expect(seen.length).toBeGreaterThan(0);
  });
});
