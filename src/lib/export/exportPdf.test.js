// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  pdfCalls: [], // ทุกครั้งที่เรียก html2pdf().set(...).from(el).save()
  pdfError: null,
  canvasCalls: [],
  canvasSize: { width: 800, height: 1100 },
  jspdfInstances: [],
  loadStockCards: null,
  loadRequestModelByRef: null,
  loadReturnDocument: null,
  loadBlankReturnDocument: null,
}));

vi.mock('html2pdf.js', () => ({
  default: () => {
    const call = { opts: null, html: '', hostInDom: false, contentStyle: '', styles: [] };
    const chain = {
      set(opts) {
        call.opts = opts;
        return chain;
      },
      from(el) {
        call.html = el.innerHTML;
        call.contentStyle = el.style.cssText;
        call.hostInDom = document.body.contains(el);
        call.styles = [...el.parentElement.querySelectorAll('style')].map((s) => s.textContent);
        return chain;
      },
      async save() {
        mocks.pdfCalls.push(call);
        if (mocks.pdfError) throw mocks.pdfError;
      },
    };
    return chain;
  },
}));
vi.mock('html2canvas', () => ({
  default: async (el, opts) => {
    mocks.canvasCalls.push({ el, opts });
    return { ...mocks.canvasSize, toDataURL: () => 'data:image/jpeg;base64,xx' };
  },
}));
vi.mock('jspdf', () => ({
  jsPDF: class {
    constructor(opts) {
      this.opts = opts;
      this.pages = 1;
      this.images = [];
      this.saved = null;
      mocks.jspdfInstances.push(this);
    }
    addPage() {
      this.pages += 1;
    }
    addImage(...args) {
      this.images.push(args);
    }
    save(name) {
      this.saved = name;
    }
  },
}));
vi.mock('../core/supabase.js', () => ({ supabase: { from: () => ({}), rpc: async () => ({}) } }));
vi.mock('../stock/stockCards.js', () => ({ loadStockCards: (...a) => mocks.loadStockCards(...a) }));
vi.mock('./exportForms.js', () => ({
  requestFormHtml: (m, css) => `<!doctype html><html><head><style>${css}</style></head><body><p>REQ:${m.docNo}</p></body></html>`,
  stockCardFormHtml: (card) => `<!doctype html><html><head><style>.x{}</style></head><body><p>CARD:${card.part.part_code}</p></body></html>`,
  stockCardCss: (css) => `/*cardcss*/${css}`,
  stockCardBlocksHtml: (card) => '<div class="pg"></div>'.repeat(card.pages || 1),
  loadRequestModelByRef: (...a) => mocks.loadRequestModelByRef(...a),
  loadReturnDocument: (...a) => mocks.loadReturnDocument(...a),
  returnModel: (doc) => ({ docNo: `RET-${doc.n}` }),
  loadBlankReturnDocument: (...a) => mocks.loadBlankReturnDocument(...a),
  blankReturnModel: (doc) => ({ docNo: `BR-${doc.n}` }),
}));

import { STATUS_LABELS as BASE_STATUS_LABELS } from '../core/constants.js';
import {
  exportAllProductsPdf,
  exportBlankReturnPdf,
  exportLowStockPdf,
  exportReportPdf,
  exportReturnRequestPdf,
  exportStockCardPdf,
  exportStockRequestPdf,
} from './exportPdf.js';

beforeEach(() => {
  mocks.pdfCalls.length = 0;
  mocks.canvasCalls.length = 0;
  mocks.jspdfInstances.length = 0;
  mocks.pdfError = null;
  mocks.canvasSize = { width: 800, height: 1100 };
  mocks.loadRequestModelByRef = async () => ({ docNo: 'REQ-1' });
  mocks.loadReturnDocument = async () => ({ n: 'A' });
  mocks.loadBlankReturnDocument = async () => ({ n: 'B' });
  mocks.loadStockCards = async (parts) => parts.map((p) => ({ part: p, rows: [], pages: 1 }));
  document.body.innerHTML = '';
});
afterEach(() => {
  vi.restoreAllMocks();
});

const lastPdf = () => mocks.pdfCalls.at(-1);
const noLeftoverHost = () => expect(document.querySelector('[aria-hidden="true"]')).toBeNull();

/* ===================== printHtml (ผ่านฟังก์ชันส่งออกแบบฟอร์ม) ===================== */
describe('ส่งออกใบเบิก/ใบคืน/สต็อคการ์ด (printHtml แบบ plain)', () => {
  it('ใบเบิก: โหลดโมเดลตามอ้างอิง, ตั้งชื่อไฟล์จากเลขที่, ใช้สไตล์ plain (ไม่มีแถบน้ำเงิน, ตัวอักษรดำ)', async () => {
    const ref = { requestId: 'r1' };
    const seen = [];
    mocks.loadRequestModelByRef = async (r) => (seen.push(r), { docNo: 'REQ-9' });
    await exportStockRequestPdf(ref);
    expect(seen).toEqual([ref]);
    const call = lastPdf();
    expect(call.opts.filename).toBe('ใบเบิก-REQ-9.pdf');
    expect(call.html).toContain('REQ:REQ-9');
    expect(call.contentStyle).toContain('color: rgb(0, 0, 0)'); // jsdom แปลง #000 เป็น rgb
    expect(call.contentStyle).not.toContain('border-top');
    expect(call.hostInDom).toBe(true);
  });

  it('ใบเบิกไม่มีเลขที่ → ชื่อไฟล์ใช้ "request"', async () => {
    mocks.loadRequestModelByRef = async () => ({ docNo: '' });
    await exportStockRequestPdf({});
    expect(lastPdf().opts.filename).toBe('ใบเบิก-request.pdf');
  });

  it('ใบคืนของ / ใบคืนของเปล่า: ชื่อไฟล์ตามเลขที่ของโมเดลของตัวเอง', async () => {
    await exportReturnRequestPdf({ returnRequestId: 'x' });
    expect(lastPdf().opts.filename).toBe('ใบคืนวัสดุ-RET-A.pdf');
    await exportBlankReturnPdf({ slipId: 'y' });
    expect(lastPdf().opts.filename).toBe('ใบคืนของเปล่า-BR-B.pdf');
  });

  it('สต็อคการ์ด: ชื่อไฟล์ตามรหัสสินค้า', async () => {
    await exportStockCardPdf({ part: { part_code: 'P-7' } });
    expect(lastPdf().opts.filename).toBe('สต็อคการ์ด-P-7.pdf');
    expect(lastPdf().html).toContain('CARD:P-7');
  });

  it('ตัวเลือก PDF: A4 แนวตั้ง, margin, scale 2, ไม่ใช้ taint, ตัดหน้าตามแถว/การ์ด', async () => {
    await exportStockRequestPdf({});
    const { opts } = lastPdf();
    expect(opts.jsPDF).toMatchObject({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    expect(opts.margin).toEqual([12, 12, 16, 12]);
    expect(opts.html2canvas).toMatchObject({ scale: 2, useCORS: true, allowTaint: false, windowWidth: 794 });
    expect(opts.pagebreak.avoid).toEqual(expect.arrayContaining(['tr', '.card']));
  });

  it('ใส่ @font-face ของฟอนต์ที่แอปฝังไว้ (โดเมนเดียวกัน) ลงใน style ที่เรนเดอร์', async () => {
    await exportStockRequestPdf({});
    const css = lastPdf().styles.join('\n');
    expect(css).toContain(`${window.location.origin}/fonts/NotoSansThai.ttf`);
    expect(css).toContain("font-family: 'Noto Sans Thai'");
  });

  it('ลบพื้นที่เรนเดอร์ชั่วคราวออกจาก DOM หลังเสร็จ', async () => {
    await exportStockRequestPdf({});
    noLeftoverHost();
    expect(document.body.children).toHaveLength(0);
  });

  it('สร้าง PDF พลาด → throw ข้อผิดพลาดเดิม และยังลบพื้นที่เรนเดอร์', async () => {
    mocks.pdfError = new Error('pdf boom');
    await expect(exportStockRequestPdf({})).rejects.toThrow('pdf boom');
    noLeftoverHost();
  });

  it('โหลดข้อมูลพลาด → ไม่สร้าง PDF และไม่ทิ้ง DOM', async () => {
    mocks.loadRequestModelByRef = async () => {
      throw new Error('load fail');
    };
    await expect(exportStockRequestPdf({})).rejects.toThrow('load fail');
    expect(mocks.pdfCalls).toHaveLength(0);
    noLeftoverHost();
  });
});

/* ===================== รายการสินค้าทั้งหมด ===================== */
describe('exportAllProductsPdf', () => {
  const part = (code) => ({ part_code: code, part_name: `ชื่อ ${code}` });

  it('ไม่มีสินค้า / ไม่ส่ง parts → throw ก่อนโหลดอะไร', async () => {
    const spy = vi.fn();
    mocks.loadStockCards = spy;
    await expect(exportAllProductsPdf({ parts: [] })).rejects.toThrow('ไม่พบรายการสินค้า');
    await expect(exportAllProductsPdf({})).rejects.toThrow('ไม่พบรายการสินค้า');
    await expect(exportAllProductsPdf()).rejects.toThrow('ไม่พบรายการสินค้า');
    expect(spy).not.toHaveBeenCalled();
  });

  it('ไฟล์เดียว: ชื่อไฟล์ไม่มีคำว่า "ไฟล์ที่", 1 สินค้า 1 หน้า, ส่งต่อ stockMap/onProgress ให้ตัวโหลด', async () => {
    const stockMap = { a: 1 };
    const onProgress = vi.fn();
    const got = [];
    mocks.loadStockCards = async (parts, map, cb) => (got.push([parts.length, map, cb]), parts.map((p) => ({ part: p, rows: [], pages: 1 })));
    await exportAllProductsPdf({ parts: [part('A'), part('B')], stockMap, onProgress });
    expect(got[0]).toEqual([2, stockMap, onProgress]);
    expect(mocks.jspdfInstances).toHaveLength(1);
    const pdf = mocks.jspdfInstances[0];
    expect(pdf.saved).toMatch(/^สต็อคการ์ด-รายการสินค้าทั้งหมด-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(pdf.images).toHaveLength(2);
    expect(pdf.pages).toBe(2); // หน้าแรกไม่ addPage
    noLeftoverHost();
  });

  it('รายงานความคืบหน้า: render ทีละสินค้า (นับหน้าสะสม) แล้ว save', async () => {
    mocks.loadStockCards = async (parts) => parts.map((p, i) => ({ part: p, rows: [], pages: i + 1 }));
    const events = [];
    await exportAllProductsPdf({ parts: [part('A'), part('B')], onProgress: (e) => events.push(e) });
    expect(events).toEqual([
      { stage: 'render', done: 1, total: 2, pages: 1 },
      { stage: 'render', done: 2, total: 2, pages: 3 },
      { stage: 'save', done: 1, total: 1, pages: 3 },
    ]);
  });

  it('วางภาพตามอัตราส่วนให้พอดีกรอบ A4 (ขอบ 6 มม.) ไม่เกินหน้า', async () => {
    mocks.canvasSize = { width: 1000, height: 3000 }; // สูงมาก → จำกัดด้วยความสูง
    await exportAllProductsPdf({ parts: [part('A')] });
    const [, fmt, x, y, w, h] = mocks.jspdfInstances[0].images[0];
    expect(fmt).toBe('JPEG');
    expect([x, y]).toEqual([6, 6]);
    expect(h).toBeCloseTo(297 - 12, 5);
    expect(w).toBeCloseTo((297 - 12) / 3, 5);
    mocks.canvasSize = { width: 3000, height: 1000 }; // กว้างมาก → จำกัดด้วยความกว้าง
    await exportAllProductsPdf({ parts: [part('A')] });
    const [, , , , w2, h2] = mocks.jspdfInstances[1].images[0];
    expect(w2).toBeCloseTo(210 - 12, 5);
    expect(h2).toBeCloseTo((210 - 12) / 3, 5);
  });

  it('เรนเดอร์แต่ละหน้า (.pg) ด้วย scale 1.5 กว้าง 794', async () => {
    mocks.loadStockCards = async (parts) => parts.map((p) => ({ part: p, rows: [], pages: 3 }));
    await exportAllProductsPdf({ parts: [part('A')] });
    expect(mocks.canvasCalls).toHaveLength(3);
    expect(mocks.canvasCalls[0].opts).toMatchObject({ scale: 1.5, width: 794, windowWidth: 794, allowTaint: false });
    expect(mocks.canvasCalls[0].el.className).toBe('pg');
  });

  it('CSS สต็อคการ์ดใส่ครั้งเดียวในพื้นที่เรนเดอร์ (พร้อมฟอนต์)', async () => {
    let styleText = '';
    mocks.loadStockCards = async (parts) => {
      return parts.map((p) => ({ part: p, rows: [], pages: 1 }));
    };
    const origAppend = document.body.appendChild.bind(document.body);
    vi.spyOn(document.body, 'appendChild').mockImplementation((node) => {
      styleText = node.querySelector?.('style')?.textContent ?? styleText;
      return origAppend(node);
    });
    await exportAllProductsPdf({ parts: [part('A'), part('B')] });
    expect(styleText).toContain('/*cardcss*/');
    expect(styleText).toContain('/fonts/NotoSansThai.ttf');
  });

  it('แบ่งไฟล์เมื่อรวมเกิน 500 หน้า โดยไม่ตัดสินค้าเดียวกันข้ามไฟล์ และใส่ "ไฟล์ที่ N จาก M"', async () => {
    // การ์ดที่ 1 = 500 หน้าพอดี (7,499 แถว + ยอดยกมา = 7,500 แถว ÷ 15), การ์ดที่ 2 เล็ก → แยกไฟล์
    mocks.loadStockCards = async () => [
      { part: part('BIG'), rows: new Array(7499), pages: 1 },
      { part: part('S1'), rows: [], pages: 1 },
      { part: part('S2'), rows: [], pages: 1 },
    ];
    await exportAllProductsPdf({ parts: [part('x')] });
    expect(mocks.jspdfInstances).toHaveLength(2);
    expect(mocks.jspdfInstances[0].saved).toMatch(/-ไฟล์ที่ 1 จาก 2\.pdf$/);
    expect(mocks.jspdfInstances[1].saved).toMatch(/-ไฟล์ที่ 2 จาก 2\.pdf$/);
    expect(mocks.jspdfInstances[0].images).toHaveLength(1);
    expect(mocks.jspdfInstances[1].images).toHaveLength(2);
  }, 10000);

  it('รวมได้พอดี 500 หน้า → ยังอยู่ไฟล์เดียว (ขอบเขต), เกิน 1 หน้า → แยก', async () => {
    // 7,469 แถว + ยอดยกมา = 7,470 ÷ 15 = 498 หน้า, อีก 2 ใบละ 1 หน้า → รวม 500 พอดี
    mocks.loadStockCards = async () => [
      { part: part('A'), rows: new Array(7469), pages: 1 },
      { part: part('B'), rows: [], pages: 1 },
      { part: part('C'), rows: [], pages: 1 },
    ];
    await exportAllProductsPdf({ parts: [part('x')] });
    expect(mocks.jspdfInstances).toHaveLength(1);
    mocks.jspdfInstances.length = 0;
    mocks.loadStockCards = async () => [
      { part: part('A'), rows: new Array(7469), pages: 1 },
      { part: part('B'), rows: [], pages: 1 },
      { part: part('C'), rows: [], pages: 1 },
      { part: part('D'), rows: [], pages: 1 },
    ];
    await exportAllProductsPdf({ parts: [part('x')] });
    expect(mocks.jspdfInstances).toHaveLength(2);
  }, 10000);

  it('นับแถวยอดยกมาเป็นหน้าด้วย: 7,485 แถว = 500 หน้า ไม่ใช่ 499 (ใบถัดไปจึงต้องแยกไฟล์)', async () => {
    mocks.loadStockCards = async () => [
      { part: part('A'), rows: new Array(7485), pages: 1 }, // (7,485 + 1) ÷ 15 = 499.07 → 500 หน้า
      { part: part('B'), rows: [], pages: 1 },
    ];
    await exportAllProductsPdf({ parts: [part('x')] });
    expect(mocks.jspdfInstances).toHaveLength(2);
  }, 10000);

  it('การ์ดที่ใหญ่เกิน 500 หน้าเอง ได้ไฟล์ของตัวเอง ไม่ล้ม และ 500 หน้าพอดีไม่ถูกแยกจากสินค้าก่อนหน้าโดยไม่จำเป็น', async () => {
    mocks.loadStockCards = async () => [
      { part: part('A'), rows: [], pages: 1 },
      { part: part('HUGE'), rows: new Array(8000), pages: 1 }, // 534 หน้า > 500
    ];
    await exportAllProductsPdf({ parts: [part('x')] });
    expect(mocks.jspdfInstances).toHaveLength(2);
    expect(mocks.jspdfInstances[0].images).toHaveLength(1);
    expect(mocks.jspdfInstances[1].images).toHaveLength(1);
  }, 10000);

  it('ได้ภาพขนาดศูนย์ → throw ระบุรหัสสินค้า และลบพื้นที่เรนเดอร์', async () => {
    mocks.canvasSize = { width: 0, height: 0 };
    await expect(exportAllProductsPdf({ parts: [part('Z-1')] })).rejects.toThrow('Z-1');
    expect(mocks.jspdfInstances[0].saved).toBeNull();
    noLeftoverHost();
  });

  it('โหลดสต็อคการ์ดพลาด → throw ต่อ ไม่สร้างไฟล์', async () => {
    mocks.loadStockCards = async () => {
      throw new Error('cards down');
    };
    await expect(exportAllProductsPdf({ parts: [part('A')] })).rejects.toThrow('cards down');
    expect(mocks.jspdfInstances).toHaveLength(0);
  });
});

/* ===================== สินค้าใกล้หมด ===================== */
describe('exportLowStockPdf', () => {
  const rows = [
    { status: 'out', part_code: 'A-1', part_name: '<b>น็อต</b>', category: 'อะไหล่', unit: 'ตัว', onHand: 0, reserved: 2 },
    { status: 'low', part_code: 'B-2', part_name: 'สกรู', category: '', unit: '', onHand: 1234.5, reserved: 0 },
  ];

  it('ชื่อไฟล์มีวันที่, ใช้สไตล์มีแถบน้ำเงิน (ไม่ใช่ plain)', async () => {
    await exportLowStockPdf({ rows });
    const call = lastPdf();
    expect(call.opts.filename).toMatch(/^สินค้าใกล้หมด-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(call.contentStyle).toContain('border-top: 6px solid rgb(20, 54, 93)');
  });

  it('สรุปจำนวนทั้งหมด/หมดสต็อก และแถวรายการ (หมด / ใกล้หมด, ตัวเลขแบบไทย, ช่องว่าง → -)', async () => {
    await exportLowStockPdf({ rows });
    const html = lastPdf().html;
    expect(html).toMatch(/<span>ทั้งหมด<\/span><b>2<\/b>/);
    expect(html).toMatch(/<span>หมดสต็อก<\/span><b[^>]*>1<\/b>/);
    expect(html).toContain('pill out">หมด<');
    expect(html).toContain('pill low">ใกล้หมด<');
    expect(html).toContain('1,234.5');
    expect(html).toMatch(/<td>-<\/td>\s*<td>-<\/td>/); // ประเภท/หน่วยว่าง
  });

  it('escape ข้อความสินค้า และไม่มีรายการ → แถว "ไม่พบสินค้าตามเงื่อนไข"', async () => {
    await exportLowStockPdf({ rows });
    expect(lastPdf().html).toContain('&lt;b&gt;น็อต&lt;/b&gt;');
    expect(lastPdf().html).not.toContain('<b>น็อต</b>');
    await exportLowStockPdf({ rows: [] });
    expect(lastPdf().html).toContain('ไม่พบสินค้าตามเงื่อนไข');
    await exportLowStockPdf({});
    expect(lastPdf().html).toContain('ไม่พบสินค้าตามเงื่อนไข');
  });

  it('ตัวกรองแสดงในหัวรายงาน (escape) และค่าเริ่มต้นเมื่อไม่ได้เลือก', async () => {
    await exportLowStockPdf({ rows, filters: { category: '<x>', search: 'น็อต&', productLabel: 'สินค้า A', status: 'out' } });
    let html = lastPdf().html;
    expect(html).toContain('&lt;x&gt;');
    expect(html).toContain('น็อต&amp;');
    expect(html).toContain('สินค้า A');
    expect(html).toContain('เฉพาะหมดสต็อก');
    await exportLowStockPdf({ rows });
    html = lastPdf().html;
    expect(html).toContain('ทุกประเภท');
    expect(html).toContain('ทั้งหมดในประเภทที่เลือก');
    expect(html).toContain('สินค้าที่หมดสต็อก');
  });

  it('เลขที่รายงานขึ้นต้น LOW- ตามด้วยวันที่ 8 หลัก', async () => {
    await exportLowStockPdf({ rows });
    expect(lastPdf().html).toMatch(/LOW-\d{8}/);
  });
});

/* ===================== รายงานและสถิติ ===================== */
describe('exportReportPdf', () => {
  const base = () => ({
    range: { from: '2026-12-01', to: '2026-12-15' },
    departmentName: 'ซ่อมบำรุง',
    kpis: { total: 10, approved: 7, rejected: 2, avg: 3.456, returns: 4 },
    weeks: [['2026-12-01', 5], ['2026-12-08', 10]],
    topParts: [{ name: 'น็อต', qty: 50, unit: 'ตัว' }],
    depts: [['ผลิต', 6]],
    statuses: [['approved', 7], ['rejected', 2]],
    requesters: [{ name: 'สมชาย', count: 3 }],
    requests: [{ request_no: 'REQ-1', created_at: '2026-12-02T03:00:00Z', requester: { full_name: 'สมชาย' }, department: { name: 'ผลิต' }, status: 'approved' }],
  });

  it('ชื่อไฟล์ตามช่วงวันที่, หัวรายงานมีแผนกและช่วงเวลา', async () => {
    await exportReportPdf(base());
    expect(lastPdf().opts.filename).toBe('รายงานใบเบิก-2026-12-01_2026-12-15.pdf');
    expect(lastPdf().html).toContain('ซ่อมบำรุง');
    expect(lastPdf().html).toContain('ช่วงเวลา');
  });

  it('ไม่ระบุช่วง → ชื่อไฟล์ไม่ล้ม และข้อความ "เริ่มต้น – ปัจจุบัน"', async () => {
    await exportReportPdf({});
    expect(lastPdf().opts.filename).toBe('รายงานใบเบิก-_.pdf');
    expect(lastPdf().html).toContain('เริ่มต้น – ปัจจุบัน');
    expect(lastPdf().html).toContain('ทุกแผนก');
  });

  it('KPI: ตัวเลข, เวลาอนุมัติเฉลี่ย 1 ทศนิยม, null → "-"', async () => {
    await exportReportPdf(base());
    let html = lastPdf().html;
    expect(html).toMatch(/<span>ใบเบิกทั้งหมด<\/span><b>10<\/b>/);
    expect(html).toContain('3.5 ชม.');
    await exportReportPdf({ ...base(), kpis: { total: 1, avg: null } });
    html = lastPdf().html;
    expect(html).toMatch(/<span>เวลาอนุมัติเฉลี่ย<\/span><b>-<\/b>/);
    expect(html).toMatch(/<span>ไม่อนุมัติ<\/span><b>0<\/b>/);
  });

  it('กราฟแท่ง: ความสูงตามสัดส่วนสัปดาห์สูงสุด (สูงสุด 130px, ต่ำสุด 4px)', async () => {
    await exportReportPdf({ ...base(), weeks: [['2026-12-01', 0], ['2026-12-08', 5], ['2026-12-15', 10]] });
    const heights = [...lastPdf().html.matchAll(/<i style="height:([\d.]+)px">/g)].map((m) => Number(m[1]));
    expect(heights).toEqual([4, 65, 130]);
  });

  it('ไม่มีข้อมูลในหมวดใด → "ไม่มีข้อมูล" ของหมวดนั้น', async () => {
    await exportReportPdf({ ...base(), weeks: [], topParts: [], depts: [], requesters: [], statuses: [] });
    expect((lastPdf().html.match(/ไม่มีข้อมูล/g) || []).length).toBe(5);
  });

  it('แถบสถานะ: ใช้ป้ายภาษาไทย และสัดส่วนเทียบยอดรวม', async () => {
    await exportReportPdf(base());
    const html = lastPdf().html;
    expect(html).toContain(`<span>${BASE_STATUS_LABELS.approved}</span>`);
    expect(html).not.toContain('<span>approved</span>');
    expect(html).toContain('width:70%'); // 7 / 10
    expect(html).toContain('width:20%'); // 2 / 10
  });

  it('ภาคผนวก: รายการใบเบิก พร้อมจำนวน และแถวว่างเมื่อไม่มี', async () => {
    await exportReportPdf(base());
    expect(lastPdf().html).toContain('รายการใบเบิกในช่วงที่เลือก (1 ใบ)');
    expect(lastPdf().html).toContain('REQ-1');
    await exportReportPdf({ ...base(), requests: [] });
    expect(lastPdf().html).toContain('ไม่มีใบเบิกในช่วงที่เลือก');
  });

  it('ใบเบิกค้างนาน: null → ไม่มีหัวข้อ, [] → แถวว่าง, มีรายการ → แสดงเวลาที่รอ + เกณฑ์ (ค่าเริ่มต้น 48/72)', async () => {
    await exportReportPdf({ ...base(), stalled: null });
    expect(lastPdf().html).not.toContain('ใบเบิกที่ค้างนาน');
    await exportReportPdf({ ...base(), stalled: [] });
    expect(lastPdf().html).toContain('ไม่มีใบเบิกค้างนานในช่วงที่เลือก');
    expect(lastPdf().html).toContain('เกิน 48 ชม.');
    expect(lastPdf().html).toContain('เกิน 72 ชม.');
    await exportReportPdf({ ...base(), stallLimits: { approvalHours: 24, issueHours: 36 }, stalled: [{ request_no: 'REQ-9', requester: 'สมหญิง', department: 'คลัง', status: 'approved', waitHours: 50 }] });
    const html = lastPdf().html;
    expect(html).toContain('เกิน 24 ชม.');
    expect(html).toContain('เกิน 36 ชม.');
    expect(html).toContain('REQ-9');
    expect(html).toContain('2 วัน 2 ชม.');
  });

  it('escape ข้อมูลผู้ใช้ในรายงานทั้งหมด', async () => {
    const data = base();
    data.departmentName = '<img src=x>';
    data.topParts = [{ name: '<script>1</script>', qty: 1, unit: '"u"' }];
    data.requests = [{ request_no: '<b>', created_at: null, requester: { full_name: '<i>' }, department: null, status: 'zzz' }];
    await exportReportPdf(data);
    const html = lastPdf().html;
    expect(html).not.toContain('<img src=x>');
    expect(html).not.toContain('<script>1</script>');
    expect(html).toContain('&lt;script&gt;1&lt;/script&gt;');
    expect(html).toContain('&lt;i&gt;');
    expect(html).toContain('zzz'); // สถานะที่ไม่รู้จัก แสดงตามที่ได้มา
  });
});
