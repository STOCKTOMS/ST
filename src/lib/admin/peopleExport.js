// แปลงรายชื่อในหน้า "ทะเบียนพนักงานและผู้ใช้งาน" เป็นแถวสำหรับส่งออก Excel (ไม่มีรหัสผ่าน/ลายเซ็น)
import { ROLE_LABELS } from './userHelpers.js';
import { getDisplayName, isUserActive } from './peopleView.js';

export function buildPeopleExportRows(people, { getDepartmentName, getRowRoles, getLineLink }) {
  const header = ['ลำดับ', 'รหัสพนักงาน', 'ชื่อ-นามสกุล', 'Username', 'แผนกหลัก', 'แผนกที่เข้าถึง',
    'ตำแหน่ง', 'บทบาท', 'บัญชี Login', 'สถานะ', 'เชื่อม LINE'];
  const rows = people.map((p, i) => {
    const hasLogin = !p.isDirectoryOnly;
    const line = hasLogin ? getLineLink(p.user_id) : null;
    return [
      i + 1,
      String(p.employee_code || p.directoryRecord?.employee_code || ''),
      getDisplayName(p),
      // ใช้ Username ที่บันทึกจริง ไม่ใช้ชื่อที่ระบบแนะนำ
      (hasLogin ? p.login_username : p.directoryRecord?.username) || '',
      p.department_id ? getDepartmentName(p.department_id) : '',
      (p.department_ids || []).map((id) => getDepartmentName(id)).join(', '),
      p.position || p.job_title || '',
      getRowRoles(p).map((r) => ROLE_LABELS[r] || r).join(', '),
      hasLogin ? 'มีบัญชี' : 'ยังไม่มีบัญชี',
      isUserActive(p) ? 'เปิดใช้งาน' : 'ปิดใช้งาน',
      line && line.enabled !== false ? 'เชื่อมแล้ว' : 'ยังไม่เชื่อม',
    ];
  });
  return [header, ...rows];
}
