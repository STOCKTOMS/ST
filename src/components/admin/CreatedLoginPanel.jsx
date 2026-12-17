// แผง "สร้างบัญชี Login สำเร็จ" — แสดง username + รหัสผ่านชั่วคราวครั้งเดียว
// แยกออกจาก pages/admin/AdminUsers.jsx (REV.29) ไม่เปลี่ยนตรรกะและหน้าตา

export default function CreatedLoginPanel({ createdLogin, onClose }) {
  if (!createdLogin) return null;

  function handleCopy() {
    try {
      navigator.clipboard?.writeText(
        `Username: ${createdLogin.username}\nรหัสผ่านชั่วคราว: ${createdLogin.password}`,
      );
    } catch {
      /* คัดลอกไม่ได้ ให้ผู้ดูแลคัดลอกเอง */
    }
  }

  return (
    <div className="parts-panel admin-user-form-panel">
      <h3>สร้างบัญชี Login สำเร็จ</h3>
      <p className="admin-user-form-subtitle">{createdLogin.name}</p>
      <p className="description">Username: <strong>{createdLogin.username}</strong></p>
      <p className="description">รหัสผ่านชั่วคราว: <strong>{createdLogin.password}</strong></p>
      {createdLogin.signatureCopied && (
        <p className="message">นำลายเซ็นที่เก็บไว้ในทะเบียนพนักงานมาใช้กับบัญชีนี้แล้ว (พนักงานเปลี่ยนเองได้ที่หน้าลายเซ็น)</p>
      )}
      <p className="description">
        คัดลอกเก็บไว้ตอนนี้ เมื่อปิดหน้าต่างนี้จะดูรหัสชั่วคราวนี้อีกไม่ได้
        (ถ้าหายให้กด "จัดการรหัสผ่าน" เพื่อสร้างใหม่) ผู้ใช้จะถูกบังคับเปลี่ยนรหัสผ่านเมื่อเข้าสู่ระบบครั้งแรก
      </p>
      <div className="admin-user-form-actions">
        <button type="button" className="refresh-button" onClick={handleCopy}>
          คัดลอก
        </button>
        <button type="button" className="refresh-button" onClick={onClose}>
          ปิด
        </button>
      </div>
    </div>
  );
}
