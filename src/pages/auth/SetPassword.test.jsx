// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SetPassword from './SetPassword.jsx';

const GOOD = 'Abcdef1!';
const SESSION = { user: { id: 'u1', email: 'somchai@example.com' } };
const INIT_FAIL = /ตรวจสอบลิงก์ไม่สำเร็จ/;

let sb;
let unsubscribe;
let authListener;
let assignSpy;
let replaceSpy;

function makeSupabase() {
  unsubscribe = vi.fn();
  authListener = null;
  const profileQuery = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn() };
  profileQuery.select.mockReturnValue(profileQuery);
  profileQuery.eq.mockReturnValue(profileQuery);
  profileQuery.maybeSingle.mockResolvedValue({ data: null });
  return {
    profileQuery,
    from: vi.fn(() => profileQuery),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: SESSION }, error: null }),
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }),
      verifyOtp: vi.fn().mockResolvedValue({ data: { session: SESSION }, error: null }),
      exchangeCodeForSession: vi.fn().mockResolvedValue({ data: { session: SESSION }, error: null }),
      setSession: vi.fn().mockResolvedValue({ data: { session: SESSION }, error: null }),
      updateUser: vi.fn().mockResolvedValue({ data: {}, error: null }),
      onAuthStateChange: vi.fn((cb) => {
        authListener = cb;
        return { data: { subscription: { unsubscribe } } };
      }),
    },
  };
}

function setUrl(path) {
  window.history.replaceState({}, '', path);
}

beforeEach(() => {
  sb = makeSupabase();
  sessionStorage.clear();
  setUrl('/set-password');
  assignSpy = vi.fn();
  replaceSpy = vi.spyOn(window.history, 'replaceState');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

// เปิดหน้าด้วย URL ที่กำหนด (ต้องตั้งก่อนสปาย location)
async function open(url = '/set-password') {
  vi.restoreAllMocks();
  setUrl(url);
  const real = { ...window.location };
  vi.spyOn(window, 'location', 'get').mockImplementation(() => ({ ...real, assign: assignSpy }));
  replaceSpy = vi.spyOn(window.history, 'replaceState');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<SetPassword supabase={sb} />);
  await waitFor(() => expect(screen.queryByText(/กำลังตรวจสอบลิงก์/)).toBeNull());
}

const pw = () => screen.getByLabelText('รหัสผ่านใหม่');
const confirm = () => screen.getByLabelText('ยืนยันรหัสผ่านใหม่');
const submitBtn = () => screen.getByRole('button', { name: /บันทึกรหัสผ่านใหม่|กำลังบันทึกรหัสผ่าน/ });
const alertText = () => screen.getByRole('status').textContent;

function fill(a = GOOD, b = a) {
  fireEvent.change(pw(), { target: { value: a } });
  fireEvent.change(confirm(), { target: { value: b } });
}

describe('SetPassword — ตรวจลิงก์/เซสชันตอนเปิดหน้า', () => {
  it('ระหว่างตรวจแสดงข้อความกำลังตรวจสอบ แล้วขึ้นฟอร์มเมื่อมีเซสชันเดิม', async () => {
    let release;
    sb.auth.getSession.mockReturnValue(new Promise((r) => { release = r; }));
    vi.restoreAllMocks();
    render(<SetPassword supabase={sb} />);
    expect(screen.getByText(/กำลังตรวจสอบลิงก์/)).toBeTruthy();
    expect(screen.queryByLabelText('รหัสผ่านใหม่')).toBeNull();
    await act(async () => { release({ data: { session: SESSION }, error: null }); });
    expect(screen.getByLabelText('รหัสผ่านใหม่')).toBeTruthy();
    expect(alertText()).toContain('ยืนยันลิงก์สำเร็จ');
    expect(screen.getByText('somchai@example.com')).toBeTruthy();
    expect(screen.getByText('ตั้งรหัสผ่านใหม่ให้บัญชี')).toBeTruthy();
  });

  it('ไม่มีเซสชันและไม่มีลิงก์ → แจ้งให้เปิดลิงก์ล่าสุด ไม่แสดงฟอร์ม และปุ่มกลับหน้าเข้าสู่ระบบ', async () => {
    sb.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await open();
    expect(screen.queryByLabelText('รหัสผ่านใหม่')).toBeNull();
    expect(screen.getByText('ยืนยันลิงก์ไม่สำเร็จ')).toBeTruthy();
    expect(alertText()).toContain('ไม่พบเซสชันสำหรับตั้งรหัสผ่าน');
    fireEvent.click(screen.getByRole('button', { name: 'กลับไปหน้าเข้าสู่ระบบ' }));
    expect(assignSpy).toHaveBeenCalledWith('/');
  });

  it('getSession ส่ง error → ขึ้นข้อความตรวจลิงก์ไม่สำเร็จ', async () => {
    sb.auth.getSession.mockResolvedValue({ data: null, error: new Error('boom') });
    await open();
    expect(screen.queryByLabelText('รหัสผ่านใหม่')).toBeNull();
    expect(alertText()).toMatch(INIT_FAIL);
  });

  it('ลิงก์ token_hash: เรียก verifyOtp ด้วย token/type และไม่ถามเซสชันเดิม', async () => {
    await open('/set-password?token_hash=abc&type=recovery');
    expect(sb.auth.verifyOtp).toHaveBeenCalledWith({ token_hash: 'abc', type: 'recovery' });
    expect(sb.auth.getSession).not.toHaveBeenCalled();
    expect(screen.getByLabelText('รหัสผ่านใหม่')).toBeTruthy();
  });

  it.each(['invite', 'recovery', 'signup', 'magiclink', 'email_change'])('ชนิดลิงก์ %s ผ่าน', async (type) => {
    await open(`/set-password?token_hash=abc&type=${type}`);
    expect(sb.auth.verifyOtp).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('รหัสผ่านใหม่')).toBeTruthy();
  });

  it('ชนิดลิงก์ที่ไม่รู้จัก → ไม่เรียก verifyOtp และแจ้งไม่สำเร็จ', async () => {
    await open('/set-password?token_hash=abc&type=admin');
    expect(sb.auth.verifyOtp).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('รหัสผ่านใหม่')).toBeNull();
    expect(alertText()).toMatch(INIT_FAIL);
  });

  it('verifyOtp ล้มเหลว (ลิงก์หมดอายุ) → ไม่แสดงฟอร์ม', async () => {
    sb.auth.verifyOtp.mockResolvedValue({ data: null, error: new Error('expired') });
    await open('/set-password?token_hash=abc&type=recovery');
    expect(screen.queryByLabelText('รหัสผ่านใหม่')).toBeNull();
    expect(alertText()).toMatch(INIT_FAIL);
  });

  it('token_hash ไม่มี type → ไม่ใช้ verifyOtp (ตกไปตรวจเซสชันเดิม)', async () => {
    await open('/set-password?token_hash=abc');
    expect(sb.auth.verifyOtp).not.toHaveBeenCalled();
    expect(sb.auth.getSession).toHaveBeenCalled();
  });

  it('ลิงก์ code: เรียก exchangeCodeForSession', async () => {
    await open('/set-password?code=xyz');
    expect(sb.auth.exchangeCodeForSession).toHaveBeenCalledWith('xyz');
    expect(screen.getByLabelText('รหัสผ่านใหม่')).toBeTruthy();
  });

  it('exchangeCodeForSession ล้มเหลว → ไม่แสดงฟอร์ม', async () => {
    sb.auth.exchangeCodeForSession.mockResolvedValue({ data: null, error: new Error('bad code') });
    await open('/set-password?code=xyz');
    expect(screen.queryByLabelText('รหัสผ่านใหม่')).toBeNull();
    expect(alertText()).toMatch(INIT_FAIL);
  });

  it('ลิงก์แบบ #access_token&refresh_token: เรียก setSession', async () => {
    await open('/set-password#access_token=at&refresh_token=rt&type=recovery');
    expect(sb.auth.setSession).toHaveBeenCalledWith({ access_token: 'at', refresh_token: 'rt' });
    expect(screen.getByLabelText('รหัสผ่านใหม่')).toBeTruthy();
  });

  it('#access_token ที่ type ไม่อยู่ในรายการ (เช่น magiclink/email_change) → ปฏิเสธ ไม่เรียก setSession', async () => {
    await open('/set-password#access_token=at&refresh_token=rt&type=email_change');
    expect(sb.auth.setSession).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('รหัสผ่านใหม่')).toBeNull();
    expect(alertText()).toMatch(INIT_FAIL);
  });

  it('#access_token ไม่มี type ก็ใช้ได้', async () => {
    await open('/set-password#access_token=at&refresh_token=rt');
    expect(sb.auth.setSession).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('รหัสผ่านใหม่')).toBeTruthy();
  });

  it('มี access_token แต่ไม่มี refresh_token → ไม่เรียก setSession', async () => {
    await open('/set-password#access_token=at');
    expect(sb.auth.setSession).not.toHaveBeenCalled();
  });

  it('ถ้า token_hash ไม่ให้เซสชัน จะลองวิธีถัดไป (code) ต่อ', async () => {
    sb.auth.verifyOtp.mockResolvedValue({ data: { session: null }, error: null });
    await open('/set-password?token_hash=abc&type=recovery&code=xyz');
    expect(sb.auth.exchangeCodeForSession).toHaveBeenCalledWith('xyz');
    expect(screen.getByLabelText('รหัสผ่านใหม่')).toBeTruthy();
  });

  it('สำเร็จแล้วลบ token/code ออกจากแถบที่อยู่ (เหลือแค่ path)', async () => {
    await open('/set-password?code=xyz');
    expect(replaceSpy).toHaveBeenCalledWith({}, expect.any(String), '/set-password');
  });

  it('ล้มเหลวแล้วไม่แตะแถบที่อยู่', async () => {
    sb.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await open('/set-password?foo=1');
    expect(replaceSpy).not.toHaveBeenCalled();
  });

  it('ออกจากหน้า → ยกเลิกการติดตามสถานะ auth', async () => {
    await open();
    expect(unsubscribe).not.toHaveBeenCalled();
    cleanup();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('เหตุการณ์ PASSWORD_RECOVERY จาก auth listener ทำให้ฟอร์มพร้อมและอัปเดตอีเมล', async () => {
    sb.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await open();
    expect(screen.queryByLabelText('รหัสผ่านใหม่')).toBeNull();
    act(() => authListener('PASSWORD_RECOVERY', { user: { email: 'late@example.com' } }));
    expect(screen.getByLabelText('รหัสผ่านใหม่')).toBeTruthy();
    expect(screen.getByText('late@example.com')).toBeTruthy();
  });

  it('เหตุการณ์ที่ไม่เกี่ยวข้อง (SIGNED_OUT) ไม่เปลี่ยนสถานะ', async () => {
    await open();
    act(() => authListener('SIGNED_OUT', null));
    expect(screen.getByLabelText('รหัสผ่านใหม่')).toBeTruthy();
  });
});

describe('SetPassword — กล่องบัญชี', () => {
  it('อีเมลภายใน @noemail.local ไม่แสดง (ถ้ายังไม่มี Username)', async () => {
    sb.auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1', email: 'x1@noemail.local' } } }, error: null });
    await open();
    expect(screen.queryByText('x1@noemail.local')).toBeNull();
    expect(screen.queryByText('ตั้งรหัสผ่านใหม่ให้บัญชี')).toBeNull();
  });

  it('มี Username ใน profiles → แสดง Username แทนอีเมลภายใน', async () => {
    sb.auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1', email: 'x1@noemail.local' } } }, error: null });
    sb.profileQuery.maybeSingle.mockResolvedValue({ data: { username: 'somchai' } });
    await open();
    await waitFor(() => expect(screen.getByText('Username: somchai')).toBeTruthy());
    expect(screen.queryByText('x1@noemail.local')).toBeNull();
    expect(sb.from).toHaveBeenCalledWith('profiles');
    expect(sb.profileQuery.eq).toHaveBeenCalledWith('user_id', 'u1');
  });

  it('ดึง Username ไม่ได้ (error) ก็ยังตั้งรหัสผ่านได้ตามปกติ', async () => {
    sb.auth.getUser.mockRejectedValue(new Error('net'));
    await open();
    expect(screen.getByText('somchai@example.com')).toBeTruthy();
    expect(screen.getByLabelText('รหัสผ่านใหม่')).toBeTruthy();
  });
});

describe('SetPassword — กรอกรหัสผ่าน', () => {
  it('ปุ่มบันทึกปิดอยู่จนกว่ารหัสยาว ≥ 8 และสองช่องตรงกัน', async () => {
    await open();
    expect(submitBtn().disabled).toBe(true);
    fill('Abc1!', 'Abc1!');
    expect(submitBtn().disabled).toBe(true);
    fill(GOOD, 'Abcdef1?');
    expect(submitBtn().disabled).toBe(true);
    fill(GOOD, GOOD);
    expect(submitBtn().disabled).toBe(false);
  });

  it('ข้อความตรงกัน/ไม่ตรงกัน และไม่ขึ้นอะไรเมื่อช่องยืนยันว่าง', async () => {
    await open();
    expect(screen.queryByText('รหัสผ่านตรงกัน')).toBeNull();
    fill(GOOD, 'x');
    expect(screen.getByText('รหัสผ่านทั้งสองช่องไม่ตรงกัน')).toBeTruthy();
    expect(confirm().className).toContain('is-bad');
    fill(GOOD, GOOD);
    expect(screen.getByText('รหัสผ่านตรงกัน')).toBeTruthy();
    expect(confirm().className).toContain('is-ok');
  });

  it('เกณฑ์ความแข็งแรง: สั้นกว่า 8 ไม่นับคะแนน, 8+ นับตามเงื่อนไขที่ผ่าน', async () => {
    await open();
    const level = () => document.querySelector('.sp-meter-text').textContent;
    fireEvent.change(pw(), { target: { value: 'aB1!' } });
    expect(level()).toBe('ความปลอดภัย: ยังสั้นเกินไป');
    fireEvent.change(pw(), { target: { value: 'abcdefgh' } });
    expect(level()).toBe('ความปลอดภัย: อ่อน');
    fireEvent.change(pw(), { target: { value: 'abcdefG1' } });
    expect(level()).toBe('ความปลอดภัย: ดี');
    fireEvent.change(pw(), { target: { value: 'abcdeG1!' } });
    expect(level()).toBe('ความปลอดภัย: แข็งแรงมาก');
    fireEvent.change(pw(), { target: { value: 'abcdefg1' } });
    expect(level()).toBe('ความปลอดภัย: พอใช้');
  });

  it('รายการเกณฑ์ติ๊กถูกตามที่ผ่าน และไม่แสดงมิเตอร์เมื่อยังไม่พิมพ์', async () => {
    await open();
    expect(document.querySelector('.sp-meter')).toBeNull();
    expect(document.querySelectorAll('.sp-rules li.is-met').length).toBe(0);
    fireEvent.change(pw(), { target: { value: GOOD } });
    expect(document.querySelectorAll('.sp-rules li.is-met').length).toBe(4);
  });

  it('ปุ่มตา: สลับแสดง/ซ่อนทีละช่อง', async () => {
    await open();
    expect(pw().type).toBe('password');
    expect(confirm().type).toBe('password');
    fireEvent.click(screen.getAllByRole('button', { name: 'แสดงรหัสผ่าน' })[0]);
    expect(pw().type).toBe('text');
    expect(confirm().type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'ซ่อนรหัสผ่าน' }));
    expect(pw().type).toBe('password');
    fireEvent.click(screen.getAllByRole('button', { name: 'แสดงรหัสผ่าน' })[1]);
    expect(confirm().type).toBe('text');
  });
});

describe('SetPassword — บันทึกรหัสผ่านใหม่', () => {
  it('สำเร็จ: เรียก updateUser ด้วยรหัสที่พิมพ์ (ไม่ตัดช่องว่าง) ตั้ง flag แล้วขึ้นหน้าสำเร็จ', async () => {
    await open();
    const withSpace = 'Abcdef1! ';
    fill(withSpace);
    await act(async () => { fireEvent.click(submitBtn()); });
    expect(sb.auth.updateUser).toHaveBeenCalledWith({ password: withSpace });
    expect(sessionStorage.getItem('toms_pw_changed')).toBe('1');
    expect(screen.getByText('ตั้งรหัสผ่านสำเร็จ')).toBeTruthy();
    expect(alertText()).toContain('ตั้งรหัสผ่านสำเร็จแล้ว');
    expect(screen.queryByLabelText('รหัสผ่านใหม่')).toBeNull();
    expect(screen.getByText('บัญชีที่ตั้งรหัสผ่านแล้ว')).toBeTruthy();
  });

  it('สำเร็จแล้วปุ่ม "เข้าสู่ระบบ TOMS STOCK" พาไปหน้าแรก', async () => {
    await open();
    fill();
    await act(async () => { fireEvent.click(submitBtn()); });
    fireEvent.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ TOMS STOCK' }));
    expect(assignSpy).toHaveBeenCalledWith('/');
  });

  it('ตรวจเซสชันซ้ำก่อนบันทึก (เรียก getSession อีกครั้ง)', async () => {
    await open();
    sb.auth.getSession.mockClear();
    fill();
    await act(async () => { fireEvent.click(submitBtn()); });
    expect(sb.auth.getSession).toHaveBeenCalledTimes(1);
  });

  it('ระหว่างบันทึก: ปุ่มล็อกและเปลี่ยนข้อความ กันกดซ้ำ', async () => {
    await open();
    let release;
    sb.auth.updateUser.mockReturnValue(new Promise((r) => { release = r; }));
    fill();
    await act(async () => { fireEvent.click(submitBtn()); });
    expect(submitBtn().disabled).toBe(true);
    expect(submitBtn().textContent).toBe('กำลังบันทึกรหัสผ่าน...');
    expect(sb.auth.updateUser).toHaveBeenCalledTimes(1);
    await act(async () => { release({ data: {}, error: null }); });
    expect(screen.getByText('ตั้งรหัสผ่านสำเร็จ')).toBeTruthy();
  });

  it('updateUser ล้มเหลว: แสดงข้อความจากระบบ คงฟอร์มและค่าที่กรอกไว้ ไม่ตั้ง flag', async () => {
    sb.auth.updateUser.mockResolvedValue({ data: null, error: new Error('New password should be different') });
    await open();
    fill();
    await act(async () => { fireEvent.click(submitBtn()); });
    expect(alertText()).toBe('New password should be different');
    expect(pw().value).toBe(GOOD);
    expect(sessionStorage.getItem('toms_pw_changed')).toBeNull();
    expect(submitBtn().disabled).toBe(false);
  });

  it('error ไม่มีข้อความ → ใช้ข้อความมาตรฐาน และลองใหม่สำเร็จได้', async () => {
    sb.auth.updateUser.mockResolvedValueOnce({ data: null, error: {} });
    await open();
    fill();
    await act(async () => { fireEvent.click(submitBtn()); });
    expect(alertText()).toBe('ตั้งรหัสผ่านไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    await act(async () => { fireEvent.click(submitBtn()); });
    expect(screen.getByText('ตั้งรหัสผ่านสำเร็จ')).toBeTruthy();
  });

  it('เซสชันหมดตอนกดบันทึก → ไม่เรียก updateUser และสลับไปหน้าลิงก์ไม่ถูกต้อง', async () => {
    await open();
    sb.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    fill();
    await act(async () => { fireEvent.click(submitBtn()); });
    expect(sb.auth.updateUser).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('รหัสผ่านใหม่')).toBeNull();
    expect(alertText()).toContain('ไม่พบเซสชัน');
    expect(screen.getByRole('button', { name: 'กลับไปหน้าเข้าสู่ระบบ' })).toBeTruthy();
  });

  it('getSession พลาดตอนบันทึก → แจ้ง error ไม่เรียก updateUser', async () => {
    await open();
    sb.auth.getSession.mockResolvedValue({ data: null, error: new Error('session broke') });
    fill();
    await act(async () => { fireEvent.click(submitBtn()); });
    expect(sb.auth.updateUser).not.toHaveBeenCalled();
    expect(alertText()).toBe('session broke');
  });

  it('sessionStorage ใช้ไม่ได้ก็ยังบันทึกสำเร็จ', async () => {
    await open();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    fill();
    await act(async () => { fireEvent.click(submitBtn()); });
    expect(screen.getByText('ตั้งรหัสผ่านสำเร็จ')).toBeTruthy();
  });

  it('ส่งฟอร์มด้วย Enter ตอนรหัสสั้น/ไม่ตรงกัน ไม่เรียก updateUser และบอกเหตุผล', async () => {
    await open();
    fill('Abc1', 'Abc1');
    fireEvent.submit(pw().closest('form'));
    expect(alertText()).toBe('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
    fill(GOOD, 'Abcdef1?');
    fireEvent.submit(pw().closest('form'));
    expect(alertText()).toBe('รหัสผ่านทั้งสองช่องไม่ตรงกัน');
    expect(sb.auth.updateUser).not.toHaveBeenCalled();
  });
});
