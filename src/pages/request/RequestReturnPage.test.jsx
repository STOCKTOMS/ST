// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  const tables = {
    stock_requests: [{ id: 'a', request_no: 'REQ-001', status: 'issued', created_at: '2026-12-01' }],
    stock_request_items: [{ id: 'i1', request_id: 'a', quantity_issued: 4, part: { part_code: 'P-001', part_name: 'ลูกปืน', unit: 'ตัว' } }],
  };
  return {
    supabase: {
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
      from: (table) => queryBuilder(() => ({ data: tables[table] ?? [], error: null })),
      rpc: vi.fn(),
    },
  };
});

import RequestReturnPage from './RequestReturnPage.jsx';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function open() {
  render(<RequestReturnPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'สร้างใบคืนของจากใบเบิก REQ-001' }));
  return screen.findByRole('button', { name: 'คืนครบ ลูกปืน' });
}

it('ปุ่มคืนครบเติมจำนวน และปุ่มล้างจำนวนล้างออก', async () => {
  fireEvent.click(await open());
  expect(screen.getByLabelText('จำนวนคืน ลูกปืน').value).toBe('4');
  expect(screen.getByText('เลือกคืน 1 รายการ · ยังไม่ได้ระบุเหตุผล')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'ล้างจำนวน' }));
  expect(screen.getByLabelText('จำนวนคืน ลูกปืน').value).toBe('');
});

it('ถามยืนยันก่อนกลับเมื่อกรอกข้อมูลค้างไว้', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  fireEvent.click(await open());
  fireEvent.click(screen.getByRole('button', { name: /กลับไปรายการใบเบิก/ }));
  expect(confirm).toHaveBeenCalled();
  expect(screen.getByLabelText('จำนวนคืน ลูกปืน')).toBeTruthy();
});

it('มือถือ: เปิดหน้าใหม่แล้วกลับมาที่ใบเดิมพร้อมจำนวนและเหตุผล ; กดเริ่มใบใหม่แล้วลบ', async () => {
  window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  const KEY = 'toms_return_autosave:u1';
  try {
    fireEvent.click(await open());
    fireEvent.change(screen.getByLabelText(/เหตุผลในการคืน/), { target: { value: 'ใช้ไม่หมด' } });
    expect(JSON.parse(window.localStorage.getItem(KEY))).toMatchObject({ requestId: 'a', reason: 'ใช้ไม่หมด' });
    cleanup();
    render(<RequestReturnPage />);
    const discard = await screen.findByRole('button', { name: 'เริ่มใบใหม่' });
    expect((await screen.findByLabelText('จำนวนคืน ลูกปืน')).value).toBe('4');
    expect(screen.getByLabelText(/เหตุผลในการคืน/).value).toBe('ใช้ไม่หมด');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(discard);
    expect(screen.getByLabelText('จำนวนคืน ลูกปืน').value).toBe('');
    expect(window.localStorage.getItem(KEY)).toBeNull();
  } finally {
    delete window.matchMedia;
    window.localStorage.clear();
  }
});
