// ตัวกรองด่วน "รายการที่ต้องจัดการ" และการเรียงลำดับ ของหน้าจัดการผู้ใช้
import { getDisplayName, isUserActive } from './peopleView.js';

export const getEmployeeCode = (p) => String(p.employee_code || p.directoryRecord?.employee_code || '').trim();

const nameKey = (p) => String(getDisplayName(p)).replace(/\s+/g, ' ').trim().toLowerCase();

export function makeQuickFilters(getLineLink, people = []) {
  const nameCount = new Map();
  people.forEach((p) => nameCount.set(nameKey(p), (nameCount.get(nameKey(p)) || 0) + 1));
  return [
    { key: 'all', label: 'ทั้งหมด', match: () => true },
    { key: 'noLogin', label: 'ยังไม่มีบัญชี Login', match: (p) => isUserActive(p) && p.isDirectoryOnly },
    { key: 'noLine', label: 'ยังไม่เชื่อม LINE', match: (p) => isUserActive(p) && !p.isDirectoryOnly && !getLineLink(p.user_id) },
    { key: 'noDepartment', label: 'ไม่ระบุแผนก', match: (p) => isUserActive(p) && !p.department_id },
    { key: 'inactive', label: 'ปิดใช้งาน', match: (p) => !isUserActive(p) },
    // กลุ่มตรวจข้อมูลผิดปกติ: แสดงปุ่มเฉพาะเมื่อพบ
    { key: 'dupName', label: 'ชื่อซ้ำ', hideWhenEmpty: true, match: (p) => nameCount.get(nameKey(p)) > 1 },
    { key: 'noCode', label: 'ไม่มีรหัสพนักงาน', hideWhenEmpty: true, match: (p) => isUserActive(p) && !getEmployeeCode(p) },
    {
      key: 'usernameDiff', label: 'Username ไม่ตรงทะเบียน', hideWhenEmpty: true,
      match: (p) => !p.isDirectoryOnly && Boolean(p.directory_username)
        && p.directory_username !== String(p.login_username || '').toLowerCase(),
    },
  ];
}

export const SORT_OPTIONS = [
  { value: 'default', label: 'ลำดับเดิม' },
  { value: 'name', label: 'ชื่อ ก–ฮ' },
  { value: 'code', label: 'รหัสพนักงาน' },
  { value: 'department', label: 'แผนก แล้วตามชื่อ' },
];

const compare = (a, b) => a.localeCompare(b, 'th', { numeric: true });

export function sortPeople(people, sortBy, getDepartmentName) {
  if (sortBy === 'default') return people;
  const byName = (a, b) => compare(getDisplayName(a), getDisplayName(b));
  return [...people].sort((a, b) => {
    if (sortBy === 'code') {
      const x = getEmployeeCode(a);
      const y = getEmployeeCode(b);
      if (!x || !y) return (x ? -1 : y ? 1 : byName(a, b)); // ไม่มีรหัสไว้ท้าย
      return compare(x, y);
    }
    if (sortBy === 'department') {
      return compare(getDepartmentName(a.department_id), getDepartmentName(b.department_id)) || byName(a, b);
    }
    return byName(a, b);
  });
}
