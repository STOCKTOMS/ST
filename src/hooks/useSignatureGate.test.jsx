// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ calls: [], result: null }));

vi.mock('../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../test/supabaseMock.js');
  return {
    supabase: {
      from: (table) =>
        queryBuilder((state) => {
          mocks.calls.push({ table, filters: state.filters });
          return mocks.result();
        }),
    },
  };
});

import useSignatureGate from './useSignatureGate.js';

const USER = { id: 'u1' };
const HAS = () => ({ data: { user_id: 'u1' }, error: null });
const NONE = () => ({ data: null, error: null });
const FAIL = () => ({ data: null, error: { message: 'เน็ตหลุด' } });

beforeEach(() => {
  mocks.calls = [];
  mocks.result = HAS;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useSignatureGate', () => {
  it('ยังไม่ล็อกอิน: ไม่คิวรี และไม่ล็อก', () => {
    const { result } = renderHook(() => useSignatureGate(null));
    expect(result.current.hasSignature).toBeNull();
    expect(result.current.signatureLocked).toBe(false);
    expect(mocks.calls).toHaveLength(0);
  });

  it('มีลายเซ็น → ปลดล็อก และคิวรีด้วย user id ของตัวเอง', async () => {
    const { result } = renderHook(() => useSignatureGate(USER));
    expect(result.current.signatureLocked).toBe(true); // ระหว่างตรวจ ล็อกไว้ก่อน
    await waitFor(() => expect(result.current.hasSignature).toBe(true));
    expect(result.current.signatureLocked).toBe(false);
    expect(mocks.calls[0].table).toBe('user_signatures');
    expect(mocks.calls[0].filters).toContainEqual(['eq', 'user_id', 'u1']);
  });

  it('ไม่มีลายเซ็น → hasSignature=false และยังล็อก', async () => {
    mocks.result = NONE;
    const { result } = renderHook(() => useSignatureGate(USER));
    await waitFor(() => expect(result.current.hasSignature).toBe(false));
    expect(result.current.signatureLocked).toBe(true);
  });

  it('ตรวจครั้งแรกพลาด → แจ้งข้อผิดพลาด คงสถานะกำลังตรวจ; กดลองใหม่แล้วตรวจซ้ำสำเร็จ', async () => {
    mocks.result = FAIL;
    const { result } = renderHook(() => useSignatureGate(USER));
    await waitFor(() => expect(result.current.signatureCheckError).toBe('เน็ตหลุด'));
    expect(result.current.hasSignature).toBeNull();
    expect(result.current.signatureLocked).toBe(true);

    mocks.result = HAS;
    act(() => result.current.retrySignatureCheck());
    expect(result.current.signatureCheckError).toBe('');
    await waitFor(() => expect(result.current.hasSignature).toBe(true));
    expect(mocks.calls).toHaveLength(2);
  });

  it('กลับมาที่หน้าต่าง: ตรวจซ้ำเงียบ ๆ เจอลายเซ็นใหม่ที่เพิ่มจากอีกแท็บ → ปลดล็อก', async () => {
    mocks.result = NONE;
    const { result } = renderHook(() => useSignatureGate(USER));
    await waitFor(() => expect(result.current.hasSignature).toBe(false));
    mocks.result = HAS;
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(result.current.hasSignature).toBe(true));
  });

  it('ตรวจซ้ำเงียบ ๆ แล้วพลาด → คงสถานะ "มีลายเซ็น" ไว้ ไม่ล็อกเพราะเน็ตหลุดชั่วคราว ไม่โชว์ error', async () => {
    const { result } = renderHook(() => useSignatureGate(USER));
    await waitFor(() => expect(result.current.hasSignature).toBe(true));
    mocks.result = FAIL;
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(mocks.calls).toHaveLength(2));
    expect(result.current.hasSignature).toBe(true);
    expect(result.current.signatureCheckError).toBe('');
    expect(result.current.signatureLocked).toBe(false);
  });

  it('แท็บถูกซ่อน (visibility hidden) ไม่ตรวจซ้ำ', async () => {
    const { result } = renderHook(() => useSignatureGate(USER));
    await waitFor(() => expect(result.current.hasSignature).toBe(true));
    const spy = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await Promise.resolve();
    expect(mocks.calls).toHaveLength(1);
    spy.mockRestore();
  });

  it('ออกจากระบบ → รีเซ็ตเป็นกำลังตรวจ และเลิกฟังเหตุการณ์ของหน้าต่าง', async () => {
    const { result, rerender } = renderHook(({ user }) => useSignatureGate(user), {
      initialProps: { user: USER },
    });
    await waitFor(() => expect(result.current.hasSignature).toBe(true));
    rerender({ user: null });
    expect(result.current.hasSignature).toBeNull();
    expect(result.current.signatureLocked).toBe(false);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await Promise.resolve();
    expect(mocks.calls).toHaveLength(1);
  });

  it('user object ใหม่แต่ id เดิม (token ต่ออายุ) ไม่ตรวจลายเซ็นซ้ำ', async () => {
    const { result, rerender } = renderHook(({ user }) => useSignatureGate(user), {
      initialProps: { user: { id: 'u1' } },
    });
    await waitFor(() => expect(result.current.hasSignature).toBe(true));
    rerender({ user: { id: 'u1', refreshed: true } });
    await Promise.resolve();
    expect(mocks.calls).toHaveLength(1);
  });
});
