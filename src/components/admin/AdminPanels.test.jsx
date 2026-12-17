// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CreatedLoginPanel from './CreatedLoginPanel.jsx';
import CreateLoginPanel from './CreateLoginPanel.jsx';
import EditUserPanel from './EditUserPanel.jsx';
import PasswordPanel from './PasswordPanel.jsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// ---------- EditUserPanel ----------
const departments = [
  { id: 1, name: 'ช่างไฟ', is_active: true },
  { id: 2, name: 'ช่างกล', is_active: true },
  { id: 3, name: 'แผนกเก่า', is_active: false },
];

const baseForm = {
  full_name: '',
  username: '',
  department_id: '',
  department_ids: [],
  position: '',
  role: 'requester',
};

// ตัวห่อให้ฟอร์มมี state จริง เหมือนที่หน้า AdminUsers ทำ
function EditHarness({ user = { full_name: 'ทดสอบ', employee_code: 'E001' }, initial = baseForm, onForm, ...rest }) {
  const [form, setForm] = useState(initial);
  onForm?.(form);
  return (
    <EditUserPanel
      user={user}
      form={form}
      setForm={setForm}
      departments={departments}
      saving={false}
      error=""
      onSubmit={(e) => e.preventDefault()}
      onCancel={() => {}}
      {...rest}
    />
  );
}

describe('EditUserPanel', () => {
  it('ไม่มีผู้ใช้ที่แก้ไข = ไม่แสดงอะไร', () => {
    const { container } = render(<EditUserPanel user={null} form={baseForm} setForm={() => {}} departments={[]} />);
    expect(container.innerHTML).toBe('');
  });

  it('หัวข้อต่างกันระหว่างผู้ใช้มีบัญชีกับทะเบียนพนักงานที่ยังไม่มีบัญชี และแสดงชื่อ', () => {
    const { rerender } = render(<EditHarness user={{ full_name: 'สมชาย', isDirectoryOnly: true }} />);
    expect(screen.getByRole('heading').textContent).toBe('แก้ไขข้อมูลทะเบียนพนักงาน');
    expect(screen.getByText('สมชาย')).toBeTruthy();
    rerender(<EditHarness user={{ full_name: 'สมชาย' }} />);
    expect(screen.getByRole('heading').textContent).toBe('แก้ไขข้อมูลผู้ใช้งาน');
  });

  it('แสดงข้อความผิดพลาดเฉพาะเมื่อมี error', () => {
    const { rerender } = render(<EditHarness error="" />);
    expect(document.querySelector('.error-message')).toBeNull();
    rerender(<EditHarness error="บันทึกไม่สำเร็จ" />);
    expect(document.querySelector('.error-message').textContent).toBe('บันทึกไม่สำเร็จ');
  });

  it('พิมพ์ชื่อแล้ว Username เปลี่ยนตามเมื่อยังว่างหรือยังเป็นค่าอัตโนมัติเดิม', () => {
    render(<EditHarness user={{ full_name: '', employee_code: 'E001' }} />);
    const name = screen.getByLabelText('ชื่อ-นามสกุล');
    const username = screen.getByLabelText(/Username สำหรับเข้าสู่ระบบ/);
    fireEvent.change(name, { target: { value: 'Somchai Jaidee' } });
    expect(username.value).toBe('somchai.j');
    // ยังเป็นค่าอัตโนมัติเดิม -> เปลี่ยนต่อได้
    fireEvent.change(name, { target: { value: 'Somsak Jaidee' } });
    expect(username.value).toBe('somsak.j');
  });

  it('ถ้าผู้ดูแลแก้ Username เองแล้ว พิมพ์ชื่อใหม่ต้องไม่ทับ', () => {
    render(<EditHarness initial={{ ...baseForm, full_name: 'Somchai Jaidee', username: 'my.custom' }} user={{ employee_code: 'E001' }} />);
    fireEvent.change(screen.getByLabelText('ชื่อ-นามสกุล'), { target: { value: 'Somsak Jaidee' } });
    expect(screen.getByLabelText(/Username สำหรับเข้าสู่ระบบ/).value).toBe('my.custom');
    expect(screen.getByLabelText('ชื่อ-นามสกุล').value).toBe('Somsak Jaidee');
  });

  it('รายการแผนก: ซ่อนแผนกที่ปิดใช้งานยกเว้นที่ผู้ใช้ถูกกำหนดไว้ (แสดงป้ายปิดใช้งาน)', () => {
    const { rerender } = render(<EditHarness />);
    expect(screen.getByLabelText('ช่างไฟ')).toBeTruthy();
    expect(screen.getByLabelText('ช่างกล')).toBeTruthy();
    expect(screen.queryByText(/แผนกเก่า/)).toBeNull();
    rerender(<EditHarness key="with-old" initial={{ ...baseForm, department_ids: ['3'] }} />);
    const old = screen.getByLabelText('แผนกเก่า (ปิดใช้งาน)');
    expect(old.checked).toBe(true);
  });

  it('ติ๊กหลายแผนกได้ department_id เป็นแผนกแรกในรายการ และเอาติ๊กออกแล้วอัปเดตตาม', () => {
    let last;
    render(<EditHarness onForm={(f) => { last = f; }} />);
    fireEvent.click(screen.getByLabelText('ช่างกล'));
    expect(last.department_ids).toEqual(['2']);
    expect(last.department_id).toBe('2');
    fireEvent.click(screen.getByLabelText('ช่างไฟ'));
    expect(last.department_ids).toEqual(['2', '1']);
    expect(last.department_id).toBe('2');
    fireEvent.click(screen.getByLabelText('ช่างกล'));
    expect(last.department_ids).toEqual(['1']);
    expect(last.department_id).toBe('1');
    fireEvent.click(screen.getByLabelText('ช่างไฟ'));
    expect(last.department_ids).toEqual([]);
    expect(last.department_id).toBe('');
  });

  it('ฟอร์มที่ department_ids ยังไม่มีค่า (undefined) ติ๊กแผนกได้โดยไม่พัง', () => {
    let last;
    render(<EditHarness initial={{ ...baseForm, department_ids: undefined }} onForm={(f) => { last = f; }} />);
    fireEvent.click(screen.getByLabelText('ช่างไฟ'));
    expect(last.department_ids).toEqual(['1']);
  });

  it('ตำแหน่งและบทบาทแก้ได้ บทบาทมีตัวเลือกครบ 4 แบบ', () => {
    let last;
    render(<EditHarness onForm={(f) => { last = f; }} />);
    fireEvent.change(screen.getByLabelText('ตำแหน่ง'), { target: { value: 'หัวหน้าช่าง' } });
    expect(last.position).toBe('หัวหน้าช่าง');
    const role = screen.getByLabelText('บทบาท');
    expect([...role.options].map((o) => o.value)).toEqual(['requester', 'approver', 'store_head', 'admin']);
    fireEvent.change(role, { target: { value: 'store_head' } });
    expect(last.role).toBe('store_head');
  });

  it('กดบันทึกเรียก onSubmit กดยกเลิกเรียก onCancel', () => {
    const onSubmit = vi.fn((e) => e.preventDefault());
    const onCancel = vi.fn();
    render(<EditHarness initial={{ ...baseForm, full_name: 'A', username: 'abc' }} onSubmit={onSubmit} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกข้อมูล' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('ระหว่างบันทึก: ข้อความปุ่มเปลี่ยนและปุ่มทั้งสองถูกปิด', () => {
    render(<EditHarness saving />);
    expect(screen.getByRole('button', { name: 'กำลังบันทึก...' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'ยกเลิก' }).disabled).toBe(true);
  });
});

// ---------- CreatedLoginPanel ----------
describe('CreatedLoginPanel', () => {
  const created = { name: 'สมชาย ใจดี', username: 'somchai.j', password: 'Ab3!xyz9' };

  it('ไม่มีข้อมูล = ไม่แสดงอะไร', () => {
    const { container } = render(<CreatedLoginPanel createdLogin={null} onClose={() => {}} />);
    expect(container.innerHTML).toBe('');
  });

  it('แสดงชื่อ username และรหัสผ่านชั่วคราว', () => {
    render(<CreatedLoginPanel createdLogin={created} onClose={() => {}} />);
    expect(screen.getByText('สมชาย ใจดี')).toBeTruthy();
    expect(screen.getByText('somchai.j').tagName).toBe('STRONG');
    expect(screen.getByText('Ab3!xyz9').tagName).toBe('STRONG');
  });

  it('แจ้งว่าใช้ลายเซ็นจากทะเบียนเฉพาะเมื่อมีการคัดลอก', () => {
    const { rerender } = render(<CreatedLoginPanel createdLogin={created} onClose={() => {}} />);
    expect(screen.queryByText(/ลายเซ็นที่เก็บไว้ในทะเบียนพนักงาน/)).toBeNull();
    rerender(<CreatedLoginPanel createdLogin={{ ...created, signatureCopied: false }} onClose={() => {}} />);
    expect(screen.queryByText(/ลายเซ็นที่เก็บไว้ในทะเบียนพนักงาน/)).toBeNull();
    rerender(<CreatedLoginPanel createdLogin={{ ...created, signatureCopied: true }} onClose={() => {}} />);
    expect(screen.getByText(/นำลายเซ็นที่เก็บไว้ในทะเบียนพนักงานมาใช้กับบัญชีนี้แล้ว/)).toBeTruthy();
  });

  it('ปุ่มคัดลอกส่งข้อความรูปแบบเดิมลงคลิปบอร์ด', () => {
    const writeText = vi.fn();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<CreatedLoginPanel createdLogin={created} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'คัดลอก' }));
    expect(writeText).toHaveBeenCalledWith('Username: somchai.j\nรหัสผ่านชั่วคราว: Ab3!xyz9');
  });

  it('คลิปบอร์ดใช้ไม่ได้หรือ throw ต้องไม่ทำให้หน้าพัง', () => {
    // React 19 ไม่โยน error ของ event handler ออกทาง fireEvent แต่รายงานผ่าน window 'error'
    // จึงต้องดักที่นั่น ไม่งั้นเทสต์นี้ผ่านทั้งที่ไม่ได้ดัก error
    const uncaught = [];
    const onError = (event) => { uncaught.push(event.error || event.message); event.preventDefault(); };
    window.addEventListener('error', onError);
    try {
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
      render(<CreatedLoginPanel createdLogin={created} onClose={() => {}} />);
      fireEvent.click(screen.getByRole('button', { name: 'คัดลอก' }));
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: () => { throw new Error('denied'); } },
        configurable: true,
      });
      fireEvent.click(screen.getByRole('button', { name: 'คัดลอก' }));
    } finally {
      window.removeEventListener('error', onError);
    }
    expect(uncaught).toEqual([]);
    expect(screen.getByText('somchai.j')).toBeTruthy();
  });

  it('ปุ่มปิดเรียก onClose', () => {
    const onClose = vi.fn();
    render(<CreatedLoginPanel createdLogin={created} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'ปิด' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

// ---------- CreateLoginPanel ----------
describe('CreateLoginPanel', () => {
  const props = () => ({
    user: { full_name: 'สมชาย ใจดี' },
    username: 'somchai.j',
    password: 'Temp1234',
    creating: false,
    error: '',
    onUsernameChange: vi.fn(),
    onPasswordChange: vi.fn(),
    onSubmit: vi.fn((e) => e.preventDefault()),
    onCancel: vi.fn(),
  });

  it('ไม่มีผู้ใช้ = ไม่แสดงอะไร', () => {
    const { container } = render(<CreateLoginPanel {...props()} user={null} />);
    expect(container.innerHTML).toBe('');
  });

  it('แสดงชื่อและค่าปัจจุบันของช่อง และส่งค่าที่พิมพ์ออกไปให้หน้าแม่ (ไม่ใช่ event)', () => {
    const p = props();
    render(<CreateLoginPanel {...p} />);
    expect(screen.getByText('สมชาย ใจดี')).toBeTruthy();
    const u = screen.getByLabelText(/Username/);
    const pw = screen.getByLabelText('รหัสผ่านชั่วคราว');
    expect(u.value).toBe('somchai.j');
    expect(pw.value).toBe('Temp1234');
    fireEvent.change(u, { target: { value: 'new.user' } });
    expect(p.onUsernameChange).toHaveBeenCalledWith('new.user');
    fireEvent.change(pw, { target: { value: 'Another99' } });
    expect(p.onPasswordChange).toHaveBeenCalledWith('Another99');
  });

  it('ข้อจำกัดช่อง: username 3-40 ตัว รหัสผ่าน 8-72 ตัว และบังคับกรอก', () => {
    render(<CreateLoginPanel {...props()} />);
    const u = screen.getByLabelText(/Username/);
    const pw = screen.getByLabelText('รหัสผ่านชั่วคราว');
    expect([u.minLength, u.maxLength, u.required]).toEqual([3, 40, true]);
    expect([pw.minLength, pw.maxLength, pw.required]).toEqual([8, 72, true]);
  });

  it('สุ่มรหัสใหม่ได้ข้อความ 16 ตัวและส่งให้หน้าแม่', () => {
    const p = props();
    render(<CreateLoginPanel {...p} />);
    fireEvent.click(screen.getByRole('button', { name: 'สุ่มรหัสใหม่' }));
    const arg = p.onPasswordChange.mock.calls[0][0];
    expect(typeof arg).toBe('string');
    expect(arg).toHaveLength(16);
  });

  it('ส่งฟอร์ม/ยกเลิกเรียกตัวจัดการถูกตัว และแสดง error เมื่อมี', () => {
    const p = props();
    const { rerender } = render(<CreateLoginPanel {...p} />);
    expect(document.querySelector('.error-message')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'สร้างบัญชี Login' }));
    expect(p.onSubmit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(p.onCancel).toHaveBeenCalledTimes(1);
    rerender(<CreateLoginPanel {...p} error="Username ซ้ำ" />);
    expect(document.querySelector('.error-message').textContent).toBe('Username ซ้ำ');
  });

  it('ระหว่างสร้างบัญชี: ปุ่มทั้งสามถูกปิดและข้อความเปลี่ยน', () => {
    render(<CreateLoginPanel {...props()} creating />);
    expect(screen.getByRole('button', { name: 'กำลังสร้าง...' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'สุ่มรหัสใหม่' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'ยกเลิก' }).disabled).toBe(true);
  });
});

// ---------- PasswordPanel ----------
describe('PasswordPanel', () => {
  const props = () => ({
    user: { full_name: 'สมชาย ใจดี', login_username: 'somchai.j' },
    password: '',
    saving: false,
    onPasswordChange: vi.fn(),
    onSubmit: vi.fn((e) => e.preventDefault()),
    onCancel: vi.fn(),
  });

  it('ไม่มีผู้ใช้ = ไม่แสดงอะไร', () => {
    const { container } = render(<PasswordPanel {...props()} user={null} />);
    expect(container.innerHTML).toBe('');
  });

  it('แสดงชื่อและ Username ที่ใช้เข้าสู่ระบบ ถ้ายังไม่มีให้บอกวิธีแก้', () => {
    const { rerender } = render(<PasswordPanel {...props()} />);
    expect(screen.getByText('สมชาย ใจดี')).toBeTruthy();
    expect(screen.getByText('somchai.j').tagName).toBe('STRONG');
    rerender(<PasswordPanel {...props()} user={{ full_name: 'สมชาย ใจดี', login_username: '' }} />);
    expect(screen.getByText(/ยังไม่ได้ตั้ง \(กรุณาแก้ไขและกำหนด Username ก่อน\)/)).toBeTruthy();
  });

  it('ช่องรหัสผ่านส่งค่าที่พิมพ์ให้หน้าแม่ และมีข้อจำกัด 8-72 ตัว', () => {
    const p = props();
    render(<PasswordPanel {...p} password="abc" />);
    const pw = screen.getByLabelText('รหัสผ่านใหม่');
    expect(pw.value).toBe('abc');
    expect([pw.minLength, pw.maxLength, pw.required]).toEqual([8, 72, true]);
    fireEvent.change(pw, { target: { value: 'NewPass123' } });
    expect(p.onPasswordChange).toHaveBeenCalledWith('NewPass123');
  });

  it('ปุ่มสร้างอัตโนมัติส่งรหัส 16 ตัวให้หน้าแม่', () => {
    const p = props();
    render(<PasswordPanel {...p} />);
    fireEvent.click(screen.getByRole('button', { name: 'สร้างรหัสผ่านชั่วคราวอัตโนมัติ' }));
    expect(p.onPasswordChange.mock.calls[0][0]).toHaveLength(16);
  });

  it('บันทึก/ยกเลิกเรียกตัวจัดการถูกตัว', () => {
    const p = props();
    render(<PasswordPanel {...p} password="Password1" />);
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกรหัสผ่าน' }));
    expect(p.onSubmit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(p.onCancel).toHaveBeenCalledTimes(1);
  });

  it('ระหว่างบันทึก: ปุ่มบันทึกและยกเลิกถูกปิด', () => {
    render(<PasswordPanel {...props()} saving />);
    expect(screen.getByRole('button', { name: 'กำลังบันทึก...' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'ยกเลิก' }).disabled).toBe(true);
  });
});
