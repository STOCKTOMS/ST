// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// เทสต์ระดับทั้งแอป: ใช้ hook จริงของ session / สิทธิ์ / ลายเซ็น กับ supabase จำลอง
// ส่วนหน้าจอย่อย (เมนู แถบบน หน้าต่าง ๆ) จำลองให้แสดงเฉพาะ props ที่ MainApp ส่งมา

const mocks = vi.hoisted(() => ({
  session: null,
  sessionError: null,
  signature: null,
  roles: [],
  calls: [],
  signOutError: null,
  authListener: null,
  notifyError: null,
  pushNotification: null,
  resetNotifications: null,
}));

vi.mock('./lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('./test/supabaseMock.js');
  return {
    supabase: {
      auth: {
        getSession: async () => ({ data: { session: mocks.session }, error: mocks.sessionError }),
        onAuthStateChange: (cb) => {
          mocks.authListener = cb;
          return { data: { subscription: { unsubscribe: () => {} } } };
        },
        signOut: async () => ({ error: mocks.signOutError }),
      },
      from: (table) =>
        queryBuilder((state) => {
          mocks.calls.push({ table, filters: state.filters });
          if (table === 'user_signatures') return mocks.signature();
          if (table === 'user_roles') return { data: mocks.roles.map((role) => ({ role })), error: null };
          if (table === 'profiles') return { data: { full_name: 'สมชาย', must_change_password: false }, error: null };
          if (table === 'departments') return { data: [], error: null };
          return { data: [], count: 0, error: null };
        }),
    },
  };
});
vi.mock('./lib/core/activityLog.js', () => ({
  installActivityTracking: () => {},
  setActivityListener: () => {},
}));
vi.mock('./lib/core/toast.js', () => ({
  notify: { error: (...a) => mocks.notifyError(...a), success: () => {}, info: () => {} },
}));
vi.mock('./hooks/useDashboardCounts.js', () => ({
  default: () => ({
    dashboardRequests: [],
    dashboardStatusCounts: {},
    dashboardReturnStatusCounts: {},
    dashboardRequestCounts: {},
    dashboardLoading: false,
    dashboardError: '',
  }),
}));
vi.mock('./hooks/useSidebarBadges.js', () => ({ default: () => ({}) }));
vi.mock('./hooks/useNotifications.js', () => ({
  default: () => ({
    pushNotification: (...a) => mocks.pushNotification(...a),
    resetNotifications: () => mocks.resetNotifications(),
    unread: 0,
  }),
}));
vi.mock('./pages/auth/LoginForm.jsx', () => ({
  LoginPage: ({ error }) => <div data-testid="login">{error}</div>,
}));
vi.mock('./pages/auth/SetPassword.jsx', () => ({ default: () => <div data-testid="set-password" /> }));
vi.mock('./components/layout/AppSidebar.jsx', () => ({
  default: (p) => (
    <nav data-testid="sidebar" data-locked={String(p.signatureLocked)} data-name={p.userFullName} data-admin={String(p.isAdmin)} data-special={String(p.hasSpecialApproval)}>
      <button onClick={() => p.openPage('requests')}>go-requests</button>
      <button onClick={() => p.openPage('signature')}>go-signature</button>
      <button onClick={() => p.openPage('request-return')}>go-return</button>
      <button onClick={p.handleLogout}>logout</button>
    </nav>
  ),
}));
vi.mock('./components/layout/AppTopbar.jsx', () => ({
  default: (p) => <button onClick={() => p.setPaletteOpen(true)}>open-search</button>,
}));
vi.mock('./components/layout/AppPages.jsx', () => ({
  default: (p) => (
    <div data-testid="pages" data-page={p.activePage} data-focus={p.focusId} data-tab={p.createTab} data-locked={String(p.signatureLocked)} />
  ),
}));
vi.mock('./components/common/CommandPalette.jsx', () => ({
  default: ({ pages }) => <div data-testid="palette">{pages.map((x) => x.key).join(',')}</div>,
}));

import App from './App.jsx';

const SESSION = { user: { id: 'u1' } };
const HAS = () => ({ data: { user_id: 'u1' }, error: null });
const NONE = () => ({ data: null, error: null });

function mount(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>
  );
}
const page = () => screen.getByTestId('pages');

beforeEach(() => {
  mocks.session = SESSION;
  mocks.sessionError = null;
  mocks.signature = HAS;
  mocks.roles = [];
  mocks.calls = [];
  mocks.signOutError = null;
  mocks.notifyError = vi.fn();
  mocks.pushNotification = vi.fn(async () => {});
  mocks.resetNotifications = vi.fn();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('App: ทางเข้าและประตูลายเซ็น', () => {
  it('ระหว่างตรวจบัญชีแสดงหน้ากำลังโหลด แล้วไม่มีเซสชัน → หน้า Login', async () => {
    mocks.session = null;
    mount();
    expect(screen.getByText('กำลังตรวจสอบบัญชี...')).toBeTruthy();
    expect(await screen.findByTestId('login')).toBeTruthy();
    expect(screen.queryByTestId('pages')).toBeNull();
  });

  it('ตรวจเซสชันไม่สำเร็จ → หน้า Login พร้อมข้อความผิดพลาด', async () => {
    mocks.session = null;
    mocks.sessionError = { message: 'x' };
    mount();
    expect((await screen.findByTestId('login')).textContent).toBe('ตรวจสอบสถานะเข้าสู่ระบบไม่สำเร็จ');
  });

  it('ล็อกอินแล้วแต่ยังตรวจลายเซ็นไม่เสร็จ → แสดง "กำลังตรวจสอบลายเซ็น" ยังไม่เข้าเมนู', async () => {
    let release;
    mocks.signature = () => new Promise((r) => { release = r; });
    // queryBuilder รอผลจาก Promise ได้ เพราะ resolveResult ถูกห่อด้วย Promise.resolve
    mount();
    expect(await screen.findByText('กำลังตรวจสอบลายเซ็น...')).toBeTruthy();
    expect(screen.queryByTestId('sidebar')).toBeNull();
    await act(async () => release(HAS()));
    expect(await screen.findByTestId('sidebar')).toBeTruthy();
  });

  it('มีลายเซ็น → เข้าหน้าหลัก ปลดล็อกเมนู และแสดงชื่อ/สิทธิ์จากข้อมูลผู้ใช้', async () => {
    mocks.roles = ['admin'];
    mount();
    expect((await screen.findByTestId('pages')).dataset.page).toBe('dashboard');
    expect(screen.getByTestId('sidebar').dataset.locked).toBe('false');
    await waitFor(() => expect(screen.getByTestId('sidebar').dataset.name).toBe('สมชาย'));
    expect(screen.getByTestId('sidebar').dataset.admin).toBe('true');
  });

  it('ไม่มีลายเซ็น → ถูกบังคับไปหน้า signature แม้เปิดลิงก์หน้าอื่น และไม่ส่ง focusId', async () => {
    mocks.signature = NONE;
    mount('/approvals/abc');
    await screen.findByTestId('pages');
    expect(page().dataset.page).toBe('signature');
    expect(page().dataset.focus).toBe('');
    expect(screen.getByTestId('sidebar').dataset.locked).toBe('true');
  });

  it('ไม่มีลายเซ็น: กดไปหน้าอื่นไม่ได้ (มีข้อความแจ้ง) แต่ไปหน้าลายเซ็นได้', async () => {
    mocks.signature = NONE;
    mount();
    await screen.findByTestId('pages');
    fireEvent.click(screen.getByText('go-requests'));
    expect(mocks.notifyError).toHaveBeenCalledWith('กรุณาเพิ่มลายเซ็นก่อน จึงจะใช้งานส่วนอื่นของระบบได้');
    expect(page().dataset.page).toBe('signature');
    mocks.notifyError.mockClear();
    fireEvent.click(screen.getByText('go-signature'));
    expect(mocks.notifyError).not.toHaveBeenCalled();
  });

  it('ตรวจลายเซ็นพลาด → แสดงข้อผิดพลาด + ปุ่มลองใหม่ที่ตรวจซ้ำจนเข้าได้', async () => {
    mocks.signature = () => ({ data: null, error: { message: 'เน็ตหลุด' } });
    mount();
    expect(await screen.findByText(/ตรวจสอบลายเซ็นไม่สำเร็จ: เน็ตหลุด/)).toBeTruthy();
    mocks.signature = HAS;
    fireEvent.click(screen.getByText('ลองใหม่'));
    expect(await screen.findByTestId('sidebar')).toBeTruthy();
  });
});

describe('App: เส้นทางและเมนู', () => {
  it('อ่านหน้าและ id จาก URL (/requests/<id>)', async () => {
    mount('/requests/r-9');
    await screen.findByTestId('pages');
    expect(page().dataset.page).toBe('requests');
    expect(page().dataset.focus).toBe('r-9');
  });

  it('ลิงก์เก่า /workflow ไปหน้าใบเบิกทั้งหมด และหน้าที่ไม่รู้จักกลับหน้าหลัก', async () => {
    mount('/workflow');
    await screen.findByTestId('pages');
    expect(page().dataset.page).toBe('requests');
    cleanup();
    mount('/no-such-page/zzz');
    await screen.findByTestId('pages');
    expect(page().dataset.page).toBe('dashboard');
    expect(page().dataset.focus).toBe('');
  });

  it('กดเมนูแล้วเปลี่ยนหน้า; "ขอคืนวัสดุ" เปิดหน้าสร้างใบเบิกแท็บคืนของ', async () => {
    mount();
    await screen.findByTestId('pages');
    fireEvent.click(screen.getByText('go-requests'));
    await waitFor(() => expect(page().dataset.page).toBe('requests'));
    fireEvent.click(screen.getByText('go-return'));
    await waitFor(() => expect(page().dataset.page).toBe('request-create'));
    expect(page().dataset.tab).toBe('return');
  });
});

describe('App: ช่องค้นหา Ctrl+K', () => {
  it('Ctrl+K เปิด/ปิด และรายการหน้าที่ค้นหาได้ตรงกับสิทธิ์ (ผู้เบิกทั่วไปไม่เห็นหน้าคลัง/admin)', async () => {
    mount();
    await screen.findByTestId('pages');
    await waitFor(() => expect(screen.getByTestId('sidebar').dataset.name).toBe('สมชาย'));
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const keys = (await screen.findByTestId('palette')).textContent.split(',');
    expect(keys).toContain('requests');
    expect(keys).not.toContain('stock-card');
    expect(keys).not.toContain('approvals');
    expect(keys).not.toContain('admin-users');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    await waitFor(() => expect(screen.queryByTestId('palette')).toBeNull());
  });

  it('admin เห็นหน้าคลัง/อนุมัติ/ผู้ดูแลระบบครบ', async () => {
    mocks.roles = ['admin'];
    mount();
    await waitFor(() => expect(screen.getByTestId('sidebar').dataset.admin).toBe('true'));
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const keys = (await screen.findByTestId('palette')).textContent.split(',');
    for (const k of ['stock-card', 'approvals', 'store-issue', 'admin-users', 'departments']) {
      expect(keys).toContain(k);
    }
  });

  it('ยังไม่มีลายเซ็น: Ctrl+K ไม่ทำงาน', async () => {
    mocks.signature = NONE;
    mount();
    await screen.findByTestId('pages');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    fireEvent.click(screen.getByText('open-search'));
    await Promise.resolve();
    expect(screen.queryByTestId('palette')).toBeNull();
  });
});

describe('App: ออกจากระบบ', () => {
  it('บันทึกประวัติก่อน signOut แล้วล้างการแจ้งเตือน', async () => {
    mount('/requests');
    await screen.findByTestId('pages');
    fireEvent.click(screen.getByText('logout'));
    await waitFor(() => expect(mocks.resetNotifications).toHaveBeenCalled());
    expect(mocks.pushNotification).toHaveBeenCalledWith('ออกจากระบบ', 'login');
  });

  it('signOut ล้มเหลว → แจ้ง error และไม่ล้างการแจ้งเตือน', async () => {
    mocks.signOutError = { message: 'x' };
    mount();
    await screen.findByTestId('pages');
    fireEvent.click(screen.getByText('logout'));
    await waitFor(() => expect(mocks.notifyError).toHaveBeenCalledWith('ออกจากระบบไม่สำเร็จ กรุณาลองอีกครั้ง'));
    expect(mocks.resetNotifications).not.toHaveBeenCalled();
  });

  it('ถูกออกจากระบบจากที่อื่น (SIGNED_OUT) → กลับหน้า Login', async () => {
    mount();
    await screen.findByTestId('pages');
    act(() => mocks.authListener('SIGNED_OUT', null));
    expect(await screen.findByTestId('login')).toBeTruthy();
  });
});
