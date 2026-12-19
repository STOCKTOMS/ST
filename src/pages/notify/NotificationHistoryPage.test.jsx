// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ tables: {}, queries: [] }));

vi.mock('../../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  return {
    supabase: {
      from: (table) => queryBuilder((state) => {
        h.queries.push({ table, filters: state.filters });
        return h.tables[table](state);
      }),
    },
  };
});

import NotificationHistoryPage from './NotificationHistoryPage.jsx';

const ok = (data) => ({ data, error: null });
const fail = (message) => ({ data: null, error: { message } });
const filterOf = (state, name) => state.filters.find((f) => f[0] === name);
const eqValue = (state, column) => state.filters.find((f) => f[0] === 'eq' && f[1] === column)?.[2];
const rowsFor = (n, start = 0, extra = {}) =>
  Array.from({ length: n }, (_, i) => ({
    id: `n${start + i}`,
    user_id: 'u1',
    message: `รายการที่ ${start + i}`,
    category: 'create',
    created_at: '2026-12-18T03:00:00Z',
    ...extra,
  }));
const lastNotifQuery = () => [...h.queries].reverse().find((q) => q.table === 'user_notifications');
const notifQueries = () => h.queries.filter((q) => q.table === 'user_notifications');

beforeEach(() => {
  h.queries = [];
  h.tables = {
    user_notifications: () => ok([]),
    profiles: () => ok([]),
    user_roles: () => ok([]),
  };
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function renderPage(props = { userId: 'u1' }) {
  render(<NotificationHistoryPage {...props} />);
  await waitFor(() => expect(screen.queryByText('กำลังโหลดประวัติ...')).toBeNull());
}
const selectByValue = (value) => screen.getAllByRole('combobox').find((el) => [...el.options].some((o) => o.value === value));
const choose = (el, value) => fireEvent.change(el, { target: { value } });
const alertText = () => document.querySelector('.error-message')?.textContent;

describe('ผู้ใช้ทั่วไป (เห็นเฉพาะของตัวเอง)', () => {
  it('ถามเฉพาะแถวของตัวเอง เรียงใหม่สุดก่อน หน้าละ 50 และไม่โชว์ช่องผู้ทำรายการ/ตัวเลือกขอบเขต', async () => {
    h.tables.user_notifications = () => ok(rowsFor(2));
    await renderPage();
    const q = lastNotifQuery();
    expect(q.filters).toContainEqual(['eq', 'user_id', 'u1']);
    expect(q.filters).toContainEqual(['order', 'created_at', { ascending: false }]);
    expect(q.filters).toContainEqual(['range', 0, 49]);
    expect(screen.queryByText('ผู้ทำรายการ')).toBeNull();
    expect(screen.queryByRole('option', { name: 'ของทุกคน' })).toBeNull();
    expect(screen.getByText('รายการที่ 0')).toBeTruthy();
    expect(screen.getByText(/รายการสิ่งที่คุณทำในระบบ/)).toBeTruthy();
  });

  it('ไม่มี userId → ยังไม่ query', () => {
    render(<NotificationHistoryPage userId={undefined} />);
    expect(h.queries).toHaveLength(0);
  });

  it('ไม่มีรายการ → ข้อความว่าง', async () => {
    await renderPage();
    expect(screen.getByText('ยังไม่มีประวัติการแจ้งเตือน')).toBeTruthy();
  });

  it('โหลดพลาด → แจ้ง error (มี/ไม่มีข้อความ) และกดรีเฟรชแล้วหาย', async () => {
    h.tables.user_notifications = () => fail('relation missing');
    await renderPage();
    expect(alertText()).toBe('โหลดประวัติการแจ้งเตือนไม่สำเร็จ: relation missing');
    h.tables.user_notifications = () => ok(rowsFor(1));
    fireEvent.click(screen.getByRole('button', { name: 'รีเฟรช' }));
    await waitFor(() => expect(screen.getByText('รายการที่ 0')).toBeTruthy());
    expect(alertText()).toBeUndefined();
  });

  it('error ที่ไม่มีข้อความ → ข้อความแนะนำตรวจตาราง', async () => {
    h.tables.user_notifications = () => { throw {}; };
    await renderPage();
    expect(alertText()).toMatch(/กรุณาตรวจสอบตาราง user_notifications/);
  });

  it('รีเฟรช → โหลดใหม่หน้าแรก', async () => {
    await renderPage();
    const before = notifQueries().length;
    fireEvent.click(screen.getByRole('button', { name: 'รีเฟรช' }));
    await waitFor(() => expect(notifQueries().length).toBe(before + 1));
  });
});

describe('การแสดงรายการ', () => {
  it('แปลชื่อคำสั่งระบบเป็นไทย; ไม่รู้จักแสดงชื่อเดิมในวงเล็บ; ข้อความอื่นคงเดิม', async () => {
    h.tables.user_notifications = () => ok([
      { id: 'a', user_id: 'u1', message: 'ดำเนินการ purge_my_stale_drafts สำเร็จ', category: 'info', created_at: '2026-12-18T03:00:00Z' },
      { id: 'b', user_id: 'u1', message: 'ดำเนินการ create_stock_request_draft ไม่สำเร็จ', category: 'info', created_at: '2026-12-18T03:00:00Z' },
      { id: 'c', user_id: 'u1', message: 'ดำเนินการ mystery_fn สำเร็จ', category: 'info', created_at: '2026-12-18T03:00:00Z' },
      { id: 'd', user_id: 'u1', message: 'เข้าสู่ระบบ', category: 'login', created_at: '2026-12-18T03:00:00Z' },
      { id: 'e', user_id: 'u1', message: null, category: 'unknown', created_at: '2026-12-18T03:00:00Z' },
    ]);
    await renderPage();
    expect(screen.getByText(/ล้างฉบับร่างที่ค้างเก่าของฉันสำเร็จ/)).toBeTruthy();
    expect(screen.getByText(/สร้างฉบับร่างใบเบิกสินค้าไม่สำเร็จ/)).toBeTruthy();
    expect(screen.getByText(/ดำเนินการคำสั่งระบบสำเร็จ \(mystery_fn\)/)).toBeTruthy();
    expect(within(screen.getByRole('table')).getByText(/เข้าสู่ระบบ/)).toBeTruthy();
  });

  it('วันที่ผิดรูปแบบแสดง - ไม่พังหน้า', async () => {
    h.tables.user_notifications = () => ok(rowsFor(1, 0, { created_at: 'not-a-date' }));
    await renderPage();
    expect(screen.getByText('-')).toBeTruthy();
  });

  it('ค้นหาในรายการที่โหลดแล้ว (ตัวพิมพ์เล็กใหญ่ไม่สน, ค้นจากข้อความที่แปลแล้วด้วย)', async () => {
    h.tables.user_notifications = () => ok([
      { id: 'a', user_id: 'u1', message: 'เบิก ABC-1', category: 'create', created_at: '2026-12-18T03:00:00Z' },
      { id: 'b', user_id: 'u1', message: 'ดำเนินการ purge_my_stale_drafts สำเร็จ', category: 'info', created_at: '2026-12-18T03:00:00Z' },
    ]);
    await renderPage();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' abc ' } });
    expect(screen.getByText(/เบิก ABC-1/)).toBeTruthy();
    expect(screen.queryByText(/ล้างฉบับร่าง/)).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ฉบับร่างที่ค้าง' } });
    expect(screen.getByText(/ล้างฉบับร่างที่ค้างเก่า/)).toBeTruthy();
  });

  it('ค้นไม่เจอ (โหลดครบแล้ว) → บอกว่าไม่พบที่ตรงกับคำค้นหา', async () => {
    h.tables.user_notifications = () => ok(rowsFor(2));
    await renderPage();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } });
    expect(screen.getByText('ไม่พบรายการที่ตรงกับคำค้นหา')).toBeTruthy();
  });

  it('ค้นไม่เจอแต่ยังมีหน้าถัดไป → บอกให้กดโหลดเพิ่ม (ไม่บอกว่าไม่มีประวัติ) และปุ่มโหลดเพิ่มยังอยู่', async () => {
    h.tables.user_notifications = () => ok(rowsFor(50));
    await renderPage();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } });
    expect(screen.getByText(/ไม่พบในรายการที่โหลดแล้ว/)).toBeTruthy();
    expect(screen.queryByText('ยังไม่มีประวัติการแจ้งเตือน')).toBeNull();
    expect(screen.getByRole('button', { name: 'โหลดเพิ่ม' })).toBeTruthy();
  });

  it('กรองประเภท → ส่ง category ไปที่ฐานข้อมูล; "ทุกประเภท" ไม่ส่งตัวกรอง', async () => {
    await renderPage();
    expect(eqValue(lastNotifQuery(), 'category')).toBeUndefined();
    choose(selectByValue('login'), 'login');
    await waitFor(() => expect(eqValue(lastNotifQuery(), 'category')).toBe('login'));
    choose(selectByValue('login'), 'all');
    await waitFor(() => expect(eqValue(lastNotifQuery(), 'category')).toBeUndefined());
  });
});

describe('โหลดเพิ่ม (หน้าละ 50)', () => {
  const pager = (total) => (state) => {
    const [, from, to] = filterOf(state, 'range');
    return ok(rowsFor(Math.max(0, Math.min(total, to + 1) - from), from));
  };

  it('ได้ครบ 50 แถวถึงแสดงปุ่ม; กดแล้วขอแถวถัดไปต่อท้าย; หมดแล้วปุ่มหาย', async () => {
    h.tables.user_notifications = pager(70);
    await renderPage();
    expect(screen.getAllByRole('row')).toHaveLength(51); // หัวตาราง + 50
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'โหลดเพิ่ม' })); });
    expect(lastNotifQuery().filters).toContainEqual(['range', 50, 99]);
    expect(screen.getAllByRole('row')).toHaveLength(71);
    expect(screen.queryByRole('button', { name: 'โหลดเพิ่ม' })).toBeNull();
  });

  it('น้อยกว่า 50 แถว → ไม่มีปุ่ม', async () => {
    h.tables.user_notifications = pager(49);
    await renderPage();
    expect(screen.queryByRole('button', { name: 'โหลดเพิ่ม' })).toBeNull();
  });

  it('โหลดเพิ่มพลาด → แจ้ง error แต่รายการเดิมยังอยู่ และกดซ้ำได้ (error หายเมื่อสำเร็จ)', async () => {
    h.tables.user_notifications = pager(70);
    await renderPage();
    h.tables.user_notifications = () => fail('timeout');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'โหลดเพิ่ม' })); });
    expect(alertText()).toBe('โหลดเพิ่มไม่สำเร็จ: timeout');
    expect(screen.getAllByRole('row')).toHaveLength(51);
    h.tables.user_notifications = (state) => ok(rowsFor(20, filterOf(state, 'range')[1]));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'โหลดเพิ่ม' })); });
    expect(alertText()).toBeUndefined();
    expect(screen.getAllByRole('row')).toHaveLength(71);
  });

  it('ระหว่างโหลดเพิ่ม ปุ่มล็อกและบอกกำลังโหลด', async () => {
    h.tables.user_notifications = pager(70);
    await renderPage();
    let release;
    h.tables.user_notifications = () => new Promise((resolve) => { release = resolve; });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'โหลดเพิ่ม' })); });
    const busy = screen.getByRole('button', { name: 'กำลังโหลด...' });
    expect(busy.disabled).toBe(true);
    await act(async () => { release(ok(rowsFor(5, 50))); });
    expect(screen.queryByRole('button', { name: 'กำลังโหลด...' })).toBeNull();
  });

  it('เปลี่ยนตัวกรองระหว่างรอโหลดเพิ่ม → แถวของรอบเก่าไม่ถูกต่อท้ายรายการใหม่', async () => {
    h.tables.user_notifications = pager(70);
    await renderPage();
    let releaseMore;
    h.tables.user_notifications = (state) => {
      if (filterOf(state, 'range')[1] === 50) return new Promise((resolve) => { releaseMore = resolve; });
      return ok(rowsFor(3, 0, { message: 'เฉพาะเข้าสู่ระบบ', category: 'login' }));
    };
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'โหลดเพิ่ม' })); });
    choose(selectByValue('login'), 'login');
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(4));
    await act(async () => { releaseMore(ok(rowsFor(20, 50, { message: 'แถวเก่าจากรอบก่อน' }))); });
    expect(screen.queryByText(/แถวเก่าจากรอบก่อน/)).toBeNull();
    expect(screen.getAllByRole('row')).toHaveLength(4);
    expect(screen.queryByRole('button', { name: 'โหลดเพิ่ม' })).toBeNull();
  });

  it('เปลี่ยนตัวกรองระหว่างรอโหลดเพิ่มแล้วรอบเก่าพลาด → ไม่ขึ้น error ของรอบเก่า', async () => {
    h.tables.user_notifications = pager(70);
    await renderPage();
    let rejectMore;
    h.tables.user_notifications = (state) => {
      if (filterOf(state, 'range')[1] === 50) return new Promise((_, reject) => { rejectMore = reject; });
      return ok(rowsFor(2));
    };
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'โหลดเพิ่ม' })); });
    choose(selectByValue('login'), 'login');
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(3));
    await act(async () => { rejectMore(new Error('late failure')); });
    expect(alertText()).toBeUndefined();
  });
});

describe('ผู้ดูแลระบบ (ดูของทุกคน)', () => {
  const ADMIN = { userId: 'admin1', isAdmin: true };
  beforeEach(() => {
    h.tables.user_notifications = () => ok([
      ...rowsFor(1, 0, { user_id: 'aaaaaaaa-1111', message: 'เบิกของ' }),
      ...rowsFor(1, 1, { user_id: 'bbbbbbbb-2222', message: 'อนุมัติ' }),
    ]);
    h.tables.profiles = () => ok([{ user_id: 'aaaaaaaa-1111', full_name: '  สมชาย ใจดี ' }, { user_id: 'bbbbbbbb-2222', full_name: '   ' }]);
    h.tables.user_roles = (state) => (
      filterOf(state, 'eq')
        ? ok([{ user_id: 'aaaaaaaa-1111' }])
        : ok([
          { user_id: 'aaaaaaaa-1111', role: 'requester' },
          { user_id: 'aaaaaaaa-1111', role: 'store_head' },
          { user_id: 'bbbbbbbb-2222', role: 'approver' },
        ])
    );
  });

  it('ไม่กรองผู้ใช้ แสดงชื่อ + บทบาทสูงสุดของแต่ละคน ชื่อว่างใช้ "ผู้ใช้ <8 ตัวแรกของ id>"', async () => {
    await renderPage(ADMIN);
    expect(lastNotifQuery().filters.some((f) => f[0] === 'eq' && f[1] === 'user_id')).toBe(false);
    expect(screen.getByText('ผู้ทำรายการ')).toBeTruthy();
    const table = within(screen.getByRole('table'));
    expect(table.getByText('สมชาย ใจดี')).toBeTruthy();
    expect(table.getByText('ผู้อนุมัติจ่ายของหรือรับคืน')).toBeTruthy(); // store_head สูงกว่า requester
    expect(table.queryByText('ผู้รับของหรือคืนของ')).toBeNull();
    expect(table.getByText('ผู้ใช้ bbbbbbbb')).toBeTruthy();
    expect(table.getByText('ผู้อนุมัติใบเบิก')).toBeTruthy();
    expect(screen.getByText(/รายการที่ผู้ใช้ทุกบทบาททำในระบบ/)).toBeTruthy();
  });

  it('ค้นหาตามชื่อผู้ใช้ได้', async () => {
    await renderPage(ADMIN);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'สมชาย' } });
    expect(screen.getByText(/เบิกของ/)).toBeTruthy();
    expect(screen.queryByText(/อนุมัติ$/)).toBeNull();
  });

  it('กรองตามบทบาท → หา user_id ของบทบาทนั้นก่อน แล้วกรองประวัติด้วยรายชื่อนั้น', async () => {
    await renderPage(ADMIN);
    choose(selectByValue('store_head'), 'store_head');
    await waitFor(() => {
      const q = lastNotifQuery();
      expect(q.filters).toContainEqual(['in', 'user_id', ['aaaaaaaa-1111']]);
    });
    const roleQuery = h.queries.find((q) => q.table === 'user_roles' && q.filters.some((f) => f[0] === 'eq' && f[2] === 'store_head'));
    expect(roleQuery).toBeTruthy();
  });

  it('บทบาทที่ไม่มีใครเลย → ว่าง ไม่ดึงประวัติทั้งหมดมาแทน', async () => {
    h.tables.user_roles = (state) => (filterOf(state, 'eq') ? ok([]) : ok([]));
    await renderPage(ADMIN);
    const before = notifQueries().length;
    choose(selectByValue('requester'), 'requester');
    await waitFor(() => expect(screen.getByText('ยังไม่มีประวัติการแจ้งเตือน')).toBeTruthy());
    expect(notifQueries().length).toBe(before); // ไม่ได้ query ประวัติเพิ่ม
  });

  it('ค้นหาบทบาทพลาด → แจ้ง error', async () => {
    await renderPage(ADMIN);
    h.tables.user_roles = (state) => (filterOf(state, 'eq') ? fail('roles down') : ok([]));
    choose(selectByValue('admin'), 'admin');
    await waitFor(() => expect(alertText()).toBe('โหลดประวัติการแจ้งเตือนไม่สำเร็จ: roles down'));
  });

  it('สลับเป็น "เฉพาะของฉัน" → กรองตาม user_id ของตัวเอง ซ่อนช่องผู้ทำรายการ/ตัวกรองบทบาท และล้างตัวกรองบทบาท', async () => {
    await renderPage(ADMIN);
    choose(selectByValue('store_head'), 'store_head');
    await waitFor(() => expect(lastNotifQuery().filters).toContainEqual(['in', 'user_id', ['aaaaaaaa-1111']]));
    choose(selectByValue('mine'), 'mine');
    await waitFor(() => expect(eqValue(lastNotifQuery(), 'user_id')).toBe('admin1'));
    expect(screen.queryByText('ผู้ทำรายการ')).toBeNull();
    expect(screen.queryByRole('option', { name: 'ทุกบทบาท' })).toBeNull();
    choose(selectByValue('all'), 'all');
    await waitFor(() => expect(screen.getByRole('option', { name: 'ทุกบทบาท' })).toBeTruthy());
    expect(selectByValue('store_head').value).toBe('all');
  });

  it('ไม่ใช่ admin → ไม่เห็นตัวเลือกขอบเขต', async () => {
    await renderPage({ userId: 'u1', isAdmin: false });
    expect(screen.queryByRole('option', { name: 'เฉพาะของฉัน' })).toBeNull();
  });
});
