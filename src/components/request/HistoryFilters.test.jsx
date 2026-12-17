// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CountBar, HistoryTabs, ListToolbar, StageTabs } from './HistoryFilters.jsx';

afterEach(cleanup);

describe('HistoryTabs', () => {
  it('แสดงจำนวนในแต่ละแท็บ ทำเครื่องหมายแท็บที่เลือก และสลับแท็บได้', () => {
    const onChange = vi.fn();
    render(<HistoryTabs tab="requests" requestCount={1234} returnCount={5} onChange={onChange} />);
    const req = screen.getByRole('tab', { name: /ประวัติใบเบิก/ });
    const ret = screen.getByRole('tab', { name: /ประวัติใบคืนของ/ });
    expect(req.textContent).toContain((1234).toLocaleString('th-TH'));
    expect(ret.textContent).toContain('5');
    expect(req.getAttribute('aria-selected')).toBe('true');
    expect(ret.getAttribute('aria-selected')).toBe('false');
    expect(req.className).toContain('on');
    fireEvent.click(ret);
    expect(onChange).toHaveBeenCalledWith('returns');
    fireEvent.click(req);
    expect(onChange).toHaveBeenLastCalledWith('requests');
  });
});

const stages = [
  { key: 'approval', label: 'รออนุมัติ' },
  { key: 'issue', label: 'รอจ่าย' },
];

describe('StageTabs', () => {
  it('แสดงยอดรวมและจำนวนต่อขั้น (ขั้นที่ไม่มีข้อมูลเป็น 0)', () => {
    render(<StageTabs total={9} stages={stages} counts={{ approval: 4 }} value="all" onChange={() => {}} />);
    expect(screen.getByRole('button', { name: /ทั้งหมด/ }).textContent).toBe('9ทั้งหมด');
    expect(screen.getByRole('button', { name: /รออนุมัติ/ }).textContent).toBe('4รออนุมัติ');
    expect(screen.getByRole('button', { name: /รอจ่าย/ }).textContent).toBe('0รอจ่าย');
  });

  it('กดขั้นเลือกตัวกรอง กดขั้นเดิมซ้ำล้างเป็น all ส่วน "ทั้งหมด" ตั้งเป็น all เสมอ', () => {
    const onChange = vi.fn();
    const { rerender } = render(<StageTabs total={9} stages={stages} counts={{}} value="all" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /รอจ่าย/ }));
    expect(onChange).toHaveBeenLastCalledWith('issue');
    rerender(<StageTabs total={9} stages={stages} counts={{}} value="issue" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /รอจ่าย/ }));
    expect(onChange).toHaveBeenLastCalledWith('all');
    fireEvent.click(screen.getByRole('button', { name: /ทั้งหมด/ }));
    expect(onChange).toHaveBeenLastCalledWith('all');
  });

  it('ทำเครื่องหมายเฉพาะปุ่มที่เลือก', () => {
    const { container } = render(<StageTabs total={9} stages={stages} counts={{}} value="approval" onChange={() => {}} />);
    const on = [...container.querySelectorAll('.rq-stage.on')];
    expect(on).toHaveLength(1);
    expect(on[0].textContent).toContain('รออนุมัติ');
  });
});

describe('ListToolbar', () => {
  const props = {
    searchLabel: 'ค้นหาใบเบิก',
    searchPlaceholder: 'เลขที่ใบเบิก',
    search: 'abc',
    status: 'approved',
    statusOptions: ['approved', 'weird'],
    statusLabels: { approved: 'อนุมัติแล้ว' },
  };

  it('แสดงค่าปัจจุบัน ป้ายสถานะ และใช้รหัสสถานะเมื่อไม่มีป้าย', () => {
    render(<ListToolbar {...props} onSearch={() => {}} onStatus={() => {}} />);
    expect(screen.getByPlaceholderText('เลขที่ใบเบิก').value).toBe('abc');
    expect(screen.getByRole('combobox').value).toBe('approved');
    expect(screen.getByRole('option', { name: 'ทุกสถานะ' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'อนุมัติแล้ว' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'weird' })).toBeTruthy();
  });

  it('พิมพ์ค้นหาและเลือกสถานะส่งค่าที่ถูกต้องกลับไป', () => {
    const onSearch = vi.fn();
    const onStatus = vi.fn();
    render(<ListToolbar {...props} onSearch={onSearch} onStatus={onStatus} />);
    fireEvent.change(screen.getByPlaceholderText('เลขที่ใบเบิก'), { target: { value: 'REQ-9' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'weird' } });
    expect(onSearch).toHaveBeenCalledWith('REQ-9');
    expect(onStatus).toHaveBeenCalledWith('weird');
  });
});

describe('CountBar', () => {
  it('แสดงจำนวนที่พบและทั้งหมดตามรูปแบบไทย', () => {
    render(<CountBar found={2} total={1500} noun="ใบเบิก" />);
    expect(screen.getByText(/พบ/).textContent).toBe('พบ 2 ใบเบิก');
    expect(screen.getByText(/ทั้งหมด/).textContent).toBe(`ทั้งหมด ${(1500).toLocaleString('th-TH')} ใบ`);
  });
});
