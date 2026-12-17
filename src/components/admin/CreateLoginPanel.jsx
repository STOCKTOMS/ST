// แผง "สร้างบัญชี Login" ให้พนักงานที่อยู่ในทะเบียนแต่ยังเข้าสู่ระบบไม่ได้
// แยกออกจาก pages/admin/AdminUsers.jsx (REV.29) ไม่เปลี่ยนตรรกะและหน้าตา
import { getDisplayName } from '../../lib/admin/peopleView.js';
import { generateTempPassword } from '../../lib/admin/userHelpers.js';

export default function CreateLoginPanel({
  user,
  username,
  password,
  creating,
  error,
  onUsernameChange,
  onPasswordChange,
  onSubmit,
  onCancel,
}) {
  if (!user) return null;

  return (
    <div className="parts-panel admin-user-form-panel">
      <h3>สร้างบัญชี Login</h3>
      <p className="admin-user-form-subtitle">{getDisplayName(user)}</p>
      <p className="description">
        พนักงานคนนี้อยู่ในทะเบียนแต่ยังเข้าสู่ระบบไม่ได้ ระบบจะสร้างบัญชีโดยใช้ข้อมูลเดิมในทะเบียน
        (ชื่อ แผนก บทบาท) และบังคับให้เปลี่ยนรหัสผ่านเมื่อเข้าสู่ระบบครั้งแรก
      </p>
      <form onSubmit={onSubmit} className="admin-user-form-grid">
        <label htmlFor="admin-login-username">Username (ใช้เข้าสู่ระบบ)</label>
        <input
          id="admin-login-username"
          type="text"
          autoComplete="off"
          value={username}
          onChange={(event) => onUsernameChange(event.target.value)}
          minLength={3}
          maxLength={40}
          required
        />
        <label htmlFor="admin-login-password">รหัสผ่านชั่วคราว</label>
        <input
          id="admin-login-password"
          type="text"
          autoComplete="new-password"
          value={password}
          onChange={(event) => onPasswordChange(event.target.value)}
          minLength={8}
          maxLength={72}
          required
        />
        <div className="admin-user-form-actions">
          <button
            type="button"
            className="refresh-button"
            onClick={() => onPasswordChange(generateTempPassword())}
            disabled={creating}
          >
            สุ่มรหัสใหม่
          </button>
          <button type="submit" className="btn btn-primary" disabled={creating}>
            {creating ? 'กำลังสร้าง...' : 'สร้างบัญชี Login'}
          </button>
          <button type="button" className="btn btn-neutral" onClick={onCancel} disabled={creating}>
            ยกเลิก
          </button>
        </div>
      </form>
      {error && <p className="error-message">{error}</p>}
    </div>
  );
}
