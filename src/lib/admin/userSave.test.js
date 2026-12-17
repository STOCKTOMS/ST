import { describe, expect, it } from 'vitest';
import {
  assertUsernameAvailable,
  needsRoleChange,
  replaceDirectoryAccess,
  replaceUserAccess,
  uniqueDepartmentIds,
  updateDirectoryRow,
  updateProfileRow,
  updateUserRole,
} from './userSave.js';

// client จำลอง: บันทึกทุกคำสั่งตามลำดับ และให้ยัดผลลัพธ์/ข้อผิดพลาดต่อ "ตาราง.การกระทำ"
function fakeClient({ selects = {}, errors = {}, fn = { data: { success: true }, error: null } } = {}) {
  const log = [];
  const client = {
    log,
    from(table) {
      const done = (action, extra) => {
        log.push({ table, action, ...extra });
        return { error: errors[`${table}.${action}`] || null };
      };
      return {
        select: (cols) => ({
          eq: async (col, value) => {
            log.push({ table, action: 'select', cols, col, value });
            return { data: selects[table] ?? [], error: errors[`${table}.select`] || null };
          },
        }),
        update: (row) => ({ eq: async (col, value) => done('update', { row, col, value }) }),
        delete: () => ({ eq: async (col, value) => done('delete', { col, value }) }),
        insert: async (rows) => done('insert', { rows }),
      };
    },
    functions: {
      invoke: async (name, options) => {
        log.push({ fn: name, body: options.body });
        return fn;
      },
    },
  };
  return client;
}

describe('uniqueDepartmentIds', () => {
  it('ตัดซ้ำ ตัดค่าว่าง แปลงเป็นข้อความ รักษาลำดับ', () => {
    expect(uniqueDepartmentIds([2, '2', '', 'a', 'a', 1])).toEqual(['2', 'a', '1']);
  });
  it('รับ null/undefined ได้', () => {
    expect(uniqueDepartmentIds(null)).toEqual([]);
    expect(uniqueDepartmentIds(undefined)).toEqual([]);
  });
});

describe('needsRoleChange', () => {
  it('ยังไม่มีบทบาทเลย → ต้องเปลี่ยน', () => {
    expect(needsRoleChange([], 'requester')).toBe(true);
  });
  it('มีบทบาทเดียวตรงกับที่เลือก → ไม่ต้องเปลี่ยน', () => {
    expect(needsRoleChange(['approver'], 'approver')).toBe(false);
  });
  it('มีบทบาทเดียวแต่ไม่ตรง → ต้องเปลี่ยน', () => {
    expect(needsRoleChange(['approver'], 'requester')).toBe(true);
  });
  it('มีหลายบทบาท → ต้องเปลี่ยน (ให้เหลือบทบาทเดียว)', () => {
    expect(needsRoleChange(['approver', 'requester'], 'approver')).toBe(true);
  });
  it('นับเฉพาะบทบาทที่ยังใช้ ไม่นับบทบาทที่เลิกใช้', () => {
    // ใช้บทบาทที่เลิกใช้จริงจาก RETIRED_ROLES เพื่อไม่ผูกกับชื่อใดชื่อหนึ่ง
    return import('./userHelpers.js').then(({ RETIRED_ROLES }) => {
      const retired = RETIRED_ROLES[0];
      expect(needsRoleChange([retired, 'approver'], 'approver')).toBe(false);
      expect(needsRoleChange([retired], 'approver')).toBe(true);
    });
  });
});

describe('assertUsernameAvailable', () => {
  const editing = { user_id: 'u1', directory_id: 7 };
  it('ผ่านเมื่อไม่มีใครใช้', async () => {
    await expect(assertUsernameAvailable(fakeClient(), 'a.b', editing)).resolves.toBeUndefined();
  });
  it('ผ่านเมื่อซ้ำกับตัวเอง (โปรไฟล์และทะเบียน, id ต่างชนิดกันได้)', async () => {
    const client = fakeClient({ selects: { profiles: [{ user_id: 'u1' }], employee_directory: [{ id: '7' }] } });
    await expect(assertUsernameAvailable(client, 'a.b', editing)).resolves.toBeUndefined();
  });
  it('ซ้ำกับบัญชี Login อื่น → throw และไม่ตรวจทะเบียนต่อ', async () => {
    const client = fakeClient({ selects: { profiles: [{ user_id: 'u2' }] } });
    await expect(assertUsernameAvailable(client, 'a.b', editing)).rejects.toThrow('Username นี้ถูกใช้กับบัญชี Login อื่นแล้ว');
    expect(client.log.some((c) => c.table === 'employee_directory')).toBe(false);
  });
  it('ซ้ำกับทะเบียนอื่น → throw', async () => {
    const client = fakeClient({ selects: { employee_directory: [{ id: 8 }] } });
    await expect(assertUsernameAvailable(client, 'a.b', editing)).rejects.toThrow('Username นี้ถูกใช้ในทะเบียนพนักงานแล้ว');
  });
  it('แถวทะเบียนไม่มี directory_id ของตัวเอง → ทุกแถวถือว่าเป็นของคนอื่น', async () => {
    const client = fakeClient({ selects: { employee_directory: [{ id: 1 }] } });
    await expect(assertUsernameAvailable(client, 'a.b', { user_id: 'u1' })).rejects.toThrow('ทะเบียนพนักงาน');
  });
  it('คิวรีพลาด → throw ข้อผิดพลาดนั้นเอง', async () => {
    const boom = new Error('rls');
    await expect(assertUsernameAvailable(fakeClient({ errors: { 'profiles.select': boom } }), 'a.b', editing)).rejects.toBe(boom);
    await expect(assertUsernameAvailable(fakeClient({ errors: { 'employee_directory.select': boom } }), 'a.b', editing)).rejects.toBe(boom);
  });
});

describe('updateDirectoryRow / updateProfileRow', () => {
  it('ทะเบียน: เขียนครบทุกคอลัมน์ รวม role และแปลงค่าว่างเป็น null', async () => {
    const client = fakeClient();
    await updateDirectoryRow(client, 7, { fullName: 'ก ข', username: 'k.k', departmentId: '', position: '', role: 'approver' });
    expect(client.log).toEqual([{
      table: 'employee_directory', action: 'update', col: 'id', value: 7,
      row: { full_name: 'ก ข', username: 'k.k', department_id: null, position: null, role: 'approver' },
    }]);
  });
  it('โปรไฟล์: ไม่เขียน role และกรองด้วย user_id', async () => {
    const client = fakeClient();
    await updateProfileRow(client, 'u1', { fullName: 'ก ข', username: 'k.k', departmentId: 'd1', position: 'ช่าง', role: 'approver' });
    expect(client.log).toEqual([{
      table: 'profiles', action: 'update', col: 'user_id', value: 'u1',
      row: { full_name: 'ก ข', username: 'k.k', department_id: 'd1', position: 'ช่าง' },
    }]);
  });
  it('พลาดแล้ว throw', async () => {
    const boom = new Error('x');
    await expect(updateDirectoryRow(fakeClient({ errors: { 'employee_directory.update': boom } }), 1, {})).rejects.toBe(boom);
    await expect(updateProfileRow(fakeClient({ errors: { 'profiles.update': boom } }), 'u', {})).rejects.toBe(boom);
  });
});

describe('replaceDirectoryAccess / replaceUserAccess', () => {
  it('ลบก่อนแล้วใส่ใหม่ตามลำดับ (ตัดซ้ำ)', async () => {
    const a = fakeClient();
    await replaceDirectoryAccess(a, 7, ['1', 1, '2']);
    expect(a.log.map((c) => `${c.table}.${c.action}`)).toEqual([
      'employee_directory_department_access.delete', 'employee_directory_department_access.insert',
    ]);
    expect(a.log[0]).toMatchObject({ col: 'directory_id', value: 7 });
    expect(a.log[1].rows).toEqual([{ directory_id: 7, department_id: '1' }, { directory_id: 7, department_id: '2' }]);

    const b = fakeClient();
    await replaceUserAccess(b, 'u1', ['3']);
    expect(b.log[0]).toMatchObject({ table: 'employee_department_access', action: 'delete', col: 'user_id', value: 'u1' });
    expect(b.log[1].rows).toEqual([{ user_id: 'u1', department_id: '3' }]);
  });
  it('ไม่เลือกแผนกเลย → ลบอย่างเดียว ไม่ insert', async () => {
    const c = fakeClient();
    await replaceUserAccess(c, 'u1', []);
    expect(c.log.map((x) => x.action)).toEqual(['delete']);
  });
  it('ลบพลาด → หยุดไม่ insert, insert พลาด → throw', async () => {
    const boom = new Error('x');
    const c = fakeClient({ errors: { 'employee_department_access.delete': boom } });
    await expect(replaceUserAccess(c, 'u1', ['1'])).rejects.toBe(boom);
    expect(c.log.map((x) => x.action)).toEqual(['delete']);
    await expect(replaceUserAccess(fakeClient({ errors: { 'employee_department_access.insert': boom } }), 'u1', ['1'])).rejects.toBe(boom);
    await expect(replaceDirectoryAccess(fakeClient({ errors: { 'employee_directory_department_access.insert': boom } }), 1, ['1'])).rejects.toBe(boom);
  });
});

describe('updateUserRole', () => {
  it('เรียก admin-manage-user ด้วย update_role', async () => {
    const c = fakeClient();
    await updateUserRole(c, 'u1', 'approver');
    expect(c.log).toEqual([{ fn: 'admin-manage-user', body: { action: 'update_role', user_id: 'u1', new_role: 'approver' } }]);
  });
  it('ข้อความเมื่อฟังก์ชันตอบ success เป็น false (error > message > ค่าเริ่มต้น)', async () => {
    await expect(updateUserRole(fakeClient({ fn: { data: { success: false, error: 'E', message: 'M' }, error: null } }), 'u', 'r')).rejects.toThrow('E');
    await expect(updateUserRole(fakeClient({ fn: { data: { success: false, message: 'M' }, error: null } }), 'u', 'r')).rejects.toThrow('M');
    await expect(updateUserRole(fakeClient({ fn: { data: null, error: null } }), 'u', 'r')).rejects.toThrow('ไม่สามารถเปลี่ยนบทบาทได้');
  });
  it('ฟังก์ชันพลาดโดยไม่มีรายละเอียด → ข้อความเวอร์ชันเก่าไม่รองรับ update_role', async () => {
    await expect(updateUserRole(fakeClient({ fn: { data: null, error: new Error('x') } }), 'u', 'r'))
      .rejects.toThrow('ยังไม่รองรับ action update_role');
  });
});
