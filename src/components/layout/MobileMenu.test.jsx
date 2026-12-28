// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileHome, MobileNav } from './MobileMenu.jsx';

beforeEach(() => { window.matchMedia = () => ({ matches: true }); });
afterEach(() => { cleanup(); delete window.matchMedia; });

describe('MobileMenu', () => {
  it('ผู้เบิกทั่วไปไม่เห็นปุ่มอนุมัติหรือคลัง', () => {
    render(<MobileHome openPage={() => {}} />);
    expect(screen.getByText('เบิกของ')).toBeTruthy();
    expect(screen.queryByText('จ่ายของ')).toBeNull();
    expect(screen.queryByText('อนุมัติใบเบิก')).toBeNull();
  });
  it('ของฉัน: admin เปิดเมนูจัดการผู้ใช้ได้', () => {
    const openPage = vi.fn();
    render(<MobileNav isAdmin openPage={openPage} />);
    fireEvent.click(screen.getByText('ของฉัน'));
    fireEvent.click(screen.getByText('ข้อมูลผู้ใช้งาน'));
    expect(openPage).toHaveBeenCalledWith('admin-users');
  });
  it('ยังไม่มีลายเซ็น: เหลือแค่เมนูของฉัน (ออกจากระบบได้)', () => {
    render(<MobileNav locked openPage={() => {}} />);
    expect(screen.queryByText('เบิก')).toBeNull();
    fireEvent.click(screen.getByText('ของฉัน'));
    expect(screen.getByText('ออกจากระบบ')).toBeTruthy();
  });
  const tabNames = () => [...document.querySelectorAll('.mobile-nav button span')].map((el) => el.textContent);
  it('ผู้อนุมัติ: เมนูล่างเป็นอนุมัติใบเบิก/ใบคืน ไม่มีปุ่มเบิก', () => {
    const openPage = vi.fn();
    render(<MobileNav isApprover badges={{ returnApproval: 3 }} openPage={openPage} />);
    expect(tabNames()).toEqual(['หน้าแรก', 'อนุมัติใบเบิก', 'อนุมัติใบคืน', 'ติดตาม', 'ของฉัน']);
    expect(screen.getByLabelText('งานค้าง 3 รายการ')).toBeTruthy();
    fireEvent.click(screen.getByText('อนุมัติใบคืน'));
    expect(openPage).toHaveBeenCalledWith('return-approvals');
  });
  it('คลัง: เมนูล่างเป็นจ่ายของ/ตรวจรับคืน และเมนูส่วนตัวอยู่ล่างสุด', () => {
    render(<MobileNav isStoreHead badges={{ issue: 2 }} openPage={() => {}} />);
    expect(tabNames()).toEqual(['หน้าแรก', 'จ่ายของ', 'ตรวจรับคืน', 'รายงาน', 'ของฉัน']);
    expect(screen.getByLabelText('งานค้าง 2 รายการ')).toBeTruthy();
    fireEvent.click(screen.getByText('ของฉัน'));
    const titles = [...document.querySelectorAll('.mobile-group')].map((el) => el.textContent);
    expect(titles.at(-1)).toBe('ส่วนตัว');
  });
  it('ของฉัน: แยกหมวด และเข้างานค้างได้', () => {
    const openPage = vi.fn();
    render(<MobileNav isStoreHead badges={{ issue: 4 }} openPage={openPage} />);
    fireEvent.click(screen.getByText('ของฉัน'));
    expect(screen.getByText('คลังสินค้า')).toBeTruthy();
    expect(screen.queryByText('ผู้ดูแลระบบ')).toBeNull();
    fireEvent.click(screen.getAllByText('จ่ายของ').at(-1));
    expect(openPage).toHaveBeenCalledWith('store-issue');
  });
  it('ของฉัน: ปิดได้ด้วยปุ่มปิดหรือ Esc และคืนการเลื่อนหน้า', () => {
    render(<MobileNav openPage={() => {}} />);
    fireEvent.click(screen.getByText('ของฉัน'));
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.click(screen.getByLabelText('ปิดเมนู'));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByText('ของฉัน'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.style.overflow).toBe('');
  });
  it('หน้าย่อยมีปุ่มย้อนกลับ หน้าแท็บหลักไม่มี', () => {
    const openPage = vi.fn();
    const { rerender } = render(<MobileNav activePage="reports" openPage={openPage} />);
    fireEvent.click(screen.getByLabelText('ย้อนกลับ'));
    expect(openPage).toHaveBeenCalledWith('dashboard');
    rerender(<MobileNav activePage="requests" openPage={openPage} />);
    expect(screen.queryByLabelText('ย้อนกลับ')).toBeNull();
  });
});
