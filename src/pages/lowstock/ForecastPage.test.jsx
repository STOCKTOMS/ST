// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  parts: [], balances: [], balancesError: null,
  usage: [], usageImpl: null, usageCalls: [], usageError: null,
  backtest: null, scan: null,
  rpc: null, exportRows: vi.fn(), notify: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('../../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  return {
    supabase: {
      from: (table) => queryBuilder((state) => {
        if (table !== 'stock_balances') return { data: [], error: null };
        if (h.balancesError) return { data: null, error: h.balancesError };
        const range = state.filters.find(([m]) => m === 'range');
        return { data: h.balances.slice(range[1], range[2] + 1), error: null };
      }),
      rpc: (...args) => h.rpc(...args),
    },
  };
});
vi.mock('../../lib/stock/parts.js', async (importActual) => ({ ...(await importActual()), loadAllActiveParts: async () => h.parts }));
vi.mock('../../lib/stock/forecast.js', async (importActual) => {
  const actual = await importActual();
  return {
    ...actual,
    loadUsageSince: (days) => {
      h.usageCalls.push(days);
      if (h.usageError) return Promise.reject(h.usageError);
      return h.usageImpl ? h.usageImpl(days) : Promise.resolve(h.usage);
    },
    backtestForecast: (...a) => (h.backtest ? h.backtest(...a) : actual.backtestForecast(...a)),
  };
});
vi.mock('../../lib/core/toast.js', () => ({ notify: h.notify }));
vi.mock('../../lib/export/excel.js', () => ({ exportRowsToXlsx: (...a) => h.exportRows(...a) }));
vi.mock('../../components/stock/BarcodeScanner.jsx', () => ({
  ScanButton: (props) => { h.scan = props.onDetected; return null; },
}));

import ForecastPage from './ForecastPage.jsx';

const daysAgo = (d) => new Date(Date.now() - d * 86400000).toISOString();
// ยอดเบิกสัปดาห์ละ perWeek ติดกัน `weeks` สัปดาห์ (วางกลางสัปดาห์ ไม่ชนขอบ) → ใช้เฉลี่ย perWeek/7 ต่อวัน
const uniform = (partId, perWeek = 7, weeks = 8) =>
  Array.from({ length: weeks }, (_, w) => ({ part_id: partId, quantity_delta: -perWeek, transaction_type: 'issue', created_at: daysAgo(w * 7 + 3.5) }));

const PARTS = [
  { id: 'A', part_code: 'AA-001', part_name: 'ลูกปืน', unit: 'ชิ้น', min_stock: 0 }, // ใช้ 1/วัน คงเหลือ 10 → หมดใน 10 วัน (เหลือง)
  { id: 'B', part_code: 'BB-001', part_name: 'น็อต', unit: 'ตัว', min_stock: 0 }, // ใช้ 1/วัน คงเหลือ 100 → ยังไม่ถึงจุดสั่งซื้อ
  { id: 'C', part_code: 'CC-001', part_name: 'กาว', unit: 'หลอด', min_stock: 20 }, // ไม่มีประวัติ หมดแล้ว ตั้งขั้นต่ำ 20
  { id: 'D', part_code: 'DD-001', part_name: 'สายไฟ', unit: 'เมตร', min_stock: 5 }, // ไม่มีประวัติ เหลือ 3 จอง 2 → พร้อมเบิก 1
  { id: 'E', part_code: 'EE-001', part_name: 'สวิตช์', unit: 'อัน', min_stock: 0 }, // ใช้ 1/วัน พร้อมเบิก 6 → หมดใน 6 วัน (แดง)
  { id: 'F', part_code: 'FF-001', part_name: 'ฟิวส์', unit: 'อัน', min_stock: 0 }, // ไม่มีประวัติ ไม่ตั้งขั้นต่ำ → ไม่ต้องสั่ง
];
const BAL = (id, onHand, reserved = 0) => ({ part_id: id, quantity_on_hand: onHand, quantity_reserved: reserved });
const BALANCES = [BAL('A', 10), BAL('B', 100), BAL('D', 3, 2), BAL('E', 12, 6), BAL('F', 50)];

let view;
let openPage;
let confirmSpy;

beforeEach(() => {
  h.parts = PARTS;
  h.balances = BALANCES;
  h.balancesError = null;
  h.usage = [...uniform('A'), ...uniform('B'), ...uniform('E')];
  h.usageImpl = null;
  h.usageCalls = [];
  h.usageError = null;
  h.backtest = null;
  h.scan = null;
  h.rpc = vi.fn(async () => ({ data: { pr_no: 'PR-0001' }, error: null }));
  h.exportRows.mockReset();
  h.exportRows.mockResolvedValue(undefined);
  h.notify.success.mockReset();
  h.notify.error.mockReset();
  openPage = vi.fn();
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function ready(props = {}) {
  view = render(<ForecastPage openPage={openPage} {...props} />);
  await waitFor(() => expect(screen.queryByText('กำลังคำนวณ...')).toBeNull());
}
const rowEls = () => [...view.container.querySelectorAll('tbody tr')];
const codes = () => rowEls().map((tr) => tr.querySelector('td[data-label="รหัส"]').textContent);
const rowOf = (code) => rowEls().find((tr) => tr.textContent.includes(code));
const cell = (code, label) => rowOf(code).querySelector(`td[data-label="${label}"]`).textContent;
const pill = (code) => rowOf(code).querySelector('.fc-pill');
const pick = (code) => fireEvent.click(screen.getByLabelText(`เลือก ${code}`));
const field = (name) => screen.getByLabelText(name);
const prBtn = () => screen.getByRole('button', { name: /สร้างใบขอซื้อ|กำลังสร้าง/ });
const excelBtn = () => screen.getByRole('button', { name: 'ส่งออก Excel' });
const onlyReorderBox = () => screen.getByRole('checkbox', { name: /เฉพาะที่ถึงจุดสั่งซื้อ/ });
const searchBox = () => view.container.querySelector('input[type="search"]');
const alertText = async () => (await screen.findByRole('alert')).textContent;

describe('ForecastPage: คำนวณและแสดงผล', () => {
  it('แสดงเฉพาะสินค้าที่ถึงจุดสั่งซื้อ (พร้อมเบิก ≤ จุดสั่งซื้อ) และนับจำนวนในช่องติ๊ก', async () => {
    await ready();
    expect(codes().sort()).toEqual(['AA-001', 'CC-001', 'DD-001', 'EE-001']);
    expect(screen.getByText(/เฉพาะที่ถึงจุดสั่งซื้อ \(4\)/)).toBeTruthy();
  });

  it('ตัวเลขต่อแถว: พร้อมเบิก = คงเหลือ − จอง, ใช้/วัน, จุดสั่งซื้อ, ควรสั่ง, ข้อความพยากรณ์', async () => {
    await ready();
    // A: ใช้ 1/วัน, lead 7 + สำรอง 7 → จุดสั่งซื้อ 14, พร้อมเบิก 10 → ควรสั่ง 30 + 14 − 10 = 34
    expect(cell('AA-001', 'พร้อมเบิก')).toContain('10');
    expect(cell('AA-001', 'ใช้/วัน')).toBe('1');
    expect(cell('AA-001', 'จุดสั่งซื้อ')).toBe('14');
    expect(cell('AA-001', 'ควรสั่ง')).toBe('34');
    expect(cell('AA-001', 'พยากรณ์')).toContain('ใช้เฉลี่ยวันละ 1 ชิ้น จะหมดในอีก 10 วัน');
    // E: คงเหลือ 12 จอง 6 → พร้อมเบิก 6 → ควรสั่ง 30 + 14 − 6 = 38
    expect(cell('EE-001', 'พร้อมเบิก')).toContain('6');
    expect(cell('EE-001', 'ควรสั่ง')).toBe('38');
    // D: ไม่มีประวัติ ใช้จุดขั้นต่ำ 5, พร้อมเบิก 1 → ควรสั่ง 5 − 1 = 4
    expect(cell('DD-001', 'พร้อมเบิก')).toContain('1');
    expect(cell('DD-001', 'จุดสั่งซื้อ')).toBe('5');
    expect(cell('DD-001', 'ควรสั่ง')).toBe('4');
    expect(cell('DD-001', 'พยากรณ์')).toContain('ไม่มีประวัติการเบิกพอให้พยากรณ์');
  });

  it('สีป้ายพยากรณ์: หมดใน ≤ lead → แดง, ≤ lead+สำรอง → เหลือง, เกินนั้น → เขียว, ไม่มีประวัติ → เทา', async () => {
    await ready();
    fireEvent.click(onlyReorderBox()); // แสดงทุกตัว
    expect(pill('EE-001').className).toContain('red');
    expect(pill('EE-001').textContent).toBe('หมดใน 6 วัน');
    expect(pill('AA-001').className).toContain('amber');
    expect(pill('BB-001').className).toContain('green');
    expect(pill('BB-001').textContent).toBe('หมดใน 100 วัน');
    expect(pill('DD-001').className).toContain('gray');
    expect(pill('DD-001').textContent).toBe('ไม่มีข้อมูลการใช้');
  });

  it('สินค้าที่หมดแล้วแต่ไม่มีประวัติการเบิก → ป้าย "หมดแล้ว" สีแดง (ไม่ใช่ "ไม่มีข้อมูลการใช้") และอยู่บนสุด', async () => {
    await ready();
    expect(pill('CC-001').textContent).toBe('หมดแล้ว');
    expect(pill('CC-001').className).toContain('red');
    expect(codes()[0]).toBe('CC-001');
  });

  it('เรียงตามวันที่จะหมดใกล้สุดก่อน; ไม่มีประวัติ (ยังมีของ) อยู่ท้าย', async () => {
    await ready();
    expect(codes()).toEqual(['CC-001', 'EE-001', 'AA-001', 'DD-001']);
  });

  it('เอาติ๊ก "เฉพาะที่ถึงจุดสั่งซื้อ" ออก → เห็นทุกสินค้า; ตัวที่ไม่ต้องสั่งแสดง "-" และติ๊กเลือกไม่ได้', async () => {
    await ready();
    fireEvent.click(onlyReorderBox());
    expect(codes()).toHaveLength(6);
    expect(cell('BB-001', 'ควรสั่ง')).toBe('-');
    expect(screen.getByLabelText('เลือก BB-001').disabled).toBe(true);
    expect(screen.getByLabelText('เลือก AA-001').disabled).toBe(false);
  });

  it('ค้นหาด้วยรหัส/ชื่อ และไม่พบ → ข้อความไม่มีสินค้าที่ถึงจุดสั่งซื้อ', async () => {
    await ready();
    fireEvent.change(searchBox(), { target: { value: 'สวิตช์' } });
    expect(codes()).toEqual(['EE-001']);
    fireEvent.change(searchBox(), { target: { value: 'xyz-ไม่มี' } });
    expect(screen.getByText('ไม่มีสินค้าที่ถึงจุดสั่งซื้อ')).toBeTruthy();
  });

  it('สแกนบาร์โค้ด → ใส่ในช่องค้นหา', async () => {
    await ready();
    act(() => { h.scan('CC-001'); });
    expect(searchBox().value).toBe('CC-001');
    expect(codes()).toEqual(['CC-001']);
  });

  it('วิธีคำนวณ "เฉลี่ยเรียบแบบเดิม" ใช้ยอดรวม ÷ จำนวนวัน (56 ÷ 60 ≈ 0.9)', async () => {
    await ready();
    expect(cell('AA-001', 'ใช้/วัน')).toBe('1');
    fireEvent.change(field(/วิธีคำนวณการใช้/), { target: { value: 'plain' } });
    expect(cell('AA-001', 'ใช้/วัน')).toBe('0.9');
  });

  it('พร้อมเบิกเท่ากับจุดสั่งซื้อพอดี → ยังต้องสั่ง และขั้นต่ำที่ควรสั่งคือ 1 (เลือกได้)', async () => {
    h.parts = [{ id: 'K', part_code: 'KK-001', part_name: 'ขอบ', unit: 'ชิ้น', min_stock: 10 }];
    h.balances = [BAL('K', 10)];
    h.usage = [];
    await ready();
    expect(codes()).toEqual(['KK-001']);
    expect(cell('KK-001', 'ควรสั่ง')).toBe('1'); // 0 + 10 − 10 = 0 → ขั้นต่ำ 1
    expect(screen.getByLabelText('เลือก KK-001').disabled).toBe(false);
  });

  it('รายการที่เบิกเก่ากว่าช่วงที่ดูไม่ถูกนับ', async () => {
    h.parts = [{ id: 'G', part_code: 'GG-001', part_name: 'เก่า', unit: 'ชิ้น', min_stock: 0 }];
    h.balances = [BAL('G', 1)];
    h.usage = [{ part_id: 'G', quantity_delta: -600, transaction_type: 'issue', created_at: daysAgo(65) }];
    await ready();
    expect(rowEls()).toHaveLength(0); // ไม่มีการใช้ในช่วง 60 วัน → จุดสั่งซื้อ 0 → ไม่ต้องสั่ง
    fireEvent.change(field(/วิธีคำนวณการใช้/), { target: { value: 'plain' } }); // วิธีเรียบหารยอดรวมตรง ๆ ถ้าไม่กรองจะได้ 10/วัน
    expect(rowEls()).toHaveLength(0);
  });

  it('ค่าที่ปรับ (Lead time, วันสำรอง, สั่งให้พอใช้) เปลี่ยนจุดสั่งซื้อและจำนวนที่ควรสั่ง', async () => {
    await ready();
    fireEvent.change(field(/Lead time/), { target: { value: '10' } });
    fireEvent.change(field(/วันสำรอง/), { target: { value: '10' } });
    expect(cell('AA-001', 'จุดสั่งซื้อ')).toBe('20');
    fireEvent.change(field(/สั่งให้พอใช้/), { target: { value: '60' } });
    expect(cell('AA-001', 'ควรสั่ง')).toBe('70'); // 60 + 20 − 10
  });

  it('พิมพ์ค่าติดลบในช่อง Lead time / วันสำรอง / สั่งให้พอใช้ → ถือเป็นค่าต่ำสุด (0, 0, 1) ไม่ทำให้จุดสั่งซื้อเพี้ยน', async () => {
    await ready();
    fireEvent.change(field(/Lead time/), { target: { value: '-5' } });
    fireEvent.change(field(/วันสำรอง/), { target: { value: '-3' } });
    expect(field(/Lead time/).value).toBe('0');
    expect(field(/วันสำรอง/).value).toBe('0');
    fireEvent.change(field(/สั่งให้พอใช้/), { target: { value: '-9' } });
    expect(field(/สั่งให้พอใช้/).value).toBe('1');
  });

  it('ยอดคงเหลือมากกว่า 1,000 แถว: รวมยอดข้ามหน้าถูกต้อง', async () => {
    const filler = Array.from({ length: 1500 }, () => BAL('Z', 0));
    filler[999] = BAL('A', 4); // หน้า 1
    filler[1000] = BAL('A', 6); // หน้า 2 → รวม A = 10
    h.balances = filler;
    await ready();
    expect(cell('AA-001', 'พร้อมเบิก')).toContain('10');
    expect(cell('AA-001', 'พยากรณ์')).toContain('จะหมดในอีก 10 วัน');
  });

  it('ป้ายเตือน: ข้อมูลน้อย (เบิกน้อยกว่า 3 ครั้ง) และตัดค่าสูงผิดปกติ (เฉพาะวิธีแนะนำ)', async () => {
    h.parts = [
      { id: 'H', part_code: 'HH-001', part_name: 'น้อย', unit: 'ชิ้น', min_stock: 100 },
      { id: 'S', part_code: 'SS-001', part_name: 'พุ่ง', unit: 'ชิ้น', min_stock: 1000 },
    ];
    h.balances = [];
    h.usage = [
      { part_id: 'H', quantity_delta: -7, transaction_type: 'issue', created_at: daysAgo(3.5) },
      ...uniform('S').map((r, i) => (i === 0 ? { ...r, quantity_delta: -70 } : r)), // สัปดาห์ล่าสุดพุ่ง 10 เท่า
    ];
    await ready();
    expect(within(rowOf('HH-001')).getByText('ข้อมูลน้อย')).toBeTruthy();
    expect(within(rowOf('SS-001')).getByText('ตัดค่าสูงผิดปกติ')).toBeTruthy();
    expect(within(rowOf('SS-001')).queryByText('ข้อมูลน้อย')).toBeNull();
    fireEvent.change(field(/วิธีคำนวณการใช้/), { target: { value: 'plain' } });
    expect(within(rowOf('SS-001')).queryByText('ตัดค่าสูงผิดปกติ')).toBeNull();
  });
});

describe('ForecastPage: โหลดข้อมูล', () => {
  it('ระหว่างโหลดแสดงกำลังคำนวณ และยังไม่แสดงหมายเหตุทดสอบย้อนหลัง', async () => {
    h.backtest = () => ({ parts: 3, wapeNew: 0.1, wapeOld: 0.2, improvement: 0.5 });
    view = render(<ForecastPage openPage={openPage} />);
    expect(screen.getByText('กำลังคำนวณ...')).toBeTruthy();
    expect(screen.queryByText(/ทดสอบย้อนหลัง/)).toBeNull();
    await waitFor(() => expect(screen.getByText(/ทดสอบย้อนหลัง/)).toBeTruthy());
  });

  it('โหลดประวัติการเบิกพลาด → แจ้ง error และไม่แสดงรายการ', async () => {
    h.usageError = new Error('timeout');
    await ready();
    expect(await alertText()).toContain('โหลดข้อมูลไม่สำเร็จ: timeout');
    expect(rowEls()).toHaveLength(0);
  });

  it('โหลดยอดคงเหลือพลาด → แจ้ง error', async () => {
    h.balancesError = new Error('rls denied');
    await ready();
    expect(await alertText()).toContain('rls denied');
    expect(rowEls()).toHaveLength(0);
  });

  it('เปลี่ยนช่วง "ดูย้อนหลัง" → โหลดใหม่ด้วยจำนวนวันที่เลือก', async () => {
    await ready();
    expect(h.usageCalls).toEqual([60]);
    fireEvent.change(field(/ดูย้อนหลัง/), { target: { value: '90' } });
    await waitFor(() => expect(h.usageCalls).toEqual([60, 90]));
    await waitFor(() => expect(screen.queryByText('กำลังคำนวณ...')).toBeNull());
  });

  it('เปลี่ยนช่วงเร็ว ๆ แล้วคำตอบเก่ามาช้ากว่า → ใช้ข้อมูลของช่วงที่เลือกล่าสุดเท่านั้น', async () => {
    await ready();
    const pending = {};
    h.usageImpl = (days) => new Promise((resolve) => { pending[days] = resolve; });
    fireEvent.change(field(/ดูย้อนหลัง/), { target: { value: '30' } });
    fireEvent.change(field(/ดูย้อนหลัง/), { target: { value: '90' } });
    await waitFor(() => expect(Object.keys(pending).sort()).toEqual(['30', '90']));
    await act(async () => { pending[90](uniform('A')); }); // ช่วงล่าสุด (90) ตอบก่อน
    await waitFor(() => expect(screen.queryByText('กำลังคำนวณ...')).toBeNull());
    expect(codes()).toContain('AA-001');
    await act(async () => { pending[30]([]); }); // คำตอบของช่วง 30 มาทีหลัง (ว่าง) ต้องไม่เขียนทับ
    expect(field(/ดูย้อนหลัง/).value).toBe('90');
    expect(codes()).toContain('AA-001');
  });
});

describe('ForecastPage: โหลดซ้อนกัน', () => {
  const controlled = () => {
    const pending = {};
    h.usageImpl = (days) => new Promise((resolve, reject) => { pending[days] = { resolve, reject }; });
    return pending;
  };
  const twoChanges = async (pending) => {
    fireEvent.change(field(/ดูย้อนหลัง/), { target: { value: '30' } });
    fireEvent.change(field(/ดูย้อนหลัง/), { target: { value: '90' } });
    await waitFor(() => expect(Object.keys(pending).sort()).toEqual(['30', '90']));
  };

  it('คำตอบเก่าที่มาก่อน → ยังขึ้นกำลังคำนวณจนกว่าคำตอบของช่วงล่าสุดจะมา', async () => {
    await ready();
    const pending = controlled();
    await twoChanges(pending);
    await act(async () => { pending[30].resolve([]); });
    expect(screen.getByText('กำลังคำนวณ...')).toBeTruthy();
    await act(async () => { pending[90].resolve(uniform('A')); });
    await waitFor(() => expect(screen.queryByText('กำลังคำนวณ...')).toBeNull());
    expect(codes()).toContain('AA-001');
  });

  it('คำขอเก่าพลาดหลังเปลี่ยนช่วงแล้ว → ไม่แสดง error ของคำขอเก่า', async () => {
    await ready();
    const pending = controlled();
    await twoChanges(pending);
    await act(async () => { pending[30].reject(new Error('old failure')); });
    await act(async () => { pending[90].resolve(uniform('A')); });
    await waitFor(() => expect(screen.queryByText('กำลังคำนวณ...')).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(codes()).toContain('AA-001');
  });

  it('โหลดพลาดแล้วเปลี่ยนช่วงโหลดใหม่สำเร็จ → ข้อความ error หายไป', async () => {
    h.usageError = new Error('timeout');
    await ready();
    expect(await alertText()).toContain('timeout');
    h.usageError = null;
    fireEvent.change(field(/ดูย้อนหลัง/), { target: { value: '90' } });
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    await waitFor(() => expect(screen.queryByText('กำลังคำนวณ...')).toBeNull());
    expect(codes()).toContain('AA-001');
  });
});

describe('ForecastPage: ทดสอบย้อนหลังและการเบิกผิดปกติ', () => {
  it('ข้อมูลสม่ำเสมอ → ขึ้นหมายเหตุทดสอบย้อนหลังจากการคำนวณจริง', async () => {
    await ready();
    expect(screen.getByText(/ทดสอบย้อนหลังกับข้อมูลจริง \(3 รายการ\)/)).toBeTruthy();
    expect(screen.getByText(/วิธีแนะนำคลาดเคลื่อน 0%/)).toBeTruthy();
    expect(screen.getByText(/แม่นขึ้น 100%/)).toBeTruthy();
  });

  it('ดูย้อนหลัง 30 วัน (ข้อมูลฝึกน้อยกว่า 28 วัน) → ไม่แสดงหมายเหตุ', async () => {
    await ready();
    fireEvent.change(field(/ดูย้อนหลัง/), { target: { value: '30' } });
    await waitFor(() => expect(screen.queryByText('กำลังคำนวณ...')).toBeNull());
    expect(screen.queryByText(/ทดสอบย้อนหลัง/)).toBeNull();
  });

  it('ข้อความตามผล: แม่นขึ้น / ไม่ดีกว่าเดิม / ใกล้เคียงกัน (และเลขรายการมีหลักพัน)', async () => {
    h.backtest = () => ({ parts: 1234, wapeNew: 0.2, wapeOld: 0.3, improvement: 0.33 });
    await ready();
    expect(screen.getByText(/\(1,234 รายการ\)/)).toBeTruthy();
    expect(screen.getByText(/คลาดเคลื่อน 20% เทียบกับเฉลี่ยเรียบเดิม 30% \(แม่นขึ้น 33%\)/)).toBeTruthy();
    cleanup();
    h.backtest = () => ({ parts: 5, wapeNew: 0.4, wapeOld: 0.3, improvement: -0.1 });
    await ready();
    expect(screen.getByText(/ช่วงนี้ไม่ดีกว่าเดิม/)).toBeTruthy();
    cleanup();
    h.backtest = () => ({ parts: 5, wapeNew: 0.3, wapeOld: 0.3, improvement: 0.01 });
    await ready();
    expect(screen.getByText(/ใกล้เคียงกัน/)).toBeTruthy();
  });

  describe('รายการเบิกสูงผิดปกติ', () => {
    const spikeUsage = (id) => uniform(id).map((r, i) => (i === 0 ? { ...r, quantity_delta: -70 } : r));

    it('แสดงเฉพาะสินค้าที่อยู่ในรายการสินค้า พร้อมยอดเบิก ค่าปกติ และจำนวนเท่า', async () => {
      h.parts = [{ id: 'S', part_code: 'SS-001', part_name: 'พุ่ง', unit: 'ชิ้น', min_stock: 0 }];
      h.balances = [BAL('S', 500)];
      h.usage = [...spikeUsage('S'), ...spikeUsage('GHOST')];
      await ready();
      expect(screen.getByText('เบิกสูงผิดปกติใน 7 วันล่าสุด (1 รายการ)')).toBeTruthy();
      const li = view.container.querySelector('.fc-unusual li');
      expect(li.textContent).toContain('SS-001');
      expect(li.textContent).toContain('เบิก 70 ชิ้น (ปกติ ~7/สัปดาห์ · 10 เท่า)');
    });

    it('ปุ่ม "ดูการ์ด" เปิดสต็อคการ์ดของสินค้านั้น', async () => {
      h.parts = [{ id: 'S', part_code: 'SS-001', part_name: 'พุ่ง', unit: 'ชิ้น', min_stock: 0 }];
      h.balances = [BAL('S', 500)];
      h.usage = spikeUsage('S');
      await ready();
      fireEvent.click(screen.getByRole('button', { name: 'ดูการ์ด' }));
      expect(openPage).toHaveBeenCalledWith('stock-card', 'S');
    });

    it('เบิกสม่ำเสมอ → ไม่แสดงกล่องผิดปกติ', async () => {
      await ready();
      expect(view.container.querySelector('.fc-unusual')).toBeNull();
    });
  });
});

describe('ForecastPage: เปิดสต็อคการ์ด', () => {
  it('คลิกแถว / กดปุ่ม "การ์ด" (ครั้งเดียว) / Enter ที่แถว', async () => {
    await ready();
    fireEvent.click(rowOf('EE-001'));
    expect(openPage).toHaveBeenLastCalledWith('stock-card', 'E');
    openPage.mockClear();
    fireEvent.click(within(rowOf('AA-001')).getByRole('button', { name: 'การ์ด' }));
    expect(openPage).toHaveBeenCalledTimes(1);
    expect(openPage).toHaveBeenCalledWith('stock-card', 'A');
    fireEvent.keyDown(rowOf('DD-001'), { key: 'Enter' });
    expect(openPage).toHaveBeenLastCalledWith('stock-card', 'D');
  });

  it('ติ๊กเลือกในแถวไม่ทำให้เปิดสต็อคการ์ด', async () => {
    await ready();
    pick('AA-001');
    expect(openPage).not.toHaveBeenCalled();
  });

  it('ไม่มี openPage → คลิกแล้วไม่พัง', async () => {
    await ready({ openPage: undefined });
    expect(() => fireEvent.click(rowOf('EE-001'))).not.toThrow();
  });
});

describe('ForecastPage: สร้างใบขอซื้อ', () => {
  it('ยังไม่เลือกอะไร → ปุ่มกดไม่ได้', async () => {
    await ready();
    expect(prBtn().disabled).toBe(true);
    expect(prBtn().textContent).toBe('สร้างใบขอซื้อ (0)');
  });

  it('เลือก 2 รายการ → ยืนยัน → เรียก RPC พร้อมรายการ (จำนวนปัดขึ้น + ข้อความพยากรณ์) และล้างที่เลือก', async () => {
    await ready();
    pick('AA-001');
    pick('EE-001');
    expect(prBtn().textContent).toBe('สร้างใบขอซื้อ (2)');
    fireEvent.click(prBtn());
    await waitFor(() => expect(h.rpc).toHaveBeenCalledTimes(1));
    expect(confirmSpy).toHaveBeenCalledWith('สร้างใบขอซื้อ 2 รายการ?');
    const [fn, args] = h.rpc.mock.calls[0];
    expect(fn).toBe('create_purchase_request');
    expect(args.p_items).toEqual([
      { part_id: 'A', quantity: 34, note: 'ใช้เฉลี่ยวันละ 1 ชิ้น จะหมดในอีก 10 วัน' },
      { part_id: 'E', quantity: 38, note: 'ใช้เฉลี่ยวันละ 1 อัน จะหมดในอีก 6 วัน' },
    ]);
    expect(args.p_note).toBe('สร้างจากจุดสั่งซื้ออัตโนมัติ (lead 7 วัน, สำรอง 7 วัน, ครอบคลุม 30 วัน)');
    await waitFor(() => expect(h.notify.success).toHaveBeenCalledWith('สร้างใบขอซื้อแล้ว PR-0001'));
    expect(prBtn().textContent).toBe('สร้างใบขอซื้อ (0)');
    expect(screen.getByLabelText('เลือก AA-001').checked).toBe(false);
  });

  it('จำนวนที่ควรสั่งเป็นทศนิยม → ปัดขึ้นทั้งบนหน้าจอและในใบขอซื้อ', async () => {
    h.balances = [BAL('A', 10.5), BAL('E', 12, 6)];
    await ready();
    expect(cell('AA-001', 'ควรสั่ง')).toBe('34'); // 30 + 14 − 10.5 = 33.5
    pick('AA-001');
    fireEvent.click(prBtn());
    await waitFor(() => expect(h.rpc).toHaveBeenCalled());
    expect(h.rpc.mock.calls[0][1].p_items[0].quantity).toBe(34);
  });

  it('ยกเลิกในหน้าต่างยืนยัน → ไม่เรียก RPC และยังเลือกค้างอยู่', async () => {
    confirmSpy.mockReturnValue(false);
    await ready();
    pick('AA-001');
    fireEvent.click(prBtn());
    expect(h.rpc).not.toHaveBeenCalled();
    expect(prBtn().textContent).toBe('สร้างใบขอซื้อ (1)');
  });

  it('RPC พลาด → แจ้ง error พร้อมคำแนะนำ migration, ที่เลือกยังอยู่ และกดซ้ำได้', async () => {
    h.rpc = vi.fn(async () => ({ data: null, error: { message: 'function not found' } }));
    await ready();
    pick('AA-001');
    fireEvent.click(prBtn());
    expect(await alertText()).toContain('สร้างใบขอซื้อไม่สำเร็จ: function not found (ต้องรัน migration 20261107_upgrade_pack.sql ก่อน)');
    expect(h.notify.success).not.toHaveBeenCalled();
    expect(prBtn().disabled).toBe(false);
    expect(prBtn().textContent).toBe('สร้างใบขอซื้อ (1)');
  });

  it('ระหว่างสร้างปุ่มปิดและขึ้นกำลังสร้าง ไม่เรียกซ้ำ', async () => {
    let finish;
    h.rpc = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    await ready();
    pick('AA-001');
    fireEvent.click(prBtn());
    await screen.findByText('กำลังสร้าง...');
    expect(prBtn().disabled).toBe(true);
    fireEvent.click(prBtn());
    expect(h.rpc).toHaveBeenCalledTimes(1);
    await act(async () => { finish({ data: { pr_no: 'PR-9' }, error: null }); });
    await waitFor(() => expect(h.notify.success).toHaveBeenCalledWith('สร้างใบขอซื้อแล้ว PR-9'));
  });

  it('เลือกไว้แล้วปรับค่าจนสินค้านั้นไม่ต้องสั่งแล้ว → ตัวนับบนปุ่มเป็น 0 และกดไม่ได้ (ไม่ใช่ขึ้น (1) แล้วเด้ง error)', async () => {
    await ready();
    pick('AA-001');
    fireEvent.change(field(/Lead time/), { target: { value: '0' } });
    fireEvent.change(field(/วันสำรอง/), { target: { value: '0' } });
    expect(codes()).not.toContain('AA-001'); // จุดสั่งซื้อเป็น 0 → ไม่ต้องสั่ง
    expect(prBtn().textContent).toBe('สร้างใบขอซื้อ (0)');
    expect(prBtn().disabled).toBe(true);
  });
});

describe('ForecastPage: ส่งออก Excel', () => {
  it('ส่งเฉพาะแถวที่แสดง ตามลำดับที่เรียง พร้อมหัวตารางและตัวเลขปัดตามที่แสดง', async () => {
    await ready();
    fireEvent.click(excelBtn());
    await waitFor(() => expect(h.exportRows).toHaveBeenCalledTimes(1));
    const [file, sheet, rows] = h.exportRows.mock.calls[0];
    expect(file).toBe('reorder-forecast');
    expect(sheet).toBe('พยากรณ์');
    expect(rows[0]).toEqual(['รหัส', 'ชื่อสินค้า', 'ประเภท', 'หน่วย', 'คงเหลือ', 'จอง', 'พร้อมเบิก', 'ใช้เฉลี่ย/วัน', 'หมดใน (วัน)', 'จุดสั่งซื้อ', 'ควรสั่ง']);
    expect(rows.slice(1).map((r) => r[0])).toEqual(['CC-001', 'EE-001', 'AA-001', 'DD-001']);
    expect(rows.find((r) => r[0] === 'AA-001')).toEqual(['AA-001', 'ลูกปืน', 'AA-00', 'ชิ้น', 10, 0, 10, 1, 10, 14, 34]);
    expect(rows.find((r) => r[0] === 'DD-001')).toEqual(['DD-001', 'สายไฟ', 'DD-00', 'เมตร', 3, 2, 1, 0, '', 5, 4]); // ไม่มีประวัติ → หมดใน = ว่าง
  });

  it('ไม่มีแถว → ปุ่มส่งออกกดไม่ได้', async () => {
    await ready();
    fireEvent.change(searchBox(), { target: { value: 'xyz-ไม่มี' } });
    expect(excelBtn().disabled).toBe(true);
  });

  it('ส่งออกพลาด → แจ้งข้อความ error (ไม่ปล่อยให้เงียบ)', async () => {
    h.exportRows.mockRejectedValueOnce(new Error('disk full'));
    await ready();
    fireEvent.click(excelBtn());
    expect(await alertText()).toContain('disk full');
  });
});

describe('ForecastPage: ยอดคงเหลือเกินเพดาน 50,000 แถว (REV.80)', () => {
  it('อ่านไม่ครบ → แจ้ง error ไม่คำนวณจุดสั่งซื้อจากยอดที่ไม่ครบ', async () => {
    h.balances = Array.from({ length: 50001 }, (_, i) => ({ part_id: `X${i}`, quantity_on_hand: 1, quantity_reserved: 0 }));
    await ready();
    expect(await alertText()).toContain('โหลดข้อมูลไม่สำเร็จ: ข้อมูลมีมากกว่า 50,000 แถว');
    expect(rowEls()).toHaveLength(0);
  });
});
