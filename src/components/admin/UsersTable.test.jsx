// @vitest-environment jsdom
// เทสต์ UsersTable (แยกจาก AdminUsers.jsx ใน REV.31): ตารางเรนเดอร์อย่างเดียว ข้อมูลและตัวจัดการมาจาก props
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import UsersTable from './UsersTable.jsx';

afterEach(cleanup);

const account = {
  user_id: 'u1',
  full_name: 'สมชาย ใจดี',
  login_username: 'somchai.j',
  department_id: 1,
  position: 'ช่างไฟฟ้า',
  is_active: true,
};

const directoryOnly = {
  isDirectoryOnly: true,
  directory_id: 'd9',
  full_name: 'สมหญิง รักดี',
  username: 'somying',
  employee_code: 'E009',
  department_id: 2,
};

function setup(overrides = {}) {
  const handlers = {
    onEdit: vi.fn(),
    onManageSignature: vi.fn(),
    onDelete: vi.fn(),
    onCreateLogin: vi.fn(),
    onEditPassword: vi.fn(),
    onToggleStatus: vi.fn(),
    onSyncUsername: vi.fn(),
  };
  const props = {
    rows: [account],
    error: '',
    currentUserId: 'admin-me',
    statusBusyUserId: '',
    getDepartmentName: (id) => (id === 1 ? 'ช่างไฟ' : id === 2 ? 'ช่างกล' : '-'),
    getVisibleRoles: (id) => (id === 'u1' ? ['approver'] : []),
    getLineLink: () => null,
    ...handlers,
    ...overrides,
  };
  render(<UsersTable {...props} />);
  return handlers;
}

const rowOf = (text) => screen.getByText(text).closest('tr');

describe('UsersTable', () => {
  it('แสดงข้อความว่างตามสถานะ error', () => {
    setup({ rows: [] });
    expect(screen.getByText('ไม่พบข้อมูลผู้ใช้งาน')).toBeTruthy();
    cleanup();
    setup({ rows: [], error: 'x' });
    expect(screen.getByText(/ไม่สามารถโหลดข้อมูลได้/)).toBeTruthy();
  });

  it('แสดงข้อมูลแถวบัญชี: ชื่อ, Username, แผนก, ตำแหน่ง, บทบาท, สถานะ', () => {
    setup();
    const row = within(rowOf('สมชาย ใจดี'));
    expect(row.getByText('somchai.j')).toBeTruthy();
    expect(row.getByText('ช่างไฟ')).toBeTruthy();
    expect(row.getByText('ช่างไฟฟ้า')).toBeTruthy();
    expect(row.getByText('ผู้อนุมัติใบเบิก')).toBeTruthy();
    expect(row.getByText('เปิดใช้งาน')).toBeTruthy();
    expect(row.getByText('มีบัญชี Login')).toBeTruthy();
  });

  it('บัญชีที่ is_active เป็น false แสดงปิดใช้งานและปุ่มเปิดใช้งาน', () => {
    setup({ rows: [{ ...account, is_active: false }] });
    const row = within(rowOf('สมชาย ใจดี'));
    expect(row.getByText('ปิดใช้งาน', { selector: 'span' })).toBeTruthy();
    expect(row.getByRole('button', { name: 'เปิดใช้งาน' })).toBeTruthy();
  });

  it('ไม่มี Username แสดงข้อความแทน และแถวที่มีแต่ในทะเบียนใช้ username/รหัสพนักงาน', () => {
    setup({ rows: [{ ...account, login_username: '' }, directoryOnly, { ...directoryOnly, directory_id: 'd10', full_name: 'คนไม่มี username', username: '', employee_code: 'E010' }] });
    expect(within(rowOf('สมชาย ใจดี')).getByText('ยังไม่ได้ตั้ง Username')).toBeTruthy();
    expect(within(rowOf('สมหญิง รักดี')).getByText('somying')).toBeTruthy();
    expect(within(rowOf('คนไม่มี username')).getByText('E010')).toBeTruthy();
  });

  it('แถวทะเบียนที่ยังไม่มีบัญชี: ไม่มีปุ่มรหัสผ่าน/สลับสถานะ แต่มีปุ่มสร้างบัญชี Login', () => {
    const h = setup({ rows: [directoryOnly] });
    const row = within(rowOf('สมหญิง รักดี'));
    expect(row.getByText('ยังไม่มีบัญชี Login')).toBeTruthy();
    expect(row.queryByRole('button', { name: 'จัดการรหัสผ่าน' })).toBeNull();
    expect(row.queryByRole('button', { name: /ปิดใช้งาน|เปิดใช้งาน/ })).toBeNull();
    fireEvent.click(row.getByRole('button', { name: /สร้างบัญชี Login/ }));
    expect(h.onCreateLogin).toHaveBeenCalledWith(directoryOnly);
  });

  it('แถวบัญชีไม่มีปุ่มสร้างบัญชี Login (แม้จับคู่กับทะเบียนแล้วและมี directory_id)', () => {
    setup({ rows: [account, { ...account, user_id: 'u5', full_name: 'จับคู่แล้ว', directory_id: 'd5' }] });
    expect(screen.queryByRole('button', { name: /สร้างบัญชี Login/ })).toBeNull();
  });

  it('ข้อความแถวว่างกว้างเท่าจำนวนคอลัมน์ของหัวตาราง', () => {
    setup({ rows: [] });
    const cell = screen.getByText('ไม่พบข้อมูลผู้ใช้งาน');
    expect(Number(cell.getAttribute('colspan'))).toBe(document.querySelectorAll('thead th').length);
  });

  it('ปุ่มแต่ละตัวเรียกตัวจัดการด้วยแถวที่ถูกต้อง', () => {
    const h = setup();
    const row = within(rowOf('สมชาย ใจดี'));
    fireEvent.click(row.getByRole('button', { name: 'แก้ไขข้อมูล' }));
    fireEvent.click(row.getByRole('button', { name: 'จัดการลายเซ็น' }));
    fireEvent.click(row.getByRole('button', { name: 'ลบข้อมูล' }));
    fireEvent.click(row.getByRole('button', { name: 'จัดการรหัสผ่าน' }));
    fireEvent.click(row.getByRole('button', { name: 'ปิดใช้งาน' }));
    expect(h.onEdit).toHaveBeenCalledWith(account);
    expect(h.onManageSignature).toHaveBeenCalledWith(account);
    expect(h.onDelete).toHaveBeenCalledWith(account);
    expect(h.onEditPassword).toHaveBeenCalledWith(account);
    expect(h.onToggleStatus).toHaveBeenCalledWith(account);
  });

  it('บัญชีตัวเอง: ปิดปุ่มลบและสลับสถานะ พร้อมข้อความ', () => {
    setup({ currentUserId: 'u1' });
    const row = within(rowOf('สมชาย ใจดี'));
    expect(row.getByRole('button', { name: 'ลบข้อมูล' }).disabled).toBe(true);
    expect(row.getByRole('button', { name: 'ปิดใช้งาน' }).disabled).toBe(true);
    expect(row.getByText('บัญชีที่กำลังใช้งานอยู่')).toBeTruthy();
  });

  it('ระหว่างเปลี่ยนสถานะของแถวนั้น: ปุ่มแสดงกำลังดำเนินการและปิดปุ่มลบ แต่แถวอื่นไม่ถูกกระทบ', () => {
    setup({ rows: [account, { ...account, user_id: 'u2', full_name: 'อีกคน' }], statusBusyUserId: 'u1' });
    const busyRow = within(rowOf('สมชาย ใจดี'));
    expect(busyRow.getByRole('button', { name: 'กำลังดำเนินการ...' }).disabled).toBe(true);
    expect(busyRow.getByRole('button', { name: 'ลบข้อมูล' }).disabled).toBe(true);
    const other = within(rowOf('อีกคน'));
    expect(other.getByRole('button', { name: 'ปิดใช้งาน' }).disabled).toBe(false);
    expect(other.getByRole('button', { name: 'ลบข้อมูล' }).disabled).toBe(false);
  });

  it('LINE: ยังไม่เชื่อม / เชื่อมแล้ว (เปิด-ปิดรับแจ้งเตือน, ชื่อ, วันที่)', () => {
    const links = {
      u1: { user_id: 'u1', display_name: 'Somchai', enabled: true, linked_at: '2026-12-01T00:00:00Z' },
      u2: { user_id: 'u2', display_name: '', enabled: false, linked_at: 'not-a-date' },
    };
    setup({
      rows: [account, { ...account, user_id: 'u2', full_name: 'อีกคน' }, { ...account, user_id: 'u3', full_name: 'คนที่สาม' }],
      getLineLink: (id) => links[id] || null,
    });
    const a = within(rowOf('สมชาย ใจดี'));
    expect(a.getByText('เชื่อมต่อแล้ว')).toBeTruthy();
    expect(a.getByText(/Somchai · เปิดรับแจ้งเตือน/)).toBeTruthy();
    expect(a.getByText(/เชื่อมต่อเมื่อ/)).toBeTruthy();
    const b = within(rowOf('อีกคน'));
    expect(b.getByText('ปิดรับแจ้งเตือนชั่วคราว')).toBeTruthy();
    expect(b.queryByText(/เชื่อมต่อเมื่อ/)).toBeNull(); // วันที่เสียไม่แสดง
    expect(within(rowOf('คนที่สาม')).getByText('ยังไม่ได้เชื่อมต่อ')).toBeTruthy();
  });

  it('แถวทะเบียนไม่ค้นหาการเชื่อม LINE (ไม่มี user_id)', () => {
    const getLineLink = vi.fn(() => ({ enabled: true }));
    setup({ rows: [directoryOnly], getLineLink });
    expect(getLineLink).not.toHaveBeenCalled();
  });

  it('ชื่อใน Username ของทะเบียนต่างจากที่ใช้ Login: มีปุ่มซิงก์ และเรียกด้วยแถวนั้น', () => {
    const h = setup({ rows: [{ ...account, directory_username: 'somchai.new' }] });
    fireEvent.click(screen.getByRole('button', { name: 'ใช้ชื่อนี้ในการ Login' }));
    expect(h.onSyncUsername).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'u1' }));
    expect(screen.getByText(/ในทะเบียน: somchai.new/)).toBeTruthy();
  });

  it('ไม่แสดงปุ่มซิงก์เมื่อชื่อตรงกัน (ไม่สนตัวพิมพ์/ช่องว่าง) หรือเป็นแถวทะเบียน', () => {
    setup({ rows: [{ ...account, login_username: ' Somchai.J ', directory_username: 'somchai.j' }, { ...directoryOnly, directory_username: 'other' }] });
    expect(screen.queryByRole('button', { name: 'ใช้ชื่อนี้ในการ Login' })).toBeNull();
  });

  it('แถวทะเบียนใช้บทบาทของตัวเองและซ่อนบทบาทที่เลิกใช้; ไม่มีบทบาทแสดงข้อความ', () => {
    setup({
      rows: [{ ...directoryOnly, role: 'store_head' }, { ...directoryOnly, directory_id: 'd2', full_name: 'เก่า', role: 'storekeeper' }, { ...directoryOnly, directory_id: 'd3', full_name: 'ว่าง' }],
    });
    expect(within(rowOf('สมหญิง รักดี')).getByText('ผู้อนุมัติจ่ายของหรือรับคืน')).toBeTruthy();
    expect(within(rowOf('เก่า')).getByText('ยังไม่ได้กำหนดบทบาท')).toBeTruthy();
    expect(within(rowOf('ว่าง')).getByText('ยังไม่ได้กำหนดบทบาท')).toBeTruthy();
  });

  it('จัดการลายเซ็นแสดงเมื่อมี user_id หรือ directory_id เท่านั้น', () => {
    setup({ rows: [{ full_name: 'ไม่มีรหัส', isDirectoryOnly: true }] });
    expect(screen.queryByRole('button', { name: 'จัดการลายเซ็น' })).toBeNull();
  });
});
