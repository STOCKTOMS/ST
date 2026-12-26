// แผง "แก้ไขข้อมูลผู้ใช้งาน / ทะเบียนพนักงาน"
// แยกออกจาก pages/admin/AdminUsers.jsx (REV.29) ไม่เปลี่ยนตรรกะและหน้าตา
// state ของฟอร์มยังอยู่ที่หน้าแม่ (รับ form + setForm) เพื่อให้ handleSaveEdit อ่านค่าเดิมได้
import { getDisplayName } from '../../lib/admin/peopleView.js';
import { ROLE_OPTIONS, makeDefaultUsername } from '../../lib/admin/userHelpers.js';

export default function EditUserPanel({
  user,
  form,
  setForm,
  departments,
  saving,
  error,
  onSubmit,
  onCancel,
}) {
  if (!user) return null;

  const selectedDepartmentIds = form.department_ids || [];

  function updateField(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  return (
    <div className="parts-panel admin-user-form-panel">
      <h3>{user.isDirectoryOnly ? 'แก้ไขข้อมูลทะเบียนพนักงาน' : 'แก้ไขข้อมูลผู้ใช้งาน'}</h3>
      <p className="admin-user-form-subtitle">{getDisplayName(user)}</p>
      {error && <p className="error-message">{error}</p>}
      <form onSubmit={onSubmit} className="admin-user-form-grid">
        <label htmlFor="admin-user-full-name">ชื่อ-นามสกุล</label>
        <input
          id="admin-user-full-name"
          type="text"
          value={form.full_name}
          onChange={(event) => {
            const nextName = event.target.value;
            setForm((current) => {
              const oldDefault = makeDefaultUsername(current.full_name, user?.employee_code);
              const shouldRefreshUsername = !user?.username && (!current.username || current.username === oldDefault);
              return {
                ...current,
                full_name: nextName,
                ...(shouldRefreshUsername ? { username: makeDefaultUsername(nextName, user?.employee_code) } : {}),
              };
            });
          }}
          required
        />
        <label htmlFor="admin-user-username">Username สำหรับเข้าสู่ระบบ</label>
        <input
          id="admin-user-username"
          type="text"
          autoComplete="off"
          value={form.username}
          onChange={(event) => updateField('username', event.target.value)}
          placeholder="ระบบสร้างจากชื่อภาษาไทยให้อัตโนมัติ เช่น somchai"
          minLength={3}
          maxLength={40}
          required
        />
        <small className="description">ระบบถอดเสียงชื่อ-นามสกุลภาษาไทยเป็นอักษรอังกฤษให้อัตโนมัติ สามารถแก้ไขได้ และต้องไม่ซ้ำกับพนักงานคนอื่น</small>
        <label>แผนกที่มีสิทธิ์ (เลือกได้มากกว่า 1 แผนก)</label>
        <div
          className="admin-user-department-multi"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', maxHeight: '220px', overflowY: 'auto' }}
        >
          {departments
            .filter((department) => department.is_active !== false || selectedDepartmentIds.includes(String(department.id)))
            .map((department) => {
              const id = String(department.id);
              const checked = selectedDepartmentIds.includes(id);
              return (
                <label key={id} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 400 }}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(event) => {
                      const next = event.target.checked
                        ? [...new Set([...selectedDepartmentIds, id])]
                        : selectedDepartmentIds.filter((value) => value !== id);
                      updateField('department_ids', next);
                      updateField('department_id', next[0] || '');
                    }}
                  />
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
          value={form.position}
          onChange={(event) => updateField('position', event.target.value)}
        />
        <label htmlFor="admin-user-role">บทบาท</label>
        <select
          id="admin-user-role"
          value={form.role}
          onChange={(event) => updateField('role', event.target.value)}
          required
        >
          {ROLE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <div className="admin-user-form-actions">
          <button type="submit" className="refresh-button" disabled={saving}>
            {saving ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}
          </button>
          <button type="button" className="btn btn-neutral" onClick={onCancel} disabled={saving}>
            ยกเลิก
          </button>
        </div>
      </form>
    </div>
  );
}
