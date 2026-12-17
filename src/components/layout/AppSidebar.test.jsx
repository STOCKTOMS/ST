// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AppSidebar from './AppSidebar.jsx';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function renderSidebar(overrides = {}) {
  const props = {
    activePage: 'dashboard',
    mobileMenuOpen: false,
    signatureLocked: false,
    approvalMenuOpen: true,
    setApprovalMenuOpen: vi.fn(),
    usersMenuOpen: true,
    setUsersMenuOpen: vi.fn(),
    isAdmin: false,
    isApprover: false,
    isStoreHead: false,
    hasSpecialApproval: false,
    sidebarBadges: {},
    userFullName: 'สมชาย ใจดี',
    userRoleLabel: 'ผู้เบิก',
    handleLogout: vi.fn(),
    openPage: vi.fn(),
    ...overrides,
  };
  const utils = render(<AppSidebar {...props} />);
  return { ...utils, props };
}

const has = (name) => screen.queryByRole('button', { name: new RegExp(name) }) !== null;

describe('AppSidebar — เมนูตามสิทธิ์', () => {
  it('ผู้เบิกทั่วไป: ไม่เห็นเมนูอนุมัติ คลัง และผู้ดูแลระบบ', () => {
    renderSidebar();
    expect(has('หน้าหลัก')).toBe(true);
    expect(has('สร้างใบเบิกและคืนของ')).toBe(true);
    expect(has('ฉบับร่างของฉัน')).toBe(true);
    expect(has('งานที่รอดำเนินการ')).toBe(false);
    expect(has('สต็อคการ์ด')).toBe(false);
    expect(has('จัดการผู้ใช้งาน')).toBe(false);
  });

  it('ผู้อนุมัติ: อนุมัติใบเบิก/ใบคืนของ แต่ไม่เห็นอนุมัติจ่ายของ', () => {
    renderSidebar({ isApprover: true });
    expect(has('อนุมัติใบเบิก')).toBe(true);
    expect(has('อนุมัติใบคืนของ')).toBe(true);
    expect(has('อนุมัติจ่ายของ')).toBe(false);
    expect(has('สต็อคการ์ด')).toBe(false);
  });

  it('หัวหน้าคลัง: จ่ายของ/ตรวจรับคืน/เมนูคลัง แต่ไม่เห็นอนุมัติใบเบิกและผู้ดูแลระบบ', () => {
    renderSidebar({ isStoreHead: true });
    expect(has('อนุมัติจ่ายของ')).toBe(true);
    expect(has('ตรวจรับคืนเข้าคลัง')).toBe(true);
    expect(has('สต็อคการ์ด')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /รายงานและวางแผน/ }));
    expect(has('รายงานและสถิติ')).toBe(true);
    expect(has('อนุมัติใบเบิก')).toBe(false);
    expect(has('จัดการผู้ใช้งาน')).toBe(false);
  });

  it('ผู้อนุมัติพิเศษ: เห็นเฉพาะอนุมัติใบเบิก', () => {
    renderSidebar({ hasSpecialApproval: true });
    expect(has('อนุมัติใบเบิก')).toBe(true);
    expect(has('อนุมัติใบคืนของ')).toBe(false);
    expect(has('อนุมัติจ่ายของ')).toBe(false);
  });

  it('admin: เห็นทุกกลุ่มรวมเมนูผู้ดูแลระบบ', () => {
    renderSidebar({ isAdmin: true });
    for (const label of ['อนุมัติใบเบิก', 'อนุมัติใบคืนของ', 'อนุมัติจ่ายของ', 'ตรวจรับคืนเข้าคลัง', 'สต็อคการ์ด', 'จัดการผู้ใช้งาน', 'เชิญพนักงาน', 'จัดการแผนก']) {
      expect(has(label)).toBe(true);
    }
  });

  it('เมนูย่อยซ่อนเมื่อพับกลุ่ม', () => {
    renderSidebar({ isAdmin: true, approvalMenuOpen: false, usersMenuOpen: false });
    expect(has('อนุมัติใบเบิก')).toBe(false);
    expect(has('เชิญพนักงาน')).toBe(false);
    expect(has('งานที่รอดำเนินการ')).toBe(true);
  });
});

describe('AppSidebar — การกระทำ', () => {
  it('กดเมนูเรียก openPage ด้วยชื่อหน้า', () => {
    const { props } = renderSidebar({ isStoreHead: true });
    fireEvent.click(screen.getByRole('button', { name: /สต็อคการ์ด/ }));
    expect(props.openPage).toHaveBeenCalledWith('stock-card');
    fireEvent.click(screen.getByRole('button', { name: /สร้างใบเบิกและคืนของ/ }));
    expect(props.openPage).toHaveBeenCalledWith('request-create');
  });

  it('กดหัวกลุ่มสลับการพับ และปุ่มออกจากระบบเรียก handleLogout', () => {
    const { props } = renderSidebar({ isApprover: true });
    fireEvent.click(screen.getByRole('button', { name: /งานที่รอดำเนินการ/ }));
    expect(props.setApprovalMenuOpen).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /ออกจากระบบ/ }));
    expect(props.handleLogout).toHaveBeenCalledTimes(1);
  });

  it('แสดงตัวอักษรแรกและชื่อผู้ใช้ มีป้ายบทบาท และค่าเริ่มต้นเมื่อไม่มีชื่อ', () => {
    const { container } = renderSidebar();
    expect(container.querySelector('.user-avatar').textContent).toBe('ส');
    expect(screen.getByText('สมชาย ใจดี')).toBeTruthy();
    expect(screen.getByText('ผู้เบิก')).toBeTruthy();
    cleanup();
    renderSidebar({ userFullName: '', userRoleLabel: '', isAdmin: true });
    expect(screen.getByText('ผู้ใช้งาน')).toBeTruthy();
  });

  it('หน้าที่เปิดอยู่มีคลาส active', () => {
    renderSidebar({ activePage: 'my-drafts' });
    expect(screen.getByRole('button', { name: /ฉบับร่างของฉัน/ }).className).toContain('active');
    expect(screen.getByRole('button', { name: /หน้าหลัก/ }).className).not.toContain('active');
  });

  it('ติดตั้งลายเซ็นไม่ครบ: แถบเมนูล็อก (sidebar-locked) และเมนูลายเซ็นยังกดได้', () => {
    const { container } = renderSidebar({ signatureLocked: true });
    expect(container.querySelector('aside').className).toContain('sidebar-locked');
    expect(container.querySelector('[data-signature="true"]')).not.toBeNull();
    cleanup();
    const { container: c2 } = renderSidebar({ signatureLocked: false });
    expect(c2.querySelector('aside').className).not.toContain('sidebar-locked');
  });

  it('พับกลุ่มอนุมัติแล้วแสดงตัวเลขรวมของงานค้าง', () => {
    renderSidebar({
      isAdmin: true,
      approvalMenuOpen: false,
      sidebarBadges: { approval: 2, returnApproval: 3, issue: 1, receive: 0 },
    });
    const badges = [...document.querySelectorAll('.sidebar-badge, [class*="badge"]')].map((e) => e.textContent.trim());
    expect(badges.some((t) => t === '6')).toBe(true);
  });
});

describe('AppSidebar — ค้นหาและเมนูโปรด', () => {
  const type = (value) => fireEvent.change(screen.getByLabelText('ค้นหาเมนู'), { target: { value } });

  it('ค้นหาเมนูแล้วกด Enter เปิดหน้าแรกที่พบ และไม่แสดงเมนูเกินสิทธิ์', () => {
    const { props } = renderSidebar();
    type('สต็อคการ์ด');
    expect(has('สต็อคการ์ด')).toBe(false);
    type('draft');
    fireEvent.keyDown(screen.getByLabelText('ค้นหาเมนู'), { key: 'Enter' });
    expect(props.openPage).toHaveBeenCalledWith('my-drafts');
  });

  it('ปักหมุดแล้วจำไว้หลังเปิดใหม่', () => {
    renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'ปักหมุดเมนูโปรด' }));
    fireEvent.click(screen.getByRole('button', { name: 'ปักหมุด รายการสินค้า' }));
    cleanup();
    renderSidebar();
    expect(screen.getByText('เมนูโปรด')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /รายการสินค้า/ })).toHaveLength(2);
  });
});
