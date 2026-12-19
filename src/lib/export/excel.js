// ส่งออก/นำเข้า Excel (.xlsx) ด้วย exceljs — โหลดแบบ dynamic เฉพาะตอนใช้งาน เพื่อไม่ให้หน้าเว็บหนักขึ้น
import { notifyActivity } from '../core/activityLog.js';
import { localYmd } from '../core/localDate.js';

const fileStamp = () => localYmd();

// กัน formula injection: ข้อความที่ขึ้นต้นด้วย = + - @ ให้เป็นข้อความธรรมดา
export function safeCell(v) {
  if (typeof v !== 'string') return v;
  return /^[=+\-@\t\r]/.test(v) && !/^-?\d+([.,]\d+)?$/.test(v) ? `'${v}` : v;
}

/** บันทึก workbook (ExcelJS) เป็นไฟล์ .xlsx ดาวน์โหลดลงเครื่อง ชื่อไฟล์ไม่ต่อวันที่ */
export async function saveWorkbook(wb, baseName) {
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${String(baseName).replace(/[\\/:*?"<>|]/g, '_')}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  notifyActivity(`ส่งออกไฟล์ Excel "${baseName}" สำเร็จ`, 'info');
}

export async function exportRowsToXlsx(baseName, sheetName, rows) {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName.slice(0, 31));
  rows.forEach((r) => ws.addRow(r.map(safeCell)));
  const head = ws.getRow(1);
  head.font = { bold: true };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F0FA' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  (ws.columns || []).forEach((col) => { // ไม่มีแถวเลย → ws.columns เป็น null
    let max = 8;
    col.eachCell({ includeEmpty: false }, (c) => { max = Math.max(max, Math.min(String(c.value ?? '').length + 2, 48)); });
    col.width = max;
  });
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${baseName}-${fileStamp()}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  notifyActivity(`ส่งออกไฟล์ Excel "${baseName}" สำเร็จ`, 'info');
}

/** อ่านไฟล์ .xlsx -> array ของแถว (array ของค่าเซลล์) จากชีตแรก; ไฟล์เกิน 20,000 แถวจะ throw (ไม่ตัดทิ้งเงียบ ๆ เพราะผู้ใช้จะเข้าใจว่านำเข้าครบ) */
export const MAX_IMPORT_ROWS = 20000;
export async function readXlsxRows(file) {
  if (file.size > 10 * 1024 * 1024) throw new Error('ไฟล์ใหญ่เกิน 10 MB');
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('ไม่พบชีตในไฟล์');
  const rows = [];
  let overLimit = false;
  ws.eachRow({ includeEmpty: false }, (row, i) => {
    if (i > MAX_IMPORT_ROWS) { overLimit = true; return; }
    const vals = row.values.slice(1).map((c) => (c && typeof c === 'object' ? (c.text ?? c.result ?? '') : c ?? ''));
    rows.push(vals);
  });
  if (overLimit) throw new Error(`ไฟล์มีมากกว่า ${MAX_IMPORT_ROWS.toLocaleString('en-US')} แถว กรุณาแบ่งไฟล์แล้วนำเข้าทีละส่วน`);
  return rows;
}

// โหลดไลบรารี Excel ล่วงหน้าตอนเบราว์เซอร์ว่าง (หน้าที่มีปุ่มส่งออก/นำเข้า Excel เรียกใช้) กดครั้งแรกจะไม่ต้องรอ
// ข้ามเมื่อเปิดโหมดประหยัดข้อมูลหรือเน็ตช้า
let excelPrefetched = false;
export function prefetchExcelLib() {
  if (excelPrefetched || typeof window === 'undefined') return;
  const conn = navigator.connection;
  if (conn?.saveData || ['slow-2g', '2g', '3g'].includes(conn?.effectiveType)) return;
  excelPrefetched = true;
  const go = () => import('exceljs').catch(() => { excelPrefetched = false; });
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(go, { timeout: 8000 });
  else setTimeout(go, 3000);
}
