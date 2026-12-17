import { beforeEach, describe, expect, it, vi } from 'vitest';

let rpcCalls = 0;
let tableCalls = 0;
let rpcResult = null;

function makeQuery() {
  const q = {
    select() { return q; },
    order() { return q; },
    range() { return q; },
    then(resolve, reject) {
      tableCalls += 1;
      return Promise.resolve({ data: [{ part_id: 1, quantity_on_hand: 0 }], error: null, count: 1 }).then(resolve, reject);
    },
  };
  return q;
}

vi.mock('../core/supabase.js', () => ({
  supabase: {
    from: () => makeQuery(),
    rpc: async () => {
      rpcCalls += 1;
      return rpcResult;
    },
  },
}));
vi.mock('./parts.js', () => ({
  loadAllActiveParts: async () => [{ id: 1, part_code: 'A-0001', part_name: 'A', min_stock: 5 }],
  getCategoryCode: (p) => String(p.part_code).slice(0, 3),
}));

const alerts = await import('./stockAlerts.js');

beforeEach(() => {
  rpcCalls = 0;
  tableCalls = 0;
  alerts.invalidateStockAlertsCache();
});

describe('loadStockAlerts ผ่าน RPC get_stock_alert_summary', () => {
  it('ใช้ผลจากฐานข้อมูลโดยไม่ดึง stock_balances', async () => {
    rpcResult = {
      data: { out_count: 3, top: [{ id: 9, part_code: 'CS-BE0010001', part_name: 'X', unit: 'ชิ้น', min_stock: 2, main_type: null, on_hand: 0 }] },
      error: null,
    };
    const r = await alerts.loadStockAlerts(5);
    expect(r.outCount).toBe(3);
    expect(r.lowCount).toBe(0);
    expect(r.top).toHaveLength(1);
    expect(r.top[0]).toMatchObject({ id: 9, part_code: 'CS-BE0010001', status: 'out', onHand: 0, min: 2 });
    expect(tableCalls).toBe(0);
  });

  it('ยังไม่มีฟังก์ชันในฐานข้อมูล → ถอยกลับไปใช้วิธีเดิม และไม่เรียก RPC ซ้ำ', async () => {
    rpcResult = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.get_stock_alert_summary' } };
    const first = await alerts.loadStockAlerts(5);
    expect(first.outCount).toBe(1); // ยอดคงเหลือ 0 → หมด (จากวิธีเดิม)
    expect(tableCalls).toBeGreaterThan(0);
    await alerts.loadStockAlerts(0);
    expect(rpcCalls).toBe(1);
  });

  it('ผลจาก RPC รูปแบบผิด → ถอยกลับไปใช้วิธีเดิม', async () => {
    rpcResult = { data: { nope: true }, error: null };
    const r = await alerts.loadStockAlerts(5);
    expect(r.outCount).toBe(1);
  });
});
