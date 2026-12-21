import { beforeEach, describe, expect, it, vi } from 'vitest';

let balances = [];

function makeQuery() {
  const q = {
    _range: [0, 999],
    select() { return q; },
    order() { return q; },
    range(from, to) { q._range = [from, to]; return q; },
    then(resolve, reject) {
      const [from, to] = q._range;
      return Promise.resolve({ data: balances.slice(from, to + 1), error: null, count: balances.length }).then(resolve, reject);
    },
  };
  return q;
}

vi.mock('../core/supabase.js', () => ({ supabase: { from: () => makeQuery() } }));
vi.mock('./parts.js', () => ({
  loadAllActiveParts: async () => [{ id: 1, part_code: 'A-0001', part_name: 'A', unit: 'ชิ้น', min_stock: 0 }],
  getCategoryCode: (p) => String(p.part_code).slice(0, 3),
}));
vi.mock('./forecast.js', async (importActual) => ({ ...(await importActual()), loadUsageSince: async () => [] }));

const { loadRunoutSoon, invalidateRunoutCache } = await import('./runoutSoon.js');

beforeEach(() => {
  invalidateRunoutCache();
  balances = [{ part_id: 1, quantity_on_hand: 5, quantity_reserved: 0 }];
});

describe('loadRunoutSoon: เพดานยอดคงเหลือ', () => {
  it('ยอดคงเหลือเกิน 50,000 แถว → โยน error ไม่คำนวณจากยอดที่อ่านไม่ครบ และไม่แคชผลที่พลาด', async () => {
    balances = Array.from({ length: 50001 }, (_, i) => ({ part_id: 1000 + i, quantity_on_hand: 1, quantity_reserved: 0 }));
    await expect(loadRunoutSoon()).rejects.toThrow('50,000');
    balances = [{ part_id: 1, quantity_on_hand: 5, quantity_reserved: 0 }];
    await expect(loadRunoutSoon()).resolves.toMatchObject({ total: 0 });
  });
});
