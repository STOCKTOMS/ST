import { supabase } from '../core/supabase.js';

const DATA_BATCH_SIZE = 1000;
const BASE_COLUMNS = 'id, part_code, part_name, unit, min_stock, "ประเภทหลัก"';

// คอลัมน์ max_stock มาจาก migration 20261109 — ถ้ายังไม่ได้รัน ให้ถอยกลับไปใช้ชุดคอลัมน์เดิม ระบบจะได้ไม่พัง
const isMissingMaxColumn = (err) =>
  err && (err.code === '42703' || /max_stock/i.test(err.message || '')) && /column|max_stock/i.test(err.message || '');

async function fetchParts(columns) {
  const all = [];
  for (let from = 0; ; from += DATA_BATCH_SIZE) {
    const { data, error } = await supabase
      .from('parts')
      .select(columns)
      .eq('is_active', true)
      .order('part_code', { ascending: true })
      .range(from, from + DATA_BATCH_SIZE - 1);
    if (error) throw error;
    const batch = data ?? [];
    all.push(...batch);
    if (batch.length < DATA_BATCH_SIZE) break;
  }
  return all;
}

/**
 * โหลดรายการสินค้าที่เปิดใช้งานทั้งหมดจาก Supabase
 * รองรับข้อมูลมากกว่า 1,000 รายการด้วยการแบ่งโหลดเป็นชุด
 */
export async function loadAllActiveParts() {
  try {
    return await fetchParts(`${BASE_COLUMNS}, max_stock`);
  } catch (err) {
    if (!isMissingMaxColumn(err)) throw err;
    return fetchParts(BASE_COLUMNS);
  }
}

/** หมวดหมู่/ประเภทหลัก = 5 ตัวแรกของรหัสสินค้า (เหมือนสูตร =LEFT(รหัส,5) ในไฟล์ stock.xlsx) เช่น CS-BE0010001 -> CS-BE */
export const CATEGORY_LENGTH = 5;
export function categoryFromCode(code) {
  return String(code ?? '').trim().slice(0, CATEGORY_LENGTH);
}

/**
 * ประเภทหลักของสินค้า: ใช้ 5 ตัวแรกของรหัสสินค้าเสมอ
 * (ถ้าไม่มีรหัส ค่อยถอยกลับไปใช้ค่าในคอลัมน์ "ประเภทหลัก" ของตาราง parts)
 */
export function getCategoryCode(part) {
  return categoryFromCode(part?.part_code) || String(part?.['ประเภทหลัก'] ?? '').trim();
}

const toNumOrNull = (v) => {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};

/** ยอดคงเหลือ/จองรวมทุกคลัง ของสินค้าทุกรายการ -> { [part_id]: { onHand, reserved } } */
export async function loadStockByPart() {
  const map = {};
  for (let from = 0; ; from += DATA_BATCH_SIZE) {
    const { data, error } = await supabase
      .from('stock_balances')
      .select('part_id, quantity_on_hand, quantity_reserved')
      .range(from, from + DATA_BATCH_SIZE - 1);
    if (error) throw error;
    const batch = data ?? [];
    for (const row of batch) {
      const cur = map[row.part_id] || { onHand: 0, reserved: 0 };
      cur.onHand += Number(row.quantity_on_hand || 0);
      cur.reserved += Number(row.quantity_reserved || 0);
      map[row.part_id] = cur;
    }
    if (batch.length < DATA_BATCH_SIZE) break;
  }
  return map;
}

/** ตั้งค่า Min Level / Max Level ของสินค้า (admin / หัวหน้าคลัง) */
export async function updatePartLevels(partId, min, max) {
  const minV = toNumOrNull(min);
  const maxV = toNumOrNull(max);
  if (Number.isNaN(minV) || Number.isNaN(maxV)) throw new Error('Min / Max ต้องเป็นตัวเลข');
  if ((minV != null && minV < 0) || (maxV != null && maxV < 0)) throw new Error('Min / Max ต้องไม่ติดลบ');
  if (minV != null && maxV != null && maxV < minV) throw new Error('Max Level ต้องไม่น้อยกว่า Min Level');
  const { error } = await supabase.from('parts').update({ min_stock: minV ?? 0, max_stock: maxV }).eq('id', partId);
  if (error) {
    if (isMissingMaxColumn(error)) throw new Error('ฐานข้อมูลยังไม่มีคอลัมน์ max_stock — กรุณารัน migration 20261109_receive_details_minmax.sql ก่อน');
    throw error;
  }
  return { min_stock: minV ?? 0, max_stock: maxV };
}

/**
 * เพิ่มสินค้าใหม่ (ใช้ตอนรับเข้าสินค้าที่ยังไม่เคยมีในระบบ)
 * ประเภทหลัก = 5 ตัวแรกของรหัสสินค้าอัตโนมัติ (ค่าในตาราง parts ไม่ได้มีตารางแยก)
 */
export async function createPart({ code, name, unit, min, max }) {
  const part_code = String(code || '').trim();
  const part_name = String(name || '').trim();
  const cat = categoryFromCode(code);
  if (!part_code) throw new Error('กรุณากรอกรหัสสินค้า');
  if (!part_name) throw new Error('กรุณากรอกชื่อสินค้า');
  if (part_code.length < CATEGORY_LENGTH) throw new Error(`รหัสสินค้าต้องยาวอย่างน้อย ${CATEGORY_LENGTH} ตัวอักษร (ประเภทหลักใช้ ${CATEGORY_LENGTH} ตัวแรกของรหัส)`);
  const minV = toNumOrNull(min);
  const maxV = toNumOrNull(max);
  if (Number.isNaN(minV) || Number.isNaN(maxV)) throw new Error('Min / Max ต้องเป็นตัวเลข');
  if (minV != null && maxV != null && maxV < minV) throw new Error('Max Level ต้องไม่น้อยกว่า Min Level');

  const { data: dup, error: dupErr } = await supabase.from('parts').select('id').eq('part_code', part_code).limit(1);
  if (dupErr) throw dupErr;
  if (dup?.length) throw new Error(`รหัสสินค้า ${part_code} มีอยู่ในระบบแล้ว`);

  const row = { part_code, part_name, unit: String(unit || '').trim() || null, 'ประเภทหลัก': cat, min_stock: minV ?? 0, is_active: true };
  let res = await supabase.from('parts').insert(maxV != null ? { ...row, max_stock: maxV } : row).select(`${BASE_COLUMNS}`).single();
  if (res.error && maxV != null && isMissingMaxColumn(res.error)) {
    res = await supabase.from('parts').insert(row).select(`${BASE_COLUMNS}`).single();
  }
  if (res.error) throw res.error;
  return { ...res.data, max_stock: maxV };
}
