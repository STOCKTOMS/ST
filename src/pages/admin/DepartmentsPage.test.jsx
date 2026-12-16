// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ ops: [], result: { data: [{ id: 'd1', name: 'x', is_active: true }], error: null } }));

// ตัวต่อ query ที่บันทึกลำดับคำสั่ง แล้วตอบตาม mocks.result (await ได้)
vi.mock('../../lib/core/supabase.js', () => ({
  supabase: {
    from: (table) => {
      const op = { table, calls: [] };
      mocks.ops.push(op);
      const b = {};
      for (const m of ['insert', 'update', 'eq', 'select']) {
        b[m] = (...args) => {
          op.calls.push([m, ...args]);
          return b;
        };
      }
      b.then = (resolve, reject) => Promise.resolve(mocks.result).then(resolve, reject);
      return b;
    },
  },
}));

import DepartmentsPage from './DepartmentsPage.jsx';

const DEPTS = [
  { id: 'd1', name: 'ซ่อมบำรุง', is_active: true },
  { id: 'd2', name: 'ผลิต', is_active: false },
];

function setup(props = {}) {
  const onRefresh = vi.fn();
  const utils = render(
    <DepartmentsPage departments={DEPTS} loading={false} loadError="" isAdmin onRefresh={onRefresh} onNavigate={() => {}} {...props} />
  );
  return { onRefresh, ...utils };
}
const rowOf = (name) => screen.getByText(name).closest('tr');
const lastOp = () => mocks.ops.at(-1);
const editInput = (container) => container.querySelector('.inline-edit-input'); // ช่องแก้ชื่อในตาราง (ช่องเพิ่มแผนกด้านบนใช้ชื่อเดียวกัน)

beforeEach(() => {
  mocks.ops = [];
  mocks.result = { data: [{ id: 'd1', name: 'x', is_active: true }], error: null };
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('DepartmentsPage', () => {
  it('แสดงแผนกพร้อมสถานะ และ "กำลังโหลด" เมื่อ loading', () => {
    setup();
    expect(within(rowOf('ซ่อมบำรุง')).getByText('เปิดใช้งาน')).toBeTruthy();
    expect(within(rowOf('ผลิต')).getByText('ปิดใช้งาน')).toBeTruthy();
    cleanup();
    setup({ loading: true });
    expect(screen.getByText('กำลังโหลดแผนก...')).toBeTruthy();
  });

  it('เพิ่มแผนก: ส่งชื่อที่ตัดช่องว่างแล้ว, ล้างช่อง, แสดงข้อความสำเร็จ, เรียกรีเฟรช', async () => {
    const { onRefresh } = setup();
    const input = screen.getByPlaceholderText('กรอกชื่อแผนก');
    fireEvent.change(input, { target: { value: '  คลังสินค้า  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'เพิ่มแผนก' }));
    expect(await screen.findByText('เพิ่มแผนกสำเร็จ')).toBeTruthy();
    expect(lastOp().table).toBe('departments');
    expect(lastOp().calls[0]).toEqual(['insert', { name: 'คลังสินค้า', is_active: true }]);
    expect(input.value).toBe('');
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('ชื่อซ้ำ (23505) แสดงข้อความเฉพาะ ไม่รีเฟรช', async () => {
    mocks.result = { data: null, error: { code: '23505', message: 'dup' } };
    const { onRefresh } = setup();
    fireEvent.change(screen.getByPlaceholderText('กรอกชื่อแผนก'), { target: { value: 'ผลิต' } });
    fireEvent.click(screen.getByRole('button', { name: 'เพิ่มแผนก' }));
    expect(await screen.findByText(/ชื่อแผนกนี้มีอยู่แล้ว/)).toBeTruthy();
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('ชื่อว่าง (ช่องว่างล้วน) ไม่เรียกฐานข้อมูล', () => {
    setup();
    fireEvent.change(screen.getByPlaceholderText('กรอกชื่อแผนก'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'เพิ่มแผนก' }));
    expect(screen.getByText('กรุณากรอกชื่อแผนก')).toBeTruthy();
    expect(mocks.ops).toHaveLength(0);
  });

  it('ไม่ใช่ admin: ปฏิเสธการเพิ่มโดยไม่เรียกฐานข้อมูล', () => {
    setup({ isAdmin: false });
    fireEvent.change(screen.getByPlaceholderText('กรอกชื่อแผนก'), { target: { value: 'ใหม่' } });
    fireEvent.click(screen.getByRole('button', { name: 'เพิ่มแผนก' }));
    expect(screen.getByText('บัญชีนี้ไม่มีสิทธิ์เพิ่มแผนก')).toBeTruthy();
    expect(mocks.ops).toHaveLength(0);
  });

  it('แก้ชื่อ: บันทึกชื่อใหม่ตามแผนกที่เลือก แล้วรีเฟรช', async () => {
    const { onRefresh, container } = setup();
    fireEvent.click(within(rowOf('ซ่อมบำรุง')).getByRole('button', { name: 'แก้ไข' }));
    const edit = editInput(container);
    expect(edit.value).toBe('ซ่อมบำรุง');
    fireEvent.change(edit, { target: { value: 'ซ่อมบำรุงกลาง' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
    expect(await screen.findByText('บันทึกการแก้ไขแผนกสำเร็จ')).toBeTruthy();
    expect(lastOp().calls).toEqual([['update', { name: 'ซ่อมบำรุงกลาง' }], ['eq', 'id', 'd1']]);
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('ยกเลิกการแก้ไขกลับเป็นแสดงชื่อเดิม', () => {
    const { container } = setup();
    fireEvent.click(within(rowOf('ซ่อมบำรุง')).getByRole('button', { name: 'แก้ไข' }));
    expect(editInput(container)).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(editInput(container)).toBeNull();
    expect(screen.getByText('ซ่อมบำรุง')).toBeTruthy();
    expect(mocks.ops).toHaveLength(0);
  });

  it('ปิดใช้งาน: ถามยืนยันก่อน ไม่ยืนยันก็ไม่เรียกฐานข้อมูล', async () => {
    const { onRefresh } = setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(within(rowOf('ซ่อมบำรุง')).getByRole('button', { name: 'ปิดใช้งาน' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(mocks.ops).toHaveLength(0);

    confirm.mockReturnValue(true);
    fireEvent.click(within(rowOf('ซ่อมบำรุง')).getByRole('button', { name: 'ปิดใช้งาน' }));
    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
    expect(lastOp().calls[0]).toEqual(['update', { is_active: false }]);
    expect(lastOp().calls[1]).toEqual(['eq', 'id', 'd1']);
    expect(screen.getByText('ปิดใช้งานแผนก "ซ่อมบำรุง" สำเร็จ')).toBeTruthy();
  });

  it('เปิดใช้งานแผนกที่ปิดอยู่: ส่ง is_active true', async () => {
    mocks.result = { data: [{ id: 'd2', name: 'ผลิต', is_active: true }], error: null };
    const { onRefresh } = setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(within(rowOf('ผลิต')).getByRole('button', { name: 'เปิดใช้งาน' }));
    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
    expect(lastOp().calls[0]).toEqual(['update', { is_active: true }]);
    expect(lastOp().calls[1]).toEqual(['eq', 'id', 'd2']);
  });

  it('RLS ไม่ให้แก้ (ไม่มีแถวถูกแก้) แสดงข้อผิดพลาด ไม่รีเฟรช', async () => {
    mocks.result = { data: [], error: null };
    const { onRefresh } = setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(within(rowOf('ซ่อมบำรุง')).getByRole('button', { name: 'ปิดใช้งาน' }));
    expect(await screen.findByText(/ตรวจสอบสิทธิ์ RLS/)).toBeTruthy();
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('ข้อผิดพลาดตอนโหลดแสดงจาก loadError และปุ่มรีเฟรชเรียก onRefresh', () => {
    const { onRefresh } = setup({ loadError: 'โหลดแผนกไม่สำเร็จ', departments: [] });
    expect(screen.getByText('โหลดแผนกไม่สำเร็จ')).toBeTruthy();
    expect(screen.queryByText('ยังไม่มีข้อมูลแผนก')).toBeNull(); // มี error จึงไม่ขึ้นว่า "ยังไม่มีข้อมูล"
    fireEvent.click(screen.getByRole('button', { name: 'รีเฟรชแผนก' }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('ข้อผิดพลาดจากการกดปุ่มถูกล้างเมื่อกดรีเฟรช (เหมือนเดิมที่โหลดใหม่ล้าง error)', () => {
    setup();
    fireEvent.change(screen.getByPlaceholderText('กรอกชื่อแผนก'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'เพิ่มแผนก' }));
    expect(screen.getByText('กรุณากรอกชื่อแผนก')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'รีเฟรชแผนก' }));
    expect(screen.queryByText('กรุณากรอกชื่อแผนก')).toBeNull();
  });

  it('ไม่มีแผนกและไม่มี error แสดง "ยังไม่มีข้อมูลแผนก"', () => {
    setup({ departments: [] });
    expect(screen.getByText('ยังไม่มีข้อมูลแผนก')).toBeTruthy();
  });
});
