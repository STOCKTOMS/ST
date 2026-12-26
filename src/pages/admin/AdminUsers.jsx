

import { useEffect, useState } from 'react';

import { exportRowsToXlsx, prefetchExcelLib } from '../../lib/export/excel.js';
import { buildPeopleExportRows } from '../../lib/admin/peopleExport.js';
import { makeQuickFilters, sortPeople, SORT_OPTIONS } from '../../lib/admin/peopleQuick.js';

import SignatureManager from '../../components/user/SignatureManager.jsx';
import useAdminUsersData from '../../hooks/useAdminUsersData.js';
import useAdminUserActions from '../../hooks/useAdminUserActions.js';
import EditUserPanel from '../../components/admin/EditUserPanel.jsx';
import CreatedLoginPanel from '../../components/admin/CreatedLoginPanel.jsx';
import CreateLoginPanel from '../../components/admin/CreateLoginPanel.jsx';
import PasswordPanel from '../../components/admin/PasswordPanel.jsx';
import UsersFilterBar from '../../components/admin/UsersFilterBar.jsx';
import ImportPeoplePanel from '../../components/admin/ImportPeoplePanel.jsx';
import BulkLoginPanel from '../../components/admin/BulkLoginPanel.jsx';
import UserHistoryPanel from '../../components/admin/UserHistoryPanel.jsx';
import BulkEditBar from '../../components/admin/BulkEditBar.jsx';
import { personKey } from '../../lib/admin/peopleBulk.js';
import UsersTable from '../../components/admin/UsersTable.jsx';
import '../../styles/admin-users.css';
import {
  getDisplayName,
  mergePeople,
  makeRowRoles,
  filterPeople,
  countByDepartment,
  countByRole,
  buildDepartmentFilterOptions,
} from '../../lib/admin/peopleView.js';



import {
  RETIRED_ROLES,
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





   const [signatureUser, setSignatureUser] = useState(null);

   const [importNotice, setImportNotice] = useState('');
   const [selected, setSelected] = useState(() => new Set());
   const [newLogins, setNewLogins] = useState([]);
   const [quickFilter, setQuickFilter] = useState('all');
   const [sortBy, setSortBy] = useState('default');

   const [exporting, setExporting] = useState(false);
   const [exportError, setExportError] = useState('');

   useEffect(() => { prefetchExcelLib(); }, []);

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

   const {
      editingUser,
      editForm,
      setEditForm,
      savingEdit,
      editMessage,
      editError,
      passwordUser,
      newPassword,
      setNewPassword,
      savingPassword,
      passwordMessage,
      passwordError,
      loginUser,
      loginUsername,
      setLoginUsername,
      loginPassword,
      setLoginPassword,
      creatingLogin,
      loginError,
      createdLogin,
      setCreatedLogin,
      statusBusyUserId,
      statusMessage,
      statusError,
      startEdit,
      cancelEdit,
      handleSaveEdit,
      startLoginCreate,
      cancelLoginCreate,
      handleCreateLogin,
      startPasswordEdit,
      cancelPasswordEdit,
      handleSavePassword,
      handleSyncUsernameFromDirectory,
      handleDeleteUser,
      handleToggleStatus,
   } = useAdminUserActions({ reload, currentUserId, getUserRoles });

   const { allPeople } = mergePeople(users, employeeDirectory);
   const getRowRoles = makeRowRoles(getVisibleRoles);
   const quickFilters = makeQuickFilters(getLineLink, allPeople);
   const activeQuick = quickFilters.find((item) => item.key === quickFilter);
   const matchedUsers = filterPeople(allPeople, {
      search,
      statusFilter,
      departmentFilter,
      roleFilter,
      getRowRoles,
      getDepartmentName,
   });
   const filteredUsers = sortPeople(matchedUsers.filter(activeQuick.match), sortBy, getDepartmentName);
   const { departmentCounts, noDepartmentCount } = countByDepartment(allPeople);
   const { roleCounts, noRoleCount } = countByRole(allPeople, getVisibleRoles);
   const departmentFilterOptions = buildDepartmentFilterOptions(departments, departmentCounts);
   const hasActiveFilter =

      search.trim() !== '' ||

      statusFilter !== 'all' ||

      departmentFilter !== 'all' ||

      roleFilter !== 'all' ||

      quickFilter !== 'all';



   function clearFilters() {

      setSearch('');

      setStatusFilter('all');

      setDepartmentFilter('all');

      setRoleFilter('all');
      setQuickFilter('all');

   }



   // ส่งออกตามรายการที่เห็นบนจอ (ตามคำค้นและตัวกรอง)
   async function handleExport() {
      setExporting(true);
      setExportError('');
      try {
         const rows = buildPeopleExportRows(filteredUsers, { getDepartmentName, getRowRoles, getLineLink });
         await exportRowsToXlsx('ทะเบียนพนักงานและผู้ใช้งาน', 'ทะเบียนพนักงาน', rows);
      } catch (err) {
         setExportError(`ส่งออก Excel ไม่สำเร็จ: ${err.message || err}`);
      } finally {
         setExporting(false);
      }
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
               onClick={handleExport}
               disabled={exporting || filteredUsers.length === 0}
            >
               {exporting ? 'กำลังส่งออก...' : `ส่งออก Excel (${filteredUsers.length})`}
            </button>

            <button

               type="button"

               className="refresh-button"

               onClick={() => reload()}

            >

               รีเฟรชข้อมูล

            </button>

         </div>



         {error && <p className="error-message">{error}</p>}
         {importNotice && <p className="message">{importNotice}</p>}
         {exportError && <p className="error-message">{exportError}</p>}

         {editMessage && <p className="message">{editMessage}</p>}

         {!editingUser && editError && <p className="error-message">{editError}</p>}

         {passwordMessage && <p className="message">{passwordMessage}</p>}

         {passwordError && <p className="error-message">{passwordError}</p>}

         {statusMessage && <p className="message">{statusMessage}</p>}

         {statusError && <p className="error-message">{statusError}</p>}






         <ImportPeoplePanel people={allPeople} departments={departments} onDone={(notice) => { setImportNotice(notice); reload(); }} />

         <UserHistoryPanel people={allPeople} getDepartmentName={getDepartmentName} />

         <UsersFilterBar
            search={search}
            departmentFilter={departmentFilter}
            roleFilter={roleFilter}
            statusFilter={statusFilter}
            onSearchChange={setSearch}
            onDepartmentFilterChange={setDepartmentFilter}
            onRoleFilterChange={setRoleFilter}
            onStatusFilterChange={setStatusFilter}
            totalCount={allPeople.length}
            resultCount={filteredUsers.length}
            departmentFilterOptions={departmentFilterOptions}
            departmentCounts={departmentCounts}
            noDepartmentCount={noDepartmentCount}
            roleCounts={roleCounts}
            noRoleCount={noRoleCount}
            getDepartmentName={getDepartmentName}
            hasActiveFilter={hasActiveFilter}
            onClear={clearFilters}
         />



         <div className="admin-users-quick" role="group" aria-label="ตัวกรองด่วน">
            {quickFilters
               .filter((item) => !item.hideWhenEmpty || quickFilter === item.key || allPeople.some(item.match))
               .map((item) => (
               <button
                  key={item.key}
                  type="button"
                  aria-pressed={quickFilter === item.key}
                  onClick={() => setQuickFilter(item.key)}
               >
                  {item.label} ({allPeople.filter(item.match).length})
               </button>
            ))}
            <select
               className="search-input"
               aria-label="เรียงตาม"
               value={sortBy}
               onChange={(event) => setSortBy(event.target.value)}
            >
               {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>เรียง: {option.label}</option>
               ))}
            </select>
         </div>

         <BulkEditBar
            rows={filteredUsers}
            selected={selected}
            setSelected={setSelected}
            departments={departments}
            currentUserId={currentUserId}
            getUserRoles={getUserRoles}
            onDone={(notice) => { setImportNotice(notice); reload(); }}
         />

         <BulkLoginPanel
            rows={filteredUsers}
            people={allPeople}
            selected={selected}
            setSelected={setSelected}
            results={newLogins}
            setResults={setNewLogins}
            onFinished={reload}
         />

         <UsersTable
            selected={selected}
            onToggleSelect={(person) => setSelected((old) => {
               const next = new Set(old);
               if (!next.delete(personKey(person))) next.add(personKey(person));
               return next;
            })}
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
