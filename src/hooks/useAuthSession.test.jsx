// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getSession: null,
  listener: null,
  unsubscribe: null,
}));

vi.mock('../lib/core/supabase.js', () => ({
  supabase: {
    auth: {
      getSession: () => mocks.getSession(),
      onAuthStateChange: (cb) => {
        mocks.listener = cb;
        return { data: { subscription: { unsubscribe: mocks.unsubscribe } } };
      },
    },
  },
}));

import useAuthSession from './useAuthSession.js';

beforeEach(() => {
  mocks.getSession = async () => ({ data: { session: { user: { id: 'u1' } } }, error: null });
  mocks.listener = null;
  mocks.unsubscribe = vi.fn();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useAuthSession', () => {
  it('เริ่มที่ loading แล้วได้ user จากเซสชัน', async () => {
    const { result } = renderHook(() => useAuthSession());
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user).toEqual({ id: 'u1' });
    expect(result.current.error).toBe('');
  });

  it('ไม่มีเซสชัน = user เป็น null', async () => {
    mocks.getSession = async () => ({ data: { session: null }, error: null });
    const { result } = renderHook(() => useAuthSession());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user).toBeNull();
  });

  it('getSession คืน error → แจ้งข้อความ ไม่มี user', async () => {
    mocks.getSession = async () => ({ data: { session: null }, error: { message: 'x' } });
    const { result } = renderHook(() => useAuthSession());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe('ตรวจสอบสถานะเข้าสู่ระบบไม่สำเร็จ');
    expect(result.current.user).toBeNull();
  });

  it('getSession โยนข้อผิดพลาด (เช่นเน็ตหลุด) → แจ้งเชื่อมต่อไม่สำเร็จ และเลิก loading', async () => {
    mocks.getSession = async () => {
      throw new Error('network');
    };
    const { result } = renderHook(() => useAuthSession());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe('เชื่อมต่อ Supabase ไม่สำเร็จ');
  });

  it('ติดตามล็อกอิน/ออกจากระบบผ่าน onAuthStateChange และ clearError ล้างข้อความ', async () => {
    mocks.getSession = async () => ({ data: { session: null }, error: { message: 'x' } });
    const { result } = renderHook(() => useAuthSession());
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => mocks.listener('SIGNED_IN', { user: { id: 'u2' } }));
    expect(result.current.user).toEqual({ id: 'u2' });
    act(() => mocks.listener('SIGNED_OUT', null));
    expect(result.current.user).toBeNull();
    act(() => result.current.clearError());
    expect(result.current.error).toBe('');
  });

  it('เลิกติดตามเมื่อ unmount และไม่อัปเดต state หลังจากนั้น', async () => {
    let resolve;
    mocks.getSession = () => new Promise((r) => { resolve = r; });
    const { result, unmount } = renderHook(() => useAuthSession());
    unmount();
    expect(mocks.unsubscribe).toHaveBeenCalledTimes(1);
    resolve({ data: { session: { user: { id: 'late' } } }, error: null });
    await Promise.resolve();
    expect(result.current.user).toBeNull();
  });
});
