// นำเข้าพนักงานใหม่จาก Excel เข้าทะเบียน (เพิ่มอย่างเดียว ไม่แก้ไขหรือทับข้อมูลเดิม)
import { getEmployeeCode } from './peopleQuick.js';

export const IMPORT_HEADER = ['รหัสพนักงาน', 'ชื่อ-นามสกุล', 'แผนกหลัก', 'ตำแหน่ง'];
const text = (v) => String(v ?? '').trim();

export function planImport(rows, { people, departments }) {
  const head = (rows[0] || []).map(text);
  const col = IMPORT_HEADER.map((name) => head.indexOf(name));
  if (col[0] < 0 || col[1] < 0) throw new Error('ไม่พบหัวคอลัมน์ "รหัสพนักงาน" และ "ชื่อ-นามสกุล" ในแถวแรก');
  const existing = new Set(people.map((p) => getEmployeeCode(p).toLowerCase()));
  const deptByName = new Map(departments.filter((d) => d.is_active !== false).map((d) => [text(d.name).toLowerCase(), d.id]));
  const ready = [];
  const skipped = [];
  rows.slice(1).forEach((r, i) => {
    const [code, fullName, dept, position] = col.map((c) => (c < 0 ? '' : text(r[c])));
    if (!code && !fullName) return;
    const departmentId = dept ? deptByName.get(dept.toLowerCase()) : null;
    let reason = '';
    if (!code || !fullName) reason = 'ไม่มีรหัสพนักงานหรือชื่อ';
    else if (existing.has(code.toLowerCase())) reason = `รหัส ${code} มีอยู่แล้วหรือซ้ำในไฟล์`;
    else if (dept && departmentId === undefined) reason = `ไม่พบแผนก "${dept}"`;
    if (reason) { skipped.push({ line: i + 2, reason }); return; }
    existing.add(code.toLowerCase());
    const [first, ...rest] = fullName.split(/\s+/);
    ready.push({
      employee_code: code, first_name: first, last_name: rest.join(' ') || null, full_name: fullName,
      department_id: departmentId, position: position || null, role: 'requester',
    });
  });
  return { ready, skipped };
}

export async function insertEmployees(client, employees) {
  const { data, error } = await client.from('employee_directory').insert(employees).select('id, department_id');
  if (error) throw error;
  const access = data.filter((e) => e.department_id)
    .map((e) => ({ directory_id: e.id, department_id: e.department_id }));
  if (!access.length) return '';
  const { error: accessError } = await client.from('employee_directory_department_access').insert(access);
  return accessError ? `เพิ่มพนักงานแล้ว แต่บันทึกสิทธิ์แผนกไม่สำเร็จ: ${accessError.message}` : '';
}
