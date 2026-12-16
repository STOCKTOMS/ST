// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryBuilder } from '../../test/supabaseMock.js';

const mocks = vi.hoisted(() => ({ load: vi.fn(), balances: [] }));

vi.mock('../../lib/core/supabase.js', () => ({
  supabase: {
    from: (table) =>
      queryBuilder(() => ({ data: table === 'stock_balances' ? mocks.balances : [], error: null })),
  },
}));

vi.mock('../../lib/stock/parts.js', async (importActual) => {
  const actual = await importActual();
  return { ...actual, loadAllActiveParts: mocks.load };
});

import PartsPage, { PARTS_PAGE_SIZE } from './PartsPage.jsx';

const mk = (code, name, id = code) => ({ id, part_code: code, part_name: name, unit: 'ชิ้น' });
const PARTS = [
  mk('CS-BE0010001', 'ลูกปืนเบอร์ 6204'),
  mk('CS-BE0010002', 'ลูกปืนเบอร์ 6205'),
  mk('CS-OL0010001', 'น้ำมันไฮดรอลิก'),
];

function bodyRows() {
  return within(screen.getByRole('table')).getAllByRole('row').slice(1);
}

beforeEach(() => {
  mocks.load.mockReset();
  mocks.load.mockResolvedValue(PARTS);
  mocks.balances = [
    { part_id: 'CS-BE0010001', quantity_on_hand: 5, quantity_reserved: 0 },
    { part_id: 'CS-BE0010002', quantity_on_hand: 0, quantity_reserved: 0 },
  ];
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('PartsPage', () => {
  it('แสดงสถานะกำลังโหลด แล้วแสดงรายการพร้อมยอดคงเหลือ', async () => {
    render(<PartsPage onNavigate={() => {}} />);
    expect(screen.getByText('กำลังโหลดรายการสินค้า...')).toBeTruthy();
    await screen.findByText('ลูกปืนเบอร์ 6204');
    expect(bodyRows()).toHaveLength(3);
    await waitFor(() => expect(within(bodyRows()[0]).getByText('5')).toBeTruthy());
    expect(screen.getByText(/แสดง 1-3 จาก 3 รายการ/)).toBeTruthy();
  });

  it('สร้างรายการประเภทหลักจากรหัสสินค้า และกรองตามประเภท', async () => {
    render(<PartsPage onNavigate={() => {}} />);
    await screen.findByText('ลูกปืนเบอร์ 6204');
    const category = screen.getByLabelText('1. เลือกประเภทหลัก');
    expect(within(category).getAllByRole('option').map((o) => o.textContent)).toEqual([
      '-- แสดงสินค้าทุกประเภท --',
      'CS-BE',
      'CS-OL',
    ]);
    fireEvent.change(category, { target: { value: 'CS-BE' } });
    expect(bodyRows()).toHaveLength(2);
    expect(screen.getByText(/พบสินค้า 2 รายการ/)).toBeTruthy();
    const product = screen.getByLabelText('2. เลือกรายการสินค้า');
    expect(product.disabled).toBe(false);
    fireEvent.change(product, { target: { value: 'CS-BE0010002' } });
    expect(bodyRows()).toHaveLength(1);
    expect(screen.getByText('ลูกปืนเบอร์ 6205')).toBeTruthy();
  });

  it('เปลี่ยนประเภทแล้วล้างสินค้าที่เลือกไว้ และรายการสินค้าถูกปิดเมื่อยังไม่เลือกประเภท', async () => {
    render(<PartsPage onNavigate={() => {}} />);
    await screen.findByText('ลูกปืนเบอร์ 6204');
    expect(screen.getByLabelText('2. เลือกรายการสินค้า').disabled).toBe(true);
    const category = screen.getByLabelText('1. เลือกประเภทหลัก');
    fireEvent.change(category, { target: { value: 'CS-BE' } });
    fireEvent.change(screen.getByLabelText('2. เลือกรายการสินค้า'), { target: { value: 'CS-BE0010001' } });
    expect(bodyRows()).toHaveLength(1);
    fireEvent.change(category, { target: { value: 'CS-OL' } });
    expect(screen.getByLabelText('2. เลือกรายการสินค้า').value).toBe('');
    expect(bodyRows()).toHaveLength(1);
    expect(screen.getByText('น้ำมันไฮดรอลิก')).toBeTruthy();
  });

  it('แบ่งหน้าละ 20 รายการ และปุ่มก่อนหน้า/ถัดไปทำงาน', async () => {
    const many = Array.from({ length: PARTS_PAGE_SIZE + 5 }, (_, i) => mk(`AA-BB${String(i).padStart(7, '0')}`, `สินค้า ${i + 1}`));
    mocks.load.mockResolvedValue(many);
    render(<PartsPage onNavigate={() => {}} />);
    await screen.findByText('สินค้า 1');
    expect(bodyRows()).toHaveLength(PARTS_PAGE_SIZE);
    expect(screen.getByText(/หน้า 1 \/ 2/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ก่อนหน้า' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'ถัดไป' }));
    expect(bodyRows()).toHaveLength(5);
    expect(screen.getByText(/แสดง 21-25 จาก 25 รายการ/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ถัดไป' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'ก่อนหน้า' }));
    expect(bodyRows()).toHaveLength(PARTS_PAGE_SIZE);
  });

  it('โหลดไม่สำเร็จแสดงข้อความผิดพลาด ไม่ขึ้น "ไม่พบรายการสินค้า"', async () => {
    mocks.load.mockRejectedValue(new Error('permission denied'));
    render(<PartsPage onNavigate={() => {}} />);
    await screen.findByText(/โหลดรายการสินค้าไม่สำเร็จ: permission denied/);
    expect(screen.queryByText('ไม่พบรายการสินค้า')).toBeNull();
  });

  it('ปุ่มรีเฟรชบังคับโหลดใหม่ และล้างประเภทที่หายไปจากข้อมูลล่าสุด', async () => {
    render(<PartsPage onNavigate={() => {}} />);
    await screen.findByText('ลูกปืนเบอร์ 6204');
    expect(mocks.load).toHaveBeenLastCalledWith({ force: false });
    fireEvent.change(screen.getByLabelText('1. เลือกประเภทหลัก'), { target: { value: 'CS-OL' } });
    expect(bodyRows()).toHaveLength(1);
    mocks.load.mockResolvedValue([PARTS[0], PARTS[1]]);
    fireEvent.click(screen.getByRole('button', { name: 'รีเฟรช' }));
    await waitFor(() => expect(mocks.load).toHaveBeenLastCalledWith({ force: true }));
    await waitFor(() => expect(bodyRows()).toHaveLength(2));
    expect(screen.getByLabelText('1. เลือกประเภทหลัก').value).toBe('');
  });

  it('รายการว่างแสดง "ไม่พบรายการสินค้า"', async () => {
    mocks.load.mockResolvedValue([]);
    render(<PartsPage onNavigate={() => {}} />);
    await screen.findByText('ไม่พบรายการสินค้า');
    expect(screen.getByText(/แสดง 0-0 จาก 0 รายการ/)).toBeTruthy();
  });
});
