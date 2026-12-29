// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  ops: [],
  directory: [],
  directoryError: null,
  createdDepartment: { id: 'new-d', name: 'ผลิต', is_active: true },
}));

vi.mock('../../lib/core/supabase.js', () => ({
  supabase: {
    functions: { invoke: (...args) => mocks.invoke(...args) },
    from: (table) => {
      const op = { table, calls: [] };
      mocks.ops.push(op);
      const result = () => {
        if (table === 'employee_directory' && op.calls.some(([m]) => m === 'select')) {
          return { data: mocks.directory, error: mocks.directoryError };
        }
        if (table === 'departments' && op.calls.some(([m]) => m === 'insert')) {
          return { data: mocks.createdDepartment, error: null };
        }
        return { data: null, error: null };
      };
      const b = {};
      for (const m of ['select', 'order', 'insert', 'upsert', 'ilike']) {
        b[m] = (...args) => {
          op.calls.push([m, ...args]);
          return b;
        };
      }
      b.single = () => Promise.resolve(result());
      b.maybeSingle = () => Promise.resolve(result());
      b.then = (resolve, reject) => Promise.resolve(result()).then(resolve, reject);
      return b;
    },
  },
}));

import InviteEmployeePage from './InviteEmployeePage.jsx';

const DEPTS = [
  { id: 'd1', name: 'ซ่อมบำรุง', is_active: true },
  { id: 'd2', name: 'คลัง', is_active: true },
];

function setup(props = {}) {
  const onDepartmentsChange = vi.fn();
  const utils = render(
    <InviteEmployeePage
      isAdmin
      departments={DEPTS}
      departmentLoading={false}
      onDepartmentsChange={onDepartmentsChange}
      onNavigate={() => {}}
      {...props}
    />
  );
  return { onDepartmentsChange, ...utils };
}

function fillForm({ username = 'somchai.j', name = 'สมชาย ใจดี', dept = ['d1'], password = 'password123' } = {}) {
  fireEvent.change(screen.getByLabelText('Username สำหรับเข้าสู่ระบบ'), { target: { value: username } });
  fireEvent.change(screen.getByLabelText(/ชื่อ–นามสกุล/), { target: { value: name } });
  const select = screen.getByLabelText('แผนก');
  for (const option of select.options) option.selected = dept.includes(option.value);
  fireEvent.change(select);
  fireEvent.change(document.getElementById('invite-password'), { target: { value: password } });
}

const submit = () => fireEvent.submit(document.querySelector('.invite-form'));

beforeEach(() => {
  mocks.invoke.mockReset();
  mocks.ops = [];
  mocks.directory = [];
  mocks.directoryError = null;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('InviteEmployeePage', () => {
  it('ตรวจข้อมูลก่อนส่ง: ไม่เลือกแผนก / username ผิดรูปแบบ / รหัสผ่านสั้น ไม่เรียก Edge Function', async () => {
    setup();
    fillForm({ dept: [] });
    submit();
    expect(await screen.findByText('กรุณาเลือกอย่างน้อย 1 แผนก')).toBeTruthy();

    fillForm({ username: 'ab' });
    submit();
    expect(await screen.findByText(/Username ต้องมี 3-40 ตัว/)).toBeTruthy();

    fillForm({ password: 'short' });
    submit();
    expect(await screen.findByText('รหัสผ่านเริ่มต้นต้องมีความยาว 8-72 ตัวอักษร')).toBeTruthy();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('สร้างบัญชีสำเร็จ: ส่งพารามิเตอร์ครบ (username ตัวพิมพ์เล็ก) แล้วล้างฟอร์ม', async () => {
    mocks.invoke.mockResolvedValue({ data: { success: true, message: 'สร้างบัญชีสำเร็จแล้ว' }, error: null });
    setup();
    fillForm({ username: 'SomChai.J' });
    submit();
    expect(await screen.findByText('สร้างบัญชีสำเร็จแล้ว')).toBeTruthy();
    const [fn, { body }] = mocks.invoke.mock.calls[0];
    expect(fn).toBe('invite-employee');
    expect(body).toMatchObject({
      username: 'somchai.j',
      full_name: 'สมชาย ใจดี',
      department_ids: ['d1'],
      department_id: 'd1',
      role: 'requester',
      password: 'password123',
    });
    expect(screen.getByLabelText('Username สำหรับเข้าสู่ระบบ').value).toBe('');
    expect(document.getElementById('invite-password').value).toBe('');
  });

  it('Edge Function ตอบ success=false แสดงข้อความจากระบบ และไม่ล้างฟอร์ม', async () => {
    mocks.invoke.mockResolvedValue({ data: { success: false, message: 'Username นี้ถูกใช้แล้ว' }, error: null });
    setup();
    fillForm();
    submit();
    expect(await screen.findByText('Username นี้ถูกใช้แล้ว')).toBeTruthy();
    expect(screen.getByLabelText('Username สำหรับเข้าสู่ระบบ').value).toBe('somchai.j');
  });

  it('Edge Function ล้มเหลว อ่านข้อความจริงจาก error.context', async () => {
    mocks.invoke.mockResolvedValue({
      data: null,
      error: { context: { json: async () => ({ message: 'ไม่มีสิทธิ์' }) } },
    });
    setup();
    fillForm();
    submit();
    expect(await screen.findByText('ส่งคำเชิญไม่สำเร็จ: ไม่มีสิทธิ์')).toBeTruthy();
  });

  it('ไม่ใช่ admin ส่งฟอร์มไม่ได้ และไม่โหลดทะเบียนพนักงาน', async () => {
    setup({ isAdmin: false });
    fillForm();
    submit();
    expect(await screen.findByText('บัญชีนี้ไม่มีสิทธิ์เชิญพนักงาน')).toBeTruthy();
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(mocks.ops.some((op) => op.table === 'employee_directory')).toBe(false);
  });

  it('ปุ่มสร้างบัญชีปิดระหว่างโหลดแผนก', () => {
    setup({ departmentLoading: true });
    expect(screen.getByRole('button', { name: 'สร้างบัญชีพนักงาน' }).disabled).toBe(true);
  });

  it('โหลดทะเบียนพนักงาน แสดงแผนก/บทบาท/สถานะ และรายการว่าง', async () => {
    mocks.directory = [
      { id: 'e1', full_name: 'สมหญิง รักดี', department_id: 'd2', position: 'เจ้าหน้าที่', role: 'store_head', is_active: true },
      { id: 'e2', first_name: 'ก', last_name: 'ข', department_id: null, role: 'unknown', is_active: false },
    ];
    setup();
    const row = (await screen.findByText('สมหญิง รักดี')).closest('tr');
    expect(row.textContent).toContain('คลัง');
    expect(row.textContent).toContain('หัวหน้าคลัง');
    expect(row.textContent).toContain('ปฏิบัติงาน');
    expect(screen.getByText('ก ข').closest('tr').textContent).toContain('ไม่ปฏิบัติงาน');
    expect(screen.getByText(/ทะเบียนพนักงานทั้งหมด \(2 คน\)/)).toBeTruthy();
    cleanup();
    mocks.directory = [];
    setup();
    expect(await screen.findByText('ยังไม่มีรายชื่อพนักงานในทะเบียน')).toBeTruthy();
  });

  it('โหลดทะเบียนล้มเหลวแสดงข้อผิดพลาด', async () => {
    mocks.directoryError = { message: 'rls denied' };
    setup();
    expect(await screen.findByText('rls denied')).toBeTruthy();
  });

  it('นำเข้า CSV: สร้างแผนกใหม่, upsert ทะเบียน, สรุปผล, รายงานแถวที่ผิด', async () => {
    const { onDepartmentsChange } = setup();
    await screen.findByText('ยังไม่มีรายชื่อพนักงานในทะเบียน');
    const csv = ['ชื่อ,นามสกุล,แผนก,ตำแหน่ง,บทบาท', 'สมชาย,ใจดี,ผลิต,ช่าง,approver', ',,ผลิต,ช่าง,requester'].join('\n');
    const file = new File([csv], 'emp.csv', { type: 'text/csv' });
    fireEvent.change(screen.getByLabelText('ไฟล์ CSV รายชื่อพนักงาน'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'นำเข้าพนักงานจาก CSV' }));
    const status = await screen.findByText(/เพิ่มสำเร็จ 1 รายการ · ไม่สำเร็จ 1 รายการ/);
    expect(status.textContent).toContain('แถว 3: กรุณาระบุชื่อพนักงาน');
    const deptInsert = mocks.ops.find((op) => op.table === 'departments' && op.calls.some(([m]) => m === 'insert'));
    expect(deptInsert.calls.find(([m]) => m === 'insert')[1]).toEqual({ name: 'ผลิต', is_active: true });
    const upsert = mocks.ops.filter((op) => op.table === 'employee_directory' && op.calls.some(([m]) => m === 'upsert'));
    expect(upsert).toHaveLength(1);
    const [, row, options] = upsert[0].calls.find(([m]) => m === 'upsert');
    expect(row).toMatchObject({ full_name: 'สมชาย ใจดี', department_id: 'new-d', position: 'ช่าง', role: 'approver', is_active: true });
    expect(options).toEqual({ onConflict: 'employee_code' });
    expect(onDepartmentsChange).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ id: 'new-d' })]));
  });

  it('นำเข้า CSV: ไม่เลือกไฟล์ / ไม่มีคอลัมน์ชื่อ แสดงข้อความ ไม่เขียนฐานข้อมูล', async () => {
    setup();
    await screen.findByText('ยังไม่มีรายชื่อพนักงานในทะเบียน');
    const form = screen.getByLabelText('ไฟล์ CSV รายชื่อพนักงาน').closest('form');
    fireEvent.submit(form);
    expect(await screen.findByText('กรุณาเลือกไฟล์ CSV')).toBeTruthy();
    const file = new File(['แผนก,ตำแหน่ง\nผลิต,ช่าง'], 'bad.csv', { type: 'text/csv' });
    fireEvent.change(screen.getByLabelText('ไฟล์ CSV รายชื่อพนักงาน'), { target: { files: [file] } });
    fireEvent.submit(form);
    await waitFor(() => expect(screen.getByText(/ไม่พบคอลัมน์ชื่อและนามสกุล/)).toBeTruthy());
    expect(mocks.ops.some((op) => op.calls.some(([m]) => m === 'upsert' || m === 'insert'))).toBe(false);
  });
});

describe('InviteEmployeePage: มือถือ', () => {
  it('เลือกหลายแผนกด้วยการติ๊ก และแสดงจำนวนที่เลือก', () => {
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    setup();
    const boxes = screen.getAllByRole('checkbox');
    fireEvent.click(screen.getByRole('checkbox', { name: 'ซ่อมบำรุง' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'คลัง' }));
    expect(screen.getByText(/เลือกแล้ว 2/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'คลัง' }));
    expect(screen.getByText(/เลือกแล้ว 1/)).toBeTruthy();
    expect(boxes.length).toBeGreaterThanOrEqual(2);
    delete window.matchMedia;
  });
});
