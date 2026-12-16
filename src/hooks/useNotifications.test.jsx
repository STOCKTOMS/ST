// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  rows: [],
  unread: 0,
  inserts: [],
  updates: [],
  realtime: null,
  listener: undefined,
}));

vi.mock('../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../test/supabaseMock.js');
  return {
    supabase: {
      from: () => {
        const qb = queryBuilder((state) => {
          const isCount = state.filters.some((f) => f[0] === 'select' && f[2]?.head);
          if (isCount) return { data: null, count: mocks.unread, error: null };
          return { data: mocks.rows, error: null };
        });
        qb.insert = (row) => {
          mocks.inserts.push(row);
          return { select: () => ({ single: () => Promise.resolve({ data: { id: 'db-1' }, error: null }) }) };
        };
        qb.update = (patch) => {
          mocks.updates.push(patch);
          return queryBuilder(() => ({ error: null }));
        };
        return qb;
      },
      channel: () => {
        const ch = {
          on: (_evt, _cfg, cb) => { mocks.realtime = cb; return ch; },
          subscribe: () => ch,
        };
        return ch;
      },
      removeChannel: vi.fn(),
    },
  };
});
vi.mock('../lib/core/activityLog.js', () => ({
  setActivityListener: (fn) => { mocks.listener = fn; },
}));

import useNotifications from './useNotifications.js';

const row = (over = {}) => ({
  id: 'n1', message: 'ใบเบิกรออนุมัติ', category: 'info', created_at: '2026-12-16T01:00:00Z',
  is_read: false, target_page: 'approvals', ref_id: 'r1', ...over,
});

beforeEach(() => {
  sessionStorage.clear();
  Object.assign(mocks, { rows: [row()], unread: 1, inserts: [], updates: [], realtime: null, listener: undefined });
});
afterEach(() => vi.clearAllMocks());

describe('useNotifications', () => {
  it('โหลดรายการ + จำนวนที่ยังไม่อ่าน และบันทึก "เข้าสู่ระบบสำเร็จ" ครั้งเดียวต่อการเข้าสู่ระบบ', async () => {
    const { result } = renderHook(() => useNotifications({ userId: 'u1' }));
    await waitFor(() => expect(result.current.notifications.length).toBeGreaterThan(0));
    expect(result.current.notifications.some((n) => n.id === 'n1' && n.targetPage === 'approvals')).toBe(true);
    await waitFor(() => expect(mocks.inserts).toHaveLength(1));
    expect(mocks.inserts[0]).toMatchObject({ user_id: 'u1', message: 'เข้าสู่ระบบสำเร็จ', category: 'login' });

    // เปิดใหม่ในเซสชันเดิม ไม่แจ้งซ้ำ
    renderHook(() => useNotifications({ userId: 'u1' }));
    await new Promise((r) => setTimeout(r, 30));
    expect(mocks.inserts).toHaveLength(1);
  });

  it('เปิดเมนู = อ่านทั้งหมด ตัวเลขหาย และมาร์กรายการใหม่ไว้ไฮไลต์', async () => {
    sessionStorage.setItem('toms_login_notified', 'u1');
    const { result } = renderHook(() => useNotifications({ userId: 'u1' }));
    await waitFor(() => expect(result.current.unreadCount).toBe(1));

    act(() => result.current.toggleNotifications());
    expect(result.current.notifOpen).toBe(true);
    expect(result.current.unreadCount).toBe(0);
    expect(result.current.newNotifIds.has('n1')).toBe(true);
    expect(result.current.notifications.every((n) => n.read)).toBe(true);
    expect(mocks.updates).toContainEqual({ is_read: true });

    act(() => result.current.toggleNotifications());
    expect(result.current.notifOpen).toBe(false);
  });

  it('แจ้งเตือนเรียลไทม์: ข้ามแถวไม่มี target_page, แถวใหม่เพิ่มตัวเลขและเรียก onLiveRefresh, แถวซ้ำไม่ซ้อน', async () => {
    sessionStorage.setItem('toms_login_notified', 'u1');
    mocks.rows = [];
    mocks.unread = 0;
    const onLiveRefresh = vi.fn();
    const { result } = renderHook(() => useNotifications({ userId: 'u1', onLiveRefresh }));
    await waitFor(() => expect(mocks.realtime).toBeTypeOf('function'));

    act(() => mocks.realtime({ new: row({ id: 'x0', target_page: null }) }));
    expect(result.current.unreadCount).toBe(0);
    expect(onLiveRefresh).not.toHaveBeenCalled();

    act(() => mocks.realtime({ new: row({ id: 'x1' }) }));
    act(() => mocks.realtime({ new: row({ id: 'x1' }) }));
    expect(result.current.notifications.filter((n) => n.id === 'x1')).toHaveLength(1);
    expect(result.current.unreadCount).toBe(2); // นับตามจำนวนเหตุการณ์ที่เข้ามา (เหมือนเดิมก่อนแยกไฟล์)
    expect(onLiveRefresh).toHaveBeenCalledTimes(2);
  });

  it('เมนูเปิดอยู่ตอนมีแจ้งเตือนใหม่ = ถือว่าอ่านแล้ว ไม่เพิ่มตัวเลข', async () => {
    sessionStorage.setItem('toms_login_notified', 'u1');
    mocks.rows = [];
    mocks.unread = 0;
    const { result } = renderHook(() => useNotifications({ userId: 'u1' }));
    await waitFor(() => expect(mocks.realtime).toBeTypeOf('function'));
    act(() => result.current.toggleNotifications());
    mocks.updates.length = 0;

    act(() => mocks.realtime({ new: row({ id: 'x2' }) }));
    expect(result.current.unreadCount).toBe(0);
    expect(mocks.updates).toContainEqual({ is_read: true });
  });

  it('activityLog เรียก listener แล้วบันทึกเป็นแจ้งเตือน และ resetNotifications ล้างทั้งหมด', async () => {
    sessionStorage.setItem('toms_login_notified', 'u1');
    const { result } = renderHook(() => useNotifications({ userId: 'u1' }));
    await waitFor(() => expect(mocks.listener).toBeTypeOf('function'));

    await act(async () => { mocks.listener({ message: 'เพิ่มสินค้า', category: 'create' }); });
    expect(mocks.inserts.at(-1)).toMatchObject({ message: 'เพิ่มสินค้า', category: 'create' });
    expect(result.current.notifications[0].text).toBe('เพิ่มสินค้า');

    act(() => result.current.resetNotifications());
    expect(result.current.notifications).toEqual([]);
    expect(result.current.unreadCount).toBe(0);
    expect(result.current.notifOpen).toBe(false);
  });

  it('ไม่มีผู้ใช้ = ไม่ยิงคิวรีและไม่บันทึกอะไร', async () => {
    const { result } = renderHook(() => useNotifications({ userId: null }));
    await act(async () => { await result.current.pushNotification('x'); });
    expect(mocks.inserts).toHaveLength(0);
    expect(mocks.realtime).toBeNull();
  });
});
