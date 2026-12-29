// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('../../lib/core/supabase.js', () => ({ supabase: { rpc: vi.fn(async () => ({ error: null })) } }));
import { supabase } from '../../lib/core/supabase.js';
import { RequestOwnerActions } from './RequestOwnerActions.jsx';

afterEach(() => { cleanup(); delete window.matchMedia; });

it('มือถือ: ยกเลิกใบเบิกผ่านแผงกรอกเหตุผล กดกลับไม่ทำรายการ', async () => {
  window.matchMedia = () => ({ matches: true });
  const onDone = vi.fn();
  const parentClick = vi.fn();
  const request = { id: 'r1', request_no: 'REQ-1', requester_id: 'u1', status: 'draft' };
  render(<div onClick={parentClick}><RequestOwnerActions request={request} currentUserId="u1" onDone={onDone} /></div>);
  const open = () => fireEvent.click(screen.getByRole('button', { name: /ยกเลิกใบเบิก$/ }));
  open();
  parentClick.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'กลับ' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(parentClick).not.toHaveBeenCalled();
  expect(supabase.rpc).not.toHaveBeenCalled();
  open();
  fireEvent.click(screen.getByRole('button', { name: 'ยืนยันยกเลิกใบเบิก' }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(supabase.rpc).toHaveBeenCalledWith('cancel_stock_request', { p_request_id: 'r1', p_reason: null });
});
