// ค่าตั้ง "จำนวนชั่วโมง" ที่จำไว้ในเครื่องผู้ใช้ (localStorage) เช่น เกณฑ์ใบเบิกค้างนานในหน้ารายงาน
// ฟังก์ชันล้วนรับ storage เป็นพารามิเตอร์ เพื่อทดสอบได้ และไม่พังเมื่อ storage ใช้ไม่ได้ (โหมดส่วนตัว/ถูกบล็อก)

export const HOURS_MIN = 1;
export const HOURS_MAX = 720;

/** ข้อความ -> จำนวนเต็ม 1–720 หรือ null ถ้าว่าง/ไม่ใช่ตัวเลข/ทศนิยม/นอกช่วง */
export function parseHours(raw) {
  const text = String(raw ?? '').trim();
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n >= HOURS_MIN && n <= HOURS_MAX ? n : null;
}

/** อ่านค่าที่จำไว้ ถ้าไม่มี/เสีย/อ่านไม่ได้ ใช้ fallback */
export function loadStoredHours(storage, key, fallback) {
  try {
    const n = parseHours(storage?.getItem(key));
    return n ?? fallback;
  } catch {
    return fallback;
  }
}

/** จำค่า (เฉพาะค่าที่ถูกต้อง) คืน true ถ้าบันทึกได้ */
export function saveStoredHours(storage, key, hours) {
  const n = parseHours(hours);
  if (n == null) return false;
  try {
    storage.setItem(key, String(n));
    return true;
  } catch {
    return false;
  }
}

/** localStorage ของเบราว์เซอร์ หรือ null ถ้าเข้าถึงไม่ได้ */
export function browserStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}
