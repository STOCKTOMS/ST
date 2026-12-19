// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  invoke: vi.fn(),
  setSession: vi.fn(),
}));

vi.mock('../../lib/core/supabase.js', () => ({
  supabase: {
    functions: { invoke: (...a) => h.invoke(...a) },
    auth: { setSession: (...a) => h.setSession(...a) },
  },
}));

import LoginForm, { LoginPage } from './LoginForm.jsx';

const TOKENS = { access_token: 'at', refresh_token: 'rt' };
const GENERIC = 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง';
let assignSpy;

beforeEach(() => {
  h.invoke.mockReset();
  h.invoke.mockResolvedValue({ data: { ...TOKENS }, error: null });
  h.setSession.mockReset();
  h.setSession.mockResolvedValue({ error: null });
  assignSpy = vi.fn();
  vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign: assignSpy, search: '' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const usernameInput = () => screen.getByLabelText('Username');
const passwordInput = () => screen.getByLabelText('รหัสผ่าน');
const loginButton = () => screen.getByRole('button', { name: /เข้าสู่ระบบ|กำลังเข้าสู่ระบบ/ });
const alertText = () => screen.getByRole('status').textContent;

function fillAndSubmit(user = 'somchai', pass = 'secret') {
  fireEvent.change(usernameInput(), { target: { value: user } });
  fireEvent.change(passwordInput(), { target: { value: pass } });
  return act(async () => { fireEvent.click(loginButton()); });
}

describe('LoginForm', () => {
  it('แสดงช่อง Username/รหัสผ่าน (ซ่อนรหัส) ปุ่มเข้าสู่ระบบ และข้อความติดต่อกรณีลืมรหัสผ่าน', () => {
    render(<LoginForm />);
    expect(usernameInput().type).toBe('text');
    expect(passwordInput().type).toBe('password');
    expect(loginButton().disabled).toBe(false);
    expect(screen.getByText(/ลืมรหัสผ่าน ติดต่อ ส่วนงาน QMR/)).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('ปุ่มตา: สลับแสดง/ซ่อนรหัสผ่าน', () => {
    render(<LoginForm />);
    fireEvent.click(screen.getByRole('button', { name: 'แสดงรหัสผ่าน' }));
    expect(passwordInput().type).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: 'ซ่อนรหัสผ่าน' }));
    expect(passwordInput().type).toBe('password');
  });

  it('สำเร็จ: ส่ง username ตัดช่องว่าง+ตัวพิมพ์เล็ก, รหัสผ่านส่งตามที่พิมพ์ (ไม่ตัดช่องว่าง) แล้วตั้ง session', async () => {
    render(<LoginForm />);
    await fillAndSubmit('  SomChai ', ' Pa ss ');
    expect(h.invoke).toHaveBeenCalledWith('login-with-username', { body: { username: 'somchai', password: ' Pa ss ' } });
    expect(h.setSession).toHaveBeenCalledWith({ access_token: 'at', refresh_token: 'rt' });
    expect(assignSpy).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).toBeNull();
    expect(loginButton().disabled).toBe(false);
  });

  it('must_change_password เป็น true → ไปหน้าตั้งรหัสผ่านใหม่ (บังคับ)', async () => {
    h.invoke.mockResolvedValue({ data: { ...TOKENS, must_change_password: true }, error: null });
    render(<LoginForm />);
    await fillAndSubmit();
    expect(assignSpy).toHaveBeenCalledWith('/set-password?force=1');
  });

  it('must_change_password เป็นค่าอื่นที่ไม่ใช่ true (เช่น "true" ข้อความ) → ไม่บังคับเปลี่ยนรหัส', async () => {
    h.invoke.mockResolvedValue({ data: { ...TOKENS, must_change_password: 'true' }, error: null });
    render(<LoginForm />);
    await fillAndSubmit();
    expect(assignSpy).not.toHaveBeenCalled();
  });

  it('ระหว่างเข้าสู่ระบบ: ปุ่มล็อกและบอกกำลังเข้าสู่ระบบ แล้วคืนปุ่มเมื่อเสร็จ', async () => {
    let release;
    h.invoke.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    render(<LoginForm />);
    await fillAndSubmit();
    expect(loginButton().disabled).toBe(true);
    expect(loginButton().textContent).toBe('กำลังเข้าสู่ระบบ...');
    await act(async () => { release({ data: { ...TOKENS }, error: null }); });
    await waitFor(() => expect(loginButton().disabled).toBe(false));
    expect(loginButton().textContent).toBe('เข้าสู่ระบบ');
  });

  describe('เข้าสู่ระบบไม่สำเร็จ', () => {
    it('ฟังก์ชันตอบ error พร้อมข้อความใน body → แสดงข้อความนั้น และไม่ตั้ง session', async () => {
      h.invoke.mockResolvedValue({ data: null, error: { context: { json: async () => ({ error: 'บัญชีถูกล็อก 15 นาที' }) } } });
      render(<LoginForm />);
      await fillAndSubmit();
      expect(alertText()).toBe('บัญชีถูกล็อก 15 นาที');
      expect(h.setSession).not.toHaveBeenCalled();
    });

    it.each([
      ['อ่าน body ไม่ได้ (json โยน error)', { context: { json: async () => { throw new Error('bad json'); } } }],
      ['body ไม่มีข้อความ error', { context: { json: async () => ({}) } }],
      ['ไม่มี context เลย', {}],
    ])('error แต่%s → ใช้ข้อความมาตรฐาน', async (_name, error) => {
      h.invoke.mockResolvedValue({ data: null, error });
      render(<LoginForm />);
      await fillAndSubmit();
      expect(alertText()).toBe(GENERIC);
    });

    it('ไม่มี token ครบ → ใช้ข้อความ error จากเซิร์ฟเวอร์ ถ้าไม่มีใช้ข้อความมาตรฐาน', async () => {
      h.invoke.mockResolvedValue({ data: { access_token: 'at', error: 'รหัสผ่านผิด 3 ครั้ง' }, error: null });
      render(<LoginForm />);
      await fillAndSubmit();
      expect(alertText()).toBe('รหัสผ่านผิด 3 ครั้ง');
      expect(h.setSession).not.toHaveBeenCalled();

      h.invoke.mockResolvedValue({ data: { refresh_token: 'rt' }, error: null });
      await act(async () => { fireEvent.click(loginButton()); });
      expect(alertText()).toBe(GENERIC);
    });

    it('data เป็น null โดยไม่มี error → ข้อความมาตรฐาน', async () => {
      h.invoke.mockResolvedValue({ data: null, error: null });
      render(<LoginForm />);
      await fillAndSubmit();
      expect(alertText()).toBe(GENERIC);
    });

    it('ตั้ง session ไม่สำเร็จ → แสดงข้อความ error นั้น และไม่ไปหน้าตั้งรหัสผ่าน', async () => {
      h.invoke.mockResolvedValue({ data: { ...TOKENS, must_change_password: true }, error: null });
      h.setSession.mockResolvedValue({ error: new Error('session expired') });
      render(<LoginForm />);
      await fillAndSubmit();
      expect(alertText()).toBe('session expired');
      expect(assignSpy).not.toHaveBeenCalled();
    });

    it('เครือข่ายล่ม (โยน error ไม่มีข้อความ) → ข้อความสำรอง และกดลองใหม่ได้', async () => {
      h.invoke.mockRejectedValueOnce({});
      render(<LoginForm />);
      await fillAndSubmit();
      expect(alertText()).toBe('เข้าสู่ระบบไม่สำเร็จ กรุณาตรวจสอบ Username และ Password');
      expect(loginButton().disabled).toBe(false);
      await act(async () => { fireEvent.click(loginButton()); });
      expect(h.setSession).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('status')).toBeNull();
    });

    it('พิมพ์แก้ Username → ข้อความ error หาย แต่พิมพ์รหัสผ่านยังไม่ล้างข้อความ', async () => {
      h.invoke.mockResolvedValue({ data: null, error: {} });
      render(<LoginForm />);
      await fillAndSubmit();
      expect(alertText()).toBe(GENERIC);
      fireEvent.change(passwordInput(), { target: { value: 'x' } });
      expect(screen.getByRole('status')).toBeTruthy();
      fireEvent.change(usernameInput(), { target: { value: 'other' } });
      expect(screen.queryByRole('status')).toBeNull();
    });

    it('ส่งซ้ำ: error เดิมถูกล้างตอนเริ่มส่งใหม่', async () => {
      h.invoke.mockResolvedValueOnce({ data: null, error: {} });
      render(<LoginForm />);
      await fillAndSubmit();
      expect(screen.getByRole('status')).toBeTruthy();
      let release;
      h.invoke.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
      await act(async () => { fireEvent.click(loginButton()); });
      expect(screen.queryByRole('status')).toBeNull();
      await act(async () => { release({ data: { ...TOKENS }, error: null }); });
    });
  });
});

describe('LoginPage', () => {
  it('วันปกติ: ข้อความต้อนรับมาตรฐาน ไม่มีธีม/ป้ายนับถอยหลัง และมีฟอร์มเข้าสู่ระบบ', () => {
    render(<LoginPage date={new Date(2026, 8, 10)} />);
    expect(screen.getByRole('heading', { name: 'TOMS STOCK' })).toBeTruthy();
    expect(screen.getByText('ระบบบริหารจัดการรายการสินค้า')).toBeTruthy();
    expect(document.querySelector('.is-themed')).toBeNull();
    expect(document.querySelector('.lg-chip')).toBeNull();
    expect(usernameInput()).toBeTruthy();
  });

  it('แสดงข้อความ error ที่ส่งเข้ามา (เช่น ลิงก์หมดอายุ) เป็น alert', () => {
    render(<LoginPage date={new Date(2026, 8, 10)} error="ลิงก์หมดอายุ" />);
    expect(screen.getByRole('alert').textContent).toBe('ลิงก์หมดอายุ');
  });

  it('ไม่มี error → ไม่มี alert', () => {
    render(<LoginPage date={new Date(2026, 8, 10)} />);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('วันสำคัญ (คริสต์มาส 25 ธ.ค.): ใช้ธีม ซ่อนรายการจุดเด่น และใส่สีธีมที่หน้า', () => {
    render(<LoginPage date={new Date(2026, 11, 25)} />);
    const hero = document.querySelector('.lg-hero.is-themed');
    expect(hero).toBeTruthy();
    expect(screen.queryByText('ติดตามสต็อกและการเบิกจ่ายแบบเรียลไทม์')).toBeNull();
    expect(document.querySelector('.lg-page').style.getPropertyValue('--th-from')).toMatch(/^#/);
  });

  it('ใกล้ถึงวันสำคัญ: ขึ้นป้ายอีก N วัน แต่ยังใช้หน้าปกติ', () => {
    render(<LoginPage date={new Date(2026, 9, 21)} />);
    expect(document.querySelector('.is-themed')).toBeNull();
    expect(document.querySelector('.lg-chip').textContent).toMatch(/อีก 2 วันถึงวันปิยมหาราช/);
    expect(screen.getByText('ระบบบริหารจัดการรายการสินค้า')).toBeTruthy();
  });

  it('วันสงบ (ตัวอย่าง 13 ต.ค. วันนวมินทรมหาราช): ธีมแบบ calm', () => {
    render(<LoginPage date={new Date(2026, 9, 13)} />);
    expect(document.querySelector('.lg-hero.is-themed.is-calm')).toBeTruthy();
  });

  it('?previewDate=YYYY-MM-DD ใช้ดูธีมล่วงหน้า เมื่อไม่ส่ง date', () => {
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, search: '?previewDate=2026-12-25' });
    render(<LoginPage />);
    expect(document.querySelector('.lg-hero.is-themed')).toBeTruthy();
  });

  it('ส่ง date มาเอง จะชนะ previewDate ใน URL', () => {
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, search: '?previewDate=2026-12-25' });
    render(<LoginPage date={new Date(2026, 8, 10)} />);
    expect(document.querySelector('.is-themed')).toBeNull();
  });
});
