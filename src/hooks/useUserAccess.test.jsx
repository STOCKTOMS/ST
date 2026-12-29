// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ calls: [], tables: {} }));

vi.mock('../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../test/supabaseMock.js');
  return {
    supabase: {
      from: (table) =>
        queryBuilder((state) => {
          mocks.calls.push({ table, filters: state.filters });
          return mocks.tables[table]();
        }),
    },
  };
});

import useUserAccess from './useUserAccess.js';
import { ROLE_DISPLAY_LABELS, ROLE_DISPLAY_ORDER } from '../lib/core/pageMeta.js';

const DEPTS = [
  { id: 1, name: 'คลัง', is_active: true },
  { id: 2, name: 'เก่า', is_active: false },
];
const roles = (...list) => () => ({ data: list.map((role) => ({ role })), error: null });
const callsTo = (table) => mocks.calls.filter((c) => c.table === table);
let assign;

beforeEach(() => {
  mocks.calls = [];
  mocks.tables = {
    user_roles: roles('approver'),
    profiles: () => ({ data: { full_name: '  สมชาย ใจดี ', must_change_password: false }, error: null }),
    departments: () => ({ data: DEPTS, error: null }),
  };
  assign = vi.fn();
  vi.stubGlobal('location', { ...window.location, assign });
  sessionStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useUserAccess', () => {
  it('ยังไม่ล็อกอิน: ค่าว่างทั้งหมด ไม่คิวรี', () => {
    const { result } = renderHook(() => useUserAccess(null));
    expect(result.current).toMatchObject({
      departments: [],
      isAdmin: false,
      isStoreHead: false,
      isApprover: false,
      userFullName: '',
      userRoleLabel: '',
      departmentLoading: false,
      departmentError: '',
    });
    expect(mocks.calls).toHaveLength(0);
  });

  it('ผู้อนุมัติ: ตั้งธงบทบาท ตัดช่องว่างชื่อ ได้ป้ายบทบาท และเห็นเฉพาะแผนกที่เปิดใช้งาน', async () => {
    const { result } = renderHook(() => useUserAccess({ id: 'u1' }));
    await waitFor(() => expect(result.current.departments).toEqual(DEPTS));
    expect(result.current).toMatchObject({ isAdmin: false, isStoreHead: false, isApprover: true });
    expect(result.current.userFullName).toBe('สมชาย ใจดี');
    expect(result.current.userRoleLabel).toBe(ROLE_DISPLAY_LABELS.approver);
    expect(result.current.departmentLoading).toBe(false);
    expect(callsTo('departments')[0].filters).toContainEqual(['eq', 'is_active', true]);
    expect(callsTo('user_roles')[0].filters).toContainEqual(['eq', 'user_id', 'u1']);
  });

  it('admin: ไม่กรอง is_active (เห็นแผนกที่ปิดด้วย)', async () => {
    mocks.tables.user_roles = roles('admin');
    const { result } = renderHook(() => useUserAccess({ id: 'u1' }));
    await waitFor(() => expect(result.current.isAdmin).toBe(true));
    await waitFor(() => expect(result.current.departments).toHaveLength(2));
    expect(callsTo('departments')[0].filters.some((f) => f[0] === 'eq' && f[1] === 'is_active')).toBe(false);
  });

  it('หัวหน้าสโตร์และ department_approver ถูกตั้งธงถูกตัว', async () => {
    mocks.tables.user_roles = roles('store_head', 'department_approver');
    const { result } = renderHook(() => useUserAccess({ id: 'u1' }));
    await waitFor(() => expect(result.current.isStoreHead).toBe(true));
    expect(result.current).toMatchObject({ isAdmin: false, isApprover: true });
  });

  it('หลายบทบาท: ป้ายแสดงบทบาทสูงสุดตามลำดับ ROLE_DISPLAY_ORDER', async () => {
    const all = [...ROLE_DISPLAY_ORDER].reverse();
    mocks.tables.user_roles = roles(...all);
    const { result } = renderHook(() => useUserAccess({ id: 'u1' }));
    await waitFor(() => expect(result.current.userRoleLabel).toBe(ROLE_DISPLAY_LABELS[ROLE_DISPLAY_ORDER[0]]));
  });

  it('ไม่มีบทบาท/ไม่มีโปรไฟล์: ป้ายและชื่อว่าง ไม่พัง', async () => {
    mocks.tables.user_roles = roles();
    mocks.tables.profiles = () => ({ data: null, error: null });
    const { result } = renderHook(() => useUserAccess({ id: 'u1' }));
    await waitFor(() => expect(result.current.departments).toEqual(DEPTS));
    expect(result.current).toMatchObject({ userRoleLabel: '', userFullName: '', isAdmin: false });
  });

  it('โหลดบทบาทไม่สำเร็จ → แจ้งข้อผิดพลาดแผนก และเลิกสถานะโหลด', async () => {
    mocks.tables.user_roles = () => ({ data: null, error: { message: 'permission denied' } });
    const { result } = renderHook(() => useUserAccess({ id: 'u1' }));
    await waitFor(() => expect(result.current.departmentError).toBe('โหลดแผนกไม่สำเร็จ: permission denied'));
    expect(result.current.departmentLoading).toBe(false);
    expect(result.current.departments).toEqual([]);
  });

  it('โหลดแผนกไม่สำเร็จ → แจ้งข้อผิดพลาด แต่บทบาท/ชื่อที่โหลดได้แล้วยังคงอยู่; clearDepartmentError ล้างข้อความ', async () => {
    mocks.tables.departments = () => ({ data: null, error: {} });
    const { result } = renderHook(() => useUserAccess({ id: 'u1' }));
    await waitFor(() => expect(result.current.departmentError).toContain('กรุณาตรวจสอบสิทธิ์ RLS'));
    expect(result.current.isApprover).toBe(true);
    expect(result.current.userFullName).toBe('สมชาย ใจดี');
    act(() => result.current.clearDepartmentError());
    expect(result.current.departmentError).toBe('');
  });

  it('must_change_password=true → พาไปหน้าตั้งรหัสผ่าน และไม่โหลดแผนกต่อ', async () => {
    mocks.tables.profiles = () => ({ data: { full_name: 'ก', must_change_password: true }, error: null });
    renderHook(() => useUserAccess({ id: 'u1' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/set-password?force=1'));
    expect(callsTo('departments')).toHaveLength(0);
  });

  it('must_change_password=true แต่เปลี่ยนรหัสสำเร็จในเซสชันนี้แล้ว → ไม่เด้งวน โหลดแผนกตามปกติ', async () => {
    sessionStorage.setItem('toms_pw_changed', '1');
    mocks.tables.profiles = () => ({ data: { full_name: 'ก', must_change_password: true }, error: null });
    const { result } = renderHook(() => useUserAccess({ id: 'u1' }));
    await waitFor(() => expect(result.current.departments).toEqual(DEPTS));
    expect(assign).not.toHaveBeenCalled();
  });

  it('user object ใหม่แต่ id เดิม (token ต่ออายุ) ไม่คิวรีซ้ำ และไม่กะพริบสถานะโหลด', async () => {
    const { result, rerender } = renderHook(({ user }) => useUserAccess(user), {
      initialProps: { user: { id: 'u1' } },
    });
    await waitFor(() => expect(result.current.departments).toEqual(DEPTS));
    const before = mocks.calls.length;
    rerender({ user: { id: 'u1', refreshed: true } });
    await Promise.resolve();
    expect(result.current.departmentLoading).toBe(false);
    expect(mocks.calls).toHaveLength(before);
  });

  it('reloadDepartments โหลดใหม่จริง', async () => {
    const { result } = renderHook(() => useUserAccess({ id: 'u1' }));
    await waitFor(() => expect(result.current.departments).toEqual(DEPTS));
    mocks.tables.departments = () => ({ data: [DEPTS[0]], error: null });
    act(() => result.current.reloadDepartments());
    await waitFor(() => expect(result.current.departments).toEqual([DEPTS[0]]));
    expect(callsTo('departments')).toHaveLength(2);
  });

  it('ออกจากระบบ: ล้างสิทธิ์ ชื่อ ป้ายบทบาท และแผนก (ไม่ให้คนถัดไปเห็นชื่อคนก่อน)', async () => {
    mocks.tables.user_roles = roles('admin');
    const { result, rerender } = renderHook(({ user }) => useUserAccess(user), {
      initialProps: { user: { id: 'u1' } },
    });
    await waitFor(() => expect(result.current.userFullName).toBe('สมชาย ใจดี'));
    await waitFor(() => expect(result.current.departments).toHaveLength(2));
    rerender({ user: null });
    expect(result.current).toMatchObject({
      isAdmin: false,
      userFullName: '',
      userRoleLabel: '',
      departments: [],
      departmentError: '',
    });
  });

  it('เปลี่ยนผู้ใช้กลางทาง: ผลของคนเก่าที่ตอบมาช้าต้องไม่ทับข้อมูลของคนใหม่', async () => {
    let releaseOld;
    mocks.tables.user_roles = roles('admin');
    const gate = new Promise((r) => { releaseOld = r; });
    mocks.tables.profiles = () => ({ data: { full_name: 'คนเก่า' }, error: null });
    // ทำให้คิวรี departments ของคนเก่าช้า โดยหน่วงที่ builder: ใช้ then ของ Promise ภายนอก
    let first = true;
    mocks.tables.departments = () => {
      if (first) {
        first = false;
        return gate.then(() => ({ data: [{ id: 9, name: 'ของคนเก่า', is_active: true }], error: null }));
      }
      return { data: DEPTS, error: null };
    };
    const { result, rerender } = renderHook(({ user }) => useUserAccess(user), {
      initialProps: { user: { id: 'old' } },
    });
    await waitFor(() => expect(callsTo('departments')).toHaveLength(1));
    mocks.tables.profiles = () => ({ data: { full_name: 'คนใหม่' }, error: null });
    rerender({ user: { id: 'new' } });
    await waitFor(() => expect(result.current.departments).toEqual(DEPTS));
    await act(async () => {
      releaseOld();
      await gate;
    });
    expect(result.current.departments).toEqual(DEPTS);
    expect(result.current.userFullName).toBe('คนใหม่');
  });
});

describe('accessReady', () => {
  it('เป็น false จนกว่าบทบาทจะโหลดเสร็จ (กันข้อความ "ไม่มีสิทธิ์" เด้งก่อนเวลา)', async () => {
    const { result } = renderHook(() => useUserAccess({ id: 'u1' }));
    expect(result.current.accessReady).toBe(false);
    await waitFor(() => expect(result.current.accessReady).toBe(true));
  });
});
