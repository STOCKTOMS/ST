// @vitest-environment jsdom
// เทสต์ระดับหน้าของ AdminUsers: ตรวจว่าแผงที่แยกออกไป (REV.29) ถูกเปิด/ปิดและรับค่าจากหน้าถูกต้อง
// supabase และ SignatureManager ถูกจำลอง ไม่ได้ทดสอบกับ Supabase จริง
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  tables: {},
  invoke: vi.fn(),
  writes: [],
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
        // กรองตาม .eq(col, value) เหมือนฐานข้อมูลจริง (ตัวช่วยกลางไม่กรองให้)
        const builder = queryBuilder((state) => {
          const eqs = state.filters.filter(([m]) => m === 'eq');
          const rows = (mocks.tables[table] ?? []).filter((row) => eqs.every(([, col, value]) => String(row[col]) === String(value)));
          return { data: rows, error: null };
        });
        for (const op of ['update', 'insert', 'upsert', 'delete']) {
          builder[op] = (values) => {
            mocks.writes.push({ table, op, values });
            return queryBuilder(() => ({ data: null, error: null }));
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

beforeEach(() => {
  mocks.writes = [];
  mocks.fromCalls = [];
  mocks.invoke = vi.fn(async () => ({ data: { success: true }, error: null }));
  mocks.tables = {
    profiles: [
      {
        user_id: 'u1',
        full_name: SOMCHAI,
        username: 'somchai.j',
        employee_code: 'E001',
        department_id: 1,
        position: 'ช่างไฟฟ้า',
        role: 'requester',
        is_active: true,
      },
      {
        user_id: 'admin-me',
        full_name: 'Admin Myself',
        username: 'admin.m',
        employee_code: 'E000',
        department_id: 1,
        position: 'ผู้ดูแล',
        role: 'admin',
        is_active: true,
      },
    ],
    employee_directory: [
      {
        id: 'd2',
        employee_code: 'E002',
        full_name: SOMYING,
        username: 'somying.r',
        department_id: 2,
        position: 'พนักงานคลัง',
        role: 'approver',
        is_active: true,
      },
    ],
    departments: [
      { id: 1, name: 'ช่างไฟ', is_active: true },
      { id: 2, name: 'ช่างกล', is_active: true },
    ],
    // บทบาทในตาราง user_roles ต่างจากค่าในโปรไฟล์ (requester) จงใจ เพื่อพิสูจน์ว่าหน้าอ่านจากตารางบทบาท
    user_roles: [{ user_id: 'u1', role: 'approver' }],
    employee_department_access: [],
    employee_directory_department_access: [],
    line_links: [],
  };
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

describe('AdminUsers — ข้อมูลจาก hook โหลดข้อมูล', () => {
  it('ปุ่มลบของบัญชีตัวเองถูกปิด (ใช้ id ผู้ใช้ปัจจุบัน) ส่วนบัญชีอื่นกดได้', async () => {
    await renderPage();
    const mine = within(rowOf('Admin Myself')).getByRole('button', { name: 'ลบข้อมูล' });
    const other = within(rowOf(SOMCHAI)).getByRole('button', { name: 'ลบข้อมูล' });
    expect(mine.disabled).toBe(true);
    expect(other.disabled).toBe(false);
  });

  it('สร้างบัญชี Login สำเร็จแล้วหน้าโหลดรายชื่อใหม่ (เรียก reload)', async () => {
    await renderPage();
    const before = mocks.fromCalls.filter((t) => t === 'profiles').length;
    fireEvent.click(screen.getByRole('button', { name: 'สร้างบัญชี Login / ตั้งรหัสผ่าน' }));
    fireEvent.click(screen.getByRole('button', { name: 'สร้างบัญชี Login' }));
    await screen.findByRole('heading', { name: 'สร้างบัญชี Login สำเร็จ' });
    await waitFor(() => expect(mocks.fromCalls.filter((t) => t === 'profiles').length).toBeGreaterThan(before));
  });
});

describe('AdminUsers — แผงแก้ไขข้อมูล', () => {
  it('กดแก้ไขผู้ใช้ที่มีบัญชี: เปิดแผงพร้อมค่าเดิมครบ และยกเลิกแล้วแผงหาย', async () => {
    await renderPage();
    fireEvent.click(within(rowOf(SOMCHAI)).getByRole('button', { name: 'แก้ไขข้อมูล' }));
    expect(screen.getByRole('heading', { name: 'แก้ไขข้อมูลผู้ใช้งาน' })).toBeTruthy();
    expect(screen.getByLabelText('ชื่อ-นามสกุล').value).toBe(SOMCHAI);
    expect(screen.getByLabelText(/Username สำหรับเข้าสู่ระบบ/).value).toBe('somchai.j');
    expect(screen.getByLabelText('ตำแหน่ง').value).toBe('ช่างไฟฟ้า');
    expect(screen.getByLabelText('บทบาท').value).toBe('approver');
    expect(screen.getByLabelText('ช่างไฟ').checked).toBe(true);
    expect(screen.getByLabelText('ช่างกล').checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(screen.queryByRole('heading', { name: 'แก้ไขข้อมูลผู้ใช้งาน' })).toBeNull();
  });

  it('กดแก้ไขพนักงานที่มีแต่ในทะเบียน: หัวข้อเป็นทะเบียนพนักงาน และบทบาทมาจากทะเบียน', async () => {
    await renderPage();
    fireEvent.click(within(rowOf(SOMYING)).getByRole('button', { name: 'แก้ไขข้อมูล' }));
    expect(screen.getByRole('heading', { name: 'แก้ไขข้อมูลทะเบียนพนักงาน' })).toBeTruthy();
    expect(screen.getByLabelText('บทบาท').value).toBe('approver');
    expect(screen.getByLabelText('ช่างกล').checked).toBe(true);
    expect(screen.getByLabelText('ช่างไฟ').checked).toBe(false);
  });

  it('ค่าที่พิมพ์ในแผงถูกเก็บใน state ของหน้า (ช่องแสดงค่าที่พิมพ์)', async () => {
    await renderPage();
    fireEvent.click(within(rowOf(SOMCHAI)).getByRole('button', { name: 'แก้ไขข้อมูล' }));
    fireEvent.change(screen.getByLabelText('ตำแหน่ง'), { target: { value: 'หัวหน้าช่าง' } });
    expect(screen.getByLabelText('ตำแหน่ง').value).toBe('หัวหน้าช่าง');
    fireEvent.click(screen.getByLabelText('ช่างกล'));
    expect(screen.getByLabelText('ช่างกล').checked).toBe(true);
  });

  it('ชื่อว่างแล้วบันทึก: ข้อความผิดพลาดของหน้าไปแสดงในแผงแก้ไข และไม่เขียนฐานข้อมูล', async () => {
    await renderPage();
    fireEvent.click(within(rowOf(SOMCHAI)).getByRole('button', { name: 'แก้ไขข้อมูล' }));
    fireEvent.change(screen.getByLabelText('ชื่อ-นามสกุล'), { target: { value: '   ' } });
    fireEvent.submit(screen.getByLabelText('ชื่อ-นามสกุล').closest('form'));
    const panel = screen.getByRole('heading', { name: 'แก้ไขข้อมูลผู้ใช้งาน' }).closest('.admin-user-form-panel');
    expect(await within(panel).findByText('กรุณากรอกชื่อ-นามสกุล')).toBeTruthy();
    expect(mocks.writes).toEqual([]);
  });

  it('แก้พนักงานในทะเบียนแล้วบันทึก: ค่าจากแผงถูกเขียนลงตารางทะเบียน และแผงปิดพร้อมแจ้งผล', async () => {
    await renderPage();
    fireEvent.click(within(rowOf(SOMYING)).getByRole('button', { name: 'แก้ไขข้อมูล' }));
    fireEvent.change(screen.getByLabelText('ตำแหน่ง'), { target: { value: 'หัวหน้าคลัง' } });
    fireEvent.change(screen.getByLabelText('บทบาท'), { target: { value: 'store_head' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'แก้ไขข้อมูลทะเบียนพนักงาน' })).toBeNull());
    expect(mocks.writes.find((w) => w.table === 'employee_directory' && w.op === 'update')).toEqual({
      table: 'employee_directory',
      op: 'update',
      values: {
        full_name: SOMYING,
        username: 'somying.r',
        department_id: '2',
        position: 'หัวหน้าคลัง',
        role: 'store_head',
      },
    });
  });
});

describe('AdminUsers — สร้างบัญชี Login ให้พนักงานในทะเบียน', () => {
  async function openCreate() {
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'สร้างบัญชี Login / ตั้งรหัสผ่าน' }));
  }

  it('เปิดแผงพร้อม username จากทะเบียนและรหัสชั่วคราวที่สุ่มให้', async () => {
    await openCreate();
    expect(screen.getByRole('heading', { name: 'สร้างบัญชี Login' })).toBeTruthy();
    expect(screen.getByLabelText(/Username \(ใช้เข้าสู่ระบบ\)/).value).toBe('somying.r');
    expect(screen.getByLabelText('รหัสผ่านชั่วคราว').value).toHaveLength(16);
  });

  it('ส่งฟอร์ม: เรียก admin-manage-user ด้วยค่าที่ถูกต้อง แล้วแสดงแผงบัญชีที่สร้างและปิดแผงสร้าง', async () => {
    mocks.invoke = vi.fn(async () => ({ data: { success: true, username: 'somying.r' }, error: null }));
    await openCreate();
    fireEvent.change(screen.getByLabelText('รหัสผ่านชั่วคราว'), { target: { value: 'Temp-Pass-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'สร้างบัญชี Login' }));
    await screen.findByRole('heading', { name: 'สร้างบัญชี Login สำเร็จ' });
    expect(mocks.invoke).toHaveBeenCalledWith('admin-manage-user', {
      body: { action: 'create_login', directory_id: 'd2', username: 'somying.r', password: 'Temp-Pass-01' },
    });
    expect(screen.getByText('Temp-Pass-01').tagName).toBe('STRONG');
    expect(screen.queryByRole('heading', { name: 'สร้างบัญชี Login' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ปิด' }));
    expect(screen.queryByRole('heading', { name: 'สร้างบัญชี Login สำเร็จ' })).toBeNull();
  });

  it('เซิร์ฟเวอร์คัดลอกลายเซ็นจากทะเบียนให้: แผงสำเร็จแจ้งผล / ไม่คัดลอกก็ไม่แจ้ง', async () => {
    mocks.invoke = vi.fn(async () => ({ data: { success: true, username: 'somying.r', signature_copied: true }, error: null }));
    await openCreate();
    fireEvent.click(screen.getByRole('button', { name: 'สร้างบัญชี Login' }));
    expect(await screen.findByText(/นำลายเซ็นที่เก็บไว้ในทะเบียนพนักงานมาใช้กับบัญชีนี้แล้ว/)).toBeTruthy();
    cleanup();
    mocks.invoke = vi.fn(async () => ({ data: { success: true, username: 'somying.r', signature_copied: false }, error: null }));
    await openCreate();
    fireEvent.click(screen.getByRole('button', { name: 'สร้างบัญชี Login' }));
    await screen.findByRole('heading', { name: 'สร้างบัญชี Login สำเร็จ' });
    expect(screen.queryByText(/ลายเซ็นที่เก็บไว้ในทะเบียนพนักงาน/)).toBeNull();
  });

  it('username ผิดรูปแบบ: แสดงข้อความในแผงและไม่เรียก Edge Function', async () => {
    await openCreate();
    fireEvent.change(screen.getByLabelText(/Username \(ใช้เข้าสู่ระบบ\)/), { target: { value: 'ab' } });
    fireEvent.submit(screen.getByLabelText(/Username \(ใช้เข้าสู่ระบบ\)/).closest('form'));
    expect(await screen.findByText(/Username ต้องมี 3-40 ตัว/)).toBeTruthy();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('Edge Function ตอบพลาด: แสดง error ในแผง ปุ่มกลับมากดได้ และไม่ขึ้นแผงสำเร็จ', async () => {
    mocks.invoke = vi.fn(async () => ({ data: { success: false, error: 'username ซ้ำ' }, error: null }));
    await openCreate();
    fireEvent.click(screen.getByRole('button', { name: 'สร้างบัญชี Login' }));
    expect(await screen.findByText(/สร้างบัญชี Login ไม่สำเร็จ: username ซ้ำ/)).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: 'สร้างบัญชี Login' }).disabled).toBe(false));
    expect(screen.queryByRole('heading', { name: 'สร้างบัญชี Login สำเร็จ' })).toBeNull();
  });

  it('ระหว่างรอ Edge Function: ปุ่มแสดง "กำลังสร้าง..." และถูกปิด จนกว่าจะตอบกลับ', async () => {
    let finish;
    mocks.invoke = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    await openCreate();
    fireEvent.click(screen.getByRole('button', { name: 'สร้างบัญชี Login' }));
    const busy = await screen.findByRole('button', { name: 'กำลังสร้าง...' });
    expect(busy.disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'ยกเลิก' }).disabled).toBe(true);
    finish({ data: { success: true, username: 'somying.r' }, error: null });
    await screen.findByRole('heading', { name: 'สร้างบัญชี Login สำเร็จ' });
  });

  it('ยกเลิกปิดแผง', async () => {
    await openCreate();
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(screen.queryByRole('heading', { name: 'สร้างบัญชี Login' })).toBeNull();
  });
});

describe('AdminUsers — จัดการรหัสผ่าน', () => {
  async function openPassword() {
    await renderPage();
    fireEvent.click(within(rowOf(SOMCHAI)).getByRole('button', { name: 'จัดการรหัสผ่าน' }));
  }

  it('เปิดแผงพร้อม Username ของผู้ใช้ และช่องรหัสผ่านว่าง', async () => {
    await openPassword();
    expect(screen.getByRole('heading', { name: 'สร้างรหัสผ่านชั่วคราว' })).toBeTruthy();
    expect(screen.getByText('somchai.j', { selector: 'strong' })).toBeTruthy();
    expect(screen.getByLabelText('รหัสผ่านใหม่').value).toBe('');
  });

  it('สร้างอัตโนมัติแล้วบันทึก: ส่ง user_id และรหัสที่ตรงกับช่อง ตั้งธง must_change_password และแจ้งผลที่หน้า', async () => {
    mocks.invoke = vi.fn(async () => ({ data: { success: true }, error: null }));
    await openPassword();
    fireEvent.click(screen.getByRole('button', { name: 'สร้างรหัสผ่านชั่วคราวอัตโนมัติ' }));
    const generated = screen.getByLabelText('รหัสผ่านใหม่').value;
    expect(generated).toHaveLength(16);
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกรหัสผ่าน' }));
    await screen.findByText(/เปลี่ยนรหัสผ่านสำเร็จ — ให้เข้าสู่ระบบด้วย Username: somchai\.j/);
    expect(mocks.invoke).toHaveBeenCalledWith('admin-manage-user', {
      body: { action: 'update_password', user_id: 'u1', new_password: generated },
    });
    expect(mocks.writes).toEqual([{ table: 'profiles', op: 'update', values: { must_change_password: true } }]);
    expect(screen.queryByRole('heading', { name: 'สร้างรหัสผ่านชั่วคราว' })).toBeNull();
  });

  it('รหัสสั้นเกินไป: แจ้งข้อผิดพลาดที่หน้าและไม่เรียก Edge Function', async () => {
    await openPassword();
    fireEvent.change(screen.getByLabelText('รหัสผ่านใหม่'), { target: { value: 'short' } });
    fireEvent.submit(screen.getByLabelText('รหัสผ่านใหม่').closest('form'));
    expect(await screen.findByText('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร')).toBeTruthy();
    expect(mocks.invoke).not.toHaveBeenCalled();
    // แผงยังเปิดอยู่ ให้แก้แล้วลองใหม่ได้
    expect(screen.getByRole('heading', { name: 'สร้างรหัสผ่านชั่วคราว' })).toBeTruthy();
  });

  it('ยกเลิกปิดแผงและล้างช่องรหัส (เปิดใหม่ต้องว่าง)', async () => {
    await openPassword();
    fireEvent.change(screen.getByLabelText('รหัสผ่านใหม่'), { target: { value: 'something-typed' } });
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(screen.queryByRole('heading', { name: 'สร้างรหัสผ่านชั่วคราว' })).toBeNull();
    fireEvent.click(within(rowOf(SOMCHAI)).getByRole('button', { name: 'จัดการรหัสผ่าน' }));
    expect(screen.getByLabelText('รหัสผ่านใหม่').value).toBe('');
  });
});
