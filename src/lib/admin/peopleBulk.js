// แก้บทบาท/แผนกทีละหลายคน ใช้คำสั่งบันทึกและ Edge Function ชุดเดียวกับการแก้ทีละคน
import { updateUserRole, needsRoleChange, uniqueDepartmentIds } from './userSave.js';
import { getDisplayName } from './peopleView.js';

export const personKey = (p) => p.user_id || `directory-${p.directory_id}`;

export const BULK_ACTIONS = [
  { value: 'addDept', label: 'เพิ่มสิทธิ์แผนก' },
  { value: 'removeDept', label: 'ถอนสิทธิ์แผนก' },
  { value: 'primaryDept', label: 'ตั้งแผนกหลัก' },
  { value: 'role', label: 'เปลี่ยนบทบาท (แทนที่บทบาทเดิม)' },
];

// คืนเหตุผลที่ต้องข้าม หรือ '' ถ้าทำได้
export function skipReason(p, action, value, { currentUserId, getUserRoles }) {
  const current = uniqueDepartmentIds([...(p.department_ids || []), p.department_id].filter(Boolean));
  if (action === 'role') {
    if (p.user_id && p.user_id === currentUserId) return 'บัญชีของตนเอง';
    const roles = p.user_id ? getUserRoles(p.user_id) : [p.role];
    if (roles.includes('admin')) return 'ผู้ดูแลระบบ ต้องแก้ทีละคน';
  }
  if (action === 'addDept' && current.includes(String(value))) return 'มีสิทธิ์แผนกนี้แล้ว';
  if (action === 'removeDept') {
    if (String(p.department_id) === String(value)) return 'เป็นแผนกหลัก';
    if (!current.includes(String(value))) return 'ไม่มีสิทธิ์แผนกนี้';
  }
  return '';
}

// แก้เฉพาะแถวที่เปลี่ยน โดยอ่านสิทธิ์ล่าสุดจากฐานข้อมูลก่อน
// ไม่ลบทั้งหมดแล้วใส่ใหม่ เพื่อไม่ให้สิทธิ์เดิมหายถ้าบันทึกพลาดกลางทางหรือข้อมูลบนจอเก่า
export async function changeAccess(client, p, { add = [], remove }) {
  const table = p.user_id ? 'employee_department_access' : 'employee_directory_department_access';
  const column = p.user_id ? 'user_id' : 'directory_id';
  const id = p.user_id || p.directory_id;
  if (remove) {
    const { error } = await client.from(table).delete().eq(column, id).eq('department_id', remove);
    if (error) throw error;
    return;
  }
  const { data, error } = await client.from(table).select('department_id').eq(column, id);
  if (error) throw error;
  const have = new Set((data || []).map((row) => String(row.department_id)));
  const missing = uniqueDepartmentIds(add).filter((dept) => !have.has(dept));
  if (!missing.length) return;
  const { error: insertError } = await client.from(table)
    .insert(missing.map((department_id) => ({ [column]: id, department_id })));
  if (insertError) throw insertError;
}

async function applyOne(client, p, action, value, getUserRoles) {
  const update = async (table, column, id, patch) => {
    const { error } = await client.from(table).update(patch).eq(column, id);
    if (error) throw error;
  };
  if (action === 'role') {
    if (p.user_id && needsRoleChange(getUserRoles(p.user_id), value)) await updateUserRole(client, p.user_id, value);
    if (p.directory_id) await update('employee_directory', 'id', p.directory_id, { role: value });
    return;
  }
  if (action === 'removeDept') {
    await changeAccess(client, p, { remove: value });
    return;
  }
  // รวมแผนกหลักเดิมด้วย เผื่อคนที่ยังไม่มีแถวสิทธิ์เลย
  await changeAccess(client, p, { add: [p.department_id, value].filter(Boolean) });
  if (action === 'primaryDept') {
    if (p.user_id) await update('profiles', 'user_id', p.user_id, { department_id: value });
    if (p.directory_id) await update('employee_directory', 'id', p.directory_id, { department_id: value });
  }
}

export async function applyBulk(client, people, action, value, getUserRoles) {
  let done = 0;
  const failed = [];
  for (const p of people) {
    try {
      await applyOne(client, p, action, value, getUserRoles);
      done += 1;
    } catch (err) {
      failed.push(`${getDisplayName(p)}: ${err.message || err}`);
    }
  }
  return { done, failed };
}
