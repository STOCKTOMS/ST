import { beforeEach, describe, expect, it, vi } from 'vitest';

let balanceRequests = 0;
let balances = [];
let failNext = null;

function makeQuery() {
  const q = {
    _range: [0, 999],
    select() { return q; },
    order() { return q; },
    range(from, to) { q._range = [from, to]; return q; },
    then(resolve, reject) {
      return Promise.resolve().then(async () => {
        balanceRequests += 1;
        await new Promise((r) => setTimeout(r, 5));
        if (failNext) { const e = failNext; failNext = null; return { data: null, error: e }; }
        const [from, to] = q._range;
        return { data: balances.slice(from, to + 1), error: null, count: balances.length };
      }).then(resolve, reject);
    },
  };
  return q;
}

vi.mock('../core/supabase.js', () => ({ supabase: { from: () => makeQuery() } }));
vi.mock('./parts.js', () => ({
  loadAllActiveParts: async () => [
    { id: 1, part_code: 'A-0001', part_name: 'A', min_stock: 5 },
    { id: 2, part_code: 'A-0002', part_name: 'B', min_stock: 0 },
    { id: 3, part_code: 'A-0003', part_name: 'C', min_stock: 0 },
  ],
  getCategoryCode: (p) => String(p.part_code).slice(0, 3),
}));

const alerts = await import('./stockAlerts.js');

beforeEach(() => {
  balanceRequests = 0;
  failNext = null;
  balances = [
    { part_id: 1, quantity_on_hand: 0 },
    { part_id: 2, quantity_on_hand: 4 },
    { part_id: 3, quantity_on_hand: 1 },
    { part_id: 3, quantity_on_hand: -1 }, // รวมทุกคลัง = 0 → หมด
  ];
  alerts.invalidateStockAlertsCache();
});

describe('loadStockAlerts', () => {
  it('นับสินค้าที่ยอดรวมทุกคลัง <= 0 ว่าหมด และคืน top ตามรหัส', async () => {
    const r = await alerts.loadStockAlerts(5);
    expect(r.outCount).toBe(2);
    expect(r.lowCount).toBe(0);
    expect(r.top.map((x) => x.id)).toEqual([1, 3]);
  });

  it('Dashboard (topN=5) กับเมนูข้าง (topN=0) เรียกพร้อมกัน: โหลดยอดคงเหลือครั้งเดียว ตัวเลขตรงกัน', async () => {
    const [dash, side] = await Promise.all([alerts.loadStockAlerts(5), alerts.loadStockAlerts(0)]);
    expect(balanceRequests).toBe(1);
    expect(side.outCount).toBe(dash.outCount);
    expect(side.top).toHaveLength(0);
    expect(dash.top).toHaveLength(2);
  });

  it('เรียกซ้ำภายในไม่กี่วินาที: ใช้ผลเดิม', async () => {
    await alerts.loadStockAlerts();
    await alerts.loadStockAlerts();
    expect(balanceRequests).toBe(1);
  });

  it('เกินช่วงแชร์ (5 วินาที): โหลดใหม่ ได้ข้อมูลล่าสุด', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      await alerts.loadStockAlerts();
      balances = [{ part_id: 1, quantity_on_hand: 9 }];
      vi.setSystemTime(Date.now() + 6000);
      const r = await alerts.loadStockAlerts();
      expect(balanceRequests).toBe(2);
      expect(r.outCount).toBe(2); // สินค้า 2 และ 3 ไม่มีแถวยอด = 0
    } finally {
      vi.useRealTimers();
    }
  });

  it('ล้างแคช: โหลดใหม่ทันที', async () => {
    await alerts.loadStockAlerts();
    alerts.invalidateStockAlertsCache();
    await alerts.loadStockAlerts();
    expect(balanceRequests).toBe(2);
  });

  it('โหลดล้มเหลว: โยน error และครั้งต่อไปลองใหม่ได้', async () => {
    failNext = new Error('rls');
    await expect(alerts.loadStockAlerts()).rejects.toThrow('rls');
    const r = await alerts.loadStockAlerts();
    expect(r.outCount).toBe(2);
  });

  it('ผู้เรียกแก้ค่าใน top: ไม่กระทบผลของคนอื่น', async () => {
    const a = await alerts.loadStockAlerts(5);
    a.top[0].onHand = 999;
    const b = await alerts.loadStockAlerts(5);
    expect(b.top[0].onHand).toBe(0);
  });

  it('ยอดคงเหลือเกิน 50,000 แถว: โยน error ไม่คืนจำนวน "หมด" จากข้อมูลที่อ่านไม่ครบ และไม่แคชผลที่พลาด', async () => {
    balances = Array.from({ length: 50001 }, (_, i) => ({ part_id: 1000 + i, quantity_on_hand: 1 }));
    await expect(alerts.loadStockAlerts()).rejects.toThrow('50,000');
    balances = [{ part_id: 1, quantity_on_hand: 0 }, { part_id: 2, quantity_on_hand: 4 }, { part_id: 3, quantity_on_hand: 1 }];
    const r = await alerts.loadStockAlerts();
    expect(r.outCount).toBe(1);
  });
});
