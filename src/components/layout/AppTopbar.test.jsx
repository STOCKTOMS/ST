// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AppTopbar from './AppTopbar.jsx';
import { PAGE_TITLES } from '../../lib/core/pageMeta.js';

vi.mock('../common/NotificationBell.jsx', () => ({
  default: ({ notif }) => <div data-testid="bell">{notif?.unread ?? 0}</div>,
}));

afterEach(cleanup);

function setup(overrides = {}) {
  const props = {
    activePage: 'approvals',
    mobileMenuOpen: false,
    setMobileMenuOpen: vi.fn(),
    setPaletteOpen: vi.fn(),
    notif: { unread: 4 },
    openPage: vi.fn(),
    ...overrides,
  };
  render(<AppTopbar {...props} />);
  return props;
}

describe('AppTopbar', () => {
  it('แสดงชื่อหน้าตาม activePage และใช้ "หน้าหลัก" เมื่อไม่รู้จักหน้า', () => {
    setup();
    expect(screen.getByText(PAGE_TITLES.approvals)).toBeTruthy();
    cleanup();
    setup({ activePage: 'no-such-page' });
    expect(screen.getByText('หน้าหลัก')).toBeTruthy();
  });

  it('ปุ่มเมนูมือถือสลับป้ายและ aria-expanded', () => {
    const props = setup();
    const btn = screen.getByRole('button', { name: 'เปิดเมนู' });
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(btn);
    expect(props.setMobileMenuOpen).toHaveBeenCalledTimes(1);
    // ฟังก์ชันสลับต้องกลับค่าเดิม
    expect(props.setMobileMenuOpen.mock.calls[0][0](false)).toBe(true);
    expect(props.setMobileMenuOpen.mock.calls[0][0](true)).toBe(false);
    cleanup();
    setup({ mobileMenuOpen: true });
    expect(screen.getByRole('button', { name: 'ปิดเมนู' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('ปุ่มค้นหาเปิดกล่องค้นหาทั้งระบบ และมีกระดิ่งแจ้งเตือน', () => {
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: /ค้นหาทั้งระบบ/ }));
    expect(props.setPaletteOpen).toHaveBeenCalledWith(true);
    expect(screen.getByTestId('bell').textContent).toBe('4');
  });
});
