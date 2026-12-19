// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  db: {},
  calls: [],
  rpc: null,
  push: false,
}));

vi.mock('../../lib/core/supabase.js', () => {
  function builder(table) {
    const call = { table, op: null, args: null, filters: [] };
    h.calls.push(call);
    const b = {};
    for (const op of ['select', 'update', 'delete', 'upsert']) {
      b[op] = (...args) => {
        if (!call.op) { call.op = op; call.args = args; } else call.filters.push([op, ...args]);
        return b;
      };
    }
    for (const m of ['eq', 'gte', 'order', 'limit']) {
      b[m] = (...args) => { call.filters.push([m, ...args]); return b; };
    }
    const result = () => {
      const r = h.db[table]?.[call.op];
      return typeof r === 'function' ? r(call) : (r ?? { data: null, error: null });
    };
    b.maybeSingle = () => Promise.resolve(result());
    b.then = (resolve, reject) => Promise.resolve(result()).then(resolve, reject);
    return b;
  }
  return { supabase: { from: builder, rpc: (...a) => h.rpc(...a) } };
});
vi.mock('../../lib/core/features.js', () => ({ get PUSH_CONFIGURED() { return h.push; } }));
vi.mock('../../components/user/PushToggle.jsx', () => ({ default: () => <div>สวิตช์ Push ทดสอบ</div> }));

import LineSettingsPage from './LineSettingsPage.jsx';

const LINK = { line_user_id: 'U1', display_name: 'สมชาย', enabled: true, linked_at: '2026-12-01T00:00:00Z' };
const ok = (data, extra = {}) => ({ data, error: null, ...extra });
const fail = (message) => ({ data: null, error: { message } });
const lastCall = (table, op) => [...h.calls].reverse().find((c) => c.table === table && c.op === op);

let confirmSpy;
beforeEach(() => {
  h.calls = [];
  h.push = false;
  h.db = {
    line_links: { select: ok(null), update: ok(null), delete: ok(null) },
    admin_watch_settings: { select: ok(null), upsert: ok(null) },
    line_delivery_failures: { select: ok([], { count: 0 }) },
  };
  h.rpc = vi.fn(async () => ok([{ code: '123456', expires_at: new Date(Date.now() + 600_000).toISOString() }]));
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function renderPage(props = { userId: 'u1' }) {
  render(<LineSettingsPage {...props} />);
  await waitFor(() => expect(screen.queryByText('กำลังโหลด...')).toBeNull());
}
const btn = (name) => screen.getByRole('button', { name });
const errorText = () => screen.getByText(/ไม่สำเร็จ|ไม่ได้ส่ง|permission|boom|network/).textContent;

describe('สถานะการเชื่อมต่อ', () => {
  it('ระหว่างโหลดแสดงกำลังโหลด แล้วแสดง "ยังไม่ได้เชื่อมต่อ" + QR + LINE ID + ลิงก์เพิ่มเพื่อน', async () => {
    await renderPage();
    expect(screen.getByText('ยังไม่ได้เชื่อมต่อ LINE')).toBeTruthy();
    expect(screen.getByAltText('QR code LINE Official Account').getAttribute('src')).toMatch(/^data:image\/png/);
    expect(screen.getByRole('link', { name: 'เพิ่มเพื่อน' }).getAttribute('href')).toBe('https://line.me/R/ti/p/%40744zbpfd');
    expect(btn(/สร้างรหัสเชื่อมต่อ/)).toBeTruthy();
  });

  it('ถามเฉพาะแถวของผู้ใช้คนนี้', async () => {
    await renderPage({ userId: 'u9' });
    const c = lastCall('line_links', 'select');
    expect(c.filters).toContainEqual(['eq', 'user_id', 'u9']);
  });

  it('เชื่อมแล้ว: แสดงชื่อ LINE + เปิดรับแจ้งเตือน และไม่มีปุ่มสร้างรหัส', async () => {
    h.db.line_links.select = ok(LINK);
    await renderPage();
    expect(screen.getByText('เชื่อมต่อ LINE แล้ว')).toBeTruthy();
    expect(screen.getByText(/สมชาย · เปิดรับแจ้งเตือน/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /สร้างรหัสเชื่อมต่อ/ })).toBeNull();
  });

  it('เชื่อมแล้วแต่ปิดแจ้งเตือน/ไม่มีชื่อ: แสดงข้อความปิดชั่วคราว', async () => {
    h.db.line_links.select = ok({ ...LINK, display_name: null, enabled: false });
    await renderPage();
    expect(screen.getByText('ปิดรับแจ้งเตือนชั่วคราว')).toBeTruthy();
    expect(btn('เปิดแจ้งเตือน')).toBeTruthy();
  });

  it('โหลดสถานะพลาด → แจ้ง error แต่ยังใช้หน้าได้ (ถือว่ายังไม่เชื่อม)', async () => {
    h.db.line_links.select = fail('boom');
    await renderPage();
    expect(errorText()).toBe('โหลดสถานะ LINE ไม่สำเร็จ: boom');
    expect(screen.getByText('ยังไม่ได้เชื่อมต่อ LINE')).toBeTruthy();
  });

  it('ไม่มี userId → ไม่ query แถวเชื่อมต่อ', async () => {
    await renderPage({ userId: undefined });
    expect(lastCall('line_links', 'select')).toBeUndefined();
    expect(screen.getByText('ยังไม่ได้เชื่อมต่อ LINE')).toBeTruthy();
  });

  it('Push: แสดงสวิตช์เมื่อตั้งค่า VAPID แล้วเท่านั้น', async () => {
    await renderPage();
    expect(screen.queryByText('สวิตช์ Push ทดสอบ')).toBeNull();
    cleanup();
    h.push = true;
    await renderPage();
    expect(screen.getByText('สวิตช์ Push ทดสอบ')).toBeTruthy();
  });
});

describe('คัดลอก LINE ID', () => {
  it('คัดลอกสำเร็จ → ขึ้น "คัดลอกแล้ว" แล้วกลับเป็นเดิมหลัง 2 วินาที', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await renderPage();
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(btn('คัดลอก LINE ID')); });
    expect(writeText).toHaveBeenCalledWith('@744zbpfd');
    expect(btn('คัดลอกแล้ว')).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(2000); });
    expect(btn('คัดลอก LINE ID')).toBeTruthy();
  });

  it('คัดลอกไม่ได้ → เปิดกล่องให้คัดลอกเอง', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw new Error('denied'); } }, configurable: true });
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue(null);
    await renderPage();
    await act(async () => { fireEvent.click(btn('คัดลอก LINE ID')); });
    expect(prompt).toHaveBeenCalledWith('คัดลอก LINE ID', '@744zbpfd');
  });
});

describe('สร้างรหัสเชื่อมต่อ', () => {
  it('สำเร็จ → แสดงรหัส 6 หลัก ขั้นตอน และเวลานับถอยหลัง (เดินทุกวินาที)', async () => {
    await renderPage();
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(btn(/สร้างรหัสเชื่อมต่อ/)); });
    expect(h.rpc).toHaveBeenCalledWith('create_line_link_code');
    expect(screen.getByText('123456')).toBeTruthy();
    expect(screen.getByText('รหัสหมดอายุใน 10:00 นาที')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /สร้างรหัสเชื่อมต่อ/ })).toBeNull();
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(screen.getByText('รหัสหมดอายุใน 9:59 นาที')).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(screen.getByText('รหัสหมดอายุใน 9:58 นาที')).toBeTruthy();
  });

  it('รับผลแบบไม่ใช่อาร์เรย์ได้', async () => {
    h.rpc = vi.fn(async () => ok({ code: '654321', expires_at: new Date(Date.now() + 60_000).toISOString() }));
    await renderPage();
    await act(async () => { fireEvent.click(btn(/สร้างรหัสเชื่อมต่อ/)); });
    expect(screen.getByText('654321')).toBeTruthy();
  });

  it('หมดเวลา → บอกว่าหมดอายุ และกดสร้างรหัสใหม่ได้', async () => {
    h.rpc = vi.fn(async () => ok([{ code: '111111', expires_at: new Date(Date.now() - 5000).toISOString() }]));
    await renderPage();
    await act(async () => { fireEvent.click(btn(/สร้างรหัสเชื่อมต่อ/)); });
    expect(screen.getByText('รหัสหมดอายุแล้ว กรุณาสร้างรหัสใหม่')).toBeTruthy();
    h.rpc = vi.fn(async () => ok([{ code: '222222', expires_at: new Date(Date.now() + 60_000).toISOString() }]));
    await act(async () => { fireEvent.click(btn('สร้างรหัสใหม่')); });
    expect(screen.getByText('222222')).toBeTruthy();
  });

  it('RPC พลาด → แจ้ง error ไม่ขึ้นรหัส และกดลองใหม่ได้ (error เดิมหายตอนลองใหม่)', async () => {
    h.rpc = vi.fn(async () => fail('permission denied'));
    await renderPage();
    await act(async () => { fireEvent.click(btn(/สร้างรหัสเชื่อมต่อ/)); });
    expect(errorText()).toBe('สร้างรหัสไม่สำเร็จ: permission denied');
    expect(btn(/สร้างรหัสเชื่อมต่อ/).disabled).toBe(false);
    h.rpc = vi.fn(async () => ok([{ code: '333333', expires_at: new Date(Date.now() + 60_000).toISOString() }]));
    await act(async () => { fireEvent.click(btn(/สร้างรหัสเชื่อมต่อ/)); });
    expect(screen.queryByText(/ไม่สำเร็จ/)).toBeNull();
    expect(screen.getByText('333333')).toBeTruthy();
  });

  it.each([['อาร์เรย์ว่าง', []], ['null', null]])('ฐานข้อมูลไม่ส่งรหัสกลับมา (%s) → แจ้ง error แทนที่จะเงียบ', async (_n, data) => {
    h.rpc = vi.fn(async () => ok(data));
    await renderPage();
    await act(async () => { fireEvent.click(btn(/สร้างรหัสเชื่อมต่อ/)); });
    expect(errorText()).toBe('สร้างรหัสไม่สำเร็จ: ระบบไม่ได้ส่งรหัสกลับมา');
    expect(btn(/สร้างรหัสเชื่อมต่อ/)).toBeTruthy();
  });

  it('ระหว่างรอ: เช็กสถานะทุก 3 วินาที พอเชื่อมสำเร็จหน้าเปลี่ยนเป็น "เชื่อมต่อแล้ว" และหยุดเช็ก', async () => {
    await renderPage();
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(btn(/สร้างรหัสเชื่อมต่อ/)); });
    const selects = () => h.calls.filter((c) => c.table === 'line_links' && c.op === 'select').length;
    const before = selects();
    await act(async () => { await vi.advanceTimersByTimeAsync(2900); });
    expect(selects()).toBe(before);
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(selects()).toBe(before + 1);
    expect(screen.getByText('123456')).toBeTruthy(); // ยังไม่เชื่อม → รอต่อ
    h.db.line_links.select = ok(LINK);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(screen.getByText('เชื่อมต่อ LINE แล้ว')).toBeTruthy();
    expect(screen.queryByText('123456')).toBeNull();
    const after = selects();
    await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
    expect(selects()).toBe(after);
  });

  it('ออกจากหน้าแล้วหยุดเช็กสถานะ', async () => {
    await renderPage();
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(btn(/สร้างรหัสเชื่อมต่อ/)); });
    cleanup();
    const before = h.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(h.calls.length).toBe(before);
  });
});

describe('เปิด/ปิดแจ้งเตือน และยกเลิกการเชื่อมต่อ', () => {
  beforeEach(() => { h.db.line_links.select = ok(LINK); });

  it('ปิดแจ้งเตือนชั่วคราว → update enabled=false เฉพาะแถวของตัวเอง แล้วโหลดสถานะใหม่', async () => {
    await renderPage();
    h.db.line_links.select = ok({ ...LINK, enabled: false });
    await act(async () => { fireEvent.click(btn('ปิดแจ้งเตือนชั่วคราว')); });
    const c = lastCall('line_links', 'update');
    expect(c.args[0]).toEqual({ enabled: false });
    expect(c.filters).toContainEqual(['eq', 'user_id', 'u1']);
    expect(screen.getByText(/ปิดรับแจ้งเตือนชั่วคราว/)).toBeTruthy();
    expect(btn('เปิดแจ้งเตือน').disabled).toBe(false);
  });

  it('เปิดแจ้งเตือน → update enabled=true', async () => {
    h.db.line_links.select = ok({ ...LINK, enabled: false });
    await renderPage();
    await act(async () => { fireEvent.click(btn('เปิดแจ้งเตือน')); });
    expect(lastCall('line_links', 'update').args[0]).toEqual({ enabled: true });
  });

  it('update พลาด → แจ้ง error และสถานะบนหน้าตามฐานข้อมูลจริง', async () => {
    await renderPage();
    h.db.line_links.update = fail('network down');
    await act(async () => { fireEvent.click(btn('ปิดแจ้งเตือนชั่วคราว')); });
    expect(errorText()).toBe('network down');
    expect(screen.getByText(/เปิดรับแจ้งเตือน/)).toBeTruthy();
    expect(btn('ปิดแจ้งเตือนชั่วคราว').disabled).toBe(false);
  });

  it('error เก่าหายเมื่อกดทำรายการใหม่ที่สำเร็จ', async () => {
    await renderPage();
    h.db.line_links.update = fail('network down');
    await act(async () => { fireEvent.click(btn('ปิดแจ้งเตือนชั่วคราว')); });
    expect(errorText()).toBe('network down');
    h.db.line_links.update = ok(null);
    await act(async () => { fireEvent.click(btn('ปิดแจ้งเตือนชั่วคราว')); });
    expect(screen.queryByText('network down')).toBeNull();
  });

  it('ยกเลิกการเชื่อมต่อ: ถามยืนยัน → ลบแถวของตัวเอง → กลับเป็นยังไม่เชื่อม', async () => {
    await renderPage();
    await act(async () => { fireEvent.click(btn(/ยกเลิกการเชื่อมต่อ/)); });
    expect(confirmSpy).toHaveBeenCalledWith('ยกเลิกการเชื่อมต่อ LINE ใช่หรือไม่?');
    expect(lastCall('line_links', 'delete').filters).toContainEqual(['eq', 'user_id', 'u1']);
    expect(screen.getByText('ยังไม่ได้เชื่อมต่อ LINE')).toBeTruthy();
  });

  it('กดไม่ยืนยัน → ไม่ลบอะไร', async () => {
    confirmSpy.mockReturnValue(false);
    await renderPage();
    await act(async () => { fireEvent.click(btn(/ยกเลิกการเชื่อมต่อ/)); });
    expect(lastCall('line_links', 'delete')).toBeUndefined();
    expect(screen.getByText('เชื่อมต่อ LINE แล้ว')).toBeTruthy();
  });

  it('ลบพลาด → แจ้ง error และยังแสดงว่าเชื่อมอยู่ (เพราะยังเชื่อมจริง)', async () => {
    h.db.line_links.delete = fail('permission denied');
    await renderPage();
    await act(async () => { fireEvent.click(btn(/ยกเลิกการเชื่อมต่อ/)); });
    expect(errorText()).toBe('ยกเลิกการเชื่อมต่อไม่สำเร็จ: permission denied');
    expect(screen.getByText('เชื่อมต่อ LINE แล้ว')).toBeTruthy();
    expect(btn(/ยกเลิกการเชื่อมต่อ/).disabled).toBe(false);
  });
});

describe('ส่วนของผู้ดูแลระบบ', () => {
  it('ผู้ใช้ทั่วไปไม่เห็นและไม่ query ส่วน admin', async () => {
    await renderPage({ userId: 'u1', isAdmin: false });
    expect(screen.queryByText(/ติดตามความเคลื่อนไหวทั้งระบบ/)).toBeNull();
    expect(h.calls.some((c) => c.table === 'admin_watch_settings' || c.table === 'line_delivery_failures')).toBe(false);
  });

  it('โหลดค่าที่ตั้งไว้ของตัวเองมาแสดงในช่องติ๊ก', async () => {
    h.db.admin_watch_settings.select = ok({ enabled: true, include_login: true });
    await renderPage({ userId: 'u1', isAdmin: true });
    await waitFor(() => expect(screen.getByLabelText(/รวมการเข้าสู่ระบบด้วย/).checked).toBe(true));
    expect(lastCall('admin_watch_settings', 'select').filters).toContainEqual(['eq', 'user_id', 'u1']);
  });

  it('ไม่เคยตั้งค่า → ค่าเริ่มต้น: ติดตามเปิด, รวมการเข้าสู่ระบบปิด', async () => {
    await renderPage({ userId: 'u1', isAdmin: true });
    expect(screen.getByLabelText(/รับแจ้งเตือนการกระทำของผู้ใช้ทุกคน/).checked).toBe(true);
    expect(screen.getByLabelText(/รวมการเข้าสู่ระบบด้วย/).checked).toBe(false);
  });

  it('ติ๊ก/เอาออก → upsert ค่าใหม่ทั้งชุดของตัวเอง', async () => {
    await renderPage({ userId: 'u1', isAdmin: true });
    await act(async () => { fireEvent.click(screen.getByLabelText(/รวมการเข้าสู่ระบบด้วย/)); });
    let row = lastCall('admin_watch_settings', 'upsert').args[0];
    expect(row).toMatchObject({ user_id: 'u1', enabled: true, include_login: true });
    expect(typeof row.updated_at).toBe('string');
    await act(async () => { fireEvent.click(screen.getByLabelText(/รับแจ้งเตือนการกระทำของผู้ใช้ทุกคน/)); });
    row = lastCall('admin_watch_settings', 'upsert').args[0];
    expect(row).toMatchObject({ enabled: false, include_login: true });
    expect(screen.getByLabelText(/รวมการเข้าสู่ระบบด้วย/).disabled).toBe(true);
  });

  it('บันทึกพลาด → แจ้ง error และคืนช่องติ๊กเป็นค่าเดิม (ไม่โชว์ค่าที่ไม่ได้ถูกบันทึก)', async () => {
    h.db.admin_watch_settings.upsert = fail('network down');
    await renderPage({ userId: 'u1', isAdmin: true });
    await act(async () => { fireEvent.click(screen.getByLabelText(/รวมการเข้าสู่ระบบด้วย/)); });
    expect(errorText()).toBe('บันทึกการตั้งค่าไม่สำเร็จ: network down');
    expect(screen.getByLabelText(/รวมการเข้าสู่ระบบด้วย/).checked).toBe(false);
  });

  it('ไม่มีข้อความส่งไม่สำเร็จ → "ส่งสำเร็จทั้งหมด"', async () => {
    await renderPage({ userId: 'u1', isAdmin: true });
    await waitFor(() => expect(screen.getByText('ข้อความ LINE 7 วันล่าสุด: ส่งสำเร็จทั้งหมด')).toBeTruthy());
    const c = lastCall('line_delivery_failures', 'select');
    expect(c.filters.find((f) => f[0] === 'gte')[1]).toBe('created_at');
    expect(c.filters).toContainEqual(['limit', 5]);
  });

  it('มีข้อความส่งไม่สำเร็จ → บอกจำนวนรวม + สาเหตุเป็นภาษาไทย + หน้าที่เกี่ยวข้อง', async () => {
    h.db.line_delivery_failures.select = ok(
      [
        { id: 1, reason: 'quota_hard_limit', target_page: 'approval', created_at: '2026-12-18T03:00:00Z' },
        { id: 2, reason: 'quota_soft_limit', target_page: null, created_at: '2026-12-18T02:00:00Z' },
        { id: 3, reason: 'push_failed', target_page: null, created_at: '2026-12-17T02:00:00Z' },
        { id: 4, reason: 'something_new', target_page: null, created_at: '2026-12-17T01:00:00Z' },
      ],
      { count: 12 },
    );
    await renderPage({ userId: 'u1', isAdmin: true });
    await waitFor(() => expect(screen.getByText('ข้อความ LINE ส่งไม่สำเร็จ 12 รายการใน 7 วันล่าสุด')).toBeTruthy());
    expect(screen.getByText(/โควตาข้อความรายเดือนเต็ม · หน้า approval/)).toBeTruthy();
    expect(screen.getByText(/โควตาใกล้เต็ม \(ข้ามเรื่องรอง\)/)).toBeTruthy();
    expect(screen.getByText(/LINE ตอบกลับว่าส่งไม่ได้/)).toBeTruthy();
    expect(screen.getByText(/something_new/)).toBeTruthy(); // สาเหตุที่ไม่รู้จักแสดงรหัสเดิม
  });

  it('ไม่มี count จากฐานข้อมูล → ใช้จำนวนแถวที่ได้', async () => {
    h.db.line_delivery_failures.select = ok([{ id: 1, reason: 'push_failed', target_page: null, created_at: '2026-12-18T03:00:00Z' }], { count: null });
    await renderPage({ userId: 'u1', isAdmin: true });
    await waitFor(() => expect(screen.getByText('ข้อความ LINE ส่งไม่สำเร็จ 1 รายการใน 7 วันล่าสุด')).toBeTruthy());
  });

  it('ไม่มีตาราง/query พลาด → ซ่อนกล่องสรุป ไม่แจ้ง error', async () => {
    h.db.line_delivery_failures.select = fail('relation does not exist');
    await renderPage({ userId: 'u1', isAdmin: true });
    await act(async () => {});
    expect(screen.queryByText(/ข้อความ LINE/)).toBeNull();
    expect(screen.queryByText(/relation does not exist/)).toBeNull();
  });
});
