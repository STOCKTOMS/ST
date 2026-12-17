

import { useState } from 'react';

import { supabase } from '../../lib/core/supabase.js';
import SignatureManager from '../../components/user/SignatureManager.jsx';
import useAdminUsersData from '../../hooks/useAdminUsersData.js';
import EditUserPanel from '../../components/admin/EditUserPanel.jsx';
import CreatedLoginPanel from '../../components/admin/CreatedLoginPanel.jsx';
import CreateLoginPanel from '../../components/admin/CreateLoginPanel.jsx';
import PasswordPanel from '../../components/admin/PasswordPanel.jsx';
import UsersTable from '../../components/admin/UsersTable.jsx';
import '../../styles/admin-users.css';
import {
  getDisplayName,
  isUserActive,
  mergePeople,
  makeRowRoles,
  filterPeople,
  countByDepartment,
  countByRole,
  buildDepartmentFilterOptions,
} from '../../lib/admin/peopleView.js';



import {
  ROLE_LABELS,
  RETIRED_ROLES,
  ROLE_OPTIONS,
  makeDefaultUsername,
  getErrorMessage,
  readFunctionError,
  generateTempPassword,
} from '../../lib/admin/userHelpers.js';

export default function AdminUsers() {
   const {
      users,
      employeeDirectory,
      departments,
      roles,
      lineLinks,
      loading,
      error,
      currentUserId,
      reload,
   } = useAdminUsersData();




   





   const [search, setSearch] = useState('');

   const [statusFilter, setStatusFilter] = useState('all');

   const [departmentFilter, setDepartmentFilter] = useState('all'); // all | none | <department id>

   const [roleFilter, setRoleFilter] = useState('all'); // all | none | <role>





   const [editingUser, setEditingUser] = useState(null);
   const [signatureUser, setSignatureUser] = useState(null);

   const [editForm, setEditForm] = useState({

      full_name: '',

      username: '',


      department_id: '',

      department_ids: [],

      position: '',

      role: 'requester',

   });

   const [savingEdit, setSavingEdit] = useState(false);

   const [editMessage, setEditMessage] = useState('');

   const [editError, setEditError] = useState('');



   const [passwordUser, setPasswordUser] = useState(null);

   const [newPassword, setNewPassword] = useState('');

   const [savingPassword, setSavingPassword] = useState(false);

   const [passwordMessage, setPasswordMessage] = useState('');

   const [passwordError, setPasswordError] = useState('');
   // สร้างบัญชี Login ให้พนักงานที่มีแต่ในทะเบียน
   const [loginUser, setLoginUser] = useState(null);
   const [loginUsername, setLoginUsername] = useState('');
   const [loginPassword, setLoginPassword] = useState('');
   const [creatingLogin, setCreatingLogin] = useState(false);
   const [loginError, setLoginError] = useState('');
   const [createdLogin, setCreatedLogin] = useState(null);



   const [statusBusyUserId, setStatusBusyUserId] = useState('');

   const [statusMessage, setStatusMessage] = useState('');

   const [statusError, setStatusError] = useState('');






   function getDepartmentName(departmentId) {

      if (!departmentId) return '-';



      const department = departments.find(

         (item) => String(item.id) === String(departmentId)

      );



      return department?.name || 'ไม่พบข้อมูลแผนก';

   }



   function getUserRoles(userId) {

      return roles

         .filter((item) => String(item.user_id) === String(userId))

         .map((item) => item.role);

   }



   function getVisibleRoles(userId) {

      return getUserRoles(userId).filter((role) => !RETIRED_ROLES.includes(role));

   }



   function getLineLink(userId) {

      return lineLinks.find((item) => item.user_id === userId) || null;

   }





















   function startEdit(profile) {
      const assignedRoles = profile.user_id ? getUserRoles(profile.user_id) : [];
      const userRoles = assignedRoles.length ? assignedRoles : [profile.role].filter(Boolean);

      setEditingUser(profile);

      setEditForm({

         full_name: profile.full_name || '',

         username: (profile.username && profile.username !== profile.employee_code) ? profile.username : makeDefaultUsername(profile.full_name || profile.name || '', profile.employee_code),


         department_id: profile.department_id ? String(profile.department_id) : '',

         department_ids: (profile.department_ids?.length ? profile.department_ids : (profile.department_id ? [String(profile.department_id)] : [])).map(String),

         position: profile.position || '',

         role:

            userRoles.find((role) => !RETIRED_ROLES.includes(role)) || 'requester',

      });

      setEditMessage('');

      setEditError('');

   }



   function cancelEdit() {

      setEditingUser(null);

      setEditMessage('');

      setEditError('');

   }



   async function handleSaveEdit(event) {

      event.preventDefault();



      if (!editingUser?.user_id && !editingUser?.directory_id) {
         setEditError('ไม่พบรหัสพนักงานหรือผู้ใช้งาน');

         return;

      }



      const fullName = editForm.full_name.trim();

      const username = String(editForm.username || '').trim().toLowerCase();

      const position = editForm.position.trim();



      if (!fullName) {

         setEditError('กรุณากรอกชื่อ-นามสกุล');

         return;

      }



      if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(username)) {
         setEditError('Username ต้องมี 3-40 ตัว ใช้ a-z, 0-9, จุด ขีดกลาง หรือขีดล่าง และขึ้นต้นด้วยตัวอักษรหรือตัวเลข');
         return;
      }



      setSavingEdit(true);

      setEditMessage('');

      setEditError('');



      try {
         // Username ต้องไม่ซ้ำกันทั้งบัญชี Login และทะเบียนพนักงานที่ยังไม่มีบัญชี
         const { data: usernameProfiles, error: usernameProfileError } = await supabase
            .from('profiles').select('user_id').eq('username', username);
         if (usernameProfileError) throw usernameProfileError;
         if ((usernameProfiles || []).some((row) => row.user_id !== editingUser.user_id)) {
            throw new Error('Username นี้ถูกใช้กับบัญชี Login อื่นแล้ว');
         }
         const { data: usernameDirectory, error: usernameDirectoryError } = await supabase
            .from('employee_directory').select('id').eq('username', username);
         if (usernameDirectoryError) throw usernameDirectoryError;
         if ((usernameDirectory || []).some((row) => String(row.id) !== String(editingUser.directory_id || ''))) {
            throw new Error('Username นี้ถูกใช้ในทะเบียนพนักงานแล้ว');
         }

         if (editingUser.isDirectoryOnly) {
            const { error: directoryUpdateError } = await supabase
               .from('employee_directory')
               .update({
                  full_name: fullName,
                  username,
                  department_id: editForm.department_id || null,
                  position: position || null,
                  role: editForm.role,
               })
               .eq('id', editingUser.directory_id);
            if (directoryUpdateError) throw directoryUpdateError;
            const selectedDepartmentIds = [...new Set((editForm.department_ids || []).map(String).filter(Boolean))];
            const { error: deleteDirectoryAccessError } = await supabase
               .from('employee_directory_department_access')
               .delete()
               .eq('directory_id', editingUser.directory_id);
            if (deleteDirectoryAccessError) throw deleteDirectoryAccessError;
            if (selectedDepartmentIds.length) {
               const { error: insertDirectoryAccessError } = await supabase
                  .from('employee_directory_department_access')
                  .insert(selectedDepartmentIds.map((department_id) => ({ directory_id: editingUser.directory_id, department_id })));
               if (insertDirectoryAccessError) throw insertDirectoryAccessError;
            }
            setEditMessage('บันทึกข้อมูลทะเบียนพนักงานและสิทธิ์หลายแผนกสำเร็จ (ยังไม่มีบัญชี Login)');
            setEditingUser(null);
            reload();
            return;
         }

         const userId = editingUser.user_id;

         // บันทึกข้อมูลโปรไฟล์

         const { error: profileUpdateError } = await supabase

            .from('profiles')

            .update({

               full_name: fullName,

               username,


               department_id: editForm.department_id || null,

               position: position || null,

            })

            .eq('user_id', userId);



         if (profileUpdateError) throw profileUpdateError;

         // Sync multi-department access for this login user.
         const selectedDepartmentIds = [...new Set((editForm.department_ids || []).map(String).filter(Boolean))];
         const { error: deleteAccessError } = await supabase
            .from('employee_department_access')
            .delete()
            .eq('user_id', userId);
         if (deleteAccessError) throw deleteAccessError;
         if (selectedDepartmentIds.length) {
            const { error: insertAccessError } = await supabase
               .from('employee_department_access')
               .insert(selectedDepartmentIds.map((department_id) => ({ user_id: userId, department_id })));
            if (insertAccessError) throw insertAccessError;
         }

         // 3) บันทึกบทบาท (เฉพาะเมื่อมีการเปลี่ยน) ผ่าน Edge Function เพื่อให้เซิร์ฟเวอร์ตรวจสอบสิทธิ์

         const currentRoles = getUserRoles(userId);

         const visibleRoles = currentRoles.filter(

            (role) => !RETIRED_ROLES.includes(role)

         );

         const roleChanged =

            currentRoles.length === 0 ||

            visibleRoles.length !== 1 ||

            visibleRoles[0] !== editForm.role;



         if (roleChanged) {

            const { data: roleResult, error: roleFunctionError } =

               await supabase.functions.invoke('admin-manage-user', {

                  body: {

                     action: 'update_role',

                     user_id: userId,

                     new_role: editForm.role,

                  },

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

               throw new Error(

                  roleResult?.error || roleResult?.message || 'ไม่สามารถเปลี่ยนบทบาทได้'

               );

            }

         }




         // ซิงก์ข้อมูลพื้นฐานกลับทะเบียนพนักงานที่จับคู่ด้วย full_name
         if (editingUser.directory_id) {
            const { error: directoryUpdateError } = await supabase
               .from('employee_directory')
               .update({
                  full_name: fullName,
                  username,
                  department_id: editForm.department_id || null,
                  position: position || null,
                  role: editForm.role,
               })
               .eq('id', editingUser.directory_id);
            if (directoryUpdateError) throw directoryUpdateError;
         }

         setEditMessage('บันทึกข้อมูลผู้ใช้งานสำเร็จ');

         setEditingUser(null);

         reload();

      } catch (err) {

         console.error('Save user error:', err);

         setEditError(

            `บันทึกข้อมูลไม่สำเร็จ: ${getErrorMessage(

               err,

               'กรุณาตรวจสอบสิทธิ์ RLS ของตาราง profiles / user_roles และ Edge Function admin-manage-user'

            )}`

         );

      } finally {

         setSavingEdit(false);

      }

   }



   function startLoginCreate(profile) {
      setCreatedLogin(null);
      setLoginError('');
      setLoginUser(profile);
      setLoginUsername(String(profile.username || '').trim().toLowerCase());
      setLoginPassword(generateTempPassword());
   }

   function cancelLoginCreate() {
      setLoginUser(null);
      setLoginUsername('');
      setLoginPassword('');
      setLoginError('');
   }

   async function handleCreateLogin(event) {
      event.preventDefault();
      if (!loginUser?.directory_id) {
         setLoginError('ไม่พบรหัสพนักงานในทะเบียน');
         return;
      }
      const username = loginUsername.trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(username)) {
         setLoginError('Username ต้องมี 3-40 ตัว ใช้ a-z, 0-9, จุด ขีดกลาง หรือขีดล่าง และขึ้นต้นด้วยตัวอักษรหรือตัวเลข');
         return;
      }
      if (loginPassword.length < 8 || loginPassword.length > 72) {
         setLoginError('รหัสผ่านต้องมี 8-72 ตัวอักษร');
         return;
      }
      setCreatingLogin(true);
      setLoginError('');
      try {
         const { data, error: functionError } = await supabase.functions.invoke('admin-manage-user', {
            body: {
               action: 'create_login',
               directory_id: loginUser.directory_id,
               username,
               password: loginPassword,
            },
         });
         if (functionError) {
            const detail = await readFunctionError(functionError);
            throw new Error(detail || getErrorMessage(functionError, 'สร้างบัญชีไม่สำเร็จ'));
         }
         if (!data?.success) throw new Error(data?.error || data?.message || 'สร้างบัญชีไม่สำเร็จ');
         setCreatedLogin({
            name: getDisplayName(loginUser),
            username: data.username || username,
            password: loginPassword,
         });
         cancelLoginCreate();
         reload();
      } catch (err) {
         console.error('Create login error:', err);
         const rawMessage = getErrorMessage(err, 'กรุณาตรวจสอบ Edge Function admin-manage-user');
         // เวอร์ชันเก่าของ admin-manage-user ไม่รู้จัก create_login จึงตอบว่า "ไม่พบรหัสผู้ใช้งาน"
         const staleFunction = rawMessage.includes('ไม่พบรหัสผู้ใช้งาน') || rawMessage.includes('ไม่รองรับคำสั่งนี้');
         setLoginError(
            staleFunction
               ? 'สร้างบัญชี Login ไม่สำเร็จ: Edge Function admin-manage-user บน Supabase เป็นเวอร์ชันเก่า (ยังไม่รองรับ create_login) กรุณา deploy ใหม่ด้วยคำสั่ง supabase functions deploy admin-manage-user'
               : `สร้างบัญชี Login ไม่สำเร็จ: ${rawMessage}`
         );
      } finally {
         setCreatingLogin(false);
      }
   }

   function startPasswordEdit(profile) {

      setPasswordUser(profile);

      setNewPassword('');

      setPasswordMessage('');

      setPasswordError('');

   }



   function cancelPasswordEdit() {

      setPasswordUser(null);

      setNewPassword('');

      setPasswordMessage('');

      setPasswordError('');

   }



   async function handleSavePassword(event) {

      event.preventDefault();



      if (!passwordUser?.user_id) {

         setPasswordError('ไม่พบรหัสผู้ใช้งาน');

         return;

      }



      if (newPassword.length < 8) {

         setPasswordError('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');

         return;

      }



      if (newPassword.length > 72) {

         setPasswordError('รหัสผ่านต้องมีความยาวไม่เกิน 72 ตัวอักษร');

         return;

      }



      setSavingPassword(true);

      setPasswordMessage('');

      setPasswordError('');



      try {

         const { data, error: functionError } =

            await supabase.functions.invoke('admin-manage-user', {

               body: {

                  action: 'update_password',

                  user_id: passwordUser.user_id,

                  new_password: newPassword,

               },

            });



         if (functionError) {

            const detail = await readFunctionError(functionError);

            throw new Error(detail || getErrorMessage(functionError, 'เปลี่ยนรหัสผ่านไม่สำเร็จ'));

         }



         if (!data?.success) {

            throw new Error(

               data?.error || data?.message || 'ไม่สามารถเปลี่ยนรหัสผ่านได้'

            );

         }

         const { error: flagError } = await supabase.from('profiles').update({ must_change_password: true }).eq('user_id', passwordUser.user_id);
         if (flagError) console.error('Set must_change_password flag error:', flagError);



         setPasswordMessage(
            (flagError
               ? 'เปลี่ยนรหัสผ่านสำเร็จแล้ว (แต่ตั้งให้บังคับเปลี่ยนรหัสครั้งแรกไม่สำเร็จ ผู้ใช้ล็อกอินด้วยรหัสใหม่นี้ได้ตามปกติ)'
               : 'เปลี่ยนรหัสผ่านสำเร็จ') +
            ((data?.username || passwordUser.login_username)
               ? ` — ให้เข้าสู่ระบบด้วย Username: ${data?.username || passwordUser.login_username}`
               : '')
         );

         setNewPassword('');

         setPasswordUser(null);

      } catch (err) {

         console.error('Update user password error:', err);

         setPasswordError(

            `เปลี่ยนรหัสผ่านไม่สำเร็จ: ${

               getErrorMessage(

                  err,

                  'กรุณาตรวจสอบ Edge Function admin-manage-user'

               )

            }`

         );

      } finally {

         setSavingPassword(false);

      }

   }



   // ซิงก์ Username จากทะเบียนพนักงาน (employee_directory) เข้าบัญชี Login (profiles)
   // เพราะหน้า Login และหน้านี้อ่าน Username จาก profiles
   async function handleSyncUsernameFromDirectory(profile) {
      const next = String(profile.directory_username || '').trim().toLowerCase();
      if (!profile.user_id || !next) return;
      if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(next)) {
         setStatusError('Username ในทะเบียนไม่ตรงรูปแบบ (3-40 ตัว ใช้ a-z, 0-9, จุด ขีดกลาง หรือขีดล่าง) กรุณาแก้ในปุ่มแก้ไขก่อน');
         return;
      }
      const confirmed = window.confirm(`เปลี่ยน Username ของ "${getDisplayName(profile)}" จาก "${profile.login_username || '-'}" เป็น "${next}" หรือไม่?\n\nผู้ใช้ต้องเข้าสู่ระบบด้วย Username ใหม่ทันที`);
      if (!confirmed) return;
      setStatusBusyUserId(profile.user_id);
      setStatusError('');
      setStatusMessage('');
      try {
         const { data: dup, error: dupError } = await supabase
            .from('profiles').select('user_id').eq('username', next);
         if (dupError) throw dupError;
         if ((dup || []).some((row) => row.user_id !== profile.user_id)) {
            throw new Error('Username นี้ถูกใช้กับบัญชี Login อื่นแล้ว');
         }
         const { error: updateError } = await supabase
            .from('profiles').update({ username: next }).eq('user_id', profile.user_id);
         if (updateError) throw updateError;
         setStatusMessage(`อัปเดต Username ของ "${getDisplayName(profile)}" เป็น "${next}" แล้ว`);
         reload();
      } catch (err) {
         console.error('Sync username error:', err);
         setStatusError(`อัปเดต Username ไม่สำเร็จ: ${getErrorMessage(err, 'ตรวจสอบสิทธิ์ RLS ของตาราง profiles')}`);
      } finally {
         setStatusBusyUserId('');
      }
   }

   async function handleDeleteUser(profile) {
      const label = getDisplayName(profile);
      if (profile.user_id && profile.user_id === currentUserId) {
         setStatusError('ไม่สามารถลบบัญชีที่กำลังใช้งานอยู่ได้');
         return;
      }
      const confirmed = window.confirm(`ยืนยันลบข้อมูล "${label}" หรือไม่?\n\nระบบจะไม่อนุญาตให้ลบบัญชีที่มีประวัติใบเบิก เพื่อรักษาประวัติการทำรายการ`);
      if (!confirmed) return;
      setStatusBusyUserId(profile.user_id || profile.directory_id || 'deleting');
      setStatusError('');
      setStatusMessage('');
      try {
         if (profile.isDirectoryOnly) {
            const { error: deleteError } = await supabase.from('employee_directory').delete().eq('id', profile.directory_id);
            if (deleteError) throw deleteError;
         } else {
            const { data, error: fnError } = await supabase.functions.invoke('admin-delete-user', {
               body: { user_id: profile.user_id },
            });
            if (fnError) throw fnError;
            if (!data?.success) throw new Error(data?.message || data?.error || 'ลบผู้ใช้งานไม่สำเร็จ');
         }
         setStatusMessage(`ลบข้อมูล "${label}" สำเร็จ`);
         reload();
      } catch (err) {
         console.error('Delete user error:', err);
         setStatusError(`ลบข้อมูลไม่สำเร็จ: ${getErrorMessage(err, 'ตรวจสอบสิทธิ์หรือ Edge Function admin-delete-user')}`);
      } finally {
         setStatusBusyUserId('');
      }
   }

   async function handleToggleStatus(profile) {

      if (!profile?.user_id) {

         setStatusError('ไม่พบรหัสผู้ใช้งาน');

         return;

      }



      if (profile.user_id === currentUserId) {

         setStatusError('ไม่สามารถปิดใช้งานบัญชีของตนเองได้');

         return;

      }



      const currentlyActive = isUserActive(profile);

      const action = currentlyActive ? 'deactivate' : 'activate';

      const actionLabel = currentlyActive ? 'ปิดใช้งาน' : 'เปิดใช้งาน';



      const confirmed = window.confirm(

         currentlyActive

            ? `ต้องการปิดใช้งานบัญชี "${getDisplayName(profile)}" ใช่หรือไม่?\n\nระบบจะไม่ลบข้อมูลพนักงานหรือประวัติการทำรายการ`

            : `ต้องการเปิดใช้งานบัญชี "${getDisplayName(profile)}" อีกครั้งใช่หรือไม่?`

      );



      if (!confirmed) return;



      setStatusBusyUserId(profile.user_id);

      setStatusMessage('');

      setStatusError('');



      try {

         const { data, error: functionError } =

            await supabase.functions.invoke('admin-manage-user', {

               body: {

                  action,

                  user_id: profile.user_id,

               },

            });



         if (functionError) throw functionError;



         if (!data?.success) {

            throw new Error(

               data?.error || data?.message || `${actionLabel}บัญชีไม่สำเร็จ`

            );

         }



         setStatusMessage(

            data.message ||

               `${actionLabel}บัญชี "${getDisplayName(profile)}" สำเร็จ`

         );



         reload();

      } catch (err) {

         console.error('Toggle user status error:', err);

         setStatusError(

            `${actionLabel}บัญชีไม่สำเร็จ: ${

               getErrorMessage(

                  err,

                  'กรุณาตรวจสอบ Edge Function admin-manage-user'

               )

            }`

         );

      } finally {

         setStatusBusyUserId('');

      }

   }




   const { allPeople } = mergePeople(users, employeeDirectory);
   const getRowRoles = makeRowRoles(getVisibleRoles);
   const filteredUsers = filterPeople(allPeople, {
      search,
      statusFilter,
      departmentFilter,
      roleFilter,
      getRowRoles,
      getDepartmentName,
   });
   const { departmentCounts, noDepartmentCount } = countByDepartment(allPeople);
   const { roleCounts, noRoleCount } = countByRole(allPeople, getVisibleRoles);
   const departmentFilterOptions = buildDepartmentFilterOptions(departments, departmentCounts);
   const hasActiveFilter =

      search.trim() !== '' ||

      statusFilter !== 'all' ||

      departmentFilter !== 'all' ||

      roleFilter !== 'all';



   function clearFilters() {

      setSearch('');

      setStatusFilter('all');

      setDepartmentFilter('all');

      setRoleFilter('all');

   }



   if (loading) {

      return (

         <section className="parts-panel">

            <p className="empty-state">กำลังโหลดข้อมูลผู้ใช้งาน...</p>

         </section>

      );

   }



   return (

      <section className="parts-panel">

         <div className="parts-heading">

            <div>

               <h3>ทะเบียนพนักงานและผู้ใช้งาน</h3>

            </div>



            <button

               type="button"

               className="refresh-button"

               onClick={() => reload()}

            >

               รีเฟรชข้อมูล

            </button>

         </div>



         {error && <p className="error-message">{error}</p>}

         {editMessage && <p className="message">{editMessage}</p>}

         {!editingUser && editError && <p className="error-message">{editError}</p>}

         {passwordMessage && <p className="message">{passwordMessage}</p>}

         {passwordError && <p className="error-message">{passwordError}</p>}

         {statusMessage && <p className="message">{statusMessage}</p>}

         {statusError && <p className="error-message">{statusError}</p>}






         <div className="admin-users-filters">

         <label htmlFor="admin-users-search">ค้นหาผู้ใช้งาน</label>

         <input

            id="admin-users-search"

            type="search"

            className="search-input"

            placeholder="ค้นหาชื่อ Username แผนก หรือบทบาท"

            value={search}

            onChange={(event) => setSearch(event.target.value)}

         />



         <label htmlFor="admin-users-department-filter">กรองตามแผนก</label>

         <select

            id="admin-users-department-filter"

            className="search-input"

            value={departmentFilter}

            onChange={(event) => setDepartmentFilter(event.target.value)}

         >

            <option value="all">ทุกแผนก ({allPeople.length} คน)</option>

            {departmentFilterOptions.map((department) => (

               <option key={department.id} value={String(department.id)}>

                  {department.name} ({departmentCounts[String(department.id)] || 0} คน)

                  {department.is_active === false ? ' (ปิดใช้งาน)' : ''}

               </option>

            ))}

            <option value="none">ไม่ระบุแผนก ({noDepartmentCount} คน)</option>

         </select>



         <label htmlFor="admin-users-role-filter">กรองตามบทบาท</label>

         <select

            id="admin-users-role-filter"

            className="search-input"

            value={roleFilter}

            onChange={(event) => setRoleFilter(event.target.value)}

         >

            <option value="all">ทุกบทบาท</option>

            {ROLE_OPTIONS.map((option) => (

               <option key={option.value} value={option.value}>

                  {option.label} ({roleCounts[option.value] || 0} คน)

               </option>

            ))}

            <option value="none">ยังไม่ได้กำหนดบทบาท ({noRoleCount} คน)</option>

         </select>



         <label htmlFor="admin-users-status-filter">กรองตามสถานะบัญชี</label>

         <select

            id="admin-users-status-filter"

            className="search-input"

            value={statusFilter}

            onChange={(event) => setStatusFilter(event.target.value)}

         >

            <option value="all">ทุกสถานะ</option>

            <option value="active">เปิดใช้งาน</option>

            <option value="inactive">ปิดใช้งาน</option>

         </select>

         </div>



         <p className="description">

            พบพนักงานและผู้ใช้งาน {filteredUsers.length} รายการ

            {departmentFilter !== 'all' && (

               <>

                  {' '}

                  ในแผนก{' '}

                  {departmentFilter === 'none'

                     ? 'ที่ไม่ระบุแผนก'

                     : getDepartmentName(departmentFilter)}

               </>

            )}

            {roleFilter !== 'all' && (

               <>

                  {' '}

                  บทบาท{' '}

                  {roleFilter === 'none'

                     ? 'ที่ยังไม่ได้กำหนด'

                     : ROLE_LABELS[roleFilter] || roleFilter}

               </>

            )}

            {hasActiveFilter && (

               <>

                  {' '}

                  <button

                     type="button"

                     className="refresh-button"

                     onClick={clearFilters}

                  >

                     ล้างตัวกรอง

                  </button>

               </>

            )}

         </p>



         <UsersTable
            rows={filteredUsers}
            error={error}
            currentUserId={currentUserId}
            statusBusyUserId={statusBusyUserId}
            getDepartmentName={getDepartmentName}
            getVisibleRoles={getVisibleRoles}
            getLineLink={getLineLink}
            onEdit={startEdit}
            onManageSignature={setSignatureUser}
            onDelete={handleDeleteUser}
            onCreateLogin={startLoginCreate}
            onEditPassword={startPasswordEdit}
            onToggleStatus={handleToggleStatus}
            onSyncUsername={handleSyncUsernameFromDirectory}
         />



         {signatureUser && (
            <div className="parts-panel admin-user-form-panel">
               <div className="parts-heading">
                  <div>
                     <h3>จัดการลายเซ็นพนักงาน</h3>
                     <p className="description">{getDisplayName(signatureUser)}</p>
                  </div>
                  <button type="button" className="refresh-button" onClick={() => setSignatureUser(null)}>ปิด</button>
               </div>
               <SignatureManager managedUserId={signatureUser.user_id || ''} managedDirectoryId={signatureUser.user_id ? '' : (signatureUser.directory_id || '')} managedUserName={getDisplayName(signatureUser)} />
            </div>
         )}

<EditUserPanel
            user={editingUser}
            form={editForm}
            setForm={setEditForm}
            departments={departments}
            saving={savingEdit}
            error={editError}
            onSubmit={handleSaveEdit}
            onCancel={cancelEdit}
         />



<CreatedLoginPanel createdLogin={createdLogin} onClose={() => setCreatedLogin(null)} />
<CreateLoginPanel
            user={loginUser}
            username={loginUsername}
            password={loginPassword}
            creating={creatingLogin}
            error={loginError}
            onUsernameChange={setLoginUsername}
            onPasswordChange={setLoginPassword}
            onSubmit={handleCreateLogin}
            onCancel={cancelLoginCreate}
         />
<PasswordPanel
            user={passwordUser}
            password={newPassword}
            saving={savingPassword}
            onPasswordChange={setNewPassword}
            onSubmit={handleSavePassword}
            onCancel={cancelPasswordEdit}
         />

      </section>

   );

}
