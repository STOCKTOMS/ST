

import { useCallback, useEffect, useState } from 'react';

import { supabase } from '../../lib/core/supabase.js';
import { matchesAllTerms } from '../../lib/stock/textSearch.js';
import SignatureManager from '../../components/user/SignatureManager.jsx';



const ROLE_LABELS = {

   admin: 'ผู้ดูแลระบบ',

   requester: 'ผู้รับของหรือคืนของ',

   approver: 'ผู้อนุมัติใบเบิก',

   store_head: 'ผู้อนุมัติจ่ายของหรือรับคืน',

};



// บทบาทที่เลิกใช้แล้ว: ไม่แสดงและเลือกไม่ได้ (ข้อมูลเก่าในฐานข้อมูลยังไม่ถูกลบ)


// ถอดเสียงชื่อภาษาไทยเป็นอักษรโรมันสำหรับ Username เริ่มต้น (ปรับแก้เองได้)
function transliterateThaiName(value) {
   const consonants = { ก:'k',ข:'kh',ฃ:'kh',ค:'kh',ฅ:'kh',ฆ:'kh',ง:'ng',จ:'ch',ฉ:'ch',ช:'ch',ซ:'s',ฌ:'ch',ญ:'y',ฎ:'d',ฏ:'t',ฐ:'th',ฑ:'th',ฒ:'th',ณ:'n',ด:'d',ต:'t',ถ:'th',ท:'th',ธ:'th',น:'n',บ:'b',ป:'p',ผ:'ph',ฝ:'f',พ:'ph',ฟ:'f',ภ:'ph',ม:'m',ย:'y',ร:'r',ล:'l',ว:'w',ศ:'s',ษ:'s',ส:'s',ห:'h',ฬ:'l',อ:'',ฮ:'h' };
   const marks = new Set(['่','้','๊','๋','์','ํ','๎']);
   const vowels = { 'ะ':'a','ั':'a','า':'a','ำ':'am','ิ':'i','ี':'i','ึ':'ue','ื':'ue','ุ':'u','ู':'u','ๅ':'a' };
   const leading = { 'เ':'e','แ':'ae','โ':'o','ใ':'ai','ไ':'ai' };
   const words = String(value || '').trim().split(/\s+/).filter(Boolean);
   const romanized = words.map((word) => {
      let out = '';
      for (let i = 0; i < word.length; i += 1) {
         const ch = word[i];
         if (leading[ch]) {
            const next = word[i + 1];
            if (next && consonants[next] !== undefined) { out += consonants[next] + leading[ch]; i += 1; }
            else out += leading[ch];
         } else if (consonants[ch] !== undefined) {
            out += consonants[ch];
            // เติมสระโดยนัยแบบโรมันอย่างง่าย เฉพาะพยัญชนะที่ไม่มีเครื่องหมายสระตามหลัง
            const next = word[i + 1];
            if (i === word.length - 1 && !/[ก-ฮ]/.test(ch)) continue;
            if (next && (vowels[next] || leading[next])) continue;
            if (next && /[่้๊๋์]/.test(next)) continue;
            if (i < word.length - 1 && /[ก-ฮ]/.test(next)) out += 'o';
         } else if (vowels[ch]) out += vowels[ch];
         else if (marks.has(ch)) continue;
         else if (/[a-z0-9]/i.test(ch)) out += ch.toLowerCase();
      }
      return out;
   }).join('.');
   return romanized.toLowerCase().replace(/[^a-z0-9._-]+/g, '').replace(/[._-]+$/g, '').slice(0, 32);
}

function makeDefaultUsername(fullName, employeeCode = '') {
   // รูปแบบ Username: ชื่อภาษาอังกฤษเต็ม + จุด + อักษรแรกของนามสกุล
   // ตัวอย่าง สมชาย ใจดี -> somchai.j
   const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
   const firstName = transliterateThaiName(parts[0] || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
   const surnameInitial = parts.length > 1
      ? transliterateThaiName(parts[parts.length - 1]).replace(/[^a-z0-9]/gi, '').charAt(0).toLowerCase()
      : '';
   const base = firstName ? `${firstName}${surnameInitial ? `.${surnameInitial}` : ''}`.slice(0, 40) : '';
   const code = String(employeeCode || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(-8);
   const fallback = code || 'user';
   const candidate = base || fallback;
   return candidate.length >= 3 ? candidate : `${candidate}_${fallback}`.slice(0, 40);
}



const RETIRED_ROLES = ['viewer', 'storekeeper'];



const ROLE_OPTIONS = [

   { value: 'requester', label: 'ผู้รับของหรือคืนของ' },

   { value: 'approver', label: 'ผู้อนุมัติใบเบิก' },

   { value: 'store_head', label: 'ผู้อนุมัติจ่ายของหรือรับคืน' },

   { value: 'admin', label: 'ผู้ดูแลระบบ' },

];



function getErrorMessage(error, fallback) {

   return error?.message || fallback;

}



// อ่านข้อความ error จริงที่ Edge Function ส่งกลับมา (แทนข้อความทั่วไปว่า non-2xx)

async function readFunctionError(functionError) {

   try {

      const body = await functionError?.context?.json?.();

      return body?.error || body?.message || null;

   } catch {

      return null;

   }

}



// สร้างรหัสผ่านชั่วคราวแบบสุ่ม 16 ตัว (ตัดตัวที่อ่านสับสน เช่น 0/O 1/l/I)
function generateTempPassword() {
   const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
   const bytes = new Uint32Array(16);
   crypto.getRandomValues(bytes);
   return Array.from(bytes, (n) => chars[n % chars.length]).join('');
}

export default function AdminUsers() {

   const [users, setUsers] = useState([]);

   const [employeeDirectory, setEmployeeDirectory] = useState([]);

   const [, setEmployeeDirectoryError] = useState('');

   
   const [departments, setDepartments] = useState([]);

   const [roles, setRoles] = useState([]);

   const [lineLinks, setLineLinks] = useState([]);

   const [loading, setLoading] = useState(true);

   const [error, setError] = useState('');

   const [search, setSearch] = useState('');

   const [statusFilter, setStatusFilter] = useState('all');

   const [departmentFilter, setDepartmentFilter] = useState('all'); // all | none | <department id>

   const [roleFilter, setRoleFilter] = useState('all'); // all | none | <role>

   const [reloadKey, setReloadKey] = useState(0);

   const [currentUserId, setCurrentUserId] = useState('');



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



   const loadUsers = useCallback(async () => {

      setLoading(true);

      setError('');



      try {

         const { data: sessionData, error: sessionError } =

            await supabase.auth.getUser();



         if (sessionError) throw sessionError;

         setCurrentUserId(sessionData.user?.id || '');



         const { data: profileData, error: profileError } =

            await supabase

               .from('profiles')

               .select('*')

               .order('full_name', { ascending: true });



         if (profileError) throw profileError;

         const { data: accessData, error: accessError } = await supabase
            .from('employee_department_access')
            .select('user_id, department_id');
         if (accessError) throw accessError;
         const accessByUser = new Map();
         (accessData || []).forEach((row) => {
            const key = String(row.user_id);
            accessByUser.set(key, [...(accessByUser.get(key) || []), String(row.department_id)]);
         });
         const { data: directoryAccessData, error: directoryAccessError } = await supabase
            .from('employee_directory_department_access')
            .select('directory_id, department_id');
         if (directoryAccessError) throw directoryAccessError;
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



         const { data: roleData, error: roleLoadError } =

            await supabase

               .from('user_roles')

               .select('user_id, role');



         if (roleLoadError) throw roleLoadError;



         // ข้อมูลการเชื่อมต่อ LINE: ถ้าอ่านไม่ได้ (เช่น RLS) ไม่ให้ทั้งหน้าล้มเหลว

         const { data: lineData, error: lineLoadError } =

            await supabase

               .from('line_links')

               .select('user_id, display_name, enabled, linked_at');



         if (lineLoadError) {

            console.error('Load line links error:', lineLoadError);

         }



         setUsers(profilesWithDepartments);

         setDepartments(departmentData || []);

         setRoles(roleData || []);

         setLineLinks(lineData || []);



         // ทะเบียนพนักงานเป็นข้อมูลแยกจากบัญชี Login จึงโหลดมาแสดงในหน้านี้อีกส่วนหนึ่ง

         const { data: directoryData, error: directoryError } = await supabase

            .from('employee_directory')

            .select('id, employee_code, first_name, last_name, full_name, username, department_id, position, role, is_active')

            .order('full_name', { ascending: true });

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



   function formatLinkedAt(value) {

      if (!value) return '';

      const date = new Date(value);

      if (Number.isNaN(date.getTime())) return '';

      return date.toLocaleDateString('th-TH', {

         day: 'numeric',

         month: 'short',

         year: '2-digit',

      });

   }



   function getDisplayName(profile) {

      return (

         profile.full_name ||

         profile.name ||


         profile.user_id ||

         '-'

      );

   }






   function getPosition(profile) {

      return profile.position || profile.job_title || '-';

   }



   function isUserActive(profile) {

      // รองรับกรณีข้อมูลเก่าที่ยังไม่มีค่า is_active:

      // จะไม่แสดงว่าปิดใช้งาน เว้นแต่ฐานข้อมูลระบุ false ชัดเจน

      return profile.is_active !== false;

   }



   function updateEditField(field, value) {

      setEditForm((current) => ({ ...current, [field]: value }));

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
            setReloadKey((value) => value + 1);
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

         setReloadKey((value) => value + 1);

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
         setReloadKey((value) => value + 1);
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
         setReloadKey((value) => value + 1);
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
         setReloadKey((value) => value + 1);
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



         setReloadKey((value) => value + 1);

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



   const normalizedSearch = search.trim().toLowerCase();

  // จับคู่ทะเบียนกับบัญชีด้วย employee_code เท่านั้น เพื่อไม่รวมคนชื่อเหมือนกัน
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
  const allPeople = [...combinedUsers, ...directoryOnlyUsers];

  const getRowRoles = (person) => person.user_id
    ? getVisibleRoles(person.user_id)
    : (person.role && !RETIRED_ROLES.includes(person.role) ? [person.role] : []);

  const filteredUsers = allPeople.filter((profile) => {
    const userRoles = getRowRoles(profile)
      .map((role) => ROLE_LABELS[role] || role)
      .join(' ');
    const values = [
      getDisplayName(profile),
      profile.username || profile.employee_code || '',
      profile.login_username || '',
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
   // จำนวนผู้ใช้งานในแต่ละแผนก (นับจากผู้ใช้ทั้งหมด) ไว้แสดงในตัวเลือก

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



   // จำนวนผู้ใช้งานในแต่ละบทบาท (ผู้ใช้ 1 คนอาจมีหลายบทบาท จึงนับซ้ำได้)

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



   const departmentFilterOptions = [...departments]

      .filter(

         (department) =>

            department.is_active !== false ||

            departmentCounts[String(department.id)] > 0

      )

      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'th'));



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

               onClick={() => setReloadKey((value) => value + 1)}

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



         <style>{`

            .admin-users-filters {

               display: grid;

               grid-template-columns: minmax(140px, 220px) minmax(0, 1fr);

               align-items: center;

               gap: 12px 20px;

               max-width: 820px;

               margin-bottom: 12px;

            }

            .admin-users-filters label { margin: 0; font-weight: 600; text-align: left; }

            .admin-users-filters .search-input { margin: 0; }

            .admin-user-form-panel {

               background: #fff;

               color: #111827;

               border: 1px solid #dbe3ee;

               border-radius: 12px;

               padding: 20px;

               margin-top: 20px;

               text-align: left;

            }

            .admin-user-form-panel h3 { margin: 0 0 4px; color: #111827; }

            .admin-user-form-panel .admin-user-form-subtitle {

               margin: 0 0 4px;

               color: #475569;

            }

            .admin-user-form-grid {

               display: grid;

               grid-template-columns: minmax(140px, 220px) minmax(0, 1fr);

               align-items: center;

               gap: 12px 20px;

               max-width: 820px;

               margin-top: 16px;

            }

            .admin-user-form-grid label {

               margin: 0;

               font-weight: 600;

               text-align: left;

               color: #111827;

            }

            .admin-user-form-grid input,

            .admin-user-form-grid select {

               width: 100%;

               box-sizing: border-box;

               margin: 0;

               padding: 10px 12px;

               border: 1px solid #cbd5e1;

               border-radius: 8px;

               background: #fff;

               color: #111827;

               font: inherit;

            }

            .admin-user-form-actions {

               grid-column: 2;

               display: flex;

               gap: 8px;

               flex-wrap: wrap;

            }

            @media (max-width: 640px) {

               .admin-users-filters { grid-template-columns: 1fr; }

               .admin-user-form-grid { grid-template-columns: 1fr; gap: 6px; }

               .admin-user-form-actions { grid-column: 1; margin-top: 8px; }

            }

         `}</style>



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



         <div className="table-wrap">

            <table className="parts-table">

               <thead>

                  <tr>

                     <th>ชื่อ-นามสกุล</th>

                     <th>Username</th>


                     <th>แผนก</th>

                     <th>ตำแหน่ง</th>

                     <th>บทบาท</th>

                     <th style={{ whiteSpace: 'nowrap', minWidth: 130 }}>สถานะ</th>
                    <th>บัญชี Login</th>

                     <th style={{ minWidth: 170 }}>การเชื่อมต่อ LINE</th>

                     <th>จัดการ</th>

                  </tr>

               </thead>



               <tbody>

                  {filteredUsers.map((profile) => {

                     const userRoles = profile.user_id ? getVisibleRoles(profile.user_id) : (profile.role && !RETIRED_ROLES.includes(profile.role) ? [profile.role] : []);

                     const active = isUserActive(profile);

                     const busy = Boolean(profile.user_id) && statusBusyUserId === profile.user_id;

                     const isSelf = Boolean(profile.user_id) && profile.user_id === currentUserId;

                     const lineLink = profile.user_id ? getLineLink(profile.user_id) : null;



                     return (

                        <tr key={profile.user_id || `directory-${profile.directory_id}`}>

                           <td>{getDisplayName(profile)}</td>

                           <td>
                               {profile.isDirectoryOnly
                                  ? (profile.username || profile.employee_code || '-')
                                  : (profile.login_username || <span className="description">ยังไม่ได้ตั้ง Username</span>)}
                               {!profile.isDirectoryOnly && profile.directory_username && profile.directory_username !== String(profile.login_username || '').trim().toLowerCase() && (
                                  <div>
                                     <small className="description">ในทะเบียน: {profile.directory_username}</small>{' '}
                                     <button
                                        type="button"
                                        className="btn btn-link btn-sm"
                                        disabled={busy}
                                        onClick={() => handleSyncUsernameFromDirectory(profile)}
                                     >
                                        ใช้ชื่อนี้ในการ Login
                                     </button>
                                  </div>
                               )}
                            </td>


                           <td>{getDepartmentName(profile.department_id)}</td>

                           <td>{getPosition(profile)}</td>

                           <td>

                              {userRoles.length

                                 ? userRoles

                                       .map((role) => ROLE_LABELS[role] || role)

                                       .join(', ')

                                 : 'ยังไม่ได้กำหนดบทบาท'}

                           </td>

                           <td style={{ whiteSpace: 'nowrap', minWidth: 130 }}>

                              <span

                                 className={active ? 'message' : 'error-message'}

                                 style={{ display: 'inline-block', whiteSpace: 'nowrap' }}

                              >

                                 {active ? 'เปิดใช้งาน' : 'ปิดใช้งาน'}

                              </span>

                           </td>

                           <td>{profile.isDirectoryOnly ? 'ยังไม่มีบัญชี Login' : 'มีบัญชี Login'}</td>

                           <td style={{ minWidth: 170 }}>

                              {lineLink ? (

                                 <>

                                    <span

                                       className="message"

                                       style={{ display: 'inline-block', whiteSpace: 'nowrap' }}

                                    >

                                       เชื่อมต่อแล้ว

                                    </span>

                                    <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>

                                       {lineLink.display_name ? `${lineLink.display_name} · ` : ''}

                                       {lineLink.enabled ? 'เปิดรับแจ้งเตือน' : 'ปิดรับแจ้งเตือนชั่วคราว'}

                                    </div>

                                    {formatLinkedAt(lineLink.linked_at) && (

                                       <div style={{ fontSize: 12, color: '#64748b' }}>

                                          เชื่อมต่อเมื่อ {formatLinkedAt(lineLink.linked_at)}

                                       </div>

                                    )}

                                 </>

                              ) : (

                                 <span style={{ color: '#94a3b8', whiteSpace: 'nowrap' }}>

                                    ยังไม่ได้เชื่อมต่อ

                                 </span>

                              )}

                           </td>

                           <td>

                              <div className="action-buttons">

                                 <button

                                    type="button"

                                    className="refresh-button"

                                    onClick={() => startEdit(profile)}

                                 >

                                    แก้ไขข้อมูล

                                 </button>
                                 {(profile.user_id || profile.directory_id) && (
                                    <button type="button" className="refresh-button" onClick={() => setSignatureUser(profile)} title="เพิ่มหรือแก้ไขลายเซ็นแทนพนักงาน">
                                       จัดการลายเซ็น
                                    </button>
                                 )}

                                 <button
                                    type="button"
                                    className="danger-button"
                                    onClick={() => handleDeleteUser(profile)}
                                    disabled={busy || (profile.user_id && profile.user_id === currentUserId)}
                                    title={profile.user_id === currentUserId ? 'ไม่สามารถลบบัญชีตนเองได้' : 'ลบข้อมูลผู้ใช้งาน'}
                                 >
                                    ลบข้อมูล
                                 </button>



                                 {profile.isDirectoryOnly && profile.directory_id && (
                                    <button
                                       type="button"
                                       className="refresh-button"
                                       onClick={() => startLoginCreate(profile)}
                                       title="พนักงานคนนี้ยังไม่มีบัญชี Login ต้องสร้างบัญชีพร้อมตั้งรหัสผ่านก่อน จึงจะเปลี่ยนรหัสผ่านได้"
                                    >
                                       สร้างบัญชี Login / ตั้งรหัสผ่าน
                                    </button>
                                 )}
                                 {profile.user_id && (
                                 <>
<button

                                    type="button"

                                    className="refresh-button"

                                    onClick={() => startPasswordEdit(profile)}

                                 >

                                    จัดการรหัสผ่าน

                                 </button>



                                 <button

                                    type="button"

                                    className={active ? 'danger-button' : 'refresh-button'}

                                    onClick={() => handleToggleStatus(profile)}

                                    disabled={busy || isSelf}

                                    title={

                                       isSelf

                                          ? 'ไม่สามารถเปลี่ยนสถานะบัญชีของตนเองได้'

                                          : ''

                                    }

                                 >

                                    {busy

                                       ? 'กำลังดำเนินการ...'

                                       : active

                                          ? 'ปิดใช้งาน'

                                          : 'เปิดใช้งาน'}

                                 </button>
                                 </>
                              )}

                              </div>

                              {isSelf && (

                                 <small className="description">

                                    บัญชีที่กำลังใช้งานอยู่

                                 </small>

                              )}

                           </td>

                        </tr>

                     );

                  })}



                  {filteredUsers.length === 0 && (

                     <tr>

                        <td colSpan={9} className="empty-state">

                           {error

                              ? 'ไม่สามารถโหลดข้อมูลได้ กรุณาตรวจสอบข้อความผิดพลาดด้านบน'

                              : 'ไม่พบข้อมูลผู้ใช้งาน'}

                        </td>

                     </tr>

                  )}

               </tbody>

            </table>

         </div>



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

         {editingUser && (

            <div className="parts-panel admin-user-form-panel">

               <h3>{editingUser.isDirectoryOnly ? 'แก้ไขข้อมูลทะเบียนพนักงาน' : 'แก้ไขข้อมูลผู้ใช้งาน'}</h3>

               <p className="admin-user-form-subtitle">{getDisplayName(editingUser)}</p>



               {editError && <p className="error-message">{editError}</p>}



               <form onSubmit={handleSaveEdit} className="admin-user-form-grid">

                  <label htmlFor="admin-user-full-name">ชื่อ-นามสกุล</label>

                  <input

                     id="admin-user-full-name"

                     type="text"

                                          value={editForm.full_name}

                     onChange={(event) => {
                        const nextName = event.target.value;
                        setEditForm((current) => {
                           const oldDefault = makeDefaultUsername(current.full_name, editingUser?.employee_code);
                           const shouldRefreshUsername = !current.username || current.username === oldDefault;
                           return { ...current, full_name: nextName, ...(shouldRefreshUsername ? { username: makeDefaultUsername(nextName, editingUser?.employee_code) } : {}) };
                        });
                     }}

                     required

                  />



                  <label htmlFor="admin-user-username">Username สำหรับเข้าสู่ระบบ</label>
                  <input
                     id="admin-user-username"
                     type="text"
                     autoComplete="off"
                     value={editForm.username}
                     onChange={(event) => updateEditField('username', event.target.value)}
                     placeholder="ระบบสร้างจากชื่อภาษาไทยให้อัตโนมัติ เช่น somchai"
                     minLength={3}
                     maxLength={40}
                     required
                  />
                  <small className="description">ระบบถอดเสียงชื่อ-นามสกุลภาษาไทยเป็นอักษรอังกฤษให้อัตโนมัติ สามารถแก้ไขได้ และต้องไม่ซ้ำกับพนักงานคนอื่น</small>



                  <label>แผนกที่มีสิทธิ์ (เลือกได้มากกว่า 1 แผนก)</label>
                  <div className="admin-user-department-multi" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', maxHeight: '220px', overflowY: 'auto' }}>
                     {departments.filter((department) => department.is_active !== false || (editForm.department_ids || []).includes(String(department.id))).map((department) => {
                        const id = String(department.id);
                        const checked = (editForm.department_ids || []).includes(id);
                        return (
                           <label key={id} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 400 }}>
                              <input type="checkbox" checked={checked} onChange={(event) => {
                                 const next = event.target.checked
                                    ? [...new Set([...(editForm.department_ids || []), id])]
                                    : (editForm.department_ids || []).filter((value) => value !== id);
                                 updateEditField('department_ids', next);
                                 updateEditField('department_id', next[0] || '');
                              }} />
                              {department.name}{department.is_active === false ? ' (ปิดใช้งาน)' : ''}
                           </label>
                        );
                     })}
                  </div>
                  <small className="description">ทั้งผู้ใช้ที่มีบัญชี Login และทะเบียนพนักงานที่ยังไม่มีบัญชี Login สามารถเลือกได้หลายแผนก</small>

                  <label htmlFor="admin-user-position">ตำแหน่ง</label>

                  <input

                     id="admin-user-position"

                     type="text"

                                          value={editForm.position}

                     onChange={(event) => updateEditField('position', event.target.value)}

                  />



                  <label htmlFor="admin-user-role">บทบาท</label>

                  <select

                     id="admin-user-role"

                                          value={editForm.role}

                     onChange={(event) => updateEditField('role', event.target.value)}

                     required

                  >

                     {ROLE_OPTIONS.map((option) => (

                        <option key={option.value} value={option.value}>

                           {option.label}

                        </option>

                     ))}

                  </select>



                  <div className="admin-user-form-actions">

                     <button

                        type="submit"

                        className="refresh-button"

                        disabled={savingEdit}

                     >

                        {savingEdit ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}

                     </button>



                     <button

                        type="button"

                        className="btn btn-neutral"

                        onClick={cancelEdit}

                        disabled={savingEdit}

                     >

                        ยกเลิก

                     </button>

                  </div>

               </form>

            </div>

         )}



         {createdLogin && (
            <div className="parts-panel admin-user-form-panel">
               <h3>สร้างบัญชี Login สำเร็จ</h3>
               <p className="admin-user-form-subtitle">{createdLogin.name}</p>
               <p className="description">Username: <strong>{createdLogin.username}</strong></p>
               <p className="description">รหัสผ่านชั่วคราว: <strong>{createdLogin.password}</strong></p>
               <p className="description">
                  คัดลอกเก็บไว้ตอนนี้ เมื่อปิดหน้าต่างนี้จะดูรหัสชั่วคราวนี้อีกไม่ได้
                  (ถ้าหายให้กด "จัดการรหัสผ่าน" เพื่อสร้างใหม่) ผู้ใช้จะถูกบังคับเปลี่ยนรหัสผ่านเมื่อเข้าสู่ระบบครั้งแรก
               </p>
               <div className="admin-user-form-actions">
                  <button
                     type="button"
                     className="refresh-button"
                     onClick={() => {
                        try {
                           navigator.clipboard?.writeText(`Username: ${createdLogin.username}\nรหัสผ่านชั่วคราว: ${createdLogin.password}`);
                        } catch {
                           /* คัดลอกไม่ได้ ให้ผู้ดูแลคัดลอกเอง */
                        }
                     }}
                  >
                     คัดลอก
                  </button>
                  <button type="button" className="refresh-button" onClick={() => setCreatedLogin(null)}>
                     ปิด
                  </button>
               </div>
            </div>
         )}
         {loginUser && (
            <div className="parts-panel admin-user-form-panel">
               <h3>สร้างบัญชี Login</h3>
               <p className="admin-user-form-subtitle">{getDisplayName(loginUser)}</p>
               <p className="description">
                  พนักงานคนนี้อยู่ในทะเบียนแต่ยังเข้าสู่ระบบไม่ได้ ระบบจะสร้างบัญชีโดยใช้ข้อมูลเดิมในทะเบียน
                  (ชื่อ แผนก บทบาท) และบังคับให้เปลี่ยนรหัสผ่านเมื่อเข้าสู่ระบบครั้งแรก
               </p>
               <form onSubmit={handleCreateLogin} className="admin-user-form-grid">
                  <label htmlFor="admin-login-username">Username (ใช้เข้าสู่ระบบ)</label>
                  <input
                     id="admin-login-username"
                     type="text"
                     autoComplete="off"
                     value={loginUsername}
                     onChange={(event) => setLoginUsername(event.target.value)}
                     minLength={3}
                     maxLength={40}
                     required
                  />
                  <label htmlFor="admin-login-password">รหัสผ่านชั่วคราว</label>
                  <input
                     id="admin-login-password"
                     type="text"
                     autoComplete="new-password"
                     value={loginPassword}
                     onChange={(event) => setLoginPassword(event.target.value)}
                     minLength={8}
                     maxLength={72}
                     required
                  />
                  <div className="admin-user-form-actions">
                     <button
                        type="button"
                        className="refresh-button"
                        onClick={() => setLoginPassword(generateTempPassword())}
                        disabled={creatingLogin}
                     >
                        สุ่มรหัสใหม่
                     </button>
                     <button type="submit" className="btn btn-primary" disabled={creatingLogin}>
                        {creatingLogin ? 'กำลังสร้าง...' : 'สร้างบัญชี Login'}
                     </button>
                     <button type="button" className="btn btn-neutral" onClick={cancelLoginCreate} disabled={creatingLogin}>
                        ยกเลิก
                     </button>
                  </div>
               </form>
               {loginError && <p className="error-message">{loginError}</p>}
            </div>
         )}
         {passwordUser && (

            <div className="parts-panel admin-user-form-panel">

               <h3>สร้างรหัสผ่านชั่วคราว</h3>
               <p className="admin-user-form-subtitle">ระบบจะบังคับให้ผู้ใช้เปลี่ยนรหัสผ่านเมื่อเข้าสู่ระบบครั้งแรก</p>
               <button type="button" className="refresh-button" onClick={() => setNewPassword(generateTempPassword())}>สร้างรหัสผ่านชั่วคราวอัตโนมัติ</button>

               <p className="admin-user-form-subtitle">{getDisplayName(passwordUser)}</p>
               <p className="description">
                  Username ที่ใช้เข้าสู่ระบบ: <strong>{passwordUser.login_username || 'ยังไม่ได้ตั้ง (กรุณาแก้ไขและกำหนด Username ก่อน)'}</strong>
               </p>




               <form onSubmit={handleSavePassword} className="admin-user-form-grid">

                  <label htmlFor="admin-new-password">รหัสผ่านใหม่</label>

                  <input

                     id="admin-new-password"

                     type="text"

                     autoComplete="new-password"

                     value={newPassword}

                     onChange={(event) => setNewPassword(event.target.value)}

                     minLength={8}

                     maxLength={72}

                     required

                  />



                  <div className="admin-user-form-actions">

                     <button

                        type="submit"

                        className="refresh-button"

                        disabled={savingPassword}

                     >

                        {savingPassword ? 'กำลังบันทึก...' : 'บันทึกรหัสผ่าน'}

                     </button>



                     <button

                        type="button"

                        className="btn btn-neutral"

                        onClick={cancelPasswordEdit}

                        disabled={savingPassword}

                     >

                        ยกเลิก

                     </button>

                  </div>

               </form>

            </div>

         )}

      </section>

   );

}
