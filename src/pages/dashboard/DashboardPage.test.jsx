// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  extras: null, extrasArgs: [],
  special: { kind: 'none' }, preview: null,
  sound: {
    playBoo: vi.fn(), playHalloweenIntro: vi.fn(), stopHalloweenIntro: vi.fn(),
    playSleighBells: vi.fn(), playChristmasIntro: vi.fn(), stopChristmasIntro: vi.fn(),
    playFireworkPop: vi.fn(), playNewYearIntro: vi.fn(), stopNewYearIntro: vi.fn(),
  },
}));

vi.mock('../../lib/core/supabase.js', () => ({ supabase: {} })); // hook จริงถูกแทนที่แล้ว แต่ import ของมันต้องไม่ต่อฐานข้อมูล
vi.mock('../../hooks/useDashboardExtras.js', async (importActual) => {
  const actual = await importActual();
  return { ...actual, default: (args) => { h.extrasArgs.push(args); return h.extras; } };
});
vi.mock('../../lib/theme/specialDays.js', () => ({ getSpecialDay: () => h.special, readPreviewDate: () => h.preview }));
vi.mock('../../lib/theme/sounds/halloweenSound.js', () => ({ playBoo: (...a) => h.sound.playBoo(...a), playHalloweenIntro: (...a) => h.sound.playHalloweenIntro(...a), stopHalloweenIntro: (...a) => h.sound.stopHalloweenIntro(...a) }));
vi.mock('../../lib/theme/sounds/christmasSound.js', () => ({ playSleighBells: (...a) => h.sound.playSleighBells(...a), playChristmasIntro: (...a) => h.sound.playChristmasIntro(...a), stopChristmasIntro: (...a) => h.sound.stopChristmasIntro(...a) }));
vi.mock('../../lib/theme/sounds/newYearSound.js', () => ({ playFireworkPop: (...a) => h.sound.playFireworkPop(...a), playNewYearIntro: (...a) => h.sound.playNewYearIntro(...a), stopNewYearIntro: (...a) => h.sound.stopNewYearIntro(...a) }));

import DashboardPage from './DashboardPage.jsx';

const baseExtras = () => ({
  queue: [], overdueApproval: 0, returnApprovalCount: 0,
  stock: { outCount: 0, lowCount: 0, top: [] },
  runout: { total: 0, critical: 0, items: [] }, runoutLoading: false, runoutError: false,
  stalled: { approval: 0, issue: 0, approvalHours: 24, issueHours: 24, ready: false },
  horizonDays: 14, loading: false, error: '',
});
const COUNTS = { total: 12, approval: 3, issue: 4, returnSlips: 7, returnApproval: 2, returning: 5 };

let openPage;
let onRefresh;
const renderPage = (props = {}) =>
  render(
    <DashboardPage
      dashboardRequestCounts={COUNTS}
      dashboardRequests={[]}
      dashboardLoading={false}
      dashboardError=""
      isAdmin={false}
      isApprover={false}
      isStoreHead={false}
      openPage={openPage}
      onRefresh={onRefresh}
      userName=""
      {...props}
    />
  );

const btn = (name) => screen.getByRole('button', { name });
const queryBtn = (name) => screen.queryByRole('button', { name });
const section = (title) => screen.getByRole('heading', { name: title }).closest('section');
const countOf = (sec, title) => within(within(sec).getByText(title).closest('button')).getByText(/^\d|…/).textContent;

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); // jsdom ไม่มี canvas จริง
  h.extras = baseExtras();
  h.extrasArgs = [];
  h.special = { kind: 'none' };
  h.preview = null;
  Object.values(h.sound).forEach((fn) => fn.mockReset());
  openPage = vi.fn();
  onRefresh = vi.fn();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('ปุ่มงานที่ต้องทำตามบทบาท', () => {
  it('ผู้เบิก: เห็นครบ 4 ปุ่ม ตัวเลขของตัวเอง และกดไปหน้ารายการของฉันตามขั้น', () => {
    renderPage();
    const req = section('ใบเบิก');
    const ret = section('ใบคืนของ');
    expect(within(req).getByText('รอผู้อนุมัติพิจารณา')).toBeTruthy();
    expect(within(req).getByText('อนุมัติแล้ว รอรับของ')).toBeTruthy();
    expect(countOf(req, 'รออนุมัติ')).toBe('3');
    expect(countOf(req, 'รอคลังจ่าย')).toBe('4');
    expect(countOf(ret, 'รออนุมัติ')).toBe('2'); // ผู้เบิกใช้ counts.returnApproval
    expect(countOf(ret, 'รอคลังรับ')).toBe('5');
    fireEvent.click(within(req).getByText('รออนุมัติ').closest('button'));
    fireEvent.click(within(req).getByText('รอคลังจ่าย').closest('button'));
    fireEvent.click(within(ret).getByText('รออนุมัติ').closest('button'));
    fireEvent.click(within(ret).getByText('รอคลังรับ').closest('button'));
    expect(openPage.mock.calls).toEqual([
      ['requests', '', 'stage=approval'],
      ['requests', '', 'stage=issue'],
      ['requests', '', 'tab=returns'],
      ['requests', '', 'tab=returns'],
    ]);
  });

  it('ผู้เบิก: ลิงก์ดูทั้งหมดใช้ข้อความ "ของฉัน"', () => {
    renderPage();
    fireEvent.click(btn('ใบเบิกของฉันทั้งหมด 12 ใบ'));
    fireEvent.click(btn('ใบคืนของของฉันทั้งหมด 7 ใบ'));
    expect(openPage.mock.calls).toEqual([['requests'], ['requests', '', 'tab=returns']]);
  });

  it('ผู้อนุมัติ: เห็นเฉพาะปุ่มรออนุมัติ (ไม่เห็นปุ่มของคลัง) และกดไปหน้าอนุมัติ', () => {
    renderPage({ isApprover: true });
    const req = section('ใบเบิก');
    const ret = section('ใบคืนของ');
    expect(within(req).queryByText('รอคลังจ่าย')).toBeNull();
    expect(within(ret).queryByText('รอคลังรับ')).toBeNull();
    expect(within(req).getByText('ใบเบิกที่รอการอนุมัติ')).toBeTruthy();
    expect(within(ret).getByText('ใบคืนของที่รออนุมัติ (แผนกของคุณ)')).toBeTruthy();
    fireEvent.click(within(req).getByText('รออนุมัติ').closest('button'));
    fireEvent.click(within(ret).getByText('รออนุมัติ').closest('button'));
    expect(openPage.mock.calls).toEqual([['approvals'], ['return-approvals']]);
    expect(queryBtn(/สร้างใบเบิก/)).toBeNull();
  });

  it('ผู้อนุมัติ: ตัวเลขใบคืนของที่รออนุมัติมาจากข้อมูลเสริม (นับตามแผนก) ไม่ใช่ counts ของผู้เบิก', () => {
    h.extras.returnApprovalCount = 9;
    renderPage({ isApprover: true });
    expect(countOf(section('ใบคืนของ'), 'รออนุมัติ')).toBe('9');
  });

  it('หัวหน้าคลัง: เห็นเฉพาะปุ่มของคลัง และกดไปหน้าจ่าย/ตรวจรับ', () => {
    renderPage({ isStoreHead: true });
    const req = section('ใบเบิก');
    const ret = section('ใบคืนของ');
    expect(within(req).queryByText('รออนุมัติ')).toBeNull();
    expect(within(ret).queryByText('รออนุมัติ')).toBeNull();
    expect(countOf(req, 'รอคลังจ่าย')).toBe('4');
    expect(countOf(ret, 'รอคลังรับ')).toBe('5');
    fireEvent.click(within(req).getByText('รอคลังจ่าย').closest('button'));
    fireEvent.click(within(ret).getByText('รอคลังรับ').closest('button'));
    expect(openPage.mock.calls).toEqual([['store-issue'], ['store-return']]);
    expect(btn('ใบเบิกทั้งหมด 12 ใบ')).toBeTruthy();
    fireEvent.click(btn('ใบคืนของทั้งหมด 7 ใบ'));
    expect(openPage).toHaveBeenLastCalledWith('requests', '', 'tab=returns');
  });

  it('admin: เห็นครบทั้ง 4 ปุ่ม ข้อความ "ทุกแผนก"', () => {
    h.extras.returnApprovalCount = 6;
    renderPage({ isAdmin: true });
    const ret = section('ใบคืนของ');
    expect(within(ret).getByText('ใบคืนของที่รออนุมัติ (ทุกแผนก)')).toBeTruthy();
    expect(countOf(ret, 'รออนุมัติ')).toBe('6');
    expect(within(section('ใบเบิก')).getAllByRole('button').filter((b) => b.className === 'dash-btn')).toHaveLength(2);
    expect(within(ret).getAllByRole('button').filter((b) => b.className === 'dash-btn')).toHaveLength(2);
  });

  it('กำลังโหลด → ตัวเลขขึ้น … ไม่ใช่ 0', () => {
    h.extras.loading = true;
    renderPage({ dashboardLoading: true, isAdmin: true });
    expect(countOf(section('ใบเบิก'), 'รออนุมัติ')).toBe('…');
    expect(countOf(section('ใบคืนของ'), 'รอคลังรับ')).toBe('…');
    expect(btn('ใบเบิกทั้งหมด … ใบ')).toBeTruthy();
  });

  it('ไม่มีข้อมูลนับ (null) → แสดง 0 ไม่พัง', () => {
    renderPage({ dashboardRequestCounts: null });
    expect(countOf(section('ใบเบิก'), 'รออนุมัติ')).toBe('0');
    expect(btn('ใบเบิกของฉันทั้งหมด 0 ใบ')).toBeTruthy();
  });

  it('ตัวเลขแสดงคั่นหลักพันแบบไทย', () => {
    renderPage({ dashboardRequestCounts: { ...COUNTS, total: 12345 } });
    expect(btn('ใบเบิกของฉันทั้งหมด 12,345 ใบ')).toBeTruthy();
  });
});

describe('ตัวส่งต่อให้ hook ข้อมูลเสริม', () => {
  it('ส่งบทบาท ผู้ใช้ และ counts เป็นตัวสั่งโหลดซ้ำ', () => {
    renderPage({ isStoreHead: true, currentUserId: 'u-1' });
    expect(h.extrasArgs[0]).toEqual({ isAdmin: false, isApprover: false, isStoreHead: true, currentUserId: 'u-1', refreshToken: COUNTS });
  });
});

describe('แถบต้อนรับ', () => {
  it('ทักทายด้วยชื่อ / ไม่มีชื่อ', () => {
    const { unmount } = renderPage({ userName: 'สมชาย' });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('สวัสดี คุณสมชาย');
    unmount();
    renderPage({ userName: '' });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('สวัสดี');
  });

  it('ปุ่มสร้างใบเบิกมีเฉพาะผู้เบิก', () => {
    const { unmount } = renderPage();
    fireEvent.click(btn(/สร้างใบเบิก/));
    expect(openPage).toHaveBeenCalledWith('request-create');
    unmount();
    for (const role of [{ isAdmin: true }, { isApprover: true }, { isStoreHead: true }]) {
      const view = renderPage(role);
      expect(queryBtn(/สร้างใบเบิก/)).toBeNull();
      view.unmount();
    }
  });

  it('ปุ่มรีเฟรชเรียก onRefresh', () => {
    renderPage();
    fireEvent.click(btn(/รีเฟรชข้อมูล/));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('วันปกติ ไม่มีธีมและไม่มีตัวการ์ตูน', () => {
    const { container } = renderPage();
    expect(container.querySelector('.is-themed')).toBeNull();
    expect(container.querySelector('.halloween-ghost')).toBeNull();
  });

  it('ใกล้ถึงวันสำคัญ → แสดงป้ายนับถอยหลัง', () => {
    h.special = { kind: 'soon', daysLeft: 3, day: { name: 'วันเด็กแห่งชาติ' } };
    renderPage();
    expect(screen.getByText('อีก 3 วัน วันเด็กแห่งชาติ')).toBeTruthy();
  });

  it('วันสำคัญแบบสงบ → แสดงชื่อ/อีโมจิตัวเดียว ไม่โปรยอีโมจิ ไม่มีตัวการ์ตูน', () => {
    h.special = { kind: 'today', day: { key: 'mourning', name: 'วันนวมินทรมหาราช', line: 'น้อมรำลึก', from: '#111', to: '#444', emoji: ['🕯️'], mood: 'calm' } };
    const { container } = renderPage();
    expect(screen.getByText(/วันนวมินทรมหาราช · น้อมรำลึก/)).toBeTruthy();
    expect(container.querySelector('.dash-rain')).toBeNull();
    expect(container.querySelector('.halloween-ghost')).toBeNull();
    expect(container.querySelector('.hero-emoji').textContent).toBe('🕯️');
  });
});

describe('ธีมวันสำคัญและตัวการ์ตูน', () => {
  const day = (key, extra = {}) => ({ kind: 'today', day: { key, name: `ธีม ${key}`, line: 'สุขสันต์', from: '#123456', to: '#abcdef', emoji: ['🎃', '🦇', '🕸️'], ...extra } });

  it('ฮาโลวีน: โปรยอีโมจิ 12 ตัว มีตัวการ์ตูน กดแล้วมีเสียง + ข้อความ แล้วหายเองใน 3.5 วินาที', () => {
    vi.useFakeTimers();
    h.special = day('halloween');
    const { container } = renderPage();
    expect(container.querySelectorAll('.dash-rain span')).toHaveLength(12);
    fireEvent.click(screen.getByRole('button', { name: 'ผีน้อยฮาโลวีน กดเพื่อทักทาย' }));
    expect(h.sound.playBoo).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(3600); });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('คริสต์มาส: กดซานตาได้เสียงกระดิ่ง + นับถอยหลังถึง 25 ธ.ค.', () => {
    h.special = day('christmas', { emoji: ['🎄', '🎁'] });
    h.preview = new Date(2026, 11, 20);
    renderPage();
    expect(screen.getByText('อีก 5 วันถึงวันคริสต์มาส 🎄')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ซานตาครอส กดเพื่อรับพร' }));
    expect(h.sound.playSleighBells).toHaveBeenCalledTimes(1);
  });

  it('วันคริสต์มาสพอดี → "วันนี้วันคริสต์มาส" และหลังวันที่ 25 ไม่มีบรรทัดนับถอยหลัง', () => {
    h.special = day('christmas', { emoji: ['🎄', '🎁'] });
    h.preview = new Date(2026, 11, 25);
    const { unmount } = renderPage();
    expect(screen.getByText('วันนี้วันคริสต์มาส! 🎁')).toBeTruthy();
    unmount();
    h.preview = new Date(2026, 11, 27);
    renderPage();
    expect(screen.queryByText(/คริสต์มาส 🎄|วันนี้วันคริสต์มาส/)).toBeNull();
  });

  it('ปีใหม่: ก่อนวันที่ 31 ธ.ค. ไม่ใช่ (1 ม.ค. ขึ้นสุขสันต์วันปีใหม่ พ.ศ. ใหม่) กดแล้วเสียงพลุ', () => {
    h.special = day('newyear', { emoji: ['🎆', '✨'] });
    h.preview = new Date(2027, 0, 1);
    renderPage();
    expect(screen.getByText('สุขสันต์วันปีใหม่ 2570 🎉')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ขอพรปีใหม่ กดเพื่อฟังคำอวยพร' }));
    expect(h.sound.playFireworkPop).toHaveBeenCalledTimes(1);
  });

  it('ปีใหม่ วันอื่นของสัปดาห์แรก → ขอให้ปี พ.ศ. เป็นปีที่ดี', () => {
    h.special = day('newyear', { emoji: ['🎆', '✨'] });
    h.preview = new Date(2027, 0, 4);
    renderPage();
    expect(screen.getByText('ขอให้ปี 2570 เป็นปีที่ดีของทุกคน ✨')).toBeTruthy();
  });

  it('ปีใหม่ 31 ธ.ค. → นับถอยหลังถึงปีใหม่ พ.ศ. ถัดไป', () => {
    h.special = day('newyear', { emoji: ['🎆', '✨'] });
    h.preview = new Date(2026, 11, 31);
    renderPage();
    expect(screen.getByText(/ถึงปีใหม่ 2570 🎆/)).toBeTruthy();
  });

  it('ปุ่มเพลง: เริ่มเล่นแล้วขึ้น "ปิดเพลง" กดอีกครั้งหยุดทุกเพลง', () => {
    h.special = day('halloween');
    h.sound.playHalloweenIntro.mockReturnValue(true);
    renderPage();
    fireEvent.click(btn('🎵 เล่นเพลงฮาโลวีน'));
    expect(h.sound.playHalloweenIntro).toHaveBeenCalledTimes(1);
    fireEvent.click(btn('⏹ ปิดเพลง'));
    expect(h.sound.stopHalloweenIntro).toHaveBeenCalled();
    expect(h.sound.stopChristmasIntro).toHaveBeenCalled();
    expect(h.sound.stopNewYearIntro).toHaveBeenCalled();
    expect(btn('🎵 เล่นเพลงฮาโลวีน')).toBeTruthy();
  });

  it('เล่นเพลงไม่สำเร็จ (เบราว์เซอร์ไม่รองรับ) → ปุ่มยังเป็น "เล่นเพลง"', () => {
    h.special = day('halloween');
    h.sound.playHalloweenIntro.mockReturnValue(false);
    renderPage();
    fireEvent.click(btn('🎵 เล่นเพลงฮาโลวีน'));
    expect(btn('🎵 เล่นเพลงฮาโลวีน')).toBeTruthy();
  });

  it('เพลงจบเอง (callback) → ปุ่มกลับเป็น "เล่นเพลง" และออกจากหน้าแล้วหยุดเพลง', () => {
    h.special = day('christmas', { emoji: ['🎄', '🎁'] });
    h.preview = new Date(2026, 11, 24);
    h.sound.playChristmasIntro.mockImplementation((onEnd) => { h.finish = onEnd; return true; });
    const { unmount } = renderPage();
    fireEvent.click(btn('🎵 เล่นเพลงคริสต์มาส'));
    expect(btn('⏹ ปิดเพลง')).toBeTruthy();
    act(() => h.finish());
    expect(btn('🎵 เล่นเพลงคริสต์มาส')).toBeTruthy();
    h.sound.stopChristmasIntro.mockClear();
    unmount();
    expect(h.sound.stopChristmasIntro).toHaveBeenCalled();
  });

  it('ออกจากหน้าตอนข้อความตัวการ์ตูนยังค้าง → เคลียร์ตัวจับเวลา (ไม่ setState หลังออกจากหน้า)', () => {
    h.special = day('halloween');
    const ids = [];
    const realSet = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation((fn, ms, ...rest) => {
      const id = realSet(fn, ms, ...rest);
      if (ms === 3500) ids.push(id);
      return id;
    });
    const clearSpy = vi.spyOn(globalThis, 'clearTimeout');
    const { unmount } = renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'ผีน้อยฮาโลวีน กดเพื่อทักทาย' }));
    expect(ids).toHaveLength(1);
    clearSpy.mockClear();
    unmount();
    expect(clearSpy).toHaveBeenCalledWith(ids[0]);
  });

  it('เบราว์เซอร์ไม่รองรับ canvas (พลุปีใหม่) → หน้ายังแสดงได้ ไม่พัง', () => {
    h.special = day('newyear', { emoji: ['🎆', '✨'] });
    h.preview = new Date(2027, 0, 2);
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    renderPage();
    expect(screen.getByText('ขอให้ปี 2570 เป็นปีที่ดีของทุกคน ✨')).toBeTruthy();
    spy.mockRestore();
  });
});

describe('การ์ดเสริมตามบทบาท', () => {
  it('ผู้เบิกไม่เห็นการ์ดเสริม', () => {
    const { container } = renderPage();
    expect(container.querySelector('.summary-grid')).toBeNull();
  });

  it('ผู้อนุมัติ: การ์ดค้างเกิน 2 วัน กดไปหน้าอนุมัติ (ด้วยคลิกและ Enter/Space)', () => {
    h.extras.overdueApproval = 4;
    renderPage({ isApprover: true });
    const card = screen.getByRole('link', { name: /ค้างเกิน 2 วัน/ });
    expect(within(card).getByText('4')).toBeTruthy();
    fireEvent.click(card);
    fireEvent.keyDown(card, { key: 'Enter' });
    fireEvent.keyDown(card, { key: ' ' });
    fireEvent.keyDown(card, { key: 'a' });
    expect(openPage.mock.calls).toEqual([['approvals'], ['approvals'], ['approvals']]);
    expect(screen.queryByRole('link', { name: /สินค้าหมด/ })).toBeNull();
  });

  it('หัวหน้าคลัง: การ์ดสินค้าหมด + จะหมดใน N วัน กดไปหน้าที่ถูกต้อง', () => {
    h.extras.stock.outCount = 8;
    h.extras.runout.total = 6;
    renderPage({ isStoreHead: true });
    const out = screen.getByRole('link', { name: /สินค้าหมด/ });
    const soon = screen.getByRole('link', { name: /จะหมดใน 14 วัน/ });
    expect(within(out).getByText('8')).toBeTruthy();
    expect(within(soon).getByText('6')).toBeTruthy();
    fireEvent.click(out);
    fireEvent.click(soon);
    expect(openPage.mock.calls).toEqual([['low-stock'], ['forecast']]);
    expect(screen.queryByRole('link', { name: /ค้างเกิน/ })).toBeNull();
  });

  it('admin: เห็นทั้ง 3 การ์ด', () => {
    renderPage({ isAdmin: true });
    expect(screen.getAllByRole('link')).toHaveLength(3);
  });

  it('พยากรณ์โหลดพลาด → การ์ดขึ้น – และข้อความโหลดไม่สำเร็จ ไม่ใช่ 0', () => {
    h.extras.runoutError = true;
    renderPage({ isStoreHead: true });
    const soon = screen.getByRole('link', { name: /จะหมดใน 14 วัน/ });
    expect(within(soon).getByText('–')).toBeTruthy();
    expect(within(soon).getByText('โหลดพยากรณ์ไม่สำเร็จ')).toBeTruthy();
  });

  it('กำลังโหลดพยากรณ์ → … ', () => {
    h.extras.runoutLoading = true;
    renderPage({ isStoreHead: true });
    expect(within(screen.getByRole('link', { name: /จะหมดใน 14 วัน/ })).getByText('…')).toBeTruthy();
  });
});

describe('งานค้างนานสุด', () => {
  const daysAgo = (d) => new Date(Date.now() - d * 86400000).toISOString();

  it('หัวข้อของผู้เบิกต่างจากบทบาทอื่น', () => {
    const { unmount } = renderPage();
    expect(screen.getByText('ใบของฉันที่ยังรอดำเนินการ')).toBeTruthy();
    unmount();
    renderPage({ isApprover: true });
    expect(screen.getByText('งานค้างนานสุด')).toBeTruthy();
  });

  it('กำลังโหลด / ว่าง', () => {
    h.extras.loading = true;
    const { unmount } = renderPage();
    expect(screen.getByText('กำลังโหลดรายการ...')).toBeTruthy();
    unmount();
    h.extras.loading = false;
    renderPage();
    expect(screen.getByText('ไม่มีงานค้างในตอนนี้')).toBeTruthy();
  });

  it('แสดงใบเบิก/ใบคืนของ พร้อมสถานะและป้ายอายุ (วันนี้/ไม่เกินเกณฑ์/เกินเกณฑ์) และกดเปิดถูกหน้า', () => {
    h.extras.queue = [
      { id: 'r1', request_no: 'RQ-1', status: 'pending_approval', description: 'เบิกน็อต', updated_at: daysAgo(0) },
      { id: 'r2', request_no: 'RQ-2', status: 'pending_issue', job_name: 'งานทาสี', updated_at: daysAgo(2) },
      { id: 'r3', request_no: null, status: 'approved', updated_at: daysAgo(5) },
      { _kind: 'return', id: 'ret-12345678', return_request_no: null, reason: 'งานเลิก', request: { request_no: 'RQ-9' }, updated_at: daysAgo(3) },
    ];
    renderPage({ isApprover: true });
    const rows = screen.getAllByRole('button').filter((b) => b.className === 'dash-row');
    expect(rows).toHaveLength(4);
    expect(within(rows[0]).getByText('RQ-1')).toBeTruthy();
    expect(within(rows[0]).getByText('เบิกน็อต')).toBeTruthy();
    expect(within(rows[0]).getByText('รออนุมัติ')).toBeTruthy();
    expect(within(rows[0]).getByText('วันนี้').className).toContain('ok');
    expect(within(rows[1]).getByText('งานทาสี')).toBeTruthy();
    expect(within(rows[1]).getByText('2 วัน').className).toContain('warn');
    expect(within(rows[2]).getByText('ใบเบิก r3')).toBeTruthy();
    expect(within(rows[2]).getByText('ไม่มีรายละเอียด')).toBeTruthy();
    expect(within(rows[2]).getByText('5 วัน').className).toContain('late');
    expect(within(rows[3]).getByText('ใบคืนของ ret-1234')).toBeTruthy();
    expect(within(rows[3]).getByText('อ้างอิงใบเบิก RQ-9 · งานเลิก')).toBeTruthy();
    expect(within(rows[3]).getByText('รอผู้อนุมัติ')).toBeTruthy();
    rows.forEach((r) => fireEvent.click(r));
    expect(openPage.mock.calls).toEqual([['requests', 'r1'], ['requests', 'r2'], ['requests', 'r3'], ['return-approvals']]);
  });

  it('สถานะที่ไม่รู้จักแสดงรหัสเดิม ไม่พัง', () => {
    h.extras.queue = [{ id: 'r1', request_no: 'RQ-1', status: 'weird_status', updated_at: daysAgo(0) }];
    renderPage({ isApprover: true });
    expect(screen.getByText('weird_status')).toBeTruthy();
  });

  it('แจ้งเตือนใบค้างเกินเกณฑ์ชั่วโมง: เฉพาะหัวหน้าคลัง/admin เมื่อพร้อมและมีค้าง กดไปหน้ารายงาน', () => {
    h.extras.stalled = { approval: 2, issue: 1, approvalHours: 24, issueHours: 48, ready: true };
    const { unmount } = renderPage({ isStoreHead: true });
    const link = screen.getByRole('button', { name: /ค้างเกินเกณฑ์ 3 ใบ/ });
    expect(link.textContent).toContain('รออนุมัติเกิน 24 ชม. 2');
    expect(link.textContent).toContain('รอจ่ายของเกิน 48 ชม. 1');
    fireEvent.click(link);
    expect(openPage).toHaveBeenCalledWith('reports');
    unmount();
    renderPage({ isApprover: true });
    expect(screen.queryByText(/ค้างเกินเกณฑ์/)).toBeNull();
  });

  it('ยังไม่พร้อม หรือไม่มีใบค้าง → ไม่แสดงแจ้งเตือน', () => {
    h.extras.stalled = { approval: 2, issue: 1, approvalHours: 24, issueHours: 24, ready: false };
    const { unmount } = renderPage({ isAdmin: true });
    expect(screen.queryByText(/ค้างเกินเกณฑ์/)).toBeNull();
    unmount();
    h.extras.stalled = { approval: 0, issue: 0, approvalHours: 24, issueHours: 24, ready: true };
    renderPage({ isAdmin: true });
    expect(screen.queryByText(/ค้างเกินเกณฑ์/)).toBeNull();
  });
});

describe('คอลัมน์สินค้า (admin / หัวหน้าคลัง)', () => {
  it('ผู้อนุมัติและผู้เบิกไม่เห็น', () => {
    renderPage({ isApprover: true });
    expect(screen.queryByText('สินค้าต้องสั่งซื้อ')).toBeNull();
    expect(screen.queryByText('คาดว่าจะหมดเร็ว ๆ นี้')).toBeNull();
  });

  it('สินค้าหมด: กำลังโหลด / ว่าง / รายการ (กดเปิดสต็อคการ์ด)', () => {
    h.extras.loading = true;
    const { unmount } = renderPage({ isStoreHead: true });
    expect(screen.getByText('กำลังโหลดข้อมูลสต็อก...')).toBeTruthy();
    unmount();
    h.extras = baseExtras();
    const second = renderPage({ isStoreHead: true });
    expect(screen.getByText('ไม่มีสินค้าที่หมดสต็อก')).toBeTruthy();
    second.unmount();
    h.extras.stock.top = [{ id: 'p1', part_name: 'ลูกปืน', part_code: 'AA-001', onHand: 0, unit: 'ชิ้น', status: 'out' }];
    renderPage({ isStoreHead: true });
    const row = screen.getByTitle('ดูสต็อคการ์ดของสินค้านี้');
    expect(within(row).getByText('ลูกปืน')).toBeTruthy();
    expect(within(row).getByText('0 ชิ้น')).toBeTruthy();
    fireEvent.click(row);
    expect(openPage).toHaveBeenCalledWith('stock-card', 'p1');
  });

  it('พยากรณ์: กำลังวิเคราะห์ / พลาด / ว่าง', () => {
    h.extras.runoutLoading = true;
    const a = renderPage({ isStoreHead: true });
    expect(screen.getByText('กำลังวิเคราะห์การเบิก...')).toBeTruthy();
    a.unmount();
    h.extras = baseExtras();
    h.extras.runoutError = true;
    const b = renderPage({ isStoreHead: true });
    expect(screen.getByText('โหลดพยากรณ์ไม่สำเร็จ ลองกดรีเฟรชอีกครั้ง')).toBeTruthy();
    b.unmount();
    h.extras = baseExtras();
    renderPage({ isStoreHead: true });
    expect(screen.getByText('ยังไม่พบสินค้าที่คาดว่าจะหมดภายใน 14 วัน')).toBeTruthy();
  });

  it('พยากรณ์: แสดงรายการ วันที่เหลือ วิกฤต และแนะนำสั่ง กดเปิดสต็อคการ์ด / ปุ่มดูพยากรณ์ทั้งหมด', () => {
    h.extras.runout = {
      total: 2, critical: 1,
      items: [
        { id: 'a', part_name: 'สวิตช์', part_code: 'EE-1', unit: 'อัน', left: 0, severity: 'critical', avgDaily: 1.5, qty: 20 },
        { id: 'b', part_name: 'น็อต', part_code: 'BB-1', unit: 'ตัว', left: 9, severity: 'warn', avgDaily: 0.25, qty: 5 },
      ],
    };
    renderPage({ isStoreHead: true });
    expect(screen.getByText(/วิกฤต 1 รายการ/)).toBeTruthy();
    const rows = screen.getAllByRole('button').filter((r) => r.className.includes('dash-stock-row') && r.title.startsWith('ใช้เฉลี่ย'));
    expect(rows).toHaveLength(2);
    expect(rows[0].title).toBe('ใช้เฉลี่ยวันละ 1.5 อัน · แนะนำสั่งเพิ่ม 20 อัน');
    expect(within(rows[0]).getByText('หมดวันนี้ ⚠️')).toBeTruthy();
    expect(within(rows[0]).getByText('EE-1 · แนะนำสั่ง 20 อัน')).toBeTruthy();
    expect(within(rows[1]).getByText('อีก 9 วัน')).toBeTruthy();
    fireEvent.click(rows[1]);
    expect(openPage).toHaveBeenCalledWith('stock-card', 'b');
    fireEvent.click(btn('ดูพยากรณ์ทั้งหมด'));
    expect(openPage).toHaveBeenLastCalledWith('forecast');
  });

  it('ไม่มีสินค้าวิกฤต → ไม่ขึ้นคำว่า วิกฤต', () => {
    renderPage({ isStoreHead: true });
    expect(screen.queryByText(/วิกฤต/)).toBeNull();
  });
});

describe('ใบเบิกและคืนของล่าสุด', () => {
  it('กำลังโหลด / ว่าง / ไม่ส่งรายการมา (undefined) ไม่พัง', () => {
    const a = renderPage({ dashboardLoading: true });
    expect(screen.getByText('กำลังโหลดใบเบิก...')).toBeTruthy();
    a.unmount();
    const b = renderPage({ dashboardRequests: undefined });
    expect(screen.getByText(/ยังไม่มีข้อมูลใบเบิก/)).toBeTruthy();
    b.unmount();
    renderPage({ dashboardRequests: [] });
    expect(screen.getByText(/ยังไม่มีข้อมูลใบเบิก/)).toBeTruthy();
  });

  const rows = [
    { id: 'q1', request_no: 'RQ-1', status: 'issued', description: 'เบิกกาว', updated_at: '2026-12-10T03:00:00Z' },
    { id: 'q2', request_no: null, status: 'zzz', purpose: 'ใช้ในงาน', created_at: '2026-12-09T03:00:00Z' },
    { id: 'q3', request_no: 'RQ-3', status: 'approved' },
    { _kind: 'return', id: 'rt1', return_request_no: 'RT-1', status: 'pending', request_id: 'q1', reason: 'เหลือใช้', updated_at: '2026-12-11T03:00:00Z' },
    { _kind: 'return', id: 'rt2', return_no: 'N-2', status: 'received', request_id: 'q2', note: 'หมายเหตุ' },
    { _kind: 'return', id: 'rt3-abcdef12', status: 'pending', request_id: null },
  ];
  const recent = () => screen.getAllByRole('button').filter((b) => b.className.includes('recent-request-row'));

  it('แสดงเลขที่ ประเภท รายละเอียด สถานะ และ fallback ต่าง ๆ', () => {
    renderPage({ dashboardRequests: rows });
    const r = recent();
    expect(r).toHaveLength(6);
    expect(within(r[0]).getByText('RQ-1')).toBeTruthy();
    expect(within(r[0]).getByText('ใบเบิก')).toBeTruthy();
    expect(within(r[0]).getByText('เบิกกาว')).toBeTruthy();
    expect(within(r[0]).getByText('จ่ายแล้ว')).toBeTruthy();
    expect(within(r[1]).getByText('ใบเบิก q2')).toBeTruthy();
    expect(within(r[1]).getByText('ใช้ในงาน')).toBeTruthy();
    expect(within(r[1]).getByText('zzz')).toBeTruthy();
    expect(within(r[2]).getByText('ไม่มีรายละเอียด')).toBeTruthy();
    expect(within(r[2]).getByText('—')).toBeTruthy();
    expect(within(r[3]).getByText('RT-1')).toBeTruthy();
    expect(within(r[3]).getByText('ใบคืนของ')).toBeTruthy();
    expect(within(r[3]).getByText('รอคลังตรวจรับ')).toBeTruthy();
    expect(within(r[4]).getByText('N-2')).toBeTruthy();
    expect(within(r[4]).getByText('หมายเหตุ')).toBeTruthy();
    expect(within(r[5]).getByText('ใบคืน rt3-abcd')).toBeTruthy();
  });

  it('กดใบเบิก → เปิดใบนั้น · ใบคืนของ → หัวหน้าคลังเปิดหน้าตรวจรับเมื่อรอตรวจรับ มิฉะนั้นเปิดใบเบิกต้นทาง', () => {
    renderPage({ dashboardRequests: rows, isStoreHead: true });
    const r = recent();
    fireEvent.click(r[0]);
    expect(openPage).toHaveBeenLastCalledWith('requests', 'q1');
    fireEvent.click(r[3]); // pending + canStore
    expect(openPage).toHaveBeenLastCalledWith('store-return', 'rt1');
    fireEvent.click(r[4]); // received
    expect(openPage).toHaveBeenLastCalledWith('requests', 'q2');
    fireEvent.click(r[5]); // pending แต่ไม่มีใบเบิกต้นทาง
    expect(openPage).toHaveBeenLastCalledWith('store-return', 'rt3-abcdef12');
  });

  it('ผู้เบิก/ผู้อนุมัติกดใบคืนของที่รอตรวจรับ → เปิดใบเบิกต้นทาง (ไม่เข้าหน้าตรวจรับของคลัง)', () => {
    renderPage({ dashboardRequests: rows, isApprover: true });
    fireEvent.click(recent()[3]);
    expect(openPage).toHaveBeenLastCalledWith('requests', 'q1');
    fireEvent.click(recent()[5]);
    expect(openPage).toHaveBeenLastCalledWith('requests', undefined);
  });
});
