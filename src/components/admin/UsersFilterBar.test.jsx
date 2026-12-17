// @vitest-environment jsdom
// เทสต์ UsersFilterBar (แยกจาก AdminUsers.jsx ใน REV.32): ค่าตัวกรองและตัวนับมาจาก props
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import UsersFilterBar from './UsersFilterBar.jsx';

afterEach(cleanup);

function setup(overrides = {}) {
  const handlers = {
    onSearchChange: vi.fn(),
    onDepartmentFilterChange: vi.fn(),
    onRoleFilterChange: vi.fn(),
    onStatusFilterChange: vi.fn(),
    onClear: vi.fn(),
  };
  const props = {
    search: '',
    departmentFilter: 'all',
    roleFilter: 'all',
    statusFilter: 'all',
    totalCount: 10,
    resultCount: 10,
    departmentFilterOptions: [
      { id: 1, name: 'ช่างไฟ', is_active: true },
      { id: 2, name: 'แผนกเก่า', is_active: false },
    ],
    departmentCounts: { 1: 4 },
    noDepartmentCount: 3,
    roleCounts: { approver: 2, admin: 1 },
    noRoleCount: 5,
    getDepartmentName: (id) => (String(id) === '1' ? 'ช่างไฟ' : 'ไม่พบข้อมูลแผนก'),
    hasActiveFilter: false,
    ...handlers,
    ...overrides,
  };
  render(<UsersFilterBar {...props} />);
  return handlers;
}

describe('UsersFilterBar', () => {
  it('แสดงตัวเลือกแผนกพร้อมจำนวน, แผนกปิดใช้งานมีป้าย, แผนกที่ไม่มีคนนับเป็น 0', () => {
    setup();
    expect(screen.getByRole('option', { name: 'ทุกแผนก (10 คน)' })).toBeTruthy();
    expect(screen.getByRole('option', { name: /ช่างไฟ \(4 คน\)/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /แผนกเก่า \(0 คน\) \(ปิดใช้งาน\)/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'ไม่ระบุแผนก (3 คน)' })).toBeTruthy();
  });

  it('แสดงตัวเลือกบทบาทพร้อมจำนวน และตัวเลือกยังไม่กำหนดบทบาท', () => {
    setup();
    expect(screen.getByRole('option', { name: 'ผู้อนุมัติใบเบิก (2 คน)' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'ผู้ดูแลระบบ (1 คน)' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'ผู้รับของหรือคืนของ (0 คน)' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'ยังไม่ได้กำหนดบทบาท (5 คน)' })).toBeTruthy();
  });

  it('แต่ละช่องแสดงค่าปัจจุบันและส่งค่าใหม่ให้ตัวจัดการที่ถูกตัว', () => {
    const h = setup({ search: 'สม', departmentFilter: '1', roleFilter: 'admin', statusFilter: 'inactive' });
    expect(screen.getByLabelText('ค้นหาผู้ใช้งาน').value).toBe('สม');
    expect(screen.getByLabelText('กรองตามแผนก').value).toBe('1');
    expect(screen.getByLabelText('กรองตามบทบาท').value).toBe('admin');
    expect(screen.getByLabelText('กรองตามสถานะบัญชี').value).toBe('inactive');

    fireEvent.change(screen.getByLabelText('ค้นหาผู้ใช้งาน'), { target: { value: 'x' } });
    fireEvent.change(screen.getByLabelText('กรองตามแผนก'), { target: { value: 'none' } });
    fireEvent.change(screen.getByLabelText('กรองตามบทบาท'), { target: { value: 'approver' } });
    fireEvent.change(screen.getByLabelText('กรองตามสถานะบัญชี'), { target: { value: 'active' } });
    expect(h.onSearchChange).toHaveBeenCalledWith('x');
    expect(h.onDepartmentFilterChange).toHaveBeenCalledWith('none');
    expect(h.onRoleFilterChange).toHaveBeenCalledWith('approver');
    expect(h.onStatusFilterChange).toHaveBeenCalledWith('active');
  });

  it('ไม่มีตัวกรอง: สรุปจำนวนอย่างเดียว ไม่มีปุ่มล้าง', () => {
    setup({ resultCount: 7 });
    expect(screen.getByText(/พบพนักงานและผู้ใช้งาน 7 รายการ/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'ล้างตัวกรอง' })).toBeNull();
  });

  it('สรุปตัวกรองแผนก: ชื่อแผนก / ไม่ระบุแผนก', () => {
    setup({ departmentFilter: '1', hasActiveFilter: true });
    expect(screen.getByText(/ในแผนก ช่างไฟ/)).toBeTruthy();
    cleanup();
    setup({ departmentFilter: 'none', hasActiveFilter: true });
    expect(screen.getByText(/ในแผนก ที่ไม่ระบุแผนก/)).toBeTruthy();
  });

  it('สรุปตัวกรองบทบาท: ชื่อบทบาท / ยังไม่ได้กำหนด / รหัสที่ไม่รู้จักแสดงตามเดิม', () => {
    setup({ roleFilter: 'store_head', hasActiveFilter: true });
    expect(screen.getByText(/บทบาท ผู้อนุมัติจ่ายของหรือรับคืน/)).toBeTruthy();
    cleanup();
    setup({ roleFilter: 'none', hasActiveFilter: true });
    expect(screen.getByText(/บทบาท ที่ยังไม่ได้กำหนด/)).toBeTruthy();
    cleanup();
    setup({ roleFilter: 'mystery', hasActiveFilter: true });
    expect(screen.getByText(/บทบาท mystery/)).toBeTruthy();
  });

  it('ตัวกรองสถานะอย่างเดียวไม่เพิ่มข้อความแผนก/บทบาท แต่มีปุ่มล้าง', () => {
    const h = setup({ statusFilter: 'active', hasActiveFilter: true });
    const summary = screen.getByText(/พบพนักงานและผู้ใช้งาน/).textContent;
    expect(summary).not.toContain('ในแผนก');
    expect(summary).not.toContain('บทบาท');
    fireEvent.click(screen.getByRole('button', { name: 'ล้างตัวกรอง' }));
    expect(h.onClear).toHaveBeenCalledTimes(1);
  });
});
