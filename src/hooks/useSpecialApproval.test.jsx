// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ calls: [], result: null }));

vi.mock('../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../test/supabaseMock.js');
  return {
    supabase: {
      from: (table) =>
        queryBuilder((state) => {
          mocks.calls.push({ table, filters: state.filters });
          const out = mocks.result();
          if (out instanceof Error) throw out;
          return out;
        }),
    },
  };
});

import useSpecialApproval from './useSpecialApproval.js';

const USER = { id: 'u1' };

beforeEach(() => {
  mocks.calls = [];
  mocks.result = () => ({ count: 1, error: null });
});
afterEach(cleanup);

describe('useSpecialApproval', () => {
  it('มีใบเบิกที่รอเราอนุมัติกรณีพิเศษ → true และกรองเฉพาะของผู้ใช้ + สถานะรออนุมัติ', async () => {
    const { result } = renderHook(() => useSpecialApproval(USER, 0, 0));
    await waitFor(() => expect(result.current).toBe(true));
    const { table, filters } = mocks.calls[0];
    expect(table).toBe('stock_requests');
    expect(filters).toContainEqual(['eq', 'special_approval', true]);
    expect(filters).toContainEqual(['eq', 'special_approver_id', 'u1']);
    expect(filters).toContainEqual(['in', 'status', ['pending_department', 'pending_final']]);
  });

  it('ไม่มีใบเบิกที่ถูกกำหนดให้ → false', async () => {
    mocks.result = () => ({ count: 0, error: null });
    const { result } = renderHook(() => useSpecialApproval(USER, 0, 0));
    await waitFor(() => expect(mocks.calls).toHaveLength(1));
    expect(result.current).toBe(false);
  });

  it('คิวรี error (เช่นยังไม่ได้รัน migration 20261119) → false ไม่กระทบส่วนอื่น', async () => {
    mocks.result = () => ({ count: 5, error: { message: 'column does not exist' } });
    const { result } = renderHook(() => useSpecialApproval(USER, 0, 0));
    await waitFor(() => expect(mocks.calls).toHaveLength(1));
    expect(result.current).toBe(false);
  });

  it('คิวรีโยนข้อผิดพลาด → false', async () => {
    mocks.result = () => new Error('boom');
    const { result } = renderHook(() => useSpecialApproval(USER, 0, 0));
    await waitFor(() => expect(mocks.calls).toHaveLength(1));
    expect(result.current).toBe(false);
  });

  it('ยังไม่ล็อกอิน → ไม่คิวรี', () => {
    const { result } = renderHook(() => useSpecialApproval(null, 0, 0));
    expect(result.current).toBe(false);
    expect(mocks.calls).toHaveLength(0);
  });

  it('คิวรีใหม่เมื่อ reloadKey หรือ liveRefreshKey เปลี่ยน และกลับเป็น false เมื่อสิทธิ์หมด', async () => {
    const { result, rerender } = renderHook(({ r, l }) => useSpecialApproval(USER, r, l), {
      initialProps: { r: 0, l: 0 },
    });
    await waitFor(() => expect(result.current).toBe(true));
    mocks.result = () => ({ count: 0, error: null });
    rerender({ r: 1, l: 0 });
    await waitFor(() => expect(result.current).toBe(false));
    rerender({ r: 1, l: 1 });
    await waitFor(() => expect(mocks.calls).toHaveLength(3));
  });
});
