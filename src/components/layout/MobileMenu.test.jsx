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
  it('หน้าย่อยมีปุ่มย้อนกลับ หน้าแท็บหลักไม่มี', () => {
    const openPage = vi.fn();
    const { rerender } = render(<MobileNav activePage="reports" openPage={openPage} />);
    fireEvent.click(screen.getByLabelText('ย้อนกลับ'));
    expect(openPage).toHaveBeenCalledWith('dashboard');
    rerender(<MobileNav activePage="requests" openPage={openPage} />);
    expect(screen.queryByLabelText('ย้อนกลับ')).toBeNull();
  });
});
