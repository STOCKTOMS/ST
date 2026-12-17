// ขั้นตอนบันทึกการแก้ไขผู้ใช้/ทะเบียนพนักงานของหน้าจัดการผู้ใช้
// ย้ายจาก handleSaveEdit ใน hooks/useAdminUserActions.js คัดลอกคำสั่งฐานข้อมูลเดิมตรง ๆ ไม่เปลี่ยนลำดับ/ข้อความ
// ทุกฟังก์ชันรับ client (supabase) เป็นพารามิเตอร์แรก และ throw เมื่อขั้นตอนนั้นพลาด ให้ผู้เรียกจัดการข้อความ

import { RETIRED_ROLES, readFunctionError } from './userHelpers.js';

// id แผนกที่เลือก ตัดค่าว่าง/ซ้ำ แปลงเป็นข้อความ
export function uniqueDepartmentIds(ids) {
  return [...new Set((ids || []).map(String).filter(Boolean))];
}

// Username ต้องไม่ซ้ำกันทั้งบัญชี Login และทะเบียนพนักงานที่ยังไม่มีบัญชี
export async function assertUsernameAvailable(client, username, editingUser) {
  const { data: usernameProfiles, error: usernameProfileError } = await client
    .from('profiles').select('user_id').eq('username', username);
  if (usernameProfileError) throw usernameProfileError;
  if ((usernameProfiles || []).some((row) => row.user_id !== editingUser.user_id)) {
    throw new Error('Username นี้ถูกใช้กับบัญชี Login อื่นแล้ว');
  }
  const { data: usernameDirectory, error: usernameDirectoryError } = await client
    .from('employee_directory').select('id').eq('username', username);
  if (usernameDirectoryError) throw usernameDirectoryError;
  if ((usernameDirectory || []).some((row) => String(row.id) !== String(editingUser.directory_id || ''))) {
    throw new Error('Username นี้ถูกใช้ในทะเบียนพนักงานแล้ว');
  }
}

// อัปเดตแถวทะเบียนพนักงาน (employee_directory)
export async function updateDirectoryRow(client, directoryId, { fullName, username, departmentId, position, role }) {
  const { error } = await client
    .from('employee_directory')
    .update({
      full_name: fullName,
      username,
      department_id: departmentId || null,
      position: position || null,
      role,
    })
    .eq('id', directoryId);
  if (error) throw error;
}

// แทนที่สิทธิ์หลายแผนกของทะเบียนพนักงาน (ลบทั้งหมดแล้วใส่ใหม่)
export async function replaceDirectoryAccess(client, directoryId, departmentIds) {
  const selected = uniqueDepartmentIds(departmentIds);
  const { error: deleteError } = await client
    .from('employee_directory_department_access')
    .delete()
    .eq('directory_id', directoryId);
  if (deleteError) throw deleteError;
  if (selected.length) {
    const { error: insertError } = await client
      .from('employee_directory_department_access')
      .insert(selected.map((department_id) => ({ directory_id: directoryId, department_id })));
    if (insertError) throw insertError;
  }
}

// อัปเดตโปรไฟล์ของบัญชี Login
export async function updateProfileRow(client, userId, { fullName, username, departmentId, position }) {
  const { error } = await client
    .from('profiles')
    .update({
      full_name: fullName,
      username,
      department_id: departmentId || null,
      position: position || null,
    })
    .eq('user_id', userId);
  if (error) throw error;
}

// แทนที่สิทธิ์หลายแผนกของบัญชี Login (ลบทั้งหมดแล้วใส่ใหม่)
export async function replaceUserAccess(client, userId, departmentIds) {
  const selected = uniqueDepartmentIds(departmentIds);
  const { error: deleteError } = await client
    .from('employee_department_access')
    .delete()
    .eq('user_id', userId);
  if (deleteError) throw deleteError;
  if (selected.length) {
    const { error: insertError } = await client
      .from('employee_department_access')
      .insert(selected.map((department_id) => ({ user_id: userId, department_id })));
    if (insertError) throw insertError;
  }
}

// ต้องเปลี่ยนบทบาทหรือไม่: ยังไม่มีบทบาท, มีไม่เท่ากับ 1 บทบาท (ไม่นับบทบาทที่เลิกใช้), หรือไม่ตรงกับที่เลือก
export function needsRoleChange(currentRoles, newRole) {
  const visibleRoles = currentRoles.filter((role) => !RETIRED_ROLES.includes(role));
  return currentRoles.length === 0 || visibleRoles.length !== 1 || visibleRoles[0] !== newRole;
}

// เปลี่ยนบทบาทผ่าน Edge Function เพื่อให้เซิร์ฟเวอร์ตรวจสอบสิทธิ์
export async function updateUserRole(client, userId, newRole) {
  const { data: roleResult, error: roleFunctionError } =
    await client.functions.invoke('admin-manage-user', {
      body: { action: 'update_role', user_id: userId, new_role: newRole },
    });
  if (roleFunctionError) {
    const detail = await readFunctionError(roleFunctionError);
    throw new Error(
      detail
        ? `เปลี่ยนบทบาทไม่สำเร็จ (${detail})`
        : 'เปลี่ยนบทบาทไม่สำเร็จ: Edge Function admin-manage-user ยังไม่รองรับ action update_role'
    );
  }
  if (!roleResult?.success) {
    throw new Error(roleResult?.error || roleResult?.message || 'ไม่สามารถเปลี่ยนบทบาทได้');
  }
}
