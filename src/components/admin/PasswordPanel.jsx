// แผง "สร้างรหัสผ่านชั่วคราว" ของผู้ใช้ที่มีบัญชี Login แล้ว
// แยกออกจาก pages/admin/AdminUsers.jsx (REV.29) ไม่เปลี่ยนตรรกะและหน้าตา
import { getDisplayName } from '../../lib/admin/peopleView.js';
import { generateTempPassword } from '../../lib/admin/userHelpers.js';

export default function PasswordPanel({
  user,
  password,
  saving,
  onPasswordChange,
  onSubmit,
  onCancel,
}) {
  if (!user) return null;

  return (
    <div className="parts-panel admin-user-form-panel">
      <h3>สร้างรหัสผ่านชั่วคราว</h3>
      <p className="admin-user-form-subtitle">ระบบจะบังคับให้ผู้ใช้เปลี่ยนรหัสผ่านเมื่อเข้าสู่ระบบครั้งแรก</p>
      <button type="button" className="refresh-button" onClick={() => onPasswordChange(generateTempPassword())}>
        สร้างรหัสผ่านชั่วคราวอัตโนมัติ
      </button>
      <p className="admin-user-form-subtitle">{getDisplayName(user)}</p>
      <p className="description">
        Username ที่ใช้เข้าสู่ระบบ:{' '}
        <strong>{user.login_username || 'ยังไม่ได้ตั้ง (กรุณาแก้ไขและกำหนด Username ก่อน)'}</strong>
      </p>
      <form onSubmit={onSubmit} className="admin-user-form-grid">
        <label htmlFor="admin-new-password">รหัสผ่านใหม่</label>
        <input
          id="admin-new-password"
          type="text"
          autoComplete="new-password"
          value={password}
          onChange={(event) => onPasswordChange(event.target.value)}
          minLength={8}
          maxLength={72}
          required
        />
        <div className="admin-user-form-actions">
          <button type="submit" className="refresh-button" disabled={saving}>
            {saving ? 'กำลังบันทึก...' : 'บันทึกรหัสผ่าน'}
          </button>
          <button type="button" className="btn btn-neutral" onClick={onCancel} disabled={saving}>
            ยกเลิก
          </button>
        </div>
      </form>
    </div>
  );
}
