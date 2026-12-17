// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  results: {},
  calls: [],
  authResult: null,
  consoleError: null,
}));

vi.mock('../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../test/supabaseMock.js');
  return {
    supabase: {
      auth: { getUser: async () => mocks.authResult },
      from: (table) => {
        mocks.calls.push(table);
        return queryBuilder(() => mocks.results[table] ?? { data: [], error: null });
      },
    },
  };
});

import useAdminUsersData from './useAdminUsersData.js';

beforeEach(() => {
  mocks.calls = [];
  mocks.authResult = { data: { user: { id: 'admin-me' } }, error: null };
  mocks.results = {
    profiles: {
      data: [
        { user_id: 'u1', full_name: 'A', department_id: 1 },
        { user_id: 'u2', full_name: 'B', department_id: null },
        { user_id: 'u3', full_name: 'C', department_id: 5 },
        { user_id: 'u4', full_name: 'D', department_id: 6 },
      ],
      error: null,
    },
    employee_department_access: {
      data: [
        { user_id: 'u1', department_id: 1 },
        { user_id: 'u1', department_id: 2 },
        { user_id: 'u3', department_id: 7 },
      ],
      error: null,
    },
    employee_directory_department_access: {
      data: [{ directory_id: 'd1', department_id: 3 }],
      error: null,
    },
    departments: { data: [{ id: 1, name: 'ช่างไฟ', is_active: true }], error: null },
    user_roles: { data: [{ user_id: 'u1', role: 'admin' }], error: null },
    line_links: { data: [{ user_id: 'u1', display_name: 'A', enabled: true }], error: null },
    employee_directory: {
      data: [
        { id: 'd1', full_name: 'D1', department_id: 9 },
        { id: 'd2', full_name: 'D2', department_id: 4 },
        { id: 'd3', full_name: 'D3', department_id: null },
      ],
      error: null,
    },
  };
  mocks.consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function loaded() {
  const hook = renderHook(() => useAdminUsersData());
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}

describe('useAdminUsersData', () => {
  it('เริ่มที่กำลังโหลด และค่าเริ่มต้นเป็นว่างทั้งหมด', () => {
    const { result } = renderHook(() => useAdminUsersData());
    expect(result.current.loading).toBe(true);
    expect(result.current.users).toEqual([]);
    expect(result.current.employeeDirectory).toEqual([]);
    expect(result.current.error).toBe('');
    expect(result.current.currentUserId).toBe('');
  });

  it('โหลดครบ: ผู้ใช้ปัจจุบัน แผนก บทบาท LINE', async () => {
    const { result } = await loaded();
    expect(result.current.error).toBe('');
    expect(result.current.currentUserId).toBe('admin-me');
    expect(result.current.departments).toEqual([{ id: 1, name: 'ช่างไฟ', is_active: true }]);
    expect(result.current.roles).toEqual([{ user_id: 'u1', role: 'admin' }]);
    expect(result.current.lineLinks).toHaveLength(1);
  });

  it('department_ids ของผู้ใช้: ใช้ตารางสิทธิ์ก่อน ไม่มีค่อยถอยไปใช้ department_id เป็นข้อความ ไม่มีเลย = ว่าง', async () => {
    const { result } = await loaded();
    const byId = Object.fromEntries(result.current.users.map((u) => [u.user_id, u.department_ids]));
    expect(byId.u1).toEqual(['1', '2']);
    expect(byId.u2).toEqual([]);
    expect(byId.u3).toEqual(['7']); // ตารางสิทธิ์ชนะ department_id เดิม (5)
    expect(byId.u4).toEqual(['6']); // ไม่มีแถวสิทธิ์ ถอยไปใช้ department_id และแปลงเป็นข้อความ
  });

  it('department_ids ของทะเบียนพนักงาน: ตารางสิทธิ์ก่อน แล้วถอยไป department_id แล้วว่าง', async () => {
    const { result } = await loaded();
    const byId = Object.fromEntries(result.current.employeeDirectory.map((e) => [e.id, e.department_ids]));
    expect(byId.d1).toEqual(['3']); // ชนะ department_id เดิม (9)
    expect(byId.d2).toEqual(['4']);
    expect(byId.d3).toEqual([]);
  });

  it('ข้อมูลว่าง (data เป็น null) ไม่ทำให้พัง', async () => {
    for (const table of Object.keys(mocks.results)) mocks.results[table] = { data: null, error: null };
    const { result } = await loaded();
    expect(result.current.error).toBe('');
    expect(result.current.users).toEqual([]);
    expect(result.current.departments).toEqual([]);
    expect(result.current.roles).toEqual([]);
    expect(result.current.lineLinks).toEqual([]);
    expect(result.current.employeeDirectory).toEqual([]);
  });

  it('โหลดโปรไฟล์พลาด: แจ้งข้อความผิดพลาด ปิดสถานะโหลด และไม่มีข้อมูลค้าง', async () => {
    mocks.results.profiles = { data: null, error: { message: 'permission denied' } };
    const { result } = await loaded();
    expect(result.current.error).toBe('โหลดข้อมูลผู้ใช้งานไม่สำเร็จ: permission denied');
    expect(result.current.users).toEqual([]);
  });

  it('ตรวจผู้ใช้ปัจจุบันพลาด: แจ้งข้อผิดพลาดและยังไม่คิวรีตารางอื่น', async () => {
    mocks.authResult = { data: { user: null }, error: { message: 'session expired' } };
    const { result } = await loaded();
    expect(result.current.error).toContain('session expired');
    expect(mocks.calls).toEqual([]);
  });

  it('อ่าน LINE ไม่ได้ (เช่น RLS): ไม่ให้ทั้งหน้าล้มเหลว', async () => {
    mocks.results.line_links = { data: null, error: { message: 'rls' } };
    const { result } = await loaded();
    expect(result.current.error).toBe('');
    expect(result.current.lineLinks).toEqual([]);
    expect(result.current.users).toHaveLength(4);
  });

  it('โหลดทะเบียนพนักงานพลาด: ทะเบียนว่าง บอกข้อความ แต่ผู้ใช้ยังโหลดได้และไม่ขึ้น error หลัก', async () => {
    mocks.results.employee_directory = { data: null, error: { message: 'no table' } };
    const { result } = await loaded();
    expect(result.current.error).toBe('');
    expect(result.current.users).toHaveLength(4);
    expect(result.current.employeeDirectory).toEqual([]);
    expect(result.current.employeeDirectoryError).toBe('no table');
  });

  it('เคยโหลดทะเบียนได้ แล้วโหลดใหม่พลาด: ล้างรายการเก่าทิ้ง ไม่ค้างข้อมูลที่ไม่ตรงกับความจริง', async () => {
    const { result } = await loaded();
    expect(result.current.employeeDirectory).toHaveLength(3);
    mocks.results.employee_directory = { data: null, error: { message: 'gone' } };
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.employeeDirectoryError).toBe('gone'));
    expect(result.current.employeeDirectory).toEqual([]);
  });

  it('ทะเบียนที่เคยพลาด โหลดใหม่สำเร็จแล้วล้างข้อความผิดพลาด', async () => {
    mocks.results.employee_directory = { data: null, error: { message: 'no table' } };
    const { result } = await loaded();
    expect(result.current.employeeDirectoryError).toBe('no table');
    mocks.results.employee_directory = { data: [{ id: 'd2', full_name: 'D2', department_id: 4 }], error: null };
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.employeeDirectory).toHaveLength(1));
    expect(result.current.employeeDirectoryError).toBe('');
  });

  it('reload() โหลดใหม่และเอาข้อมูลชุดใหม่มาแทน', async () => {
    const { result } = await loaded();
    const before = mocks.calls.filter((t) => t === 'profiles').length;
    expect(before).toBe(1);
    mocks.results.profiles = { data: [{ user_id: 'u9', full_name: 'New' }], error: null };
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.users.map((u) => u.user_id)).toEqual(['u9']));
    expect(mocks.calls.filter((t) => t === 'profiles').length).toBe(2);
  });

  it('โหลดพลาดแล้ว reload สำเร็จ: ล้างข้อความผิดพลาด', async () => {
    mocks.results.profiles = { data: null, error: { message: 'boom' } };
    const { result } = await loaded();
    expect(result.current.error).toContain('boom');
    mocks.results.profiles = { data: [{ user_id: 'u1', full_name: 'A' }], error: null };
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.users).toHaveLength(1));
    expect(result.current.error).toBe('');
  });

  it('reload คืนฟังก์ชันตัวเดิมทุกครั้งที่เรนเดอร์ (ไม่ทำให้ effect ของหน้าวนซ้ำ)', async () => {
    const { result, rerender } = await loaded();
    const first = result.current.reload;
    rerender();
    expect(result.current.reload).toBe(first);
  });
});
