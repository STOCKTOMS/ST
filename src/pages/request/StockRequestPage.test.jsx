// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ tables: {}, blank: [] }));

vi.mock('../../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  return {
    supabase: { from: (table) => queryBuilder(() => mocks.tables[table]()) },
  };
});
vi.mock('../../lib/export/exportPdfLazy.js', () => ({
  prefetchPdfExport: () => {},
  exportStockRequestPdf: async () => {},
  exportReturnRequestPdf: async () => {},
  exportBlankReturnPdf: async () => {},
}));
vi.mock('../../lib/export/exportForms.js', () => ({
  exportStockRequestXlsx: async () => {},
  exportReturnRequestXlsx: async () => {},
  exportBlankReturnXlsx: async () => {},
}));
vi.mock('../../lib/stock/blankReturn.js', () => ({ loadBlankReturnHistory: async () => mocks.blank }));

import StockRequestPage from './StockRequestPage.jsx';

const REQUESTS = [
  { id: 'a', request_no: 'REQ-001', status: 'pending_department', department_id: 'D1', created_at: '2026-12-03',
    requester: { full_name: 'สมชาย ใจดี' }, department: { name: 'คลัง' }, job_name: 'ซ่อมปั๊ม' },
  { id: 'b', request_no: 'REQ-002', status: 'issued', department_id: 'D2', created_at: '2026-12-02',
    requester: { full_name: 'สมหญิง รักงาน' }, department: { name: 'ผลิต' } },
  { id: 'c', request_no: 'REQ-003', status: 'returned', department_id: 'D1', created_at: '2026-12-01',
    requester: { full_name: 'ประยุทธ์' }, department: { name: 'คลัง' } },
];
const RETURNS = [
  { id: 'r1', request_id: 'b', status: 'pending', return_request_no: 'RET-001', created_at: '2026-12-04', requester_id: 'u-other' },
  { id: 'r2', request_id: 'c', status: 'received', return_request_no: 'RET-002', created_at: '2026-12-03', requester_id: 'u-other' },
];

const ok = (data) => () => ({ data, error: null, count: data.length });
const cardLabels = () => screen.queryAllByRole('button').map((b) => b.getAttribute('aria-label') || '').filter((l) => l.startsWith('เปิดรายละเอียดใบเบิก'));

beforeEach(() => {
  mocks.blank = [];
  mocks.tables = {
    stock_requests: ok(REQUESTS),
    stock_return_requests: ok(RETURNS),
    profiles: () => ({ data: { department_id: 'D1' }, error: null }),
  };
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function ready(props) {
  render(<StockRequestPage {...props} />);
  await waitFor(() => expect(cardLabels().length).toBeGreaterThan(0));
}

describe('StockRequestPage (ประวัติใบเบิก/ใบคืนของ)', () => {
  it('แสดงใบเบิกทั้งหมด พร้อมตัวนับตามขั้น (ใบที่มีใบคืนค้างรอนับเป็น "จ่ายแล้ว")', async () => {
    await ready();
    expect(cardLabels()).toEqual([
      'เปิดรายละเอียดใบเบิก REQ-001',
      'เปิดรายละเอียดใบเบิก REQ-002',
      'เปิดรายละเอียดใบเบิก REQ-003',
    ]);
    const stage = (label) => screen.getByText(label, { selector: 'span' }).closest('button');
    expect(within(stage('รออนุมัติ')).getByText('1')).toBeTruthy();
    expect(within(stage('จ่ายแล้ว')).getByText('1')).toBeTruthy();
    expect(within(stage('คืนครบแล้ว')).getByText('1')).toBeTruthy();
    expect(within(stage('ทั้งหมด')).getByText('3')).toBeTruthy();
  });

  it('ค้นหาหลายคำ (ชื่อ + แผนก) แล้วเหลือรายการที่ตรง; ไม่พบแสดงรายการว่าง', async () => {
    await ready();
    const search = screen.getByPlaceholderText('เลขที่ใบเบิก ชื่อผู้เบิก หรือแผนก');
    fireEvent.change(search, { target: { value: 'คลัง สมชาย' } });
    await waitFor(() => expect(cardLabels()).toEqual(['เปิดรายละเอียดใบเบิก REQ-001']));
    fireEvent.change(search, { target: { value: 'ไม่มีแน่นอน' } });
    await waitFor(() => expect(cardLabels()).toEqual([]));
  });

  it('กดปุ่มขั้น "รออนุมัติ" กรองรายการ และกดซ้ำเพื่อยกเลิกกรอง', async () => {
    await ready();
    const btn = () => screen.getByText('รออนุมัติ', { selector: 'span' }).closest('button');
    fireEvent.click(btn());
    await waitFor(() => expect(cardLabels()).toEqual(['เปิดรายละเอียดใบเบิก REQ-001']));
    fireEvent.click(btn());
    await waitFor(() => expect(cardLabels()).toHaveLength(3));
  });

  it('ตัวกรองสถานะมีเฉพาะสถานะที่มีจริงในข้อมูล และกรองได้', async () => {
    await ready();
    const select = screen.getByLabelText('กรองตามสถานะ');
    const options = within(select).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['ทุกสถานะ', 'รออนุมัติจากแผนก', 'จ่ายวัสดุแล้ว', 'รับคืนครบแล้ว']);
    fireEvent.change(select, { target: { value: 'issued' } });
    await waitFor(() => expect(cardLabels()).toEqual(['เปิดรายละเอียดใบเบิก REQ-002']));
  });

  it('แท็บใบคืนของ: แสดงใบคืนพร้อมเลขใบเบิกที่อ้างอิง รวมใบคืนเปล่า และค้นหาได้', async () => {
    mocks.blank = [
      { id: 'bl1', _blank: true, status: 'pending', return_no: 'BL-001', created_at: '2026-12-05',
        requesterName: 'ปิยะ', departmentName: 'ซ่อมบำรุง', requester_id: 'u-other' },
    ];
    await ready();
    fireEvent.click(screen.getByRole('tab', { name: /ประวัติใบคืนของ/ }));
    expect(await screen.findByText('RET-001')).toBeTruthy();
    expect(screen.getByText('RET-002')).toBeTruthy();
    expect(screen.getByText('BL-001')).toBeTruthy();
    const search = screen.getByPlaceholderText('เลขที่ใบคืน เลขที่ใบเบิก ชื่อผู้ขอคืน หรือแผนก');
    fireEvent.change(search, { target: { value: 'ซ่อมบำรุง' } });
    await waitFor(() => expect(screen.queryByText('RET-001')).toBeNull());
    expect(screen.getByText('BL-001')).toBeTruthy();
  });

  it('แท็บใบคืนของ: ปุ่มขั้นและตัวกรองสถานะใช้ชุดของใบคืนของ และกรองได้', async () => {
    await ready();
    fireEvent.click(screen.getByRole('tab', { name: /ประวัติใบคืนของ/ }));
    expect(await screen.findByText('RET-001')).toBeTruthy();
    const stage = (label) => screen.getByText(label, { selector: 'span' }).closest('button');
    expect(within(stage('รอคลังรับ')).getByText('1')).toBeTruthy();
    expect(within(stage('รับคืนสมบูรณ์')).getByText('1')).toBeTruthy();
    expect(within(stage('ทั้งหมด')).getByText('2')).toBeTruthy();

    // กดขั้น "รอคลังรับ" เหลือ RET-001 และปุ่มถูกทำเครื่องหมาย กดซ้ำคืนครบ
    fireEvent.click(stage('รอคลังรับ'));
    await waitFor(() => expect(screen.queryByText('RET-002')).toBeNull());
    expect(screen.getByText('RET-001')).toBeTruthy();
    expect(stage('รอคลังรับ').className).toContain('on');
    fireEvent.click(stage('รอคลังรับ'));
    expect(await screen.findByText('RET-002')).toBeTruthy();

    // ตัวกรองสถานะใช้ป้ายของใบคืนของ ไม่ใช่ของใบเบิก
    const select = screen.getByLabelText('กรองตามสถานะ');
    const options = within(select).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(expect.arrayContaining(['ทุกสถานะ', 'รอคลังตรวจรับ', 'สมบูรณ์']));
    fireEvent.change(select, { target: { value: 'received' } });
    await waitFor(() => expect(screen.queryByText('RET-001')).toBeNull());
    expect(screen.getByText('RET-002')).toBeTruthy();
  });

  it('ตัวกรองของแท็บใบเบิกกับใบคืนของแยกกัน: กรองขั้นใบเบิกแล้วสลับแท็บ ใบคืนของยังเห็นครบ', async () => {
    await ready();
    fireEvent.click(screen.getByText('รออนุมัติ', { selector: 'span' }).closest('button'));
    await waitFor(() => expect(cardLabels()).toHaveLength(1));
    fireEvent.change(screen.getByLabelText('กรองตามสถานะ'), { target: { value: 'pending_department' } });
    fireEvent.click(screen.getByRole('tab', { name: /ประวัติใบคืนของ/ }));
    expect(await screen.findByText('RET-001')).toBeTruthy();
    expect(screen.getByText('RET-002')).toBeTruthy();
    expect(screen.getByLabelText('กรองตามสถานะ').value).toBe('all');
  });

  it('ผู้อนุมัติล้วน (restrictReturnsToMine): เห็นเฉพาะใบคืนของใบเบิกในแผนกตัวเอง (D1) ไม่เห็นของแผนกอื่น', async () => {
    await ready({ restrictReturnsToMine: true, currentUserId: 'me' });
    fireEvent.click(screen.getByRole('tab', { name: /ประวัติใบคืนของ/ }));
    // RET-002 อ้างใบเบิก c (แผนก D1) เห็นได้; RET-001 อ้างใบเบิก b (แผนก D2) ต้องไม่เห็น
    expect(await screen.findByText('RET-002')).toBeTruthy();
    expect(screen.queryByText('RET-001')).toBeNull();
  });

  it('restrictReturnsToMine แต่ไม่มี currentUserId: ไม่เห็นใบคืนของใครเลย', async () => {
    await ready({ restrictReturnsToMine: true, currentUserId: '' });
    fireEvent.click(screen.getByRole('tab', { name: /ประวัติใบคืนของ/ }));
    await waitFor(() => expect(screen.queryByText('RET-002')).toBeNull());
    expect(screen.queryByText('RET-001')).toBeNull();
  });

  it('โหลดประวัติใบคืนไม่สำเร็จ ไม่กระทบประวัติใบเบิก', async () => {
    mocks.tables.stock_return_requests = () => ({ data: null, error: { message: 'boom' } });
    await ready();
    expect(cardLabels()).toHaveLength(3);
  });

  it('โหลดใบเบิกไม่สำเร็จ → แสดงข้อความผิดพลาด', async () => {
    mocks.tables.stock_requests = () => ({ data: null, error: { message: 'permission denied' } });
    render(<StockRequestPage />);
    expect(await screen.findByText(/โหลดประวัติใบเบิกไม่สำเร็จ/)).toBeTruthy();
    expect(cardLabels()).toEqual([]);
  });
});
