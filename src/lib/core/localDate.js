/** วันที่ YYYY-MM-DD ตามเวลาของเครื่อง (ไม่ใช้ toISOString เพราะเป็น UTC ไทยจะได้วันเมื่อวานช่วง 00:00–06:59) */
export function localYmd(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
