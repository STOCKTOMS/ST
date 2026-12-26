// ระบบแจ้งเตือน (toast) ส่วนกลางของ TOMS STOCK
// - notify.success / error / info : เรียกใช้จากโค้ดส่วนไหนก็ได้
// - trackedFetch : ใช้กับ Supabase เพื่อแจ้งผลทุกครั้งที่บันทึก/แก้ไข/ลบ/เข้าสู่ระบบ
//   ถ้าหน้าไหนแจ้งผลเองอยู่แล้ว จะไม่แจ้งซ้ำ

const listeners = new Set();
let counter = 0;
let lastSpecificAt = 0;
const recent = new Map(); // text -> timestamp (กันแจ้งซ้ำ)

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit(type, text, options = {}) {
  const message = String(text ?? '').trim();
  if (!message) return null;

  const now = Date.now();
  const key = `${type}:${message}`;
  if (recent.has(key) && now - recent.get(key) < 2500) return null;
  recent.set(key, now);
  if (recent.size > 100) {
    for (const [k, t] of recent) if (now - t > 10000) recent.delete(k);
  }

  if (!options.fallback) lastSpecificAt = now;

  const toast = {
    id: ++counter,
    type,
    message,
    duration: options.duration ?? (type === 'error' ? 9000 : type === 'success' ? 5000 : 4000),
  };
  listeners.forEach((listener) => listener(toast));
  return toast.id;
}

export const notify = {
  success: (text, options) => emit('success', text, options),
  error: (text, options) => emit('error', text, options),
  info: (text, options) => emit('info', text, options),
};

// เดาประเภทของข้อความจากข้อความที่หน้าต่าง ๆ แสดงอยู่แล้ว
export function guessType(text, element) {
  if (element?.classList.contains('error-message')) return 'error';
  if (/ไม่สำเร็จ|ผิดพลาด|ไม่สามารถ|ไม่พบ|ไม่มีสิทธิ์|ไม่ถูกต้อง|ล้มเหลว/.test(text)) return 'error';
  if (/^กำลัง/.test(text)) return 'info';
  return 'success';
}

// ---------- แจ้งเตือนสำรองจากการเรียก Supabase ----------

const FALLBACK_DELAY = 700;

function fallback(type, text) {
  const startedAt = Date.now();
  setTimeout(() => {
    // ถ้าหน้านั้นแจ้งผลเองไปแล้ว ไม่ต้องแจ้งซ้ำ
    if (lastSpecificAt >= startedAt - 50) return;
    emit(type, text, { fallback: true });
  }, FALLBACK_DELAY);
}

function describe(method, url) {
  let path;
  try {
    path = new URL(url, window.location.origin).pathname;
  } catch {
    path = String(url);
  }

  if (path.includes('/auth/v1/token')) {
    return String(url).includes('grant_type=password')
      ? { kind: 'login', ok: 'เข้าสู่ระบบสำเร็จ', fail: 'เข้าสู่ระบบไม่สำเร็จ Username หรือรหัสผ่านไม่ถูกต้อง' }
      : null; // refresh token ไม่ต้องแจ้ง
  }
  if (path.includes('/auth/v1/logout')) return { kind: 'logout', ok: 'ออกจากระบบแล้ว', fail: 'ออกจากระบบไม่สำเร็จ' };
  if (path.includes('/auth/v1/user') && method === 'PUT') {
    return { kind: 'user', ok: 'บันทึกข้อมูลบัญชีสำเร็จ', fail: 'บันทึกข้อมูลบัญชีไม่สำเร็จ' };
  }
  if (path.includes('/auth/v1/')) return { kind: 'auth', ok: null, fail: 'การยืนยันตัวตนไม่สำเร็จ' };
  if (path.includes('/functions/v1/')) return { kind: 'function', ok: 'ดำเนินการสำเร็จ', fail: 'ดำเนินการไม่สำเร็จ' };
  // ฟังก์ชันอ่านข้อมูลที่มีโค้ดสำรอง (ยังไม่ได้รัน migration ก็ใช้งานได้) ไม่ต้องขึ้นแจ้งเตือนเมื่อเรียกไม่สำเร็จ
  if (path.includes('/rest/v1/rpc/get_stock_alert_summary')) return null;
  if (path.includes('/rest/v1/rpc/')) return { kind: 'rpc', ok: null, fail: 'ดำเนินการไม่สำเร็จ' };
  // ประวัติแจ้งเตือนถูกบันทึก/ทำเครื่องหมายอ่านแล้วเบื้องหลัง สำเร็จไม่ต้องขึ้นป้าย (บังปุ่มบนมือถือ) พลาดยังแจ้ง
  if (path.includes('/rest/v1/user_notifications') && method !== 'GET') {
    return { kind: 'background', ok: null, fail: 'บันทึกประวัติแจ้งเตือนไม่สำเร็จ' };
  }
  if (path.includes('/rest/v1/')) {
    if (method === 'POST') return { kind: 'insert', ok: 'บันทึกข้อมูลสำเร็จ', fail: 'บันทึกข้อมูลไม่สำเร็จ' };
    if (method === 'PATCH' || method === 'PUT') return { kind: 'update', ok: 'อัปเดตข้อมูลสำเร็จ', fail: 'อัปเดตข้อมูลไม่สำเร็จ' };
    if (method === 'DELETE') return { kind: 'delete', ok: 'ลบข้อมูลสำเร็จ', fail: 'ลบข้อมูลไม่สำเร็จ' };
    return { kind: 'read', ok: null, fail: 'โหลดข้อมูลไม่สำเร็จ' };
  }
  return null;
}

function reason(status) {
  if (status === 401 || status === 403) return ' (ไม่มีสิทธิ์ทำรายการนี้ หรือเซสชันหมดอายุ)';
  if (status >= 500) return ' (เซิร์ฟเวอร์ขัดข้อง กรุณาลองใหม่อีกครั้ง)';
  return status ? ` (รหัส ${status})` : '';
}

export async function trackedFetch(input, init) {
  const method = String(init?.method || (typeof input !== 'string' && input?.method) || 'GET').toUpperCase();
  const url = typeof input === 'string' ? input : input?.url || String(input);
  const info = describe(method, url);

  try {
    const response = await fetch(input, init);

    if (info) {
      if (response.ok) {
        if (info.ok && method !== 'GET') fallback('success', info.ok);
      } else if (info.kind === 'read') {
        // ข้อผิดพลาดแบบ 4xx ตอนอ่านข้อมูลมักเป็นกรณีปกติ (เช่น ไม่พบแถว) จึงแจ้งเฉพาะ 5xx
        if (response.status >= 500) fallback('error', `${info.fail}${reason(response.status)}`);
      } else if (info.kind === 'login') {
        fallback('error', info.fail);
      } else {
        fallback('error', `${info.fail}${reason(response.status)}`);
      }
    }
    return response;
  } catch (error) {
    if (error?.name !== 'AbortError') {
      fallback('error', 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่');
    }
    throw error;
  }
}
