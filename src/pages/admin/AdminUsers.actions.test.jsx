// @vitest-environment jsdom
// เทสต์ระดับหน้าของ handler ใน AdminUsers: บันทึกแก้ไข, ซิงก์ Username, ลบ, เปิด/ปิดใช้งาน
// (ก่อนแยก handler ออกเป็น hook ใน REV.33) supabase และ SignatureManager ถูกจำลอง ไม่ได้ทดสอบกับ Supabase จริง
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  tables: {},
  invoke: vi.fn(),
  writes: [],
  writeErrors: {},
  fromCalls: [],
}));

vi.mock('../../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  return {
    supabase: {
      rpc: async () => ({ data: null, error: null }),
      auth: { getUser: async () => ({ data: { user: { id: 'admin-me' } }, error: null }) },
      functions: { invoke: (...args) => mocks.invoke(...args) },
      from: (table) => {
        mocks.fromCalls.push(table);
        const builder = queryBuilder((state) => {
          const eqs = state.filters.filter(([m]) => m === 'eq');
          const rows = (mocks.tables[table] ?? []).filter((row) => eqs.every(([, col, value]) => String(row[col]) === String(value)));
          return { data: rows, error: mocks.writeErrors[`${table}.select`] || null };
        });
        for (const op of ['update', 'insert', 'upsert', 'delete']) {
          builder[op] = (values) => {
            mocks.writes.push({ table, op, values });
            return queryBuilder(() => ({ data: null, error: mocks.writeErrors[`${table}.${op}`] || null }));
          };
        }
        return builder;
      },
    },
  };
});

vi.mock('../../components/user/SignatureManager.jsx', () => ({ default: () => null }));

import AdminUsers from './AdminUsers.jsx';

const SOMCHAI = 'Somchai Jaidee';
const SOMYING = 'Somying Rakdee';

let confirmSpy;

beforeEach(() => {
  mocks.writes = [];
  mocks.writeErrors = {};
  mocks.fromCalls = [];
  mocks.invoke = vi.fn(async () => ({ data: { success: true }, error: null }));
  mocks.tables = {
    profiles: [
      { user_id: 'u1', full_name: SOMCHAI, username: 'somchai.j', employee_code: 'E001', department_id: 1, position: 'ช่างไฟฟ้า', role: 'requester', is_active: true },
      { user_id: 'u3', full_name: 'Inactive Person', username: 'inactive.p', employee_code: 'E003', department_id: 1, position: 'ช่าง', role: 'requester', is_active: false },
      { user_id: 'admin-me', full_name: 'Admin Myself', username: 'admin.m', employee_code: 'E000', department_id: 1, position: 'ผู้ดูแล', role: 'admin', is_active: true },
    ],
    employee_directory: [
      // E001 จับคู่กับบัญชี u1 (มี directory_id และ Username ในทะเบียนต่างจากที่ Login)
      { id: 'd1', employee_code: 'E001', full_name: SOMCHAI, username: 'somchai.new', department_id: 1, position: 'ช่างไฟฟ้า', role: 'requester', is_active: true },
      { id: 'd2', employee_code: 'E002', full_name: SOMYING, username: 'somying.r', department_id: 2, position: 'พนักงานคลัง', role: 'approver', is_active: true },
    ],
    departments: [
      { id: 1, name: 'ช่างไฟ', is_active: true },
      { id: 2, name: 'ช่างกล', is_active: true },
    ],
    user_roles: [{ user_id: 'u1', role: 'approver' }, { user_id: 'u3', role: 'requester' }],
    employee_department_access: [],
    employee_directory_department_access: [],
    line_links: [],
  };
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function renderPage() {
  render(<AdminUsers />);
  await screen.findByText(SOMCHAI);
  await screen.findByText(SOMYING);
}

function rowOf(name) {
  return screen.getAllByText(name).map((el) => el.closest('tr')).find(Boolean);
}

const writesOf = (table, op) => mocks.writes.filter((w) => w.table === table && w.op === op);
const editPanel = () => screen.getByRole('heading', { name: 'แก้ไขข้อมูลผู้ใช้งาน' }).closest('.admin-user-form-panel');

function openEdit(name = SOMCHAI) {
  fireEvent.click(within(rowOf(name)).getByRole('button', { name: 'แก้ไขข้อมูล' }));
}
function submitEdit() {
  fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));
}

describe('AdminUsers — บันทึกแก้ไขผู้ใช้ที่มีบัญชี', () => {
  it('บันทึกสำเร็จโดยไม่เปลี่ยนบทบาท: อัปเดตโปรไฟล์ + สิทธิ์แผนก, ไม่เรียก update_role, ซิงก์ทะเบียน, แจ้งผลและปิดแผง', async () => {
    await renderPage();
    openEdit();
    fireEvent.change(screen.getByLabelText('ตำแหน่ง'), { target: { value: 'หัวหน้าช่าง' } });
    fireEvent.click(screen.getByLabelText('ช่างกล'));
    submitEdit();
    expect(await screen.findByText('บันทึกข้อมูลผู้ใช้งานสำเร็จ')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'แก้ไขข้อมูลผู้ใช้งาน' })).toBeNull();

    expect(writesOf('profiles', 'update')).toEqual([{ table: 'profiles', op: 'update', values: { full_name: SOMCHAI, username: 'somchai.j', department_id: '1', position: 'หัวหน้าช่าง' } }]);
    expect(writesOf('employee_department_access', 'delete')).toHaveLength(1);
    expect(writesOf('employee_department_access', 'insert')[0].values).toEqual([
      { user_id: 'u1', department_id: '1' },
      { user_id: 'u1', department_id: '2' },
    ]);
    expect(mocks.invoke).not.toHaveBeenCalled();
    // บัญชีที่จับคู่กับทะเบียนแล้ว: ซิงก์ข้อมูลพื้นฐานกลับทะเบียน (ไม่แตะตารางสิทธิ์แผนกของทะเบียน)
    expect(writesOf('employee_directory', 'update')).toEqual([{ table: 'employee_directory', op: 'update', values: { full_name: SOMCHAI, username: 'somchai.j', department_id: '1', position: 'หัวหน้าช่าง', role: 'approver' } }]);
    expect(writesOf('employee_directory_department_access', 'insert')).toEqual([]);
  });

  it('ไม่เลือกแผนกเลย: ลบสิทธิ์แผนกเดิมและไม่ insert', async () => {
    await renderPage();
    openEdit();
    fireEvent.click(screen.getByLabelText('ช่างไฟ'));
    submitEdit();
    await screen.findByText('บันทึกข้อมูลผู้ใช้งานสำเร็จ');
    expect(writesOf('employee_department_access', 'delete')).toHaveLength(1);
    expect(writesOf('employee_department_access', 'insert')).toEqual([]);
  });

  it('เปลี่ยนบทบาท: เรียก admin-manage-user action update_role ด้วย user_id และบทบาทใหม่', async () => {
    await renderPage();
    openEdit();
    fireEvent.change(screen.getByLabelText('บทบาท'), { target: { value: 'store_head' } });
    submitEdit();
    await screen.findByText('บันทึกข้อมูลผู้ใช้งานสำเร็จ');
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).toHaveBeenCalledWith('admin-manage-user', { body: { action: 'update_role', user_id: 'u1', new_role: 'store_head' } });
  });

  it('บัญชีที่ยังไม่มีบทบาทเลยในตาราง: เรียก update_role แม้ค่าบทบาทไม่เปลี่ยน', async () => {
    mocks.tables.user_roles = [];
    await renderPage();
    openEdit();
    submitEdit();
    await screen.findByText('บันทึกข้อมูลผู้ใช้งานสำเร็จ');
    expect(mocks.invoke).toHaveBeenCalledWith('admin-manage-user', { body: { action: 'update_role', user_id: 'u1', new_role: 'requester' } });
  });

  it('Username ผิดรูปแบบ: แสดงข้อความในแผง ไม่คิวรีและไม่เขียนฐานข้อมูล', async () => {
    await renderPage();
    openEdit();
    fireEvent.change(screen.getByLabelText(/Username สำหรับเข้าสู่ระบบ/), { target: { value: 'ab' } });
    submitEdit();
    expect(await within(editPanel()).findByText(/Username ต้องมี 3-40 ตัว/)).toBeTruthy();
    expect(mocks.writes).toEqual([]);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('Username ซ้ำกับบัญชีอื่น: แจ้งในแผง ไม่เขียนอะไร', async () => {
    await renderPage();
    openEdit();
    fireEvent.change(screen.getByLabelText(/Username สำหรับเข้าสู่ระบบ/), { target: { value: 'Admin.M' } });
    submitEdit();
    expect(await within(editPanel()).findByText(/Username นี้ถูกใช้กับบัญชี Login อื่นแล้ว/)).toBeTruthy();
    expect(mocks.writes).toEqual([]);
  });

  it('Username ซ้ำกับพนักงานอื่นในทะเบียน: แจ้งในแผง ไม่เขียนอะไร', async () => {
    await renderPage();
    openEdit();
    fireEvent.change(screen.getByLabelText(/Username สำหรับเข้าสู่ระบบ/), { target: { value: 'somying.r' } });
    submitEdit();
    expect(await within(editPanel()).findByText(/Username นี้ถูกใช้ในทะเบียนพนักงานแล้ว/)).toBeTruthy();
    expect(mocks.writes).toEqual([]);
  });

  it('ใช้ Username เดิมของตัวเอง (ซึ่งมีอยู่ในตารางอยู่แล้ว) ได้ ไม่ถือว่าซ้ำ', async () => {
    await renderPage();
    openEdit();
    submitEdit();
    await screen.findByText('บันทึกข้อมูลผู้ใช้งานสำเร็จ');
  });

  it('อัปเดตโปรไฟล์พลาด: แสดงข้อความ ไม่เรียก update_role แผงยังเปิดและปุ่มกลับมากดได้', async () => {
    mocks.writeErrors['profiles.update'] = { message: 'rls denied' };
    await renderPage();
    openEdit();
    fireEvent.change(screen.getByLabelText('บทบาท'), { target: { value: 'store_head' } });
    submitEdit();
    expect(await within(editPanel()).findByText(/บันทึกข้อมูลไม่สำเร็จ: rls denied/)).toBeTruthy();
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(writesOf('employee_department_access', 'delete')).toEqual([]);
    expect(screen.getByRole('button', { name: 'บันทึกข้อมูล' }).disabled).toBe(false);
    expect(screen.queryByText('บันทึกข้อมูลผู้ใช้งานสำเร็จ')).toBeNull();
  });

  it('ลบสิทธิ์แผนกเดิมพลาด: หยุดโดยไม่ insert และแจ้งข้อผิดพลาด', async () => {
    mocks.writeErrors['employee_department_access.delete'] = { message: 'delete failed' };
    await renderPage();
    openEdit();
    submitEdit();
    expect(await within(editPanel()).findByText(/delete failed/)).toBeTruthy();
    expect(writesOf('employee_department_access', 'insert')).toEqual([]);
  });

  it('เปลี่ยนบทบาทพลาด (Edge Function error): แจ้งข้อความที่อ่านได้ ไม่ซิงก์ทะเบียน', async () => {
    mocks.invoke = vi.fn(async () => ({ data: null, error: { context: { json: async () => ({ error: 'forbidden' }) } } }));
    await renderPage();
    openEdit();
    fireEvent.change(screen.getByLabelText('บทบาท'), { target: { value: 'store_head' } });
    submitEdit();
    expect(await within(editPanel()).findByText(/เปลี่ยนบทบาทไม่สำเร็จ \(forbidden\)/)).toBeTruthy();
    expect(writesOf('employee_directory', 'update')).toEqual([]);
  });

  it('เปลี่ยนบทบาทไม่สำเร็จ (success=false): แสดงข้อความจากเซิร์ฟเวอร์', async () => {
    mocks.invoke = vi.fn(async () => ({ data: { success: false, error: 'ห้ามลดบทบาทตัวเอง' }, error: null }));
    await renderPage();
    openEdit();
    fireEvent.change(screen.getByLabelText('บทบาท'), { target: { value: 'store_head' } });
    submitEdit();
    expect(await within(editPanel()).findByText(/ห้ามลดบทบาทตัวเอง/)).toBeTruthy();
  });
});

describe('AdminUsers — บันทึกแก้ไขพนักงานที่มีแต่ในทะเบียน', () => {
  it('เขียนสิทธิ์หลายแผนกลงตารางสิทธิ์ของทะเบียน (ลบของเดิมแล้ว insert ตามที่เลือก) และไม่เรียก Edge Function', async () => {
    await renderPage();
    fireEvent.click(within(rowOf(SOMYING)).getByRole('button', { name: 'แก้ไขข้อมูล' }));
    fireEvent.click(screen.getByLabelText('ช่างไฟ'));
    submitEdit();
    expect(await screen.findByText(/บันทึกข้อมูลทะเบียนพนักงานและสิทธิ์หลายแผนกสำเร็จ/)).toBeTruthy();
    expect(writesOf('employee_directory_department_access', 'delete')).toHaveLength(1);
    expect(writesOf('employee_directory_department_access', 'insert')[0].values).toEqual([
      { directory_id: 'd2', department_id: '2' },
      { directory_id: 'd2', department_id: '1' },
    ]);
    expect(writesOf('profiles', 'update')).toEqual([]);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('อัปเดตทะเบียนพลาด: แจ้งในแผงและไม่แตะตารางสิทธิ์', async () => {
    mocks.writeErrors['employee_directory.update'] = { message: 'dir failed' };
    await renderPage();
    fireEvent.click(within(rowOf(SOMYING)).getByRole('button', { name: 'แก้ไขข้อมูล' }));
    submitEdit();
    const panel = screen.getByRole('heading', { name: 'แก้ไขข้อมูลทะเบียนพนักงาน' }).closest('.admin-user-form-panel');
    expect(await within(panel).findByText(/dir failed/)).toBeTruthy();
    expect(writesOf('employee_directory_department_access', 'delete')).toEqual([]);
  });
});

describe('AdminUsers — ใช้ Username จากทะเบียนในการ Login', () => {
  const syncButton = () => screen.getByRole('button', { name: 'ใช้ชื่อนี้ในการ Login' });

  it('ยืนยันแล้ว: อัปเดต profiles.username เป็นค่าในทะเบียน แจ้งผล และข้อความยืนยันระบุชื่อเก่า/ใหม่', async () => {
    await renderPage();
    fireEvent.click(syncButton());
    expect(await screen.findByText(`อัปเดต Username ของ "${SOMCHAI}" เป็น "somchai.new" แล้ว`)).toBeTruthy();
    expect(writesOf('profiles', 'update')).toEqual([{ table: 'profiles', op: 'update', values: { username: 'somchai.new' } }]);
    expect(confirmSpy.mock.calls[0][0]).toContain('จาก "somchai.j" เป็น "somchai.new"');
  });

  it('ไม่ยืนยัน: ไม่เขียนอะไร', async () => {
    confirmSpy.mockReturnValue(false);
    await renderPage();
    fireEvent.click(syncButton());
    expect(mocks.writes).toEqual([]);
    expect(mocks.fromCalls.filter((t) => t === 'profiles').length).toBe(1); // มีแต่การโหลดรายชื่อครั้งแรก
  });

  it('Username ในทะเบียนผิดรูปแบบ: แจ้งเตือนโดยไม่ถามยืนยัน', async () => {
    mocks.tables.employee_directory[0].username = 'ab';
    await renderPage();
    fireEvent.click(syncButton());
    expect(await screen.findByText(/Username ในทะเบียนไม่ตรงรูปแบบ/)).toBeTruthy();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(mocks.writes).toEqual([]);
  });

  it('ซ้ำกับบัญชีอื่น: แจ้งข้อผิดพลาด ไม่อัปเดต', async () => {
    mocks.tables.employee_directory[0].username = 'admin.m';
    await renderPage();
    fireEvent.click(syncButton());
    expect(await screen.findByText(/อัปเดต Username ไม่สำเร็จ: Username นี้ถูกใช้กับบัญชี Login อื่นแล้ว/)).toBeTruthy();
    expect(mocks.writes).toEqual([]);
  });

  it('อัปเดตพลาด: แจ้งข้อผิดพลาด และปุ่มกลับมากดได้', async () => {
    mocks.writeErrors['profiles.update'] = { message: 'rls' };
    await renderPage();
    fireEvent.click(syncButton());
    expect(await screen.findByText(/อัปเดต Username ไม่สำเร็จ: rls/)).toBeTruthy();
    await waitFor(() => expect(syncButton().disabled).toBe(false));
  });
});

describe('AdminUsers — ลบข้อมูล', () => {
  it('ไม่ยืนยัน: ไม่ลบ', async () => {
    confirmSpy.mockReturnValue(false);
    await renderPage();
    fireEvent.click(within(rowOf(SOMYING)).getByRole('button', { name: 'ลบข้อมูล' }));
    expect(mocks.writes).toEqual([]);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('พนักงานที่มีแต่ในทะเบียน: ลบจากตารางทะเบียนโดยตรง ไม่เรียก Edge Function', async () => {
    await renderPage();
    fireEvent.click(within(rowOf(SOMYING)).getByRole('button', { name: 'ลบข้อมูล' }));
    expect(await screen.findByText(`ลบข้อมูล "${SOMYING}" สำเร็จ`)).toBeTruthy();
    expect(writesOf('employee_directory', 'delete')).toHaveLength(1);
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(confirmSpy.mock.calls[0][0]).toContain(SOMYING);
  });

  it('บัญชี Login: เรียก admin-delete-user ด้วย user_id แล้วโหลดรายชื่อใหม่', async () => {
    await renderPage();
    const before = mocks.fromCalls.filter((t) => t === 'profiles').length;
    fireEvent.click(within(rowOf(SOMCHAI)).getByRole('button', { name: 'ลบข้อมูล' }));
    expect(await screen.findByText(`ลบข้อมูล "${SOMCHAI}" สำเร็จ`)).toBeTruthy();
    expect(mocks.invoke).toHaveBeenCalledWith('admin-delete-user', { body: { user_id: 'u1' } });
    await waitFor(() => expect(mocks.fromCalls.filter((t) => t === 'profiles').length).toBeGreaterThan(before));
  });

  it('เซิร์ฟเวอร์ปฏิเสธ (เช่น มีประวัติใบเบิก): แสดงข้อความจากเซิร์ฟเวอร์', async () => {
    mocks.invoke = vi.fn(async () => ({ data: { success: false, message: 'มีประวัติใบเบิก' }, error: null }));
    await renderPage();
    fireEvent.click(within(rowOf(SOMCHAI)).getByRole('button', { name: 'ลบข้อมูล' }));
    expect(await screen.findByText(/ลบข้อมูลไม่สำเร็จ: มีประวัติใบเบิก/)).toBeTruthy();
  });

  it('ลบจากทะเบียนพลาด: แจ้งข้อผิดพลาด', async () => {
    mocks.writeErrors['employee_directory.delete'] = { message: 'fk violation' };
    await renderPage();
    fireEvent.click(within(rowOf(SOMYING)).getByRole('button', { name: 'ลบข้อมูล' }));
    expect(await screen.findByText(/ลบข้อมูลไม่สำเร็จ: fk violation/)).toBeTruthy();
    expect(screen.queryByText(`ลบข้อมูล "${SOMYING}" สำเร็จ`)).toBeNull();
  });
});

describe('AdminUsers — เปิด/ปิดใช้งานบัญชี', () => {
  it('ไม่ยืนยัน: ไม่เรียก Edge Function', async () => {
    confirmSpy.mockReturnValue(false);
    await renderPage();
    fireEvent.click(within(rowOf(SOMCHAI)).getByRole('button', { name: 'ปิดใช้งาน' }));
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('ปิดใช้งานบัญชีที่เปิดอยู่: ส่ง action deactivate และแสดงข้อความจากเซิร์ฟเวอร์ถ้ามี', async () => {
    mocks.invoke = vi.fn(async () => ({ data: { success: true, message: 'ปิดบัญชีแล้ว' }, error: null }));
    await renderPage();
    fireEvent.click(within(rowOf(SOMCHAI)).getByRole('button', { name: 'ปิดใช้งาน' }));
    expect(await screen.findByText('ปิดบัญชีแล้ว')).toBeTruthy();
    expect(mocks.invoke).toHaveBeenCalledWith('admin-manage-user', { body: { action: 'deactivate', user_id: 'u1' } });
    expect(confirmSpy.mock.calls[0][0]).toContain('ปิดใช้งานบัญชี');
  });

  it('เปิดใช้งานบัญชีที่ปิดอยู่: ส่ง action activate และใช้ข้อความมาตรฐานเมื่อเซิร์ฟเวอร์ไม่ส่งข้อความ', async () => {
    await renderPage();
    fireEvent.click(within(rowOf('Inactive Person')).getByRole('button', { name: 'เปิดใช้งาน' }));
    expect(await screen.findByText('เปิดใช้งานบัญชี "Inactive Person" สำเร็จ')).toBeTruthy();
    expect(mocks.invoke).toHaveBeenCalledWith('admin-manage-user', { body: { action: 'activate', user_id: 'u3' } });
  });

  it('เซิร์ฟเวอร์ตอบ success=false: แสดงข้อผิดพลาดพร้อมชื่อการกระทำ', async () => {
    mocks.invoke = vi.fn(async () => ({ data: { success: false, error: 'ไม่มีสิทธิ์' }, error: null }));
    await renderPage();
    fireEvent.click(within(rowOf(SOMCHAI)).getByRole('button', { name: 'ปิดใช้งาน' }));
    expect(await screen.findByText('ปิดใช้งานบัญชีไม่สำเร็จ: ไม่มีสิทธิ์')).toBeTruthy();
  });

  it('Edge Function error: แสดงข้อผิดพลาด และปุ่มกลับมากดได้', async () => {
    mocks.invoke = vi.fn(async () => ({ data: null, error: new Error('network down') }));
    await renderPage();
    fireEvent.click(within(rowOf(SOMCHAI)).getByRole('button', { name: 'ปิดใช้งาน' }));
    expect(await screen.findByText(/ปิดใช้งานบัญชีไม่สำเร็จ: network down/)).toBeTruthy();
    await waitFor(() => expect(within(rowOf(SOMCHAI)).getByRole('button', { name: 'ปิดใช้งาน' }).disabled).toBe(false));
  });

  it('บัญชีตัวเอง: ปุ่มถูกปิด กดแล้วไม่เกิดอะไรขึ้น', async () => {
    await renderPage();
    const button = within(rowOf('Admin Myself')).getByRole('button', { name: 'ปิดใช้งาน' });
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});
