import { describe, expect, it } from 'vitest';
import {
  mergePeople,
  makeRowRoles,
  filterPeople,
  countByDepartment,
  countByRole,
  buildDepartmentFilterOptions,
  getDisplayName,
  getPosition,
  isUserActive,
} from './peopleView.js';

const users = [
  { user_id: 'u1', full_name: 'สมชาย ใจดี', employee_code: 'E001', username: 'somchai', department_id: 1, is_active: true },
  { user_id: 'u2', full_name: '', employee_code: 'E002', department_id: null, is_active: false },
];
const directory = [
  { id: 'd1', employee_code: 'E001', full_name: 'สมชาย ใจดี', position: 'ช่าง', department_id: 1, role: 'requester' },
  { id: 'd2', employee_code: 'E002', full_name: 'สมหญิง รักงาน', position: 'หัวหน้า', department_id: 2 },
  { id: 'd3', employee_code: 'E003', full_name: 'มานะ ทำดี', department_id: 2, is_active: false },
  // รหัสซ้ำ 2 รายการ = ไม่จับคู่อัตโนมัติ
  { id: 'd4', employee_code: 'E009', full_name: 'ซ้ำ หนึ่ง' },
  { id: 'd5', employee_code: 'E009', full_name: 'ซ้ำ สอง' },
];

describe('mergePeople', () => {
  const { combinedUsers, directoryOnlyUsers, allPeople } = mergePeople(users, directory);

  it('จับคู่บัญชีกับทะเบียนด้วย employee_code และเติมค่าที่ขาดจากทะเบียน', () => {
    expect(combinedUsers[0].directory_id).toBe('d1');
    expect(combinedUsers[0].position).toBe('ช่าง');
    expect(combinedUsers[1].full_name).toBe('สมหญิง รักงาน');
    expect(combinedUsers[1].department_id).toBe(2);
    expect(combinedUsers[1].role).toBe('requester');
    expect(combinedUsers[0].login_username).toBe('somchai');
    expect(combinedUsers.every((u) => u.isDirectoryOnly === false)).toBe(true);
  });

  it('คนที่อยู่ในทะเบียนแต่ไม่มีบัญชีเป็น isDirectoryOnly (รวมรหัสซ้ำที่จับคู่ไม่ได้)', () => {
    expect(directoryOnlyUsers.map((u) => u.directory_id)).toEqual(['d3', 'd4', 'd5']);
    expect(directoryOnlyUsers.every((u) => u.isDirectoryOnly && u.user_id === null)).toBe(true);
    expect(directoryOnlyUsers[0].is_active).toBe(false);
    expect(directoryOnlyUsers[0].department_ids).toEqual(['2']);
    expect(allPeople).toHaveLength(5);
  });

  it('รับรายการว่าง', () => {
    expect(mergePeople([], []).allPeople).toEqual([]);
  });
});

describe('filterPeople', () => {
  const { allPeople } = mergePeople(users, directory);
  const rolesByUser = { u1: ['admin'], u2: ['approver', 'store_head'] };
  const getVisibleRoles = (id) => rolesByUser[id] || [];
  const getRowRoles = makeRowRoles(getVisibleRoles);
  const getDepartmentName = (id) => ({ 1: 'ซ่อมบำรุง', 2: 'คลัง' }[id] || '-');
  const base = { search: '', statusFilter: 'all', departmentFilter: 'all', roleFilter: 'all', getRowRoles, getDepartmentName };
  const names = (list) => list.map((p) => getDisplayName(p));

  it('ไม่กรอง = ทุกคน', () => {
    expect(filterPeople(allPeople, base)).toHaveLength(5);
  });

  it('ค้นหาตามชื่อ ตำแหน่ง แผนก และสถานะบัญชี', () => {
    expect(names(filterPeople(allPeople, { ...base, search: 'สมชาย' }))).toEqual(['สมชาย ใจดี']);
    expect(names(filterPeople(allPeople, { ...base, search: 'ซ่อมบำรุง' }))).toEqual(['สมชาย ใจดี']);
    expect(filterPeople(allPeople, { ...base, search: 'ยังไม่มีบัญชี' })).toHaveLength(3);
  });

  it('กรองสถานะ แผนก (รวม none) และบทบาท (รวม none)', () => {
    expect(names(filterPeople(allPeople, { ...base, statusFilter: 'inactive' })).sort())
      .toEqual(['มานะ ทำดี', 'สมหญิง รักงาน'].sort());
    expect(filterPeople(allPeople, { ...base, departmentFilter: '2' })).toHaveLength(2);
    expect(filterPeople(allPeople, { ...base, departmentFilter: 'none' })).toHaveLength(2);
    expect(names(filterPeople(allPeople, { ...base, roleFilter: 'admin' }))).toEqual(['สมชาย ใจดี']);
    // คนไม่มีบัญชีใช้ role จากทะเบียน (ค่าเริ่มต้น requester) จึงไม่มีใครไม่มีบทบาท
    expect(filterPeople(allPeople, { ...base, roleFilter: 'none' })).toHaveLength(0);
  });

  it('ตัดบทบาทที่เลิกใช้ออกจากแถวที่ไม่มีบัญชี', () => {
    const rowRoles = makeRowRoles(() => []);
    expect(rowRoles({ user_id: null, role: 'storekeeper' })).toEqual([]);
    expect(rowRoles({ user_id: null, role: 'approver' })).toEqual(['approver']);
    expect(rowRoles({ user_id: null })).toEqual([]);
  });
});

describe('นับและตัวเลือกแผนก', () => {
  const { allPeople } = mergePeople(users, directory);

  it('countByDepartment แยกคนไม่มีแผนก', () => {
    const { departmentCounts, noDepartmentCount } = countByDepartment([
      { department_id: 1 }, { department_id: '1' }, { department_id: 2 }, { department_id: null },
    ]);
    expect(departmentCounts).toEqual({ 1: 2, 2: 1 });
    expect(noDepartmentCount).toBe(1);
    expect(countByDepartment(allPeople).noDepartmentCount).toBe(2);
  });

  it('countByRole นับซ้ำได้เมื่อหลายบทบาท และแยกคนไม่มีบทบาท', () => {
    const people = [
      { user_id: 'a' }, { user_id: 'b' }, { user_id: 'c' }, { user_id: null, role: 'requester' }, { user_id: null },
    ];
    const roles = { a: ['admin', 'approver'], b: ['approver'], c: [] };
    const { roleCounts, noRoleCount } = countByRole(people, (id) => roles[id] || []);
    expect(roleCounts).toEqual({ admin: 1, approver: 2, requester: 1 });
    expect(noRoleCount).toBe(2);
  });

  it('buildDepartmentFilterOptions ซ่อนแผนกที่ปิดและไม่มีคน เรียงตามชื่อไทย', () => {
    const departments = [
      { id: 1, name: 'ผลิต', is_active: true },
      { id: 2, name: 'คลัง', is_active: false },
      { id: 3, name: 'ธุรการ', is_active: false },
      { id: 4, name: 'ซ่อมบำรุง' },
    ];
    const out = buildDepartmentFilterOptions(departments, { 2: 3 });
    expect(out.map((d) => d.id)).toEqual([2, 4, 1]);
  });
});

describe('ตัวช่วยเล็ก', () => {
  it('getDisplayName / getPosition / isUserActive', () => {
    expect(getDisplayName({ name: 'x' })).toBe('x');
    expect(getDisplayName({})).toBe('-');
    expect(getPosition({ job_title: 'ช่าง' })).toBe('ช่าง');
    expect(getPosition({})).toBe('-');
    expect(isUserActive({})).toBe(true);
    expect(isUserActive({ is_active: false })).toBe(false);
  });
});
