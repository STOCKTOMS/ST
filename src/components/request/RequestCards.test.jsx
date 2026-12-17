// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
// RequestCard ดึง lastModifiedValue จาก dashboardData ซึ่งโหลด supabase ตอน import
vi.mock('../../lib/core/supabase.js', () => ({ supabase: {} }));

import RequestCard from './RequestCard.jsx';
import ReturnCard from './ReturnCard.jsx';

afterEach(cleanup);

const request = {
  id: 'req-12345678-aaaa',
  request_no: 'REQ-001',
  status: 'approved',
  created_at: '2026-12-01T03:00:00Z',
  requester_id: 'u1',
  requester: { full_name: 'สมชาย ใจดี' },
  department: { name: 'ซ่อมบำรุง' },
};

describe('RequestCard', () => {
  it('แสดงเลขที่ ผู้ขอเบิก แผนก และสถานะ', () => {
    render(<RequestCard request={request} flow={{ done: 2, current: 2 }} onOpen={() => {}} />);
    expect(screen.getByText('REQ-001')).toBeTruthy();
    expect(screen.getByText('สมชาย ใจดี')).toBeTruthy();
    expect(screen.getByText('ซ่อมบำรุง')).toBeTruthy();
  });

  it('ไม่มีเลขที่ใบเบิกใช้ id 8 ตัวแรกแทน', () => {
    render(<RequestCard request={{ ...request, request_no: '' }} onOpen={() => {}} />);
    expect(screen.getByText('ใบเบิก req-1234')).toBeTruthy();
  });

  it('คลิกและกด Enter/Space เปิดรายละเอียดด้วยใบเบิกนั้น', () => {
    const onOpen = vi.fn();
    render(<RequestCard request={request} onOpen={onOpen} />);
    const card = screen.getByRole('button', { name: /เปิดรายละเอียดใบเบิก REQ-001/ });
    fireEvent.click(card);
    fireEvent.keyDown(card, { key: 'Enter' });
    fireEvent.keyDown(card, { key: ' ' });
    fireEvent.keyDown(card, { key: 'a' });
    expect(onOpen).toHaveBeenCalledTimes(3);
    expect(onOpen).toHaveBeenCalledWith(request);
  });

  it('ระหว่างโหลดรายละเอียดแสดงกำลังโหลดและกดซ้ำไม่ได้', () => {
    const onOpen = vi.fn();
    render(<RequestCard request={request} detailLoading onOpen={onOpen} />);
    const card = screen.getByRole('button', { name: /เปิดรายละเอียดใบเบิก/ });
    expect(screen.getByText('กำลังโหลด...')).toBeTruthy();
    fireEvent.click(card);
    fireEvent.keyDown(card, { key: 'Enter' });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('ขั้นตอนความคืบหน้า: เสร็จแล้ว/ขั้นปัจจุบัน/หยุดที่ขั้นอนุมัติ', () => {
    const { container, rerender } = render(
      <RequestCard request={request} flow={{ done: 2, current: 2 }} onOpen={() => {}} />
    );
    expect(container.querySelectorAll('.rq-step.done')).toHaveLength(2);
    expect(container.querySelectorAll('.rq-step.cur')).toHaveLength(1);
    rerender(<RequestCard request={request} flow={{ done: 1, current: -1, stopped: true }} onOpen={() => {}} />);
    expect(container.querySelectorAll('.rq-step.stop')).toHaveLength(1);
    // ต้องหยุดที่ขั้นที่ 2 (อนุมัติ) เท่านั้น ไม่ใช่ขั้นอื่น
    expect(container.querySelectorAll('.rq-step')[1].classList.contains('stop')).toBe(true);
    // ไม่มี flow ต้องไม่พัง และไม่มีขั้นไหนถูกทำเครื่องหมาย
    rerender(<RequestCard request={request} onOpen={() => {}} />);
    expect(container.querySelectorAll('.rq-step.done, .rq-step.cur, .rq-step.stop')).toHaveLength(0);
  });
});

const header = {
  id: 'ret-1',
  request_id: 'req-12345678-aaaa',
  status: 'pending',
  created_at: '2026-12-02T03:00:00Z',
};

describe('ReturnCard', () => {
  it('ใบคืนปกติแสดงเลขที่ใบเบิกและผู้ขอคืนจากใบเบิกอ้างอิง', () => {
    render(<ReturnCard header={header} request={request} onToggle={() => {}} />);
    expect(screen.getByText('REQ-001')).toBeTruthy();
    expect(screen.getByText('สมชาย ใจดี')).toBeTruthy();
  });

  it('ใบคืนเปล่าแสดงข้อความใบคืนของเปล่าและชื่อผู้ขอจากตัวใบเอง', () => {
    render(
      <ReturnCard
        header={{ ...header, request_id: null, _blank: true, requesterName: 'มลฤดี' }}
        onToggle={() => {}}
      />
    );
    expect(screen.getByText('ใบคืนของเปล่า')).toBeTruthy();
    expect(screen.getByText('มลฤดี')).toBeTruthy();
  });

  it('คลิกและกด Enter/Space เรียก onToggle ด้วยใบคืนนั้น', () => {
    const onToggle = vi.fn();
    render(<ReturnCard header={header} request={request} onToggle={onToggle} />);
    const card = screen.getByRole('button');
    fireEvent.click(card);
    fireEvent.keyDown(card, { key: 'Enter' });
    fireEvent.keyDown(card, { key: ' ' });
    fireEvent.keyDown(card, { key: 'x' });
    expect(onToggle).toHaveBeenCalledTimes(3);
    expect(onToggle).toHaveBeenCalledWith(header);
  });

  it('ระหว่างโหลดรายการแสดงกำลังโหลดแทนเลขที่ใบคืน', () => {
    render(<ReturnCard header={header} request={request} loading onToggle={() => {}} />);
    expect(screen.getByText('กำลังโหลด...')).toBeTruthy();
  });
});
