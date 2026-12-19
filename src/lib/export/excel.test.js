// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ notify: [] }));
vi.mock('../core/activityLog.js', () => ({
  notifyActivity: (msg, cat) => mocks.notify.push([msg, cat]),
}));

import ExcelJS from 'exceljs';
import { exportRowsToXlsx, readXlsxRows, safeCell, saveWorkbook } from './excel.js';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// ดักการดาวน์โหลด: เก็บ Blob, ชื่อไฟล์ และสถานะลิงก์ตอนคลิก
let downloads;
let revoked;
beforeEach(() => {
  mocks.notify.length = 0;
  downloads = [];
  revoked = [];
  document.body.innerHTML = '';
  let n = 0;
  URL.createObjectURL = vi.fn((blob) => {
    n += 1;
    downloads.push({ url: `blob:test-${n}`, blob });
    return `blob:test-${n}`;
  });
  URL.revokeObjectURL = vi.fn((u) => revoked.push(u));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
    const d = downloads.find((x) => x.url === this.href || x.url === this.getAttribute('href'));
    if (d) {
      d.name = this.download;
      d.inDom = document.body.contains(this);
    }
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete navigator.connection;
  delete window.requestIdleCallback;
});

const readBlob = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(blob);
  });

const loadSaved = async (blob) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await readBlob(blob));
  return wb;
};

const fileOf = async (wb) => {
  const buf = await wb.xlsx.writeBuffer();
  return { size: buf.byteLength, arrayBuffer: async () => buf };
};

/* ===================== safeCell ===================== */
describe('safeCell (กัน formula injection)', () => {
  it('ค่าที่ไม่ใช่ข้อความคืนเดิมทุกชนิด', () => {
    const d = new Date(0);
    expect(safeCell(5)).toBe(5);
    expect(safeCell(-5)).toBe(-5);
    expect(safeCell(null)).toBeNull();
    expect(safeCell(undefined)).toBeUndefined();
    expect(safeCell(true)).toBe(true);
    expect(safeCell(d)).toBe(d);
  });

  it('ตัวเลขจริงที่ String() ได้รูปแบบวิทยาศาสตร์ติดลบ (-1e-7, -1e21) ต้องคงเป็นตัวเลข ไม่ถูกแปลงเป็นข้อความ', () => {
    expect(safeCell(-1e-7)).toBe(-1e-7);
    expect(safeCell(-1e21)).toBe(-1e21);
  });

  it.each(['=1+1', '+cmd', '-cmd', '@SUM(A1)', '\tx', '\rx', '=HYPERLINK("http://x")', '-', '+', '- 5'])(
    'ข้อความขึ้นต้นอักขระอันตราย %j → เติม \' นำหน้า',
    (v) => {
      expect(safeCell(v)).toBe(`'${v}`);
    }
  );

  it.each(['-5', '-5.25', '-5,25', '-0', '-100'])('ตัวเลขติดลบที่เป็นข้อความ %j → ไม่แก้', (v) => {
    expect(safeCell(v)).toBe(v);
  });

  it.each(['-1,234.50', '-5.', '-.5', '-1e3'])('รูปแบบเลขที่เกินจากที่ยอมรับ %j → ถือเป็นข้อความอันตราย เติม \'', (v) => {
    expect(safeCell(v)).toBe(`'${v}`);
  });

  it('ข้อความปกติ ข้อความว่าง และเครื่องหมายที่ไม่ได้อยู่หน้าสุด → ไม่แก้', () => {
    expect(safeCell('สกรู M6')).toBe('สกรู M6');
    expect(safeCell('')).toBe('');
    expect(safeCell('5-3')).toBe('5-3');
    expect(safeCell('a=b')).toBe('a=b');
    expect(safeCell(' =1')).toBe(' =1');
  });

  it('เบอร์โทรขึ้นต้น + ถูกเติม \' (พฤติกรรมปัจจุบัน — ช่องที่ต้องเก็บเบอร์ควรส่งเป็นข้อความที่ไม่ขึ้นต้น +)', () => {
    expect(safeCell('+66812345678')).toBe("'+66812345678");
  });
});

/* ===================== saveWorkbook ===================== */
describe('saveWorkbook', () => {
  const fakeWb = (buf = new Uint8Array([1, 2, 3])) => ({ xlsx: { writeBuffer: vi.fn(async () => buf) } });

  it('สร้าง Blob ชนิด xlsx, คลิกลิงก์ที่อยู่ใน DOM ขณะคลิก, แล้วเอาลิงก์ออก', async () => {
    const wb = fakeWb();
    await saveWorkbook(wb, 'รายงาน');
    expect(wb.xlsx.writeBuffer).toHaveBeenCalledTimes(1);
    expect(downloads).toHaveLength(1);
    expect(downloads[0].blob.type).toBe(XLSX_TYPE);
    expect(downloads[0].blob.size).toBe(3);
    expect(downloads[0].name).toBe('รายงาน.xlsx');
    expect(downloads[0].inDom).toBe(true);
    expect(document.querySelector('a')).toBeNull();
  });

  it('ชื่อไฟล์: ไม่ต่อวันที่ และแทนอักขระต้องห้าม \\ / : * ? " < > | ด้วย _', async () => {
    await saveWorkbook(fakeWb(), 'a\\b/c:d*e?f"g<h>i|j');
    expect(downloads[0].name).toBe('a_b_c_d_e_f_g_h_i_j.xlsx');
  });

  it('ชื่อที่ไม่ใช่ข้อความถูกแปลงเป็นข้อความ', async () => {
    await saveWorkbook(fakeWb(), 123);
    expect(downloads[0].name).toBe('123.xlsx');
  });

  it('คืน URL หลัง 5 วินาที (ไม่ก่อนหน้า)', async () => {
    vi.useFakeTimers();
    await saveWorkbook(fakeWb(), 'x');
    await vi.advanceTimersByTimeAsync(4999);
    expect(revoked).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(revoked).toEqual([downloads[0].url]);
  });

  it('แจ้งเตือนว่าส่งออกสำเร็จ (ใช้ชื่อตามที่ส่งมา ไม่ใช่ชื่อที่แทนอักขระแล้ว)', async () => {
    await saveWorkbook(fakeWb(), 'a/b');
    expect(mocks.notify).toEqual([['ส่งออกไฟล์ Excel "a/b" สำเร็จ', 'info']]);
  });

  it('เขียน buffer พลาด → throw ไม่ดาวน์โหลดและไม่แจ้งเตือน', async () => {
    const wb = { xlsx: { writeBuffer: async () => { throw new Error('write fail'); } } };
    await expect(saveWorkbook(wb, 'x')).rejects.toThrow('write fail');
    expect(downloads).toEqual([]);
    expect(mocks.notify).toEqual([]);
  });
});

/* ===================== exportRowsToXlsx ===================== */
describe('exportRowsToXlsx', () => {
  it('ชื่อไฟล์ต่อด้วยวันที่วันนี้ (YYYY-MM-DD), ชนิดไฟล์ xlsx, ลิงก์ถูกเอาออก, แจ้งเตือน', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.setSystemTime(new Date('2026-12-17T03:00:00Z'));
    await exportRowsToXlsx('stock', 'Sheet', [['a']]);
    expect(downloads[0].name).toBe('stock-2026-12-17.xlsx');
    expect(downloads[0].blob.type).toBe(XLSX_TYPE);
    expect(downloads[0].inDom).toBe(true);
    expect(document.querySelector('a')).toBeNull();
    expect(mocks.notify).toEqual([['ส่งออกไฟล์ Excel "stock" สำเร็จ', 'info']]);
  });

  it('คืน URL หลัง 5 วินาที', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    await exportRowsToXlsx('x', 'S', [['a']]);
    await vi.advanceTimersByTimeAsync(4999);
    expect(revoked).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(revoked).toEqual([downloads[0].url]);
  });

  it('เนื้อหาในไฟล์ตรงกับแถวที่ส่ง (ข้อความ ตัวเลข ว่าง) และชื่อชีตถูกตัดไม่เกิน 31 ตัวอักษร', async () => {
    const longName = 'ก'.repeat(40);
    await exportRowsToXlsx('x', longName, [
      ['รหัส', 'ชื่อ', 'จำนวน'],
      ['P-1', 'สกรู', 12],
      ['P-2', '', 0],
    ]);
    const wb = await loadSaved(downloads[0].blob);
    expect(wb.worksheets).toHaveLength(1);
    const ws = wb.worksheets[0];
    expect(ws.name).toBe('ก'.repeat(31));
    expect(ws.getCell('A1').value).toBe('รหัส');
    expect(ws.getCell('B2').value).toBe('สกรู');
    expect(ws.getCell('C2').value).toBe(12);
    expect(ws.getCell('C3').value).toBe(0);
    expect(ws.rowCount).toBe(3);
  });

  it('แถวหัวตาราง: ตัวหนา พื้นสีฟ้าอ่อน และตรึงแถวแรก', async () => {
    await exportRowsToXlsx('x', 'S', [['h1', 'h2'], ['a', 'b']]);
    const ws = (await loadSaved(downloads[0].blob)).worksheets[0];
    const head = ws.getRow(1);
    expect(head.font.bold).toBe(true);
    expect(head.fill.fgColor.argb).toBe('FFE8F0FA');
    expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
  });

  it('กัน formula injection ทุกเซลล์ — ไม่มีเซลล์ใดเป็นสูตร', async () => {
    await exportRowsToXlsx('x', 'S', [['=1+1', '+cmd', '@SUM(A1)', '-5']]);
    const ws = (await loadSaved(downloads[0].blob)).worksheets[0];
    expect(ws.getCell('A1').value).toBe("'=1+1");
    expect(ws.getCell('B1').value).toBe("'+cmd");
    expect(ws.getCell('C1').value).toBe("'@SUM(A1)");
    expect(ws.getCell('D1').value).toBe('-5');
    ws.eachRow((row) => row.eachCell((c) => expect(c.formula).toBeUndefined()));
  });

  it('ความกว้างคอลัมน์: ยาวสุด + 2, ขั้นต่ำ 8, สูงสุด 48', async () => {
    await exportRowsToXlsx('x', 'S', [
      ['a', 'x'.repeat(20), 'y'.repeat(100)],
      ['bb', 'z', 'w'],
    ]);
    const ws = (await loadSaved(downloads[0].blob)).worksheets[0];
    expect(ws.getColumn(1).width).toBe(8);
    expect(ws.getColumn(2).width).toBe(22);
    expect(ws.getColumn(3).width).toBe(48);
  });

  it('ไม่มีแถวเลย → ไม่ล้ม ได้ไฟล์ที่มีชีตว่าง (เดิม throw: ws.columns เป็น null)', async () => {
    await exportRowsToXlsx('empty', 'S', []);
    const wb = await loadSaved(downloads[0].blob);
    expect(wb.worksheets[0].rowCount).toBe(0);
    expect(mocks.notify).toHaveLength(1);
  });

  it('ชื่อไฟล์ที่ส่งมามีอักขระต้องห้ามจะไม่ถูกแทนที่ (ต่างจาก saveWorkbook) — ผู้เรียกต้องส่งชื่อที่ปลอดภัย', async () => {
    await exportRowsToXlsx('a/b', 'S', [['x']]);
    expect(downloads[0].name).toMatch(/^a\/b-\d{4}-\d{2}-\d{2}\.xlsx$/);
  });
});

/* ===================== readXlsxRows ===================== */
describe('readXlsxRows', () => {
  it('อ่านชีตแรกเป็นแถวของค่าเซลล์ (ข้อความ ตัวเลข)', async () => {
    const wb = new ExcelJS.Workbook();
    const a = wb.addWorksheet('A');
    a.addRow(['รหัส', 'จำนวน']);
    a.addRow(['P-1', 5]);
    wb.addWorksheet('B').addRow(['ไม่ถูกอ่าน']);
    expect(await readXlsxRows(await fileOf(wb))).toEqual([
      ['รหัส', 'จำนวน'],
      ['P-1', 5],
    ]);
  });

  it('เซลล์สูตรได้ค่าผลลัพธ์, ลิงก์/ข้อความรูปแบบพิเศษได้ข้อความ', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('A');
    ws.getCell('A1').value = { formula: '1+1', result: 2 };
    ws.getCell('B1').value = { text: 'เว็บ', hyperlink: 'https://example.com' };
    ws.getCell('C1').value = { richText: [{ text: 'ก' }, { text: 'ข' }] };
    const rows = await readXlsxRows(await fileOf(wb));
    expect(rows[0][0]).toBe(2);
    expect(rows[0][1]).toBe('เว็บ');
    // richText ไม่มี text/result → เป็นข้อความว่าง (พฤติกรรมปัจจุบัน)
    expect(rows[0][2]).toBe('');
  });

  it('เซลล์ว่างกลางแถวเป็น undefined (ไม่ใช่ข้อความว่าง) และแถวที่ว่างทั้งแถวถูกข้าม', async () => {
    // exceljs คืน row.values แบบ sparse และ .map ข้ามช่องว่าง จึงได้ undefined — หน้านำเข้ายอดนับอาศัยเรื่องนี้:
    // Number(undefined) = NaN → แถวถูกทำเครื่องหมาย "จำนวนไม่ถูกต้อง" แต่ Number('') = 0 จะปรับสต็อกเป็นศูนย์โดยไม่ตั้งใจ
    // ห้ามแก้ให้เป็น '' โดยไม่แก้ ExcelPage.pickFile พร้อมกัน
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('A');
    ws.getCell('A1').value = 'a';
    ws.getCell('C1').value = 'c';
    ws.getCell('A3').value = 'x';
    const rows = await readXlsxRows(await fileOf(wb));
    expect(rows).toHaveLength(2);
    expect(rows[0][0]).toBe('a');
    expect(rows[0][1]).toBeUndefined();
    expect(rows[0][2]).toBe('c');
    expect(rows[1]).toEqual(['x']);
    expect(Number(rows[1][1])).toBeNaN(); // ช่องจำนวนที่เว้นว่างต้องไม่กลายเป็น 0
  });

  it('ค่า 0 และ false ไม่ถูกแปลงเป็นข้อความว่าง', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('A');
    ws.addRow([0, false, 'x']);
    expect(await readXlsxRows(await fileOf(wb))).toEqual([[0, false, 'x']]);
  });

  it('ไฟล์เกิน 10 MB → throw ทันที ไม่อ่านไฟล์', async () => {
    const arrayBuffer = vi.fn();
    await expect(readXlsxRows({ size: 10 * 1024 * 1024 + 1, arrayBuffer })).rejects.toThrow('ไฟล์ใหญ่เกิน 10 MB');
    expect(arrayBuffer).not.toHaveBeenCalled();
  });

  it('ไฟล์ขนาด 10 MB พอดี → ยังอ่านได้ (ไม่เกินเกณฑ์)', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('A').addRow(['ok']);
    const file = await fileOf(wb);
    expect(await readXlsxRows({ ...file, size: 10 * 1024 * 1024 })).toEqual([['ok']]);
  });

  it('ไฟล์ที่ไม่ใช่ xlsx → throw จากตัวอ่าน', async () => {
    const buf = new TextEncoder().encode('not a zip').buffer;
    await expect(readXlsxRows({ size: buf.byteLength, arrayBuffer: async () => buf })).rejects.toThrow();
  });
});

describe('readXlsxRows (จำลอง exceljs สำหรับกรณีสุดขอบ)', () => {
  const withFakeExcel = async (worksheets) => {
    vi.resetModules();
    vi.doMock('exceljs', () => ({
      default: {
        Workbook: class {
          constructor() {
            this.xlsx = { load: async () => {} };
            this.worksheets = worksheets;
          }
        },
      },
    }));
    return import('./excel.js');
  };

  it('เซลล์วัตถุที่มีทั้ง text และ result → ใช้ text ก่อน; มีแต่ result → ใช้ result; ไม่มีทั้งคู่ → ข้อความว่าง', async () => {
    const ws = {
      eachRow: (_opts, cb) => cb({ values: [undefined, { text: 'T', result: 'R' }, { result: 'R2' }, { text: '', result: 'R3' }, { other: 1 }] }, 1),
    };
    const mod = await withFakeExcel([ws]);
    const rows = await mod.readXlsxRows({ size: 1, arrayBuffer: async () => new ArrayBuffer(1) });
    // text เป็น '' ยังถือว่ามีค่า (?? ไม่ข้ามสตริงว่าง) จึงได้ '' ไม่ใช่ R3
    expect(rows).toEqual([['T', 'R2', '', '']]);
    vi.doUnmock('exceljs');
  });

  it('ไม่มีชีตเลย → throw "ไม่พบชีตในไฟล์"', async () => {
    const mod = await withFakeExcel([]);
    await expect(mod.readXlsxRows({ size: 1, arrayBuffer: async () => new ArrayBuffer(1) })).rejects.toThrow('ไม่พบชีตในไฟล์');
    vi.doUnmock('exceljs');
  });

  it('ไม่เกิน 20,000 แถว: แถวที่ 20,000 พอดียังอ่านได้ครบ', async () => {
    const ws = {
      eachRow: (_opts, cb) => {
        for (let i = 1; i <= 20000; i += 1) cb({ values: [undefined, `r${i}`] }, i);
      },
    };
    const mod = await withFakeExcel([ws]);
    const rows = await mod.readXlsxRows({ size: 1, arrayBuffer: async () => new ArrayBuffer(1) });
    expect(rows).toHaveLength(20000);
    expect(rows[0]).toEqual(['r1']);
    expect(rows.at(-1)).toEqual(['r20000']);
    vi.doUnmock('exceljs');
  });

  it('เกิน 20,000 แถว (แถวที่ 20,001 มีข้อมูล) → throw ไม่ตัดแถวท้ายทิ้งเงียบ ๆ', async () => {
    const ws = {
      eachRow: (_opts, cb) => {
        for (let i = 1; i <= 20001; i += 1) cb({ values: [undefined, `r${i}`] }, i);
      },
    };
    const mod = await withFakeExcel([ws]);
    await expect(mod.readXlsxRows({ size: 1, arrayBuffer: async () => new ArrayBuffer(1) }))
      .rejects.toThrow('ไฟล์มีมากกว่า 20,000 แถว กรุณาแบ่งไฟล์แล้วนำเข้าทีละส่วน');
    vi.doUnmock('exceljs');
  });
});

/* ===================== prefetchExcelLib ===================== */
describe('prefetchExcelLib', () => {
  const fresh = async () => {
    vi.resetModules();
    vi.doUnmock('exceljs');
    return import('./excel.js');
  };

  it('ใช้ requestIdleCallback (timeout 8 วินาที) ถ้ามี และตั้งครั้งเดียวแม้เรียกซ้ำ', async () => {
    const ric = vi.fn();
    window.requestIdleCallback = ric;
    const mod = await fresh();
    mod.prefetchExcelLib();
    mod.prefetchExcelLib();
    expect(ric).toHaveBeenCalledTimes(1);
    expect(ric.mock.calls[0][1]).toEqual({ timeout: 8000 });
  });

  it('ไม่มี requestIdleCallback → ใช้ setTimeout 3 วินาที', async () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(globalThis, 'setTimeout');
    const mod = await fresh();
    mod.prefetchExcelLib();
    expect(spy.mock.calls.some(([, ms]) => ms === 3000)).toBe(true);
  });

  it('โหลดล่วงหน้าพลาด (เช่น เน็ตหลุด) → ไม่ throw และเรียกใหม่ภายหลังได้', async () => {
    const ric = vi.fn();
    window.requestIdleCallback = ric;
    vi.resetModules();
    vi.doMock('exceljs', () => { throw new Error('network'); });
    const mod = await import('./excel.js');
    mod.prefetchExcelLib();
    expect(ric).toHaveBeenCalledTimes(1);
    await expect(ric.mock.calls[0][0]()).resolves.toBeUndefined(); // กลืน error ไว้
    mod.prefetchExcelLib(); // ถ้าไม่ล้างสถานะ จะไม่ตั้งโหลดใหม่
    expect(ric).toHaveBeenCalledTimes(2);
    vi.doUnmock('exceljs');
  });

  it.each([
    ['saveData', { saveData: true }],
    ['slow-2g', { effectiveType: 'slow-2g' }],
    ['2g', { effectiveType: '2g' }],
    ['3g', { effectiveType: '3g' }],
  ])('โหมดประหยัดข้อมูล/เน็ตช้า (%s) → ไม่โหลดล่วงหน้า', async (_label, conn) => {
    Object.defineProperty(navigator, 'connection', { value: conn, configurable: true });
    const ric = vi.fn();
    window.requestIdleCallback = ric;
    const mod = await fresh();
    mod.prefetchExcelLib();
    expect(ric).not.toHaveBeenCalled();
  });

  it('เคยข้ามเพราะเน็ตช้า แล้วเน็ตดีขึ้น → เรียกใหม่แล้วโหลดได้', async () => {
    Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
    const ric = vi.fn();
    window.requestIdleCallback = ric;
    const mod = await fresh();
    mod.prefetchExcelLib();
    expect(ric).not.toHaveBeenCalled();
    Object.defineProperty(navigator, 'connection', { value: { effectiveType: '4g' }, configurable: true });
    mod.prefetchExcelLib();
    expect(ric).toHaveBeenCalledTimes(1);
  });
});
