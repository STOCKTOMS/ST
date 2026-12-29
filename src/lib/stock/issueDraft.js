// มือถือ: จำจำนวนจ่ายและหมายเหตุที่กรอกค้างไว้ เผื่อหน้าโหลดใหม่ (สลับแอป/เน็ตหลุด)
const PREFIX = 'toms.issueDraft.';
const OPEN_KEY = `${PREFIX}open`;
const MAX_AGE = 3 * 24 * 60 * 60 * 1000;

// ยอดจ่ายแล้วเปลี่ยน (มีคนจ่ายไปแล้ว) = ฉบับที่เก็บไว้ใช้ไม่ได้
export const issuedStamp = (items) => items.map((i) => `${i.id}:${Number(i.quantity_issued || 0)}`).sort().join('|');

export function readIssueDraft(requestId, stamp) {
  try {
    const d = JSON.parse(localStorage.getItem(PREFIX + requestId));
    if (d && d.stamp === stamp && Date.now() - d.savedAt < MAX_AGE) return d;
  } catch { /* อ่านไม่ได้ = ไม่มี */ }
  return null;
}

export function saveIssueDraft(requestId, data) {
  try {
    localStorage.setItem(PREFIX + requestId, JSON.stringify({ ...data, savedAt: Date.now() }));
    localStorage.setItem(OPEN_KEY, requestId);
  } catch { /* เต็ม/ปิดไว้ ข้ามได้ */ }
}

export function closeIssueDraft() {
  try { localStorage.removeItem(OPEN_KEY); } catch { /* ข้ามได้ */ }
}

export function clearIssueDraft(requestId) {
  try { localStorage.removeItem(PREFIX + requestId); } catch { /* ข้ามได้ */ }
  closeIssueDraft();
}

export function openIssueDraftId() {
  try { return localStorage.getItem(OPEN_KEY) || ''; } catch { return ''; }
}
