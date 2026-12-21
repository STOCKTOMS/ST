// ตัวกรองด่วน "รายการที่ต้องจัดการ" และการเรียงลำดับ ของหน้าจัดการผู้ใช้
import { getDisplayName, isUserActive } from './peopleView.js';

export const getEmployeeCode = (p) => String(p.employee_code || p.directoryRecord?.employee_code || '').trim();

export function makeQuickFilters(getLineLink) {
  return [
    { key: 'all', label: 'ทั้งหมด', match: () => true },
    { key: 'noLogin', label: 'ยังไม่มีบัญชี Login', match: (p) => isUserActive(p) && p.isDirectoryOnly },
    { key: 'noLine', label: 'ยังไม่เชื่อม LINE', match: (p) => isUserActive(p) && !p.isDirectoryOnly && !getLineLink(p.user_id) },
    { key: 'noDepartment', label: 'ไม่ระบุแผนก', match: (p) => isUserActive(p) && !p.department_id },
    { key: 'inactive', label: 'ปิดใช้งาน', match: (p) => !isUserActive(p) },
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
