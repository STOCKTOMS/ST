// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requests: [],
  items: [],
  exportReportPdf: vi.fn(),
}));

vi.mock('../../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  return {
    supabase: {
      from: (table) =>
        queryBuilder((state) => {
          if (table === 'stock_requests') return { data: mocks.requests, error: null };
          if (table === 'stock_request_items') {
            // จำลองลิมิต 1,000 แถวต่อครั้งของ Supabase
            const [, from, to] = state.filters.find(([m]) => m === 'range') ?? [null, 0, 999];
            return { data: mocks.items.slice(from, to + 1), error: null };
          }
          return { data: [], count: 7, error: null }; // stock_return_requests (นับอย่างเดียว)
        }),
    },
  };
});
vi.mock('../../lib/export/exportPdfLazy.js', () => ({
  prefetchPdfExport: () => {},
  exportReportPdf: (...args) => mocks.exportReportPdf(...args),
}));
vi.mock('../../lib/export/excel.js', () => ({ exportRowsToXlsx: vi.fn() }));

import ReportsPage from './ReportsPage.jsx';
import { exportRowsToXlsx } from '../../lib/export/excel.js';

const hoursAgo = (h) => new Date(Date.now() - h * 36e5).toISOString();
const row = (id, no, userId, name, dept, status, submittedH, approvedH) => ({
  id,
  request_no: no,
  requester_id: userId,
  department_id: dept,
  status,
  submitted_at: submittedH == null ? null : hoursAgo(submittedH),
  approved_at: approvedH == null ? null : hoursAgo(approvedH),
  completed_at: null,
  created_at: hoursAgo((submittedH ?? 1) + 1),
  requester: { user_id: userId, full_name: name },
  department: { name: dept },
});

beforeEach(() => {
  localStorage.clear();
  exportRowsToXlsx.mockClear();
  mocks.exportReportPdf.mockReset().mockResolvedValue(undefined);
  mocks.requests = [
    row('r1', 'REQ-001', 'u1', 'สมชาย', 'ซ่อมบำรุง', 'pending_approval', 60, null), // รออนุมัติ 60 ชม. → ค้าง
    row('r2', 'REQ-002', 'u1', 'สมชาย', 'ซ่อมบำรุง', 'pending_approval', 10, null), // 10 ชม. → ยังไม่ค้าง
    row('r3', 'REQ-003', 'u2', 'สมหญิง', 'ผลิต', 'pending_issue', 200, 100), // รอจ่าย 100 ชม. → ค้าง
    row('r4', 'REQ-004', 'u2', 'สมหญิง', 'ผลิต', 'issued', 300, 290), // จ่ายแล้ว → ไม่ค้าง
    row('r5', 'REQ-005', 'u3', 'วิชัย', 'ผลิต', 'draft', null, null), // ฉบับร่าง → ไม่นับ
  ];
  mocks.items = [
    { request_id: 'r4', part_id: 'p1', quantity_requested: 5, quantity_issued: 4, part: { part_code: 'A1', part_name: 'สกรู', unit: 'ตัว' } },
  ];
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const stalledCard = async () => (await screen.findByRole('heading', { name: 'ใบเบิกที่ค้างนาน' })).closest('.rp-card');

describe('ReportsPage', () => {
  it('กด "ปีนี้" แล้วช่องวันที่เริ่มเป็น 1 ม.ค.', async () => {
    render(<ReportsPage />);
    await stalledCard();
    fireEvent.click(screen.getByRole('button', { name: 'ปีนี้' }));
    expect(screen.getByLabelText('ตั้งแต่').value).toBe(`${new Date().getFullYear()}-01-01`);
    expect(screen.getByRole('button', { name: 'ปีนี้' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('รายการเบิกเกิน 1,000 แถวต้องนับครบ ไม่ถูกตัด', async () => {
    const part = { part_code: 'B2', part_name: 'น็อต', unit: 'ตัว' };
    mocks.items = Array.from({ length: 1205 }, () => ({ request_id: 'r4', part_id: 'p2', quantity_requested: 1, quantity_issued: 1, part }));
    render(<ReportsPage />);
    await stalledCard();
    expect(document.body.textContent).toMatch(/1,?205/);
  });

  it('ค้างนานตามเกณฑ์เริ่มต้น 48/72 ชม. และข้ามใบที่ไม่เข้าเกณฑ์', async () => {
    render(<ReportsPage />);
    const card = within(await stalledCard());
    expect(card.getByText('REQ-001')).toBeTruthy();
    expect(card.getByText('REQ-003')).toBeTruthy();
    expect(card.queryByText('REQ-002')).toBeNull();
    expect(card.queryByText('REQ-004')).toBeNull();
    expect(card.queryByText('REQ-005')).toBeNull();
  });

  it('การ์ดผู้เบิกมากสุดนับรายคนและไม่นับฉบับร่าง', async () => {
    render(<ReportsPage />);
    const card = (await screen.findByRole('heading', { name: 'ผู้เบิกมากสุด' })).closest('.rp-card');
    const inCard = within(card);
    expect(inCard.getByText('สมชาย')).toBeTruthy();
    expect(inCard.getByText('สมหญิง')).toBeTruthy();
    expect(inCard.getAllByText('2 ใบ')).toHaveLength(2);
    expect(inCard.queryByText('วิชัย')).toBeNull();
  });

  it('ลบช่องเกณฑ์แล้วพิมพ์ใหม่ได้ รายการเปลี่ยน และจำค่าไว้', async () => {
    render(<ReportsPage />);
    const card = within(await stalledCard());
    const input = card.getByLabelText(/รออนุมัติเกิน/);
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
    fireEvent.change(input, { target: { value: '5' } });
    await waitFor(() => expect(card.getByText('REQ-002')).toBeTruthy());
    expect(localStorage.getItem('toms.report.approvalHours')).toBe('5');
  });

  it('ค่าไม่ถูกต้องไม่เปลี่ยนเกณฑ์ และคืนค่าเดิมเมื่อออกจากช่อง', async () => {
    render(<ReportsPage />);
    const card = within(await stalledCard());
    const input = card.getByLabelText(/รออนุมัติเกิน/);
    fireEvent.change(input, { target: { value: '999' } });
    fireEvent.blur(input);
    expect(input.value).toBe('48');
    expect(localStorage.getItem('toms.report.approvalHours')).toBeNull();
    expect(card.queryByText('REQ-002')).toBeNull();
  });

  it('ใช้ค่าเกณฑ์ที่จำไว้ตอนเปิดหน้า', async () => {
    localStorage.setItem('toms.report.issueHours', '120');
    render(<ReportsPage />);
    const card = within(await stalledCard());
    expect(card.getByLabelText(/รอจ่ายของเกิน/).value).toBe('120');
    expect(card.queryByText('REQ-003')).toBeNull(); // รอจ่าย 100 ชม. ยังไม่เกิน 120
    expect(card.getByText('REQ-001')).toBeTruthy();
  });

  it('ปุ่ม PDF ส่งรายการค้างนาน เกณฑ์ และผู้เบิกให้ตัวส่งออก', async () => {
    render(<ReportsPage />);
    await stalledCard();
    fireEvent.click(screen.getByRole('button', { name: /ดาวน์โหลด PDF/ }));
    await waitFor(() => expect(mocks.exportReportPdf).toHaveBeenCalledTimes(1));
    const args = mocks.exportReportPdf.mock.calls[0][0];
    expect(args.stalled.map((r) => r.request_no).sort()).toEqual(['REQ-001', 'REQ-003']);
    expect(args.stallLimits).toEqual({ approvalHours: 48, issueHours: 72 });
    expect(args.requesters.map((r) => r.name).sort()).toEqual(['สมชาย', 'สมหญิง']);
  });
  it('แสดงยอดรวมที่ค้างและส่งออก Excel รายการค้างนานครบทุกใบ', async () => {
    render(<ReportsPage />);
    const card = within(await stalledCard());
    expect(card.getByText('ทั้งหมด 2 ใบ')).toBeTruthy();
    fireEvent.click(card.getByRole('button', { name: /ส่งออก Excel/ }));
    await waitFor(() => expect(exportRowsToXlsx).toHaveBeenCalledTimes(1));
    const [fileName, sheetName, rows] = exportRowsToXlsx.mock.calls[0];
    expect(fileName).toContain('ใบเบิกค้างนาน');
    expect(sheetName).toBe('ใบเบิกค้างนาน');
    expect(rows).toHaveLength(3); // หัว + 2 ใบ
    expect(rows.map((r) => r[0]).slice(1).sort()).toEqual(['REQ-001', 'REQ-003']);
  });

  it('ค้างเกิน 8 ใบ: ตารางแสดง 8 แต่ยอดรวมและไฟล์ Excel ครบทุกใบ', async () => {
    mocks.requests = Array.from({ length: 11 }, (_, i) =>
      row(`x${i}`, `REQ-X${i}`, 'u1', 'สมชาย', 'ซ่อมบำรุง', 'pending_approval', 60 + i, null)
    );
    render(<ReportsPage />);
    const card = within(await stalledCard());
    expect(card.getByText('แสดง 8 จาก 11 ใบ')).toBeTruthy();
    fireEvent.click(card.getByRole('button', { name: /ส่งออก Excel/ }));
    await waitFor(() => expect(exportRowsToXlsx).toHaveBeenCalled());
    expect(exportRowsToXlsx.mock.calls.at(-1)[2]).toHaveLength(12); // หัว + 11 ใบ
  });
});
