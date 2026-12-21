// ตรรกะรวมทะเบียนพนักงานกับบัญชีผู้ใช้ + กรอง + นับ ของหน้าจัดการผู้ใช้
// (ย้ายมาจาก pages/admin/AdminUsers.jsx ไม่เปลี่ยนตรรกะ)
import { ROLE_LABELS, RETIRED_ROLES, makeDefaultUsername } from './userHelpers.js';
import { matchesAllTerms } from '../stock/textSearch.js';

export function getDisplayName(profile) {
  return profile.full_name || profile.name || profile.user_id || '-';
}

export function getPosition(profile) {
  return profile.position || profile.job_title || '-';
}

export function isUserActive(profile) {
  // รองรับกรณีข้อมูลเก่าที่ยังไม่มีค่า is_active:
  // จะไม่แสดงว่าปิดใช้งาน เว้นแต่ฐานข้อมูลระบุ false ชัดเจน
  return profile.is_active !== false;
}

// รวมบัญชีผู้ใช้กับทะเบียนพนักงาน (จับคู่ด้วย employee_code เท่านั้น เพื่อไม่รวมคนชื่อเหมือนกัน)
export function mergePeople(users, employeeDirectory) {
  const directoryByCode = new Map();
  employeeDirectory.forEach((employee) => {
    const code = String(employee.employee_code || '').trim().toLowerCase();
    if (code) directoryByCode.set(code, [...(directoryByCode.get(code) || []), employee]);
  });
  const matchedDirectoryIds = new Set();
  const combinedUsers = users.map((profile) => {
    const code = String(profile.employee_code || '').trim().toLowerCase();
    const matches = code ? directoryByCode.get(code) || [] : [];
    const directoryRecord = matches.length === 1 ? matches[0] : null;
    if (directoryRecord) matchedDirectoryIds.add(directoryRecord.id);
    return {
      ...profile,
      full_name: profile.full_name || directoryRecord?.full_name || profile.name || '',
      username: (profile.username && profile.username !== profile.employee_code) ? profile.username : makeDefaultUsername(profile.full_name || directoryRecord?.full_name || profile.name || '', profile.employee_code || directoryRecord?.employee_code),
      department_id: profile.department_id || directoryRecord?.department_id || null,
      position: profile.position || directoryRecord?.position || '',
      role: profile.role || directoryRecord?.role || 'requester',
      directoryRecord,
      // Username ที่เก็บจริงในตาราง profiles = ค่าเดียวที่ใช้ล็อกอินได้ (ค่า username ด้านบนอาจเป็นชื่อที่ระบบแนะนำ)
      login_username: String(profile.username || '').trim(),
      directory_username: String(directoryRecord?.username || '').trim().toLowerCase(),
      directory_id: directoryRecord?.id || null,
      isDirectoryOnly: false,
    };
  });
  const directoryOnlyUsers = employeeDirectory
    .filter((employee) => !matchedDirectoryIds.has(employee.id))
    .map((employee) => ({
      user_id: null,
      full_name: employee.full_name || `${employee.first_name || ''} ${employee.last_name || ''}`.trim(),
      username: (employee.username && employee.username !== employee.employee_code) ? employee.username : makeDefaultUsername(employee.full_name || `${employee.first_name || ''} ${employee.last_name || ''}`, employee.employee_code),
      department_id: employee.department_id || null,
      department_ids: employee.department_ids?.length ? employee.department_ids : (employee.department_id ? [String(employee.department_id)] : []),
      position: employee.position || '',
      is_active: employee.is_active !== false,
      role: employee.role || 'requester',
      directoryRecord: employee,
      directory_id: employee.id,
      isDirectoryOnly: true,
    }));
  return { combinedUsers, directoryOnlyUsers, allPeople: [...combinedUsers, ...directoryOnlyUsers] };
}

// บทบาทที่แสดงในแถว: มีบัญชี = ตามตาราง roles, ไม่มีบัญชี = บทบาทจากทะเบียน
export function makeRowRoles(getVisibleRoles) {
  return (person) => person.user_id
    ? getVisibleRoles(person.user_id)
    : (person.role && !RETIRED_ROLES.includes(person.role) ? [person.role] : []);
}

export function filterPeople(allPeople, { search, statusFilter, departmentFilter, roleFilter, getRowRoles, getDepartmentName }) {
  const normalizedSearch = search.trim().toLowerCase();
  return allPeople.filter((profile) => {
    const userRoles = getRowRoles(profile)
      .map((role) => ROLE_LABELS[role] || role)
      .join(' ');
    const values = [
      getDisplayName(profile),
      profile.username || profile.employee_code || '',
      profile.login_username || '',
      profile.employee_code || profile.directoryRecord?.employee_code || '',
      getPosition(profile),
      getDepartmentName(profile.department_id),
      userRoles,
      profile.isDirectoryOnly ? 'ยังไม่มีบัญชี login' : 'มีบัญชี login',
      isUserActive(profile) ? 'เปิดใช้งาน ใช้งานอยู่ active' : 'ปิดใช้งาน ไม่ใช้งาน inactive',
    ];
    const matchesSearch = matchesAllTerms(values, normalizedSearch);
    const matchesStatus = statusFilter === 'all' ||
      (statusFilter === 'active' && isUserActive(profile)) ||
      (statusFilter === 'inactive' && !isUserActive(profile));
    const matchesDepartment = departmentFilter === 'all' ||
      (departmentFilter === 'none' && !profile.department_id) ||
      String(profile.department_id) === departmentFilter;
    const profileRoles = getRowRoles(profile);
    const matchesRole = roleFilter === 'all' ||
      (roleFilter === 'none' && profileRoles.length === 0) ||
      profileRoles.includes(roleFilter);
    return matchesSearch && matchesStatus && matchesDepartment && matchesRole;
  });
}

// จำนวนผู้ใช้งานในแต่ละแผนก (นับจากผู้ใช้ทั้งหมด) ไว้แสดงในตัวเลือก
export function countByDepartment(allPeople) {
  const departmentCounts = {};
  let noDepartmentCount = 0;
  allPeople.forEach((profile) => {
    if (!profile.department_id) {
      noDepartmentCount += 1;
    } else {
      const key = String(profile.department_id);
      departmentCounts[key] = (departmentCounts[key] || 0) + 1;
    }
  });
  return { departmentCounts, noDepartmentCount };
}

// จำนวนผู้ใช้งานในแต่ละบทบาท (ผู้ใช้ 1 คนอาจมีหลายบทบาท จึงนับซ้ำได้)
// หมายเหตุ: คนที่ไม่มีบัญชีใช้ role จากทะเบียนตรงๆ (ไม่กรอง RETIRED_ROLES) ตามโค้ดเดิม
export function countByRole(allPeople, getVisibleRoles) {
  const roleCounts = {};
  let noRoleCount = 0;
  allPeople.forEach((profile) => {
    const profileRoles = profile.user_id ? getVisibleRoles(profile.user_id) : (profile.role ? [profile.role] : []);
    if (profileRoles.length === 0) {
      noRoleCount += 1;
    } else {
      profileRoles.forEach((role) => {
        roleCounts[role] = (roleCounts[role] || 0) + 1;
      });
    }
  });
  return { roleCounts, noRoleCount };
}

export function buildDepartmentFilterOptions(departments, departmentCounts) {
  return [...departments]
    .filter((department) => department.is_active !== false || departmentCounts[String(department.id)] > 0)
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'th'));
}
