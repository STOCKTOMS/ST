import { useState } from 'react';
import { ROLE_LABELS, ROLE_OPTIONS } from '../../lib/admin/userHelpers.js';

/**
 * แถบค้นหา/ตัวกรอง และบรรทัดสรุปจำนวนที่พบ ของหน้าจัดการผู้ใช้ (เรนเดอร์อย่างเดียว)
 * ย้าย JSX มาจาก AdminUsers.jsx ไม่เปลี่ยนตรรกะ: ค่าตัวกรองและตัวนับคำนวณที่หน้าแม่
 */
export default function UsersFilterBar({
  search,
  departmentFilter,
  roleFilter,
  statusFilter,
  onSearchChange,
  onDepartmentFilterChange,
  onRoleFilterChange,
  onStatusFilterChange,
  totalCount,
  resultCount,
  departmentFilterOptions,
  departmentCounts,
  noDepartmentCount,
  roleCounts,
  noRoleCount,
  getDepartmentName,
  hasActiveFilter,
  onClear,
}) {
  // ใช้บนมือถือเท่านั้น (ปุ่มถูกซ่อนบนจอกว้างด้วย CSS)
  const [open, setOpen] = useState(false);
  const activeCount = [departmentFilter, roleFilter, statusFilter].filter((v) => v !== 'all').length;
  return (
    <>
         <div className={open ? 'admin-users-filters is-open' : 'admin-users-filters'}>
         <label htmlFor="admin-users-search">ค้นหาผู้ใช้งาน</label>
         <input
            id="admin-users-search"
            type="search"
            className="search-input"
            placeholder="ค้นหาชื่อ Username แผนก หรือบทบาท"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
         />
         <label htmlFor="admin-users-department-filter">กรองตามแผนก</label>
         <select
            id="admin-users-department-filter"
            className="search-input"
            value={departmentFilter}
            onChange={(event) => onDepartmentFilterChange(event.target.value)}
         >
            <option value="all">ทุกแผนก ({totalCount} คน)</option>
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
            onChange={(event) => onRoleFilterChange(event.target.value)}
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
            onChange={(event) => onStatusFilterChange(event.target.value)}
         >
            <option value="all">ทุกสถานะ</option>
            <option value="active">เปิดใช้งาน</option>
            <option value="inactive">ปิดใช้งาน</option>
         </select>
         </div>
         <button type="button" className="refresh-button admin-users-filter-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? 'ซ่อนตัวกรอง' : 'แสดงตัวกรอง'}{activeCount > 0 ? ` (ใช้อยู่ ${activeCount})` : ''}
         </button>
         <p className="description">
            พบพนักงานและผู้ใช้งาน {resultCount} รายการ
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
                     onClick={onClear}
                  >
                     ล้างตัวกรอง
                  </button>
               </>
            )}
         </p>
    </>
  );
}
