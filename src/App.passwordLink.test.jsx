// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

// App จับ URL ตอนโหลดโมดูล จึงตั้ง URL ก่อน import (vi.hoisted รันก่อน import ทั้งหมด)
vi.hoisted(() => window.history.pushState({}, '', '/set-password?force=1'));

const getSession = vi.hoisted(() => vi.fn());
vi.mock('./lib/core/supabase.js', () => ({
  supabase: { auth: { getSession, onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) } },
}));
vi.mock('./lib/core/activityLog.js', () => ({ installActivityTracking: () => {}, setActivityListener: () => {} }));
vi.mock('./pages/auth/SetPassword.jsx', () => ({ default: () => <div data-testid="set-password" /> }));

import App from './App.jsx';

afterEach(cleanup);

describe('App: ลิงก์ตั้งรหัสผ่าน', () => {
  it('เปิดที่ /set-password แสดงหน้าตั้งรหัสผ่านทันที โดยไม่ตรวจเซสชัน/ลายเซ็น', () => {
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>
    );
    expect(screen.getByTestId('set-password')).toBeTruthy();
    expect(getSession).not.toHaveBeenCalled();
  });
});
