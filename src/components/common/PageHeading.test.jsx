// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PageHeading, SidebarBadge } from './PageHeading.jsx';

afterEach(cleanup);

describe('PageHeading', () => {
  it('แสดงชื่อและคำอธิบายของหน้าที่รู้จัก', () => {
    render(<PageHeading page="approvals" title="อนุมัติใบเบิก" />);
    expect(screen.getByRole('heading', { name: 'อนุมัติใบเบิก' })).toBeTruthy();
    expect(screen.getByText(/ใบเบิกที่รอพิจารณา/)).toBeTruthy();
  });

  it('หน้าที่ไม่รู้จักแสดงเฉพาะชื่อ ไม่พัง', () => {
    render(<PageHeading page="unknown-page" title="ทดสอบ" />);
    expect(screen.getByRole('heading', { name: 'ทดสอบ' })).toBeTruthy();
  });

  it('ปุ่มบนแถบหัวของหน้าจัดการผู้ใช้พาไปหน้าเชิญพนักงาน', () => {
    const onNavigate = vi.fn();
    render(<PageHeading page="admin-users" title="จัดการผู้ใช้งาน" onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole('button', { name: /เชิญพนักงาน/ }));
    expect(onNavigate).toHaveBeenCalledWith('invite');
  });
});

describe('SidebarBadge', () => {
  it('ไม่แสดงเมื่อเป็น 0', () => {
    const { container } = render(<SidebarBadge count={0} label="รออนุมัติ" />);
    expect(container.firstChild).toBeNull();
  });
  it('แสดงตัวเลขพร้อมป้ายอ่านหน้าจอ และตัดเป็น 99+', () => {
    render(<SidebarBadge count={5} label="รออนุมัติ" />);
    expect(screen.getByLabelText('รออนุมัติ 5 รายการ').textContent).toBe('5');
    cleanup();
    render(<SidebarBadge count={250} label="รออนุมัติ" />);
    expect(screen.getByLabelText('รออนุมัติ 250 รายการ').textContent).toBe('99+');
  });
});
