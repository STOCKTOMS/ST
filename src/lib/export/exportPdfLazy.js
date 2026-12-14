// ห่อฟังก์ชันส่งออก PDF ให้โหลดไลบรารีหนัก (html2pdf / html2canvas / jsPDF) เมื่อกดพิมพ์จริงเท่านั้น
// และบันทึกประวัติแจ้งเตือน "ส่งออก PDF" หลังทำสำเร็จ (ผ่าน notifyActivity)
import { notifyActivity } from '../core/activityLog.js';

// โหลดไลบรารีส่งออก PDF ล่วงหน้าตอนเบราว์เซอร์ว่าง (หน้าที่มีปุ่มส่งออกเรียกใช้) เพื่อให้กดครั้งแรกไม่ต้องรอ
// ข้ามเมื่อผู้ใช้เปิดโหมดประหยัดข้อมูล หรือเน็ตช้า (ไม่เปลืองเน็ตมือถือ)
let prefetched = false;
export function prefetchPdfExport() {
  if (prefetched || typeof window === 'undefined') return;
  const conn = navigator.connection;
  if (conn?.saveData || ['slow-2g', '2g', '3g'].includes(conn?.effectiveType)) return;
  prefetched = true;
  const go = () => import('./exportPdf.js').catch(() => { prefetched = false; });
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(go, { timeout: 8000 });
  else setTimeout(go, 3000);
}

const run = async (name, describe, args) => {
  const result = await (await import('./exportPdf.js'))[name](...args);
  notifyActivity(`${describe(args)} สำเร็จ`, 'info');
  return result;
};

export const exportStockRequestPdf = (...args) => run('exportStockRequestPdf', () => 'ส่งออก PDF ใบเบิก', args);
export const exportReturnRequestPdf = (...args) => run('exportReturnRequestPdf', () => 'ส่งออก PDF ใบคืนของ', args);
export const exportBlankReturnPdf = (...args) => run('exportBlankReturnPdf', () => 'ส่งออก PDF ใบคืนของเปล่า', args);
export const exportStockCardPdf = (...args) =>
  run('exportStockCardPdf', ([a]) => `ส่งออก PDF สต็อคการ์ด${a?.part?.part_code ? ` ${a.part.part_code}` : ''}`, args);
export const exportAllProductsPdf = (...args) => run('exportAllProductsPdf', () => 'ส่งออก PDF สต็อคการ์ดสินค้าทั้งหมด', args);
export const exportLowStockPdf = (...args) => run('exportLowStockPdf', () => 'ส่งออก PDF รายการสินค้าใกล้หมด', args);
export const exportReportPdf = (...args) => run('exportReportPdf', () => 'ส่งออก PDF รายงานและสถิติ', args);
