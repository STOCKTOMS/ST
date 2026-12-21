// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryBuilder } from '../../test/supabaseMock.js';

const h = vi.hoisted(() => ({ tables: {}, calls: [] }));

vi.mock('../../lib/core/supabase.js', () => ({
  supabase: {
    from: (table) => {
      h.calls.push(table);
      return queryBuilder(() => h.tables[table]());
    },
  },
}));

import ChainOfCommandPage from './ChainOfCommandPage.jsx';

const ok = (data) => ({ data, error: null });
let data;

function setData(partial = {}) {
  data = {
    profiles: [], employee_directory: [], departments: [], user_roles: [],
    employee_department_access: [], employee_directory_department_access: [],
    ...partial,
  };
  for (const t of Object.keys(data)) h.tables[t] = () => ok(data[t]);
}

beforeEach(() => {
  h.calls = [];
  setData();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function open() {
  render(<ChainOfCommandPage />);
  await waitFor(() => expect(screen.queryByText(/กำลังโหลดข้อมูลสายบังคับบัญชา/)).toBeNull());
}
const card = (name) => screen.getByText(name, { selector: 'strong' }).closest('details');
const stats = () => screen.getByText(/แผนก · พนักงานในสายบังคับบัญชา/).textContent;

const DEP_A = { id: 'd1', name: 'ซ่อมบำรุง', is_active: true };
const DEP_B = { id: 'd2', name: 'คลังสินค้า', is_active: true };
const dir = (o) => ({ id: 'e1', first_name: 'สมชาย', last_name: 'ใจดี', full_name: 'สมชาย ใจดี', department_id: 'd1', position: 'ช่าง', role: 'requester', is_active: true, ...o });

describe('ChainOfCommandPage', () => {
  it('ขณะโหลดแสดงข้อความกำลังโหลด และเรียกครบ 6 ตาราง', async () => {
    render(<ChainOfCommandPage />);
    expect(screen.getByText(/กำลังโหลดข้อมูลสายบังคับบัญชา/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/กำลังโหลด/)).toBeNull());
    expect(h.calls.sort()).toEqual(['departments', 'employee_department_access', 'employee_directory', 'employee_directory_department_access', 'profiles', 'user_roles']);
  });

  it('ไม่มีข้อมูล: แสดงตัวนับ 0 และข้อความไม่พบข้อมูล', async () => {
    await open();
    expect(stats()).toBe('0 แผนก · พนักงานในสายบังคับบัญชา 0 คน · ผู้ขอเบิก 0 คน');
    expect(screen.getByText('ไม่พบข้อมูลสายบังคับบัญชา')).toBeTruthy();
  });

  it('ทะเบียนพนักงาน: จัดหัวหน้า (approver/department_approver) และผู้ขอเบิกตามแผนก', async () => {
    setData({
      departments: [DEP_A],
      employee_directory: [
        dir({ id: 'h1', full_name: 'หัวหน้า เอ', role: 'approver', position: 'ผู้จัดการ' }),
        dir({ id: 'h2', full_name: 'หัวหน้า บี', role: 'department_approver', position: null }),
        dir({ id: 'r1', full_name: 'ช่าง หนึ่ง', position: 'ช่าง' }),
        dir({ id: 'r2', full_name: 'ช่าง สอง', position: 'ช่าง' }),
        dir({ id: 'r3', full_name: 'ธุรการ สาม', position: '  ' }),
        dir({ id: 'r4', full_name: 'ไม่มีบทบาท', role: null, position: null }),
      ],
    });
    await open();
    const c = card('ซ่อมบำรุง');
    expect(within(c).getByText('6 คน')).toBeTruthy();
    expect(c.querySelector('summary').textContent).toContain('หัวหน้า: หัวหน้า เอ, หัวหน้า บี');
    expect(within(c).getByText('หัวหน้า: หัวหน้า เอ (ผู้จัดการ), หัวหน้า บี')).toBeTruthy();
    expect(within(c).getByText(/ลูกน้องที่ทำเรื่องเบิกได้ 4 คน/)).toBeTruthy();
    const rows = [...c.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent));
    expect(rows).toEqual([
      ['ช่าง', 'หัวหน้า เอ, หัวหน้า บี', '2', 'ช่าง หนึ่ง, ช่าง สอง'],
      ['ไม่ระบุตำแหน่ง', 'หัวหน้า เอ, หัวหน้า บี', '2', 'ธุรการ สาม, ไม่มีบทบาท'],
    ]);
    expect(stats()).toBe('1 แผนก · พนักงานในสายบังคับบัญชา 6 คน · ผู้ขอเบิก 4 คน');
  });

  it('แผนกที่ไม่มีหัวหน้า: เตือน แสดง "-" ในคอลัมน์หัวหน้า และนับในชิป', async () => {
    setData({ departments: [DEP_A, DEP_B], employee_directory: [dir({ id: 'r1' }), dir({ id: 'h', full_name: 'บอส', role: 'approver', department_id: 'd2' })] });
    await open();
    expect(within(card('ซ่อมบำรุง')).getByText('แผนกนี้ยังไม่มีหัวหน้า (ผู้อนุมัติใบเบิก)')).toBeTruthy();
    expect(within(card('ซ่อมบำรุง')).getByText('ยังไม่มีหัวหน้า')).toBeTruthy();
    expect(within(card('ซ่อมบำรุง')).getAllByRole('cell')[1].textContent).toBe('-');
    expect(screen.getByRole('button', { name: 'ยังไม่มีหัวหน้า 1' })).toBeTruthy();
  });

  it('แผนกที่ไม่มีผู้ขอเบิก แสดงข้อความ และไม่แสดงตาราง', async () => {
    setData({ departments: [DEP_A], employee_directory: [dir({ id: 'h', full_name: 'บอส', role: 'approver' })] });
    await open();
    expect(within(card('ซ่อมบำรุง')).getByText('ยังไม่มีผู้ขอเบิกในแผนกนี้')).toBeTruthy();
    expect(card('ซ่อมบำรุง').querySelector('table')).toBeNull();
  });

  it('ซ่อนแผนกที่ไม่มีสมาชิก และคนที่ปิดใช้งาน (is_active=false) ไม่ถูกนับ', async () => {
    setData({ departments: [DEP_A, DEP_B], employee_directory: [dir({ id: 'r1' }), dir({ id: 'r2', full_name: 'ลาออก', is_active: false })] });
    await open();
    expect(screen.queryByText('คลังสินค้า', { selector: 'strong' })).toBeNull();
    expect(within(card('ซ่อมบำรุง')).getByText('1 คน')).toBeTruthy();
    expect(screen.queryByText(/ลาออก/)).toBeNull();
  });

  it('แผนกที่ปิดใช้งานมีป้ายกำกับ', async () => {
    setData({ departments: [{ ...DEP_A, is_active: false }], employee_directory: [dir()] });
    await open();
    expect(screen.getByText('ซ่อมบำรุง (ปิดใช้งาน)', { selector: 'strong' })).toBeTruthy();
  });

  it('พนักงานหลายแผนก (ตารางสิทธิ์แผนก) ปรากฏทุกแผนก; ไม่มีแถวสิทธิ์ใช้แผนกหลัก', async () => {
    setData({
      departments: [DEP_A, DEP_B],
      employee_directory: [dir({ id: 'e1', full_name: 'หลายแผนก' }), dir({ id: 'e2', full_name: 'แผนกเดียว', department_id: 'd2' })],
      employee_directory_department_access: [{ directory_id: 'e1', department_id: 'd1' }, { directory_id: 'e1', department_id: 'd2' }],
    });
    await open();
    expect(within(card('ซ่อมบำรุง')).getByText('1 คน')).toBeTruthy();
    expect(within(card('คลังสินค้า')).getByText('2 คน')).toBeTruthy();
    expect(within(card('คลังสินค้า')).getByText(/หลายแผนก/)).toBeTruthy();
    expect(stats()).toContain('พนักงานในสายบังคับบัญชา 2 คน');
  });

  it('บัญชีผู้ใช้ (profiles) ที่ไม่อยู่ในทะเบียนถูกนำมารวม และตัดซ้ำกับทะเบียนที่ชื่อ+แผนกเดียวกัน', async () => {
    setData({
      departments: [DEP_A],
      employee_directory: [dir({ id: 'e1', full_name: 'สมชาย ใจดี' })],
      profiles: [
        { user_id: 'u1', full_name: '  สมชาย ใจดี ', department_id: 'd1', position: 'ช่าง', is_active: true },
        { user_id: 'u2', full_name: 'มีแต่บัญชี', department_id: 'd1', position: 'ช่างไฟ', is_active: true },
        { user_id: 'u3', full_name: 'ปิดบัญชี', department_id: 'd1', is_active: false },
      ],
    });
    await open();
    expect(within(card('ซ่อมบำรุง')).getByText('2 คน')).toBeTruthy();
    expect(within(card('ซ่อมบำรุง')).getByText(/มีแต่บัญชี/)).toBeTruthy();
    expect(screen.queryByText(/ปิดบัญชี/)).toBeNull();
  });

  it('บทบาทของบัญชีผู้ใช้มาจาก user_roles: approver เป็นหัวหน้า, บทบาทอื่นนับเป็นผู้ขอเบิก', async () => {
    setData({
      departments: [DEP_A],
      profiles: [
        { user_id: 'u1', full_name: 'หัวหน้า ยู', department_id: 'd1', is_active: true },
        { user_id: 'u2', full_name: 'แอดมิน ยู', department_id: 'd1', is_active: true },
        { user_id: 'u3', full_name: 'ไม่มีบทบาท', department_id: 'd1', is_active: true },
      ],
      user_roles: [{ user_id: 'u1', role: 'approver' }, { user_id: 'u2', role: 'admin' }],
    });
    await open();
    expect(card('ซ่อมบำรุง').querySelector('summary').textContent).toContain('หัวหน้า: หัวหน้า ยู');
    expect(within(card('ซ่อมบำรุง')).getByText(/ลูกน้องที่ทำเรื่องเบิกได้ 2 คน/)).toBeTruthy();
  });

  it.each([
    ['requester ก่อน', ['requester', 'approver']],
    ['approver ก่อน', ['approver', 'requester']],
    ['มีบทบาทอื่นปน', ['admin', 'requester', 'department_approver']],
  ])('บัญชีที่มีหลายบทบาท (%s) ต้องนับเป็นหัวหน้า ไม่ขึ้นกับลำดับแถว', async (_label, roleNames) => {
    setData({
      departments: [DEP_A],
      profiles: [{ user_id: 'u1', full_name: 'หัวหน้า ยู', department_id: 'd1', is_active: true }],
      user_roles: roleNames.map((role) => ({ user_id: 'u1', role })),
    });
    await open();
    expect(card('ซ่อมบำรุง').querySelector('summary').textContent).toContain('หัวหน้า: หัวหน้า ยู');
    expect(screen.getByRole('button', { name: 'ยังไม่มีหัวหน้า 0' })).toBeTruthy();
    expect(stats()).toContain('ผู้ขอเบิก 0 คน');
  });

  it('คนที่ไม่มีแผนกแสดงในกล่อง "ยังไม่ได้กำหนดแผนก" พร้อมตำแหน่ง', async () => {
    setData({ departments: [DEP_A], employee_directory: [dir({ id: 'x', full_name: 'ลอยลำ', department_id: null, position: 'พนักงาน' }), dir({ id: 'r1' })] });
    await open();
    expect(screen.getByText('ยังไม่ได้กำหนดแผนก')).toBeTruthy();
    expect(screen.getByText('ลอยลำ (พนักงาน)')).toBeTruthy();
  });

  it('ชื่อว่าง: ใช้ชื่อ-นามสกุล หรือ "ไม่ระบุชื่อ"', async () => {
    setData({ departments: [DEP_A], employee_directory: [dir({ id: 'a', full_name: '  ', first_name: 'เอ', last_name: 'บี' }), dir({ id: 'b', full_name: null, first_name: null, last_name: null })] });
    await open();
    expect(within(card('ซ่อมบำรุง')).getByText(/เอ บี/)).toBeTruthy();
    expect(within(card('ซ่อมบำรุง')).getByText(/ไม่ระบุชื่อ/)).toBeTruthy();
  });

  describe('ค้นหา/ตัวกรอง', () => {
    beforeEach(() => setData({
      departments: [DEP_A, DEP_B],
      employee_directory: [
        dir({ id: 'h1', full_name: 'สมศักดิ์ หัวหน้า', role: 'approver', position: 'ผู้จัดการ' }),
        dir({ id: 'r1', full_name: 'ช่าง หนึ่ง', position: 'ช่างเชื่อม' }),
        dir({ id: 'r2', full_name: 'คลัง หนึ่ง', department_id: 'd2', position: 'พนักงานคลัง' }),
        dir({ id: 'x', full_name: 'ลอยลำ', department_id: null }),
      ],
    }));

    it('ค้นหาตามชื่อแผนก/ชื่อ/ตำแหน่ง (ไม่สนตัวพิมพ์/ช่องว่างหัวท้าย) และเปิดการ์ดอัตโนมัติ', async () => {
      await open();
      const input = screen.getByLabelText('ค้นหาแผนก ชื่อ หรือตำแหน่ง');
      fireEvent.change(input, { target: { value: '  เชื่อม ' } });
      expect(screen.queryByText('คลังสินค้า', { selector: 'strong' })).toBeNull();
      expect(card('ซ่อมบำรุง').open).toBe(true);
      fireEvent.change(input, { target: { value: 'คลังสินค้า' } });
      expect(screen.queryByText('ซ่อมบำรุง', { selector: 'strong' })).toBeNull();
      fireEvent.change(input, { target: { value: 'ผู้จัดการ' } });
      expect(card('ซ่อมบำรุง')).toBeTruthy();
    });

    it('ค้นหาไม่พบ: ข้อความไม่พบข้อมูล และซ่อนกล่องยังไม่ได้กำหนดแผนก', async () => {
      await open();
      expect(screen.getByText('ยังไม่ได้กำหนดแผนก')).toBeTruthy();
      fireEvent.change(screen.getByLabelText('ค้นหาแผนก ชื่อ หรือตำแหน่ง'), { target: { value: 'zzz' } });
      expect(screen.getByText('ไม่พบข้อมูลสายบังคับบัญชา')).toBeTruthy();
      expect(screen.queryByText('ยังไม่ได้กำหนดแผนก')).toBeNull();
    });

    it('ชิป "ยังไม่มีหัวหน้า" กรองเฉพาะแผนกที่ไม่มีหัวหน้า และสลับกลับได้', async () => {
      await open();
      const chip = screen.getByRole('button', { name: 'ยังไม่มีหัวหน้า 1' });
      expect(chip.getAttribute('aria-pressed')).toBe('false');
      fireEvent.click(chip);
      expect(chip.getAttribute('aria-pressed')).toBe('true');
      expect(screen.queryByText('ซ่อมบำรุง', { selector: 'strong' })).toBeNull();
      expect(card('คลังสินค้า')).toBeTruthy();
      fireEvent.click(chip);
      expect(card('ซ่อมบำรุง')).toBeTruthy();
    });

    it('ขยายทั้งหมด/พับทั้งหมด', async () => {
      await open();
      expect(card('ซ่อมบำรุง').open).toBe(false);
      fireEvent.click(screen.getByRole('button', { name: 'ขยายทั้งหมด' }));
      expect(card('ซ่อมบำรุง').open).toBe(true);
      expect(card('คลังสินค้า').open).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'พับทั้งหมด' }));
      expect(card('ซ่อมบำรุง').open).toBe(false);
    });
  });

  describe('โหลดพลาด/รีเฟรช', () => {
    it('ตารางใดตารางหนึ่งพลาด → แสดงข้อความ error พร้อมเหตุผล และไม่แสดงข้อความ "ไม่พบข้อมูล"', async () => {
      h.tables.user_roles = () => ({ data: null, error: { message: 'permission denied' } });
      await open();
      expect(screen.getByText('โหลดข้อมูลสายบังคับบัญชาไม่สำเร็จ: permission denied')).toBeTruthy();
      expect(screen.queryByText('ไม่พบข้อมูลสายบังคับบัญชา')).toBeNull();
    });

    it('error ไม่มีข้อความ → ข้อความแนะนำตรวจ RLS/Migration', async () => {
      h.tables.departments = () => ({ data: null, error: {} });
      await open();
      expect(screen.getByText(/กรุณาตรวจสอบสิทธิ์ RLS และ Migration employee_directory/)).toBeTruthy();
    });

    it('รีเฟรชข้อมูลโหลดใหม่ ล้าง error เดิม และคงคำค้นหาไว้', async () => {
      h.tables.user_roles = () => ({ data: null, error: { message: 'boom' } });
      await open();
      expect(screen.getByText(/boom/)).toBeTruthy();
      setData({ departments: [DEP_A], employee_directory: [dir()] });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'รีเฟรชข้อมูล' })); });
      await waitFor(() => expect(screen.queryByText(/กำลังโหลด/)).toBeNull());
      expect(screen.queryByText(/boom/)).toBeNull();
      expect(card('ซ่อมบำรุง')).toBeTruthy();
    });

    it('ระหว่างรีเฟรชทั้งหน้าถูกแทนที่ด้วยข้อความโหลด (ไม่มีปุ่มให้กดซ้อน) แล้วแสดงข้อมูลใหม่', async () => {
      setData({ departments: [DEP_A], employee_directory: [dir({ full_name: 'คนเก่า' })] });
      await open();
      let release;
      h.tables.employee_directory = () => new Promise((r) => { release = () => r(ok([dir({ full_name: 'คนใหม่' })])); });
      fireEvent.click(screen.getByRole('button', { name: 'รีเฟรชข้อมูล' }));
      expect(screen.getByText(/กำลังโหลดข้อมูลสายบังคับบัญชา/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'รีเฟรชข้อมูล' })).toBeNull();
      await waitFor(() => expect(typeof release).toBe('function'));
      await act(async () => { release(); });
      await waitFor(() => expect(screen.queryByText(/กำลังโหลด/)).toBeNull());
      expect(within(card('ซ่อมบำรุง')).getByText(/คนใหม่/)).toBeTruthy();
      expect(screen.queryByText(/คนเก่า/)).toBeNull();
    });
  });

  it('ทะเบียนปิดใช้งานแต่บัญชีผู้ใช้ชื่อ+แผนกเดียวกันยังใช้งาน → ยังเห็นบัญชีนั้น (ไม่ถูกตัดซ้ำจนหาย)', async () => {
    setData({
      departments: [DEP_A],
      employee_directory: [dir({ id: 'e9', full_name: 'สมชาย ใจดี', is_active: false })],
      profiles: [{ user_id: 'u1', full_name: 'สมชาย ใจดี', department_id: 'd1', position: 'ช่าง', is_active: true }],
      user_roles: [{ user_id: 'u1', role: 'approver' }],
    });
    await open();
    expect(stats()).toBe('1 แผนก · พนักงานในสายบังคับบัญชา 1 คน · ผู้ขอเบิก 0 คน');
    expect(within(card('ซ่อมบำรุง')).getAllByText(/สมชาย ใจดี/).length).toBeGreaterThan(0);
  });

  it('ทะเบียนใช้งานอยู่ + บัญชีชื่อ+แผนกเดียวกัน → ยังนับเป็นคนเดียว (ตัดซ้ำเหมือนเดิม)', async () => {
    setData({
      departments: [DEP_A],
      employee_directory: [dir({ id: 'e9', full_name: 'สมชาย ใจดี' })],
      profiles: [{ user_id: 'u1', full_name: 'สมชาย ใจดี', department_id: 'd1', is_active: true }],
    });
    await open();
    expect(stats()).toBe('1 แผนก · พนักงานในสายบังคับบัญชา 1 คน · ผู้ขอเบิก 1 คน');
  });

  it('ทะเบียนปิดใช้งาน และบัญชีก็ปิดใช้งาน → ไม่แสดงทั้งคู่', async () => {
    setData({
      departments: [DEP_A],
      employee_directory: [dir({ id: 'e9', is_active: false })],
      profiles: [{ user_id: 'u1', full_name: 'สมชาย ใจดี', department_id: 'd1', is_active: false }],
    });
    await open();
    expect(screen.getByText('ไม่พบข้อมูลสายบังคับบัญชา')).toBeTruthy();
  });
});
