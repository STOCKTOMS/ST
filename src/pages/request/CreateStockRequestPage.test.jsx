// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  const tables = {
    profiles: { user_id: 'u1', full_name: 'ทดสอบ', department_id: 'd1' },
    warehouses: [{ id: 'w1', name: 'คลังหลัก' }],
    employee_department_access: [{ department_id: 'd1', departments: { id: 'd1', name: 'ซ่อมบำรุง', is_active: true } }],
  };
  return {
    supabase: {
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
      from: (table) => queryBuilder(() => ({ data: tables[table] ?? [], error: null })),
      rpc: vi.fn(),
    },
  };
});
vi.mock('../../lib/stock/parts.js', async (importOriginal) => ({
  ...(await importOriginal()),
  loadAllActiveParts: async () => [{ id: 'p1', part_code: 'BRG-001', part_name: 'Bearing', unit: 'ตัว' }],
  loadStockByPart: async () => ({ p1: { onHand: 3, reserved: 0 } }),
}));

import CreateStockRequestPage from './CreateStockRequestPage.jsx';

afterEach(cleanup);

async function pickPart() {
  render(<MemoryRouter><CreateStockRequestPage /></MemoryRouter>);
  const search = await screen.findByRole('searchbox');
  fireEvent.change(search, { target: { value: 'BRG' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  return { search, quantity: screen.getByLabelText(/จำนวนเบิก/) };
}

it('ค้นหาแล้วกด Enter ย้ายไปช่องจำนวน และ Enter อีกครั้งเพิ่มรายการแล้วกลับมาช่องค้นหา', async () => {
  const { search, quantity } = await pickPart();
  expect(document.activeElement).toBe(quantity);
  fireEvent.change(quantity, { target: { value: '2' } });
  fireEvent.keyDown(quantity, { key: 'Enter' });
  expect(screen.getByText('รายการในใบเบิก (1)')).toBeTruthy();
  expect(document.activeElement).toBe(search);
  expect(screen.getByText('ยังต้องกรอก: ชื่องาน, เลขที่งาน, ชื่อลูกค้า')).toBeTruthy();
});

it('เตือนเมื่อขอเบิกเกินยอดที่เบิกได้', async () => {
  const { quantity } = await pickPart();
  fireEvent.change(quantity, { target: { value: '5' } });
  expect(screen.getByText('จำนวนที่ขอมากกว่ายอดที่เบิกได้ตอนนี้')).toBeTruthy();
});
