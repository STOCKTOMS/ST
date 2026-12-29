// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';

vi.mock('../../lib/core/supabase.js', () => ({
  supabase: { rpc: vi.fn(async () => ({ error: { message: 'ไม่มีสิทธิ์' } })) },
}));
import BatchApproveBar from './BatchApproveBar.jsx';
import { supabase } from '../../lib/core/supabase.js';

afterEach(cleanup);

it('ยังแสดงผลลัพธ์หลังล้างรายการที่เลือก', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  function Host() {
    const [ids, setIds] = useState(['a']);
    return <BatchApproveBar selectedIds={ids} hasSignature onClear={() => setIds([])} onDone={() => {}} />;
  }
  render(<Host />);
  fireEvent.click(screen.getByText('อนุมัติทั้งหมด'));
  expect((await screen.findByRole('status')).textContent).toContain('ไม่สำเร็จ 1: ไม่มีสิทธิ์');
});

it('มือถือ: ไม่อนุมัติใช้แผงกรอกเหตุผล ต้องกรอกก่อนจึงยืนยันได้', async () => {
  window.matchMedia = () => ({ matches: true });
  const prompt = vi.spyOn(window, 'prompt');
  supabase.rpc.mockClear();
  render(<BatchApproveBar selectedIds={['a']} hasSignature onClear={() => {}} onDone={() => {}} />);
  fireEvent.click(screen.getByText('ไม่อนุมัติทั้งหมด'));
  const confirm = screen.getByRole('button', { name: 'ยืนยันไม่อนุมัติ' });
  expect(confirm.disabled).toBe(true);
  expect(supabase.rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'ข้อมูลงานไม่ครบ' }));
  fireEvent.click(confirm);
  await screen.findByText(/สำเร็จ 0 ใบ/);
  expect(supabase.rpc).toHaveBeenCalledWith('decide_stock_request', { p_request_id: 'a', p_action: 'rejected', p_comment: 'ข้อมูลงานไม่ครบ' });
  expect(prompt).not.toHaveBeenCalled();
  delete window.matchMedia;
});
