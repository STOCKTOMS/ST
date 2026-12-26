// โหลดข้อมูลของหน้าจัดการผู้ใช้: โปรไฟล์ + แผนกที่เข้าถึง + ทะเบียนพนักงาน + แผนก + บทบาท + การเชื่อม LINE
// แยกออกจาก pages/admin/AdminUsers.jsx (REV.30) ย้ายโค้ดเดิมมาตรง ๆ ไม่เปลี่ยนตรรกะ
// reload() สั่งโหลดใหม่ (แทน reloadKey เดิมในหน้า)
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/core/supabase.js';
import { fetchAllRows } from '../lib/core/fetchAll.js';
import { getErrorMessage } from '../lib/admin/userHelpers.js';

// อ่านครบทุกแถว (Supabase จำกัดต่อครั้ง) ถ้าอ่านไม่ครบให้ error ดีกว่าแสดงสิทธิ์ขาด
function readAll(table, columns, orderBy) {
  return fetchAllRows((from, to, withCount) => {
    let query = supabase.from(table).select(columns, withCount ? { count: 'exact' } : undefined);
    orderBy.forEach((column) => { query = query.order(column, { ascending: true }); });
    return query.range(from, to);
  }, { strict: true });
}

export default function useAdminUsersData() {
  const [users, setUsers] = useState([]);
  const [employeeDirectory, setEmployeeDirectory] = useState([]);
  const [employeeDirectoryError, setEmployeeDirectoryError] = useState('');
  const [departments, setDepartments] = useState([]);
  const [roles, setRoles] = useState([]);
  const [lineLinks, setLineLinks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [currentUserId, setCurrentUserId] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const loadUsers = useCallback(async () => {
     setLoading(true);
     setError('');
     try {
        const { data: sessionData, error: sessionError } =
           await supabase.auth.getUser();
        if (sessionError) throw sessionError;
        setCurrentUserId(sessionData.user?.id || '');
        const profileData = await readAll('profiles', '*', ['full_name', 'user_id']);
        const accessData = await readAll('employee_department_access', 'user_id, department_id', ['user_id', 'department_id']);
        const accessByUser = new Map();
        (accessData || []).forEach((row) => {
           const key = String(row.user_id);
           accessByUser.set(key, [...(accessByUser.get(key) || []), String(row.department_id)]);
        });
        const directoryAccessData = await readAll('employee_directory_department_access', 'directory_id, department_id', ['directory_id', 'department_id']);
        const accessByDirectory = new Map();
        (directoryAccessData || []).forEach((row) => {
           const key = String(row.directory_id);
           accessByDirectory.set(key, [...(accessByDirectory.get(key) || []), String(row.department_id)]);
        });
        const profilesWithDepartments = (profileData || []).map((profile) => ({
           ...profile,
           department_ids: accessByUser.get(String(profile.user_id))?.length
              ? accessByUser.get(String(profile.user_id))
              : (profile.department_id ? [String(profile.department_id)] : []),
        }));
        const { data: departmentData, error: departmentError } =
           await supabase
              .from('departments')
              .select('id, name, is_active')
              .order('name', { ascending: true });
        if (departmentError) throw departmentError;
        const roleData = await readAll('user_roles', 'user_id, role', ['user_id', 'role']);
        // ข้อมูลการเชื่อมต่อ LINE: ถ้าอ่านไม่ได้ (เช่น RLS) ไม่ให้ทั้งหน้าล้มเหลว
        let lineData = [];
        try {
           lineData = await readAll('line_links', 'user_id, display_name, enabled, linked_at', ['user_id']);
        } catch (lineLoadError) {
           console.error('Load line links error:', lineLoadError);
        }
        setUsers(profilesWithDepartments);
        setDepartments(departmentData || []);
        setRoles(roleData || []);
        setLineLinks(lineData || []);
        // ทะเบียนพนักงานเป็นข้อมูลแยกจากบัญชี Login จึงโหลดมาแสดงในหน้านี้อีกส่วนหนึ่ง
        let directoryData = [];
        let directoryError = null;
        try {
           directoryData = await readAll('employee_directory', 'id, employee_code, first_name, last_name, full_name, username, department_id, position, role, is_active', ['full_name', 'id']);
        } catch (err) {
           directoryError = err;
        }
        if (directoryError) {
           console.error('Load employee directory error:', directoryError);
           setEmployeeDirectoryError(directoryError.message || 'โหลดทะเบียนพนักงานไม่สำเร็จ');
           setEmployeeDirectory([]);
        } else {
           setEmployeeDirectoryError('');
           setEmployeeDirectory((directoryData || []).map((employee) => ({
              ...employee,
              department_ids: accessByDirectory.get(String(employee.id))?.length
                 ? accessByDirectory.get(String(employee.id))
                 : (employee.department_id ? [String(employee.department_id)] : []),
           })));
        }
     } catch (err) {
        console.error('Load users error:', err);
        setError(
           `โหลดข้อมูลผู้ใช้งานไม่สำเร็จ: ${
              getErrorMessage(
                 err,
                 'กรุณาตรวจสอบตารางและสิทธิ์ RLS ใน Supabase'
              )
           }`
        );
     } finally {
        setLoading(false);
     }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers, reloadKey]);

  const reload = useCallback(() => setReloadKey((value) => value + 1), []);

  return {
    users,
    employeeDirectory,
    employeeDirectoryError,
    departments,
    roles,
    lineLinks,
    loading,
    error,
    currentUserId,
    reload,
  };
}
