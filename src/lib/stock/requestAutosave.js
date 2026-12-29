// เก็บแบบฟอร์มใบเบิก / ใบคืนของเปล่าที่ยังไม่ส่งไว้ในเครื่อง (ใช้บนมือถือ) กันข้อมูลหายเมื่อเบราว์เซอร์โหลดหน้าใหม่
// แยกตามผู้ใช้ และทิ้งเองเมื่อเก่าเกิน 3 วัน ; อ่าน/เขียนไม่ได้ (เช่น โหมดส่วนตัว) ก็ทำงานต่อได้ตามปกติ
export const AUTOSAVE_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
// kind: 'req' = ใบเบิก, 'blank' = ใบคืนของเปล่า, 'return' = ใบคืนของอ้างอิงใบเบิก
const keyOf = (userId, kind) => `toms_${kind}_autosave:${userId}`;
const TEXT_FIELDS = ['jobName', 'jobNo', 'customerName', 'otherReason', 'reason'];

export function readRequestAutosave(userId, now = Date.now(), kind = 'req') {
  try {
    const data = JSON.parse(window.localStorage.getItem(keyOf(userId, kind)));
    if (!data || !Array.isArray(data.items) || !(now - data.savedAt < AUTOSAVE_MAX_AGE_MS)) return null;
    return data;
  } catch {
    return null;
  }
}

// ฟอร์มว่าง = ลบของที่เก็บไว้ (เช่น หลังส่งใบเบิกสำเร็จ)
export function writeRequestAutosave(userId, form, now = Date.now(), kind = 'req') {
  try {
    const empty = !form.items.length && TEXT_FIELDS.every((name) => !(form[name] || '').trim());
    if (empty) window.localStorage.removeItem(keyOf(userId, kind));
    else window.localStorage.setItem(keyOf(userId, kind), JSON.stringify({ ...form, savedAt: now }));
  } catch { /* ใช้ localStorage ไม่ได้ */ }
}
