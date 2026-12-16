// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ calls: [], failStalled: false }));

vi.mock('../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../test/supabaseMock.js');
  return {
    supabase: {
      from: (table) =>
        queryBuilder((state) => {
          mocks.calls.push({ table, filters: state.filters });
          const isCount = state.filters.some((f) => f[0] === 'select' && f[2]?.head);
          const isStalled = state.filters.some((f) => f[0] === 'or');
          if (isStalled && mocks.failStalled) return { data: null, count: null, error: { message: 'boom' } };
          if (isStalled) {
            const statuses = state.filters.find((f) => f[0] === 'in')[2];
            return { data: null, count: statuses.includes('pending_issue') ? 7 : 3, error: null };
          }
          return { data: [], count: isCount ? 0 : undefined, error: null };
        }),
    },
  };
});
vi.mock('../lib/stock/dashboardData.js', () => ({
  lastModifiedTime: () => 0,
  loadPendingReturnApprovals: async () => [],
}));
vi.mock('../lib/stock/blankReturn.js', () => ({ loadPendingBlankReturnApprovals: async () => [] }));
vi.mock('../lib/stock/stockAlerts.js', () => ({ loadStockAlerts: async () => ({ outCount: 0, lowCount: 0, top: [] }) }));
vi.mock('../lib/stock/runoutSoon.js', () => ({
  RUNOUT_DEFAULTS: { horizonDays: 14 },
  loadRunoutSoon: async () => ({ total: 0, critical: 0, items: [] }),
}));

import useDashboardExtras from './useDashboardExtras.js';

const run = (props) =>
  renderHook(() => useDashboardExtras({ isAdmin: false, isApprover: false, isStoreHead: false, currentUserId: 'u1', refreshToken: 1, ...props }));
const stalledCalls = () => mocks.calls.filter((c) => c.filters.some((f) => f[0] === 'or'));

beforeEach(() => {
  localStorage.clear();
  mocks.calls = [];
  mocks.failStalled = false;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('useDashboardExtras: ใบเบิกค้างเกินเกณฑ์', () => {
  it('admin ได้ยอดรออนุมัติ/รอจ่ายของแยกกัน ด้วยเกณฑ์เริ่มต้น 48/72 ชม.', async () => {
    const { result } = run({ isAdmin: true });
    await waitFor(() => expect(result.current.stalled.ready).toBe(true));
    expect(result.current.stalled).toMatchObject({ approval: 3, issue: 7, approvalHours: 48, issueHours: 72 });
    expect(stalledCalls()).toHaveLength(2);
    expect(stalledCalls().every((c) => c.table === 'stock_requests')).toBe(true);
  });

  it('ใช้เกณฑ์ที่ผู้ใช้จำไว้ในหน้ารายงาน', async () => {
    localStorage.setItem('toms.report.approvalHours', '24');
    localStorage.setItem('toms.report.issueHours', '96');
    const { result } = run({ isStoreHead: true });
    await waitFor(() => expect(result.current.stalled.ready).toBe(true));
    expect(result.current.stalled).toMatchObject({ approvalHours: 24, issueHours: 96 });
  });

  it('ผู้อนุมัติ/ผู้เบิกทั่วไปไม่ยิงคิวรีนับค้างนาน (หน้ารายงานเข้าไม่ได้)', async () => {
    const { result } = run({ isApprover: true });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(stalledCalls()).toHaveLength(0);
    expect(result.current.stalled.ready).toBe(false);
    const req = run({});
    await waitFor(() => expect(req.result.current.loading).toBe(false));
    expect(stalledCalls()).toHaveLength(0);
  });

  it('คิวรีล้มเหลว: ซ่อนบรรทัดสรุป การ์ดอื่นยังโหลดได้ ไม่มีข้อความ error บนหน้า', async () => {
    mocks.failStalled = true;
    const { result } = run({ isAdmin: true });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(result.current.stalled.ready).toBe(false);
    expect(result.current.error).toBe('');
  });
});
