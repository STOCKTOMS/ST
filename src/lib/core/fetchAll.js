/**
 * ดึงข้อมูลทุกแถวของ query ที่ต้องแบ่งหน้า (Supabase จำกัด 1,000 แถวต่อครั้ง)
 *
 * วิธีเดิม: ดึงทีละหน้าต่อกัน (หน้า 2 รอหน้า 1 เสร็จก่อน) → ช้าเมื่อข้อมูลหลายพันแถว
 * วิธีนี้: ดึงหน้าแรกพร้อมขอจำนวนแถวรวม (count) แล้วดึงหน้าที่เหลือ "พร้อมกัน"
 *
 * buildPage(from, to, withCount) ต้องคืน query ที่ await ได้ ({ data, error, count })
 *   - withCount = true เฉพาะหน้าแรก (ให้ใส่ { count: 'exact' } ใน select)
 * ผลลัพธ์เรียงตามหน้าเหมือนเดิมเสมอ
 */
/** ข้อมูลมีมากกว่าเพดาน maxRows จึงอ่านไม่ครบ (โยนเฉพาะเมื่อเปิด strict) */
export class RowLimitError extends Error {
  constructor(maxRows) {
    super(`ข้อมูลมีมากกว่า ${maxRows.toLocaleString('en-US')} แถว อ่านไม่ครบ จึงไม่แสดงผลเพื่อป้องกันตัวเลขผิดพลาด`);
    this.name = 'RowLimitError';
    this.maxRows = maxRows;
  }
}

/**
 * strict = true: ถ้าข้อมูลเกินเพดาน maxRows ให้ throw RowLimitError แทนการตัดทิ้งเงียบ ๆ
 * ใช้กับข้อมูลที่ตัวเลขผิดแล้วอันตราย (เช่น ยอดคงเหลือที่อ่านไม่ครบทำให้สินค้าถูกนับว่า "หมด")
 * ค่าเริ่มต้นเป็น false เพื่อคงพฤติกรรมเดิมของผู้เรียกที่ตัดทอนได้
 */
export async function fetchAllRows(
  buildPage,
  { pageSize = 1000, maxRows = 50000, concurrency = 5, strict = false } = {}
) {
  const first = await buildPage(0, pageSize - 1, true);
  if (first.error) throw first.error;
  const rows = [...(first.data ?? [])];
  if (rows.length < pageSize) return rows;

  const countKnown = typeof first.count === 'number';
  const total = countKnown ? Math.min(first.count, maxRows) : null;
  // รู้จำนวนรวมและเกินเพดาน = ตัดทิ้งแน่นอน ; ไม่รู้จำนวนรวมจะตัดสินจากหน้าสุดท้ายที่ยังเต็มตอนชนเพดาน
  let capped = countKnown && first.count > maxRows;
  let from = pageSize;

  // รู้จำนวนรวมแล้ว → ดึงหน้าที่เหลือพร้อมกันเป็นรอบ ๆ (รอบละ concurrency หน้า)
  if (total !== null) {
    const starts = [];
    for (let s = pageSize; s < total; s += pageSize) starts.push(s);
    for (let i = 0; i < starts.length; i += concurrency) {
      const wave = starts.slice(i, i + concurrency);
      const results = await Promise.all(wave.map((s) => buildPage(s, s + pageSize - 1, false)));
      for (const res of results) {
        if (res.error) throw res.error;
        rows.push(...(res.data ?? []));
      }
    }
    from = starts.length ? starts[starts.length - 1] + pageSize : pageSize;
    // จำนวนรวมอาจเปลี่ยนระหว่างโหลด: ถ้าหน้าสุดท้ายยังเต็ม ให้ไล่ต่อทีละหน้า
    if (rows.length < from) {
      if (capped && strict) throw new RowLimitError(maxRows);
      return rows;
    }
  }

  // ไม่รู้จำนวนรวม (หรือยังมีข้อมูลเหลือ) → ไล่ต่อทีละหน้าแบบเดิม
  let finished = false;
  for (; from < maxRows; from += pageSize) {
    const res = await buildPage(from, from + pageSize - 1, false);
    if (res.error) throw res.error;
    const batch = res.data ?? [];
    rows.push(...batch);
    if (batch.length < pageSize) { finished = true; break; }
  }
  if (!finished && !countKnown) capped = true;
  if (capped && strict) throw new RowLimitError(maxRows);
  return rows;
}
