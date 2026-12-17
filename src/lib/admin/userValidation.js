// ตรวจค่าที่กรอกในหน้าจัดการผู้ใช้ (ย้ายจาก useAdminUserActions.js ไม่เปลี่ยนเงื่อนไขและข้อความ)
// ทุกฟังก์ชันคืนข้อความผิดพลาด หรือ '' เมื่อผ่าน

export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,39}$/;

// รับ Username ที่ trim + ตัวพิมพ์เล็กแล้ว (ใช้ normalizeUsername ก่อน)
export function normalizeUsername(value) {
  return String(value ?? '').trim().toLowerCase();
}

export function validateUsername(username) {
  return USERNAME_PATTERN.test(username)
    ? ''
    : 'Username ต้องมี 3-40 ตัว ใช้ a-z, 0-9, จุด ขีดกลาง หรือขีดล่าง และขึ้นต้นด้วยตัวอักษรหรือตัวเลข';
}

// รหัสผ่านตอนสร้างบัญชี: 8-72 ตัว ข้อความเดียว
export function validateInitialPassword(password) {
  const length = String(password ?? '').length;
  return length < 8 || length > 72 ? 'รหัสผ่านต้องมี 8-72 ตัวอักษร' : '';
}

// รหัสผ่านใหม่ตอนเปลี่ยนรหัส: แยกข้อความสั้นเกิน/ยาวเกิน
export function validateNewPassword(password) {
  const length = String(password ?? '').length;
  if (length < 8) return 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร';
  if (length > 72) return 'รหัสผ่านต้องมีความยาวไม่เกิน 72 ตัวอักษร';
  return '';
}
