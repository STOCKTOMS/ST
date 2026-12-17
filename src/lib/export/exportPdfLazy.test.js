// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  calls: [], // { name, args } ทุกครั้งที่เรียกฟังก์ชันใน exportPdf.js (ตัวจำลอง)
  fail: null,
  notify: [],
  importCount: 0,
}));

const names = [
  'exportStockRequestPdf',
  'exportReturnRequestPdf',
  'exportBlankReturnPdf',
  'exportStockCardPdf',
  'exportAllProductsPdf',
  'exportLowStockPdf',
  'exportReportPdf',
];

// factory ของ vi.mock ถูกแคชข้าม resetModules จึงใช้ vi.doMock ใน load() เพื่อนับจำนวนครั้งที่ exportPdf.js ถูกโหลดจริง
const pdfModule = () => {
  mocks.importCount += 1;
  const out = {};
  for (const n of names) {
    out[n] = async (...args) => {
      mocks.calls.push({ name: n, args });
      if (mocks.fail) throw mocks.fail;
      return `result:${n}`;
    };
  }
  return out;
};
vi.mock('../core/activityLog.js', () => ({
  notifyActivity: (msg, cat) => mocks.notify.push([msg, cat]),
}));

// ไฟล์นี้มีตัวแปรระดับไฟล์ (prefetched) จึงโหลดใหม่ทุกเทสต์
const load = async () => {
  vi.resetModules();
  vi.doMock('./exportPdf.js', pdfModule);
  return import('./exportPdfLazy.js');
};

beforeEach(() => {
  mocks.calls.length = 0;
  mocks.notify.length = 0;
  mocks.fail = null;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete navigator.connection;
  delete window.requestIdleCallback;
});

/* ===================== ตัวห่อส่งออก PDF ===================== */
describe('ตัวห่อส่งออก PDF', () => {
  const cases = [
    ['exportStockRequestPdf', 'ส่งออก PDF ใบเบิก สำเร็จ'],
    ['exportReturnRequestPdf', 'ส่งออก PDF ใบคืนของ สำเร็จ'],
    ['exportBlankReturnPdf', 'ส่งออก PDF ใบคืนของเปล่า สำเร็จ'],
    ['exportAllProductsPdf', 'ส่งออก PDF สต็อคการ์ดสินค้าทั้งหมด สำเร็จ'],
    ['exportLowStockPdf', 'ส่งออก PDF รายการสินค้าใกล้หมด สำเร็จ'],
    ['exportReportPdf', 'ส่งออก PDF รายงานและสถิติ สำเร็จ'],
  ];

  it.each(cases)('%s: เรียกฟังก์ชันชื่อเดียวกันใน exportPdf.js ด้วยอาร์กิวเมนต์ครบ คืนผลเดิม แล้วแจ้งเตือน', async (name, message) => {
    const mod = await load();
    const result = await mod[name]({ a: 1 }, 'two', 3);
    expect(result).toBe(`result:${name}`);
    expect(mocks.calls).toEqual([{ name, args: [{ a: 1 }, 'two', 3] }]);
    expect(mocks.notify).toEqual([[message, 'info']]);
  });

  it('สต็อคการ์ด: ข้อความแจ้งเตือนต่อท้ายด้วยรหัสสินค้า', async () => {
    const mod = await load();
    await mod.exportStockCardPdf({ part: { part_code: 'P-7' } });
    expect(mocks.notify).toEqual([['ส่งออก PDF สต็อคการ์ด P-7 สำเร็จ', 'info']]);
  });

  it('สต็อคการ์ด: ไม่มีรหัสสินค้า / ไม่มีอาร์กิวเมนต์ → ไม่มีส่วนต่อท้ายและไม่ล้ม', async () => {
    const mod = await load();
    await mod.exportStockCardPdf({ part: {} });
    await mod.exportStockCardPdf({ part: { part_code: '' } });
    await mod.exportStockCardPdf();
    expect(mocks.notify.map(([m]) => m)).toEqual([
      'ส่งออก PDF สต็อคการ์ด สำเร็จ',
      'ส่งออก PDF สต็อคการ์ด สำเร็จ',
      'ส่งออก PDF สต็อคการ์ด สำเร็จ',
    ]);
  });

  it('ส่งออกพลาด → throw ต่อไปให้หน้าจอจัดการ และไม่แจ้งว่าสำเร็จ', async () => {
    const mod = await load();
    mocks.fail = new Error('boom');
    await expect(mod.exportStockRequestPdf({})).rejects.toThrow('boom');
    expect(mocks.notify).toEqual([]);
  });

  it('โหลด exportPdf.js เมื่อเรียกใช้จริงเท่านั้น (ไม่โหลดตอน import ตัวห่อ)', async () => {
    mocks.importCount = 0;
    const mod = await load();
    expect(mocks.importCount).toBe(0);
    await mod.exportReportPdf();
    expect(mocks.importCount).toBe(1);
  });
});

/* ===================== prefetchPdfExport ===================== */
describe('prefetchPdfExport', () => {
  it('เบราว์เซอร์รองรับ requestIdleCallback → ตั้งโหลดตอนว่าง (timeout 8 วินาที) ยังไม่โหลดทันที', async () => {
    const ric = vi.fn();
    window.requestIdleCallback = ric;
    const mod = await load();
    mocks.importCount = 0;
    mod.prefetchPdfExport();
    expect(ric).toHaveBeenCalledTimes(1);
    expect(ric.mock.calls[0][1]).toEqual({ timeout: 8000 });
    expect(mocks.importCount).toBe(0);
    await ric.mock.calls[0][0]();
    expect(mocks.importCount).toBe(1);
  });

  it('ไม่มี requestIdleCallback → ใช้ setTimeout 3 วินาที', async () => {
    vi.useFakeTimers();
    const mod = await load();
    mocks.importCount = 0;
    mod.prefetchPdfExport();
    await vi.advanceTimersByTimeAsync(2999);
    expect(mocks.importCount).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(mocks.importCount).toBe(1);
  });

  it('โหลดล่วงหน้าพลาด (เช่น เน็ตหลุด) → ไม่ throw และเรียกใหม่ภายหลังได้', async () => {
    const ric = vi.fn();
    window.requestIdleCallback = ric;
    vi.resetModules();
    vi.doMock('./exportPdf.js', () => { throw new Error('network'); });
    const mod = await import('./exportPdfLazy.js');
    mod.prefetchPdfExport();
    expect(ric).toHaveBeenCalledTimes(1);
    await expect(ric.mock.calls[0][0]()).resolves.toBeUndefined(); // กลืน error ไว้
    mod.prefetchPdfExport(); // ถ้าไม่ล้างสถานะ จะไม่ตั้งโหลดใหม่
    expect(ric).toHaveBeenCalledTimes(2);
  });

  it('เรียกซ้ำไม่ตั้งโหลดซ้ำ', async () => {
    const ric = vi.fn();
    window.requestIdleCallback = ric;
    const mod = await load();
    mod.prefetchPdfExport();
    mod.prefetchPdfExport();
    mod.prefetchPdfExport();
    expect(ric).toHaveBeenCalledTimes(1);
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
    const mod = await load();
    mod.prefetchPdfExport();
    expect(ric).not.toHaveBeenCalled();
  });

  it('เน็ต 4g → โหลดล่วงหน้าตามปกติ', async () => {
    Object.defineProperty(navigator, 'connection', { value: { effectiveType: '4g', saveData: false }, configurable: true });
    const ric = vi.fn();
    window.requestIdleCallback = ric;
    const mod = await load();
    mod.prefetchPdfExport();
    expect(ric).toHaveBeenCalledTimes(1);
  });

  it('เคยข้ามเพราะเน็ตช้า แล้วเน็ตดีขึ้น → เรียกใหม่แล้วโหลดได้ (ไม่ถูกจำว่าโหลดแล้ว)', async () => {
    Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
    const ric = vi.fn();
    window.requestIdleCallback = ric;
    const mod = await load();
    mod.prefetchPdfExport();
    expect(ric).not.toHaveBeenCalled();
    Object.defineProperty(navigator, 'connection', { value: { saveData: false, effectiveType: '4g' }, configurable: true });
    mod.prefetchPdfExport();
    expect(ric).toHaveBeenCalledTimes(1);
  });
});
