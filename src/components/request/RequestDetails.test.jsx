// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./SpecialApprovalPanel.jsx', () => ({
  default: ({ requestId, status, canGrant }) => (
    <div data-testid="special" data-id={requestId} data-status={status} data-grant={String(canGrant)} />
  ),
}));
vi.mock('./RequestOwnerActions.jsx', () => ({
  RequestOwnerActions: ({ request, items, currentUserId, onDone, onError }) => (
    <div data-testid="owner" data-items={items.length} data-user={currentUserId}>
      <button type="button" onClick={() => onDone('บันทึกแล้ว')}>done</button>
      <button type="button" onClick={() => onError('พลาด')}>fail</button>
      <span>{request.id}</span>
    </div>
  ),
}));

import RequestDetail from './RequestDetail.jsx';
import { formatDate } from '../../lib/stock/requestLabels.js';
import ReturnDetail from './ReturnDetail.jsx';

afterEach(cleanup);

const request = {
  id: 'req-1',
  request_no: 'REQ-001',
  status: 'approved',
  created_at: '2026-12-01T03:00:00Z',
  requester_id: 'u1',
  requester: { full_name: 'สมชาย ใจดี' },
  department: { name: 'ซ่อมบำรุง' },
};
const detail = {
  items: [
    {
      id: 'i1',
      quantity_requested: 5,
      quantity_reserved: 3,
      note: 'ด่วน',
      part: { part_name: 'น็อต M8', part_code: 'N-08', unit: 'ตัว' },
    },
  ],
  actions: [
    { action: 'approved', acted_at: '2026-12-02T03:00:00Z' },
    { action: 'approved', acted_at: '2026-12-05T03:00:00Z' },
  ],
  issues: [{ issued_at: '2026-12-06T03:00:00Z' }],
};

const baseProps = {
  request,
  detail,
  currentUserId: 'u1',
  onBack: () => {},
  onExportPdf: () => {},
  onExportXlsx: () => {},
  onOwnerDone: () => {},
  onError: () => {},
};

describe('RequestDetail', () => {
  it('แสดงหัวเอกสาร ผู้ขอเบิก แผนก และรายการวัสดุ', () => {
    render(<RequestDetail {...baseProps} />);
    expect(screen.getByRole('heading', { name: 'REQ-001' })).toBeTruthy();
    expect(screen.getByText('สมชาย ใจดี')).toBeTruthy();
    expect(screen.getByText('ซ่อมบำรุง')).toBeTruthy();
    expect(screen.getByText(/น็อต M8/)).toBeTruthy();
    expect(screen.getByText('1 รายการ')).toBeTruthy();
    expect(screen.getByText('ด่วน', { exact: false })).toBeTruthy();
  });

  it('วันที่อนุมัติใช้ครั้งล่าสุด ไม่มีข้อมูลก็ตกไปใช้ approved_at แล้วค่อย "ยังไม่มีข้อมูล"', () => {
    const { rerender } = render(<RequestDetail {...baseProps} />);
    const approvalLabel = screen.getByText('วันที่อนุมัติ');
    // ต้องเป็นครั้งล่าสุด (5 ธ.ค.) ไม่ใช่ครั้งแรก (2 ธ.ค.)
    expect(approvalLabel.parentElement.querySelector('span').textContent).toBe(formatDate('2026-12-05T03:00:00Z'));
    rerender(<RequestDetail {...baseProps} detail={{ ...detail, actions: [] }} />);
    expect(screen.getByText('วันที่อนุมัติ').parentElement.querySelector('span').textContent).toBe('ยังไม่มีข้อมูล');
    rerender(<RequestDetail {...baseProps} request={{ ...request, approved_at: '2026-12-03T03:00:00Z' }} detail={{ ...detail, actions: [] }} />);
    expect(screen.getByText('วันที่อนุมัติ').parentElement.querySelector('span').textContent).toBe(formatDate('2026-12-03T03:00:00Z'));
  });

  it('ไม่มีการจ่ายวัสดุแสดง "ยังไม่มีข้อมูล" ที่วันที่จ่าย', () => {
    render(<RequestDetail {...baseProps} detail={{ ...detail, issues: [] }} />);
    expect(screen.getByText('วันที่จ่ายวัสดุ').parentElement.querySelector('span').textContent).toBe('ยังไม่มีข้อมูล');
  });

  it('ใบเบิกไม่มีรายการวัสดุแสดงข้อความว่าง', () => {
    render(<RequestDetail {...baseProps} detail={{ ...detail, items: [] }} />);
    expect(screen.getByText('ไม่พบรายการวัสดุในใบเบิกนี้')).toBeTruthy();
  });

  it('ยังโหลดรายละเอียดไม่เสร็จ: แสดงกำลังโหลดและยังไม่มีรายการวัสดุ', () => {
    render(<RequestDetail {...baseProps} detail={undefined} detailLoading />);
    expect(screen.getByText('กำลังโหลดรายละเอียดใบเบิก...')).toBeTruthy();
    expect(screen.queryByText('รายการวัสดุที่ขอเบิก')).toBeNull();
  });

  it('ปุ่มกลับ ดาวน์โหลด PDF/Excel เรียกตัวจัดการด้วย id ใบเบิก', () => {
    const onBack = vi.fn();
    const onExportPdf = vi.fn();
    const onExportXlsx = vi.fn();
    render(<RequestDetail {...baseProps} onBack={onBack} onExportPdf={onExportPdf} onExportXlsx={onExportXlsx} />);
    fireEvent.click(screen.getByRole('button', { name: /กลับไปประวัติใบเบิก/ }));
    fireEvent.click(screen.getByRole('button', { name: /ดาวน์โหลด PDF/ }));
    fireEvent.click(screen.getByRole('button', { name: /ดาวน์โหลด Excel/ }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onExportPdf).toHaveBeenCalledWith('req-1');
    expect(onExportXlsx).toHaveBeenCalledWith('req-1');
  });

  it('ระหว่างสร้าง PDF ปุ่มทั้งสองถูกปิดและข้อความเปลี่ยน', () => {
    render(<RequestDetail {...baseProps} exportingPdf />);
    expect(screen.getByRole('button', { name: 'กำลังสร้าง PDF...' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: /ดาวน์โหลด Excel/ }).disabled).toBe(true);
  });

  it('ปุ่มเบิกซ้ำ: เห็นเฉพาะเจ้าของใบที่ไม่ใช่ฉบับร่าง และต้องมี onCopyRequest', () => {
    const onCopyRequest = vi.fn();
    const { rerender } = render(<RequestDetail {...baseProps} onCopyRequest={onCopyRequest} />);
    fireEvent.click(screen.getByRole('button', { name: /เบิกซ้ำ/ }));
    expect(onCopyRequest).toHaveBeenCalledWith('req-1');

    rerender(<RequestDetail {...baseProps} currentUserId="other" onCopyRequest={onCopyRequest} />);
    expect(screen.queryByRole('button', { name: /เบิกซ้ำ/ })).toBeNull();
    rerender(<RequestDetail {...baseProps} request={{ ...request, status: 'draft' }} onCopyRequest={onCopyRequest} />);
    expect(screen.queryByRole('button', { name: /เบิกซ้ำ/ })).toBeNull();
    rerender(<RequestDetail {...baseProps} />);
    expect(screen.queryByRole('button', { name: /เบิกซ้ำ/ })).toBeNull();
    rerender(<RequestDetail {...baseProps} currentUserId="" onCopyRequest={onCopyRequest} />);
    expect(screen.queryByRole('button', { name: /เบิกซ้ำ/ })).toBeNull();
  });

  it('ไม่ได้ให้สิทธิ์อนุมัติพิเศษ แผงรับค่า canGrant เป็น false', () => {
    render(<RequestDetail {...baseProps} />);
    expect(screen.getByTestId('special').getAttribute('data-grant')).toBe('false');
  });

  it('ส่งต่อค่าให้ปุ่มเจ้าของใบ/แผงอนุมัติพิเศษ และแสดงข้อผิดพลาดของหน้า', () => {
    const onOwnerDone = vi.fn();
    const onError = vi.fn();
    render(<RequestDetail {...baseProps} canGrantSpecial pageError="โหลดไม่ได้" onOwnerDone={onOwnerDone} onError={onError} />);
    const owner = screen.getByTestId('owner');
    expect(owner.getAttribute('data-items')).toBe('1');
    expect(owner.getAttribute('data-user')).toBe('u1');
    fireEvent.click(screen.getByText('done'));
    fireEvent.click(screen.getByText('fail'));
    expect(onOwnerDone).toHaveBeenCalledWith('บันทึกแล้ว');
    expect(onError).toHaveBeenCalledWith('พลาด');
    const special = screen.getByTestId('special');
    expect(special.getAttribute('data-id')).toBe('req-1');
    expect(special.getAttribute('data-status')).toBe('approved');
    expect(special.getAttribute('data-grant')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('โหลดไม่ได้');
  });
});

const header = {
  id: 'ret-1',
  request_id: 'req-1',
  status: 'pending',
  created_at: '2026-12-02T03:00:00Z',
  reason: 'เหลือใช้',
  response_note: '',
};
const lines = [
  { request_item_id: 'a', quantity: 2, part: { part_code: 'N-08', part_name: 'น็อต M8', unit: 'ตัว' } },
  { request_item_id: 'b', quantity: 1, part: null },
];
const retProps = {
  header,
  request,
  lines,
  onBack: () => {},
  onExportPdf: () => {},
  onExportXlsx: () => {},
};

describe('ReturnDetail', () => {
  it('แสดงข้อมูลอ้างอิงจากใบเบิก เหตุผล และรายการที่คืน', () => {
    render(<ReturnDetail {...retProps} />);
    expect(screen.getByText('REQ-001')).toBeTruthy();
    expect(screen.getByText('สมชาย ใจดี')).toBeTruthy();
    expect(screen.getByText('ซ่อมบำรุง')).toBeTruthy();
    expect(screen.getByText('เหลือใช้')).toBeTruthy();
    expect(screen.getByText('น็อต M8')).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0); // หมายเหตุคลังว่าง + แถวไม่มี part
  });

  it('ใบคืนเปล่าใช้ข้อมูลจากตัวใบเองและแสดงงาน/ลูกค้า/ความเห็นผู้อนุมัติ', () => {
    render(
      <ReturnDetail
        {...retProps}
        request={undefined}
        header={{
          ...header,
          _blank: true,
          requesterName: 'มลฤดี',
          departmentName: 'บัญชี',
          job_name: 'งานทดสอบ',
          job_no: 'J-9',
          customer_name: 'ลูกค้า ก',
          approval_note: 'ไม่ขัดข้อง',
        }}
      />
    );
    expect(screen.getByText('ใบคืนของเปล่า (ไม่อ้างอิงใบเบิก)')).toBeTruthy();
    for (const text of ['มลฤดี', 'บัญชี', 'งานทดสอบ', 'J-9', 'ลูกค้า ก', 'ไม่ขัดข้อง']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
  });

  it('ใบคืนปกติไม่แสดงช่องเฉพาะของใบเปล่า', () => {
    render(<ReturnDetail {...retProps} />);
    expect(screen.queryByText('ชื่องาน')).toBeNull();
    expect(screen.queryByText('ความเห็นผู้อนุมัติ')).toBeNull();
  });

  it('สถานะรายการ: กำลังโหลด / ว่าง', () => {
    const { rerender } = render(<ReturnDetail {...retProps} lines={undefined} />);
    expect(screen.getByText('กำลังโหลดรายการ...')).toBeTruthy();
    rerender(<ReturnDetail {...retProps} lines={[]} />);
    expect(screen.getByText('ไม่พบรายการในใบคืนของนี้')).toBeTruthy();
  });

  it('ปุ่มกลับ/ส่งออกเรียกตัวจัดการด้วยใบคืนนั้น และแสดงข้อผิดพลาด', () => {
    const onBack = vi.fn();
    const onExportPdf = vi.fn();
    const onExportXlsx = vi.fn();
    render(<ReturnDetail {...retProps} pageError="ส่งออกไม่ได้" onBack={onBack} onExportPdf={onExportPdf} onExportXlsx={onExportXlsx} />);
    fireEvent.click(screen.getByRole('button', { name: /กลับไปประวัติใบคืนของ/ }));
    fireEvent.click(screen.getByRole('button', { name: /ดาวน์โหลด PDF/ }));
    fireEvent.click(screen.getByRole('button', { name: /ดาวน์โหลด Excel/ }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onExportPdf).toHaveBeenCalledWith(header);
    expect(onExportXlsx).toHaveBeenCalledWith(header);
    expect(screen.getByRole('alert').textContent).toBe('ส่งออกไม่ได้');
  });

  it('ระหว่างสร้าง PDF ปุ่มทั้งสองถูกปิด', () => {
    render(<ReturnDetail {...retProps} exportingReturnPdf />);
    expect(screen.getByRole('button', { name: 'กำลังสร้าง PDF...' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: /ดาวน์โหลด Excel/ }).disabled).toBe(true);
  });
});
