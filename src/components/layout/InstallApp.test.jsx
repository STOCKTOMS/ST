// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import InstallApp from './InstallApp.jsx';

const agent = (value) => vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(value);
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('InstallApp', () => {
  it('เบราว์เซอร์ที่ติดตั้งไม่ได้ → ไม่แสดงปุ่ม', () => {
    agent('Desktop');
    const { container } = render(<InstallApp />);
    expect(container.innerHTML).toBe('');
  });

  it('iPhone → กดแล้วแสดงวิธีเพิ่มไปหน้าจอโฮม', () => {
    agent('iPhone');
    render(<InstallApp />);
    fireEvent.click(screen.getByRole('button', { name: /ติดตั้งแอป/ }));
    expect(screen.getByRole('status').textContent).toContain('เพิ่มไปยังหน้าจอโฮม');
  });

  it('Android → กดแล้วเรียกหน้าต่างติดตั้งของเบราว์เซอร์', () => {
    agent('Android');
    const event = new Event('beforeinstallprompt', { cancelable: true });
    event.prompt = vi.fn();
    window.dispatchEvent(event);
    render(<InstallApp />);
    fireEvent.click(screen.getByRole('button', { name: /ติดตั้งแอป/ }));
    expect(event.prompt).toHaveBeenCalledOnce();
  });
});
