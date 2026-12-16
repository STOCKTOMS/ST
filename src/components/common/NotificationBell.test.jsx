// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import NotificationBell from './NotificationBell.jsx';

const base = () => ({
  notifications: [
    { id: 'a', text: 'ใบเบิกรออนุมัติ', category: 'info', time: new Date('2026-12-16T01:00:00Z'), read: false, targetPage: 'approvals', refId: 'r9' },
    { id: 'b', text: 'บันทึกแล้ว', category: 'create', time: new Date('2026-12-16T00:00:00Z'), read: true },
  ],
  unreadCount: 3,
  newNotifIds: new Set(['a']),
  notifOpen: true,
  notifRef: createRef(),
  toggleNotifications: vi.fn(),
  closeNotifications: vi.fn(),
});

afterEach(cleanup);

describe('NotificationBell', () => {
  it('แสดงตัวเลขที่ยังไม่อ่าน และ 99+ เมื่อเกิน', () => {
    const { rerender } = render(<NotificationBell notif={{ ...base(), notifOpen: false }} openPage={() => {}} />);
    expect(screen.getByText('3')).toBeTruthy();
    rerender(<NotificationBell notif={{ ...base(), notifOpen: false, unreadCount: 150 }} openPage={() => {}} />);
    expect(screen.getByText('99+')).toBeTruthy();
    rerender(<NotificationBell notif={{ ...base(), notifOpen: false, unreadCount: 0 }} openPage={() => {}} />);
    expect(screen.queryByText('0')).toBeNull();
  });

  it('กดรายการที่มี targetPage = ปิดเมนูแล้วไปหน้านั้นพร้อม refId', async () => {
    const notif = base();
    const openPage = vi.fn();
    render(<NotificationBell notif={notif} openPage={openPage} />);
    await userEvent.click(screen.getByText(/ใบเบิกรออนุมัติ/));
    expect(notif.closeNotifications).toHaveBeenCalled();
    expect(openPage).toHaveBeenCalledWith('approvals', 'r9');
  });

  it('รายการที่ไม่มี targetPage กดแล้วไม่ไปไหน', async () => {
    const openPage = vi.fn();
    render(<NotificationBell notif={base()} openPage={openPage} />);
    await userEvent.click(screen.getByText(/บันทึกแล้ว/));
    expect(openPage).not.toHaveBeenCalled();
  });

  it('ลิงก์ประวัติทั้งหมดไปหน้า notifications และรายการว่างแสดงข้อความ', async () => {
    const openPage = vi.fn();
    render(<NotificationBell notif={{ ...base(), notifications: [] }} openPage={openPage} />);
    expect(screen.getByText('ไม่มีรายการแจ้งเตือน')).toBeTruthy();
    await userEvent.click(screen.getByText('ดูประวัติการแจ้งเตือนทั้งหมด'));
    expect(openPage).toHaveBeenCalledWith('notifications');
  });
});
