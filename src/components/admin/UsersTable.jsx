import {
  getDisplayName,
  getPosition,
  isUserActive,
} from '../../lib/admin/peopleView.js';
import { getEmployeeCode } from '../../lib/admin/peopleQuick.js';
import { ROLE_LABELS, RETIRED_ROLES } from '../../lib/admin/userHelpers.js';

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

/**
 * ตารางรายชื่อพนักงาน/ผู้ใช้ของหน้าจัดการผู้ใช้ (เรนเดอร์อย่างเดียว)
 * ย้าย JSX มาจาก AdminUsers.jsx ไม่เปลี่ยนตรรกะ: ข้อมูลและตัวจัดการรับผ่าน props
 */
export default function UsersTable({
  rows,
  error,
  currentUserId,
  statusBusyUserId,
  getDepartmentName,
  getVisibleRoles,
  getLineLink,
  onEdit,
  onManageSignature,
  onDelete,
  onCreateLogin,
  onEditPassword,
  onToggleStatus,
  onSyncUsername,
  selected,
  onToggleSelect,
}) {
  return (
      <div className="table-wrap table-wrap-sticky">
         <table className="parts-table stack-table admin-users-table">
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
               {rows.map((profile) => {
                  const userRoles = profile.user_id ? getVisibleRoles(profile.user_id) : (profile.role && !RETIRED_ROLES.includes(profile.role) ? [profile.role] : []);
                  const active = isUserActive(profile);
                  const busy = Boolean(profile.user_id) && statusBusyUserId === profile.user_id;
                  const isSelf = Boolean(profile.user_id) && profile.user_id === currentUserId;
                  const lineLink = profile.user_id ? getLineLink(profile.user_id) : null;
                  return (
                     <tr key={profile.user_id || `directory-${profile.directory_id}`}>
                        <td data-label="ชื่อ-นามสกุล">
                           <div>
                              {onToggleSelect && (
                                 <input
                                    type="checkbox"
                                    aria-label={`เลือก ${getDisplayName(profile)}`}
                                    checked={selected.has(profile.user_id || `directory-${profile.directory_id}`)}
                                    onChange={() => onToggleSelect(profile)}
                                    style={{ width: 'auto', marginRight: 8 }}
                                 />
                              )}
                              {getDisplayName(profile)}
                              {getEmployeeCode(profile) && (
                                 <div><small className="description">รหัส {getEmployeeCode(profile)}</small></div>
                              )}
                           </div>
                        </td>
                        <td data-label="Username"><div> {profile.isDirectoryOnly ? (profile.username || profile.employee_code || '-')
                               : (profile.login_username || <span className="description">ยังไม่ได้ตั้ง Username</span>)}
                            {!profile.isDirectoryOnly && profile.directory_username && profile.directory_username !== String(profile.login_username || '').trim().toLowerCase() && (
                               <div>
                                  <small className="description">ในทะเบียน: {profile.directory_username}</small>{' '}
                                  <button
                                     type="button"
                                     className="btn btn-link btn-sm"
                                     disabled={busy}
                                     onClick={() => onSyncUsername(profile)}
                                  >
                                     ใช้ชื่อนี้ในการ Login
                                  </button>
                               </div> )} </div></td> <td data-label="แผนก">{getDepartmentName(profile.department_id)}</td> <td data-label="ตำแหน่ง">{getPosition(profile)}</td> <td data-label="บทบาท"> {userRoles.length
                              ? userRoles
                                    .map((role) => ROLE_LABELS[role] || role)
                                    .join(', ')
                              : 'ยังไม่ได้กำหนดบทบาท'}
                        </td>
                        <td data-label="สถานะ" style={{ whiteSpace: 'nowrap', minWidth: 130 }}>
                           <span
                              className={active ? 'message' : 'error-message'}
                              style={{ display: 'inline-block', whiteSpace: 'nowrap' }}
                           >
                              {active ? 'เปิดใช้งาน' : 'ปิดใช้งาน'}
                           </span>
                        </td>
                        <td data-label="บัญชี Login">{profile.isDirectoryOnly ? 'ยังไม่มีบัญชี Login' : 'มีบัญชี Login'}</td>
                        <td data-label="การเชื่อมต่อ LINE" style={{ minWidth: 170 }}><div> {lineLink ? (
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
                                 ยังไม่ได้เชื่อมต่อ </span> )} </div></td>
                        <td>
                           <div className="action-buttons">
                              <button
                                 type="button"
                                 className="refresh-button"
                                 onClick={() => onEdit(profile)}
                              >
                                 แก้ไขข้อมูล
                              </button>
                              {profile.isDirectoryOnly && profile.directory_id && (
                                 <button
                                    type="button"
                                    className="refresh-button"
                                    onClick={() => onCreateLogin(profile)}
                                    title="พนักงานคนนี้ยังไม่มีบัญชี Login ต้องสร้างบัญชีพร้อมตั้งรหัสผ่านก่อน จึงจะเปลี่ยนรหัสผ่านได้"
                                 >
                                    สร้างบัญชี Login / ตั้งรหัสผ่าน
                                 </button>
                              )}
                              <details className="row-more">
<summary>เพิ่มเติม</summary>
<div className="row-more-items">
{(profile.user_id || profile.directory_id) && (
                                 <button type="button" className="refresh-button" onClick={() => onManageSignature(profile)} title="เพิ่มหรือแก้ไขลายเซ็นแทนพนักงาน">
                                    จัดการลายเซ็น
                                 </button>
                              )}
                              {profile.user_id && (
                              <>
    <button
                                 type="button"
                                 className="refresh-button"
                                 onClick={() => onEditPassword(profile)}
                              >
                                 จัดการรหัสผ่าน
                              </button>
                              <button
                                 type="button"
                                 className={active ? 'danger-button' : 'refresh-button'}
                                 onClick={() => onToggleStatus(profile)}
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
                           <button
                                 type="button"
                                 className="danger-button"
                                 onClick={() => onDelete(profile)}
                                 disabled={busy || (profile.user_id && profile.user_id === currentUserId)}
                                 title={profile.user_id === currentUserId ? 'ไม่สามารถลบบัญชีตนเองได้' : 'ลบข้อมูลผู้ใช้งาน'}
                              >
                                 ลบข้อมูล
                              </button>
                              </div>
</details>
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
               {rows.length === 0 && (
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
  );
}
