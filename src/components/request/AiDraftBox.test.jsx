// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../../lib/core/supabase.js', () => ({ supabase: { functions: { invoke: (...a) => mocks.invoke(...a) } } }));

import AiDraftBox from './AiDraftBox.jsx';

const PARTS = [
  { id: 'p1', part_code: 'SC-001', part_name: 'สกรู 4x20', unit: 'ตัว' },
  { id: 'p2', part_code: 'EL-001', part_name: 'สายไฟ VCT', unit: 'เมตร' },
];

const analyze = async (text = 'เบิกสกรู 4x20 50 ตัว') => {
  fireEvent.change(screen.getByPlaceholderText(/เช่น เบิกสกรู/), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'วิเคราะห์ข้อความ' }));
};

beforeEach(() => mocks.invoke.mockReset());
afterEach(cleanup);

describe('AiDraftBox', () => {
  it('ปุ่มวิเคราะห์ปิดเมื่อข้อความสั้นเกินไป', () => {
    render(<AiDraftBox parts={PARTS} />);
    expect(screen.getByRole('button', { name: 'วิเคราะห์ข้อความ' }).disabled).toBe(true);
  });

  it('วิเคราะห์ → จับคู่สินค้าฝั่งเว็บ → ใช้รายการส่งสินค้าจริงและจำนวนให้ onApply', async () => {
    mocks.invoke.mockResolvedValue({
      data: { job_name: 'โรงงาน A', items: [{ query: 'สกรู', quantity: 50, unit: 'ตัว' }] },
      error: null,
    });
    const onApply = vi.fn();
    render(<AiDraftBox parts={PARTS} onApply={onApply} />);
    await analyze();
    await screen.findByText('งาน:');
    expect(mocks.invoke).toHaveBeenCalledWith('ai-parse-request', { body: { text: 'เบิกสกรู 4x20 50 ตัว' } });
    expect(screen.getByRole('option', { name: /SC-001 - สกรู 4x20/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ใช้รายการนี้เป็นฉบับร่าง' }));
    expect(onApply).toHaveBeenCalledWith({ jobName: 'โรงงาน A', items: [{ part: PARTS[0], quantity: 50 }] });
  });

  it('ไม่มีจำนวน (AI ไม่เดา) ต้องกรอกเอง ไม่งั้นใช้ไม่ได้', async () => {
    mocks.invoke.mockResolvedValue({ data: { items: [{ query: 'สกรู', quantity: null }] }, error: null });
    const onApply = vi.fn();
    render(<AiDraftBox parts={PARTS} onApply={onApply} />);
    await analyze('เบิกสกรู');
    fireEvent.click(await screen.findByRole('button', { name: 'ใช้รายการนี้เป็นฉบับร่าง' }));
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('ยังไม่มีรายการที่เลือกสินค้าและจำนวนครบ');
    fireEvent.change(screen.getByPlaceholderText('จำนวน'), { target: { value: '12.345' } });
    fireEvent.click(screen.getByRole('button', { name: 'ใช้รายการนี้เป็นฉบับร่าง' }));
    expect(onApply.mock.calls[0][0].items[0].quantity).toBe(12.35);
  });

  it('ไม่พบสินค้าที่ตรงกัน / ผู้ใช้ไม่เลือก → ไม่ส่งรายการนั้น', async () => {
    mocks.invoke.mockResolvedValue({
      data: { items: [{ query: 'ของที่ไม่มี', quantity: 3 }, { query: 'สายไฟ', quantity: 10 }] },
      error: null,
    });
    const onApply = vi.fn();
    render(<AiDraftBox parts={PARTS} onApply={onApply} />);
    await analyze('เบิกของที่ไม่มี 3 กับสายไฟ 10');
    await screen.findByText('ไม่พบสินค้าที่ตรงกัน');
    fireEvent.click(screen.getByRole('button', { name: 'ใช้รายการนี้เป็นฉบับร่าง' }));
    expect(onApply).toHaveBeenCalledWith({ jobName: '', items: [{ part: PARTS[1], quantity: 10 }] });
  });

  it('Edge Function ผิดพลาด / ตอบ error / ไม่พบรายการ แสดงข้อความ', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: null, error: new Error('FunctionsHttpError') });
    render(<AiDraftBox parts={PARTS} />);
    await analyze();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('วิเคราะห์ข้อความไม่สำเร็จ: FunctionsHttpError'));
    mocks.invoke.mockResolvedValueOnce({ data: { error: 'ยังไม่เปิดใช้ผู้ช่วย AI' }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'วิเคราะห์ข้อความ' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('ยังไม่เปิดใช้ผู้ช่วย AI'));
    mocks.invoke.mockResolvedValueOnce({ data: { items: [] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'วิเคราะห์ข้อความ' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('ไม่พบรายการวัสดุในข้อความ'));
  });
});
