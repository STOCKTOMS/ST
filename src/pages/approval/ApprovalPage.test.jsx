// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  pending: [],
  special: [],
  listError: null,
  rpc: vi.fn(),
  signature: { id: 'sig-1' },
}));

vi.mock('../../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  return {
    supabase: {
      auth: { getUser: async () => ({ data: { user: { id: 'me' } } }) },
      rpc: (...args) => mocks.rpc(...args),
      from: () =>
        queryBuilder((state) => {
          const isSpecial = state.filters.some(([m, col]) => m === 'eq' && col === 'special_approval');
          if (isSpecial) return { data: mocks.special, error: null };
          return mocks.listError ? { data: null, error: mocks.listError } : { data: mocks.pending, error: null };
        }),
    },
  };
});

vi.mock('../../components/request/RequestDocument.jsx', () => ({
  ItemsTable: ({ items }) => <p>รายการ {items.length} แถว</p>,
  RequestInfo: () => <p>ข้อมูลใบเบิก</p>,
  formatDateTime: () => '16/12/2569',
  personLabel: (person) => person?.full_name || '-',
  loadMySignature: async () => mocks.signature,
  loadRequestDocument: async () => ({ request: {}, items: [{ id: 1 }], returnedByItem: {} }),
}));
vi.mock('../../lib/export/exportPdfLazy.js', () => ({ exportStockRequestPdf: vi.fn() }));

import ApprovalPage from './ApprovalPage.jsx';

const req = (id, no, name, job) => ({
  id,
  request_no: no,
  requester_id: `u-${id}`,
  status: 'pending_department',
  submitted_at: '2026-12-15T01:00:00Z',
  job_name: job,
  requester: { full_name: name, position: 'ช่าง' },
});

beforeEach(() => {
  mocks.pending = [req('1', 'REQ-001', 'สมชาย ใจดี', 'ซ่อมปั๊ม A'), req('2', 'REQ-002', 'สมหญิง รักงาน', 'ติดตั้งสายไฟ')];
  mocks.special = [];
  mocks.listError = null;
  mocks.signature = { id: 'sig-1' };
  mocks.rpc.mockReset().mockResolvedValue({ data: { status: 'pending_issue' }, error: null });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const openFirst = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /เปิดใบเบิก REQ-001/ }));
  await screen.findByText('รายการ 1 แถว');
};

describe('ApprovalPage', () => {
  it('แสดงรายการใบเบิกที่รออนุมัติพร้อมจำนวน', async () => {
    render(<ApprovalPage />);
    expect(await screen.findByText('REQ-001')).toBeTruthy();
    expect(screen.getByText('REQ-002')).toBeTruthy();
    expect(screen.getByText(/พบ/).textContent).toContain('2');
  });

  it('ไม่มีใบเบิก → แสดงสถานะว่าง', async () => {
    mocks.pending = [];
    render(<ApprovalPage />);
    expect(await screen.findByText('ไม่พบใบเบิก')).toBeTruthy();
  });

  it('โหลดรายการไม่สำเร็จ → แสดงข้อความผิดพลาด', async () => {
    mocks.listError = { message: 'permission denied' };
    render(<ApprovalPage />);
    expect((await screen.findByRole('alert')).textContent).toContain('permission denied');
  });

  it('ค้นหาหลายคำข้ามช่อง (ชื่อผู้เบิก + ชื่องาน)', async () => {
    render(<ApprovalPage />);
    await screen.findByText('REQ-001');
    fireEvent.change(screen.getByPlaceholderText(/เลขที่ใบเบิก/), { target: { value: 'สมชาย ปั๊ม' } });
    expect(screen.getByText('REQ-001')).toBeTruthy();
    expect(screen.queryByText('REQ-002')).toBeNull();
  });

  it('ใบที่กำหนดให้อนุมัติกรณีพิเศษแสดงป้ายพิเศษและไม่ซ้ำกับรายการปกติ', async () => {
    mocks.special = [req('2', 'REQ-002', 'สมหญิง รักงาน', 'ติดตั้งสายไฟ')];
    render(<ApprovalPage />);
    await screen.findByText('REQ-002');
    expect(screen.getAllByText('REQ-002')).toHaveLength(1);
    expect(screen.getByText('อนุมัติกรณีพิเศษ')).toBeTruthy();
  });

  it('ไม่อนุมัติโดยไม่ใส่เหตุผล → ขึ้นเตือนและไม่เรียก RPC', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<ApprovalPage />);
    await openFirst();
    fireEvent.click(screen.getByRole('button', { name: 'ไม่อนุมัติ' }));
    expect((await screen.findByRole('alert')).textContent).toContain('กรุณาระบุเหตุผล');
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('ไม่มีลายเซ็น → ปุ่มลงนามอนุมัติใช้ไม่ได้ และมีข้อความแจ้ง', async () => {
    mocks.signature = null;
    render(<ApprovalPage onOpenSignature={() => {}} />);
    await openFirst();
    expect(screen.getByRole('button', { name: 'ลงนามอนุมัติ' }).disabled).toBe(true);
    expect(screen.getByText(/ยังไม่มีลายเซ็น/)).toBeTruthy();
  });

  it('อนุมัติ + ยืนยัน → เรียก decide_stock_request ถูกพารามิเตอร์ แล้วแจ้งผล', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<ApprovalPage />);
    await openFirst();
    fireEvent.click(screen.getByRole('button', { name: 'ลงนามอนุมัติ' }));
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('decide_stock_request', {
        p_request_id: '1',
        p_action: 'approved',
        p_comment: null,
      })
    );
    const status = await screen.findByRole('status');
    expect(within(status).getByText(/ลงนามและบันทึกผลแล้ว/)).toBeTruthy();
  });

  it('กดยกเลิกในหน้าต่างยืนยัน → ไม่เรียก RPC', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<ApprovalPage />);
    await openFirst();
    fireEvent.click(screen.getByRole('button', { name: 'ลงนามอนุมัติ' }));
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('RPC ล้มเหลว → แสดงข้อความผิดพลาดจากฐานข้อมูล', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'ไม่มีสิทธิ์อนุมัติใบเบิกนี้' } });
    render(<ApprovalPage />);
    await openFirst();
    fireEvent.click(screen.getByRole('button', { name: 'ลงนามอนุมัติ' }));
    expect((await screen.findByRole('alert')).textContent).toContain('ไม่มีสิทธิ์อนุมัติใบเบิกนี้');
  });
});

describe('ApprovalPage — ใบค้าง', () => {
  it('ปุ่มค้างเกิน 3 วันแสดงเฉพาะใบที่ค้างนาน', async () => {
    mocks.pending = [
      { ...req('1', 'REQ-OLD', 'ก', 'งาน'), submitted_at: new Date(Date.now() - 5 * 86400000).toISOString() },
      { ...req('2', 'REQ-NEW', 'ข', 'งาน'), submitted_at: new Date().toISOString() },
    ];
    render(<ApprovalPage />);
    await screen.findByText('REQ-NEW');
    fireEvent.click(screen.getByRole('button', { name: 'ค้างเกิน 3 วัน 1' }));
    expect(screen.queryByText('REQ-NEW')).toBeNull();
    expect(screen.getByText('REQ-OLD')).toBeTruthy();
  });
});
