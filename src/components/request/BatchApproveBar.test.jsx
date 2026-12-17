// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';

vi.mock('../../lib/core/supabase.js', () => ({
  supabase: { rpc: vi.fn(async () => ({ error: { message: 'ไม่มีสิทธิ์' } })) },
}));
import BatchApproveBar from './BatchApproveBar.jsx';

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
