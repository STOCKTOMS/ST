import { supabase } from '../core/supabase.js';
import { fetchAllRows } from '../core/fetchAll.js';

const DATA_BATCH_SIZE = 1000;
const BASE_COLUMNS = 'id, part_code, part_name, unit, min_stock, "ประเภทหลัก"';

// คอลัมน์ max_stock มาจาก migration 20261109 — ถ้ายังไม่ได้รัน ให้ถอยกลับไปใช้ชุดคอลัมน์เดิม ระบบจะได้ไม่พัง
const isMissingMaxColumn = (err) =>
  err && (err.code === '42703' || /max_stock/i.test(err.message || '')) && /column|max_stock/i.test(err.message || '');

async function fetchParts(columns) {
  return fetchAllRows(
    (from, to, withCount) =>
      supabase
        .from('parts')
        .select(columns, withCount ? { count: 'exact' } : undefined)
        .eq('is_active', true)
        .order('part_code', { ascending: true })
        .order('id', { ascending: true }) // กันลำดับสลับเมื่อรหัสซ้ำ ระหว่างดึงหลายหน้าพร้อมกัน
        .range(from, to),
    { pageSize: DATA_BATCH_SIZE }
  );
}

async function fetchActiveParts() {
  try {
    return await fetchParts(`${BASE_COLUMNS}, max_stock`);
  } catch (err) {
    if (!isMissingMaxColumn(err)) throw err;
    return fetchParts(BASE_COLUMNS);
  }
}

/* ---------- แคชรายการสินค้า: โหลดครั้งเดียว ใช้ร่วมกันทุกหน้า ---------- */
const PARTS_TTL_MS = 60_000; // เกินเวลานี้จะโหลดใหม่ (กันข้อมูลเก่าเมื่อมีคนอื่นแก้ Min/Max หรือเพิ่มสินค้า)
let partsCache = null; // { at: เวลาที่โหลดเสร็จ, list }
let partsInflight = null; // Promise ที่กำลังโหลดอยู่ — หลายหน้าเรียกพร้อมกันจะรอตัวเดียวกัน
let partsGeneration = 0; // เพิ่มทุกครั้งที่ล้างแคช เพื่อทิ้งผลของการโหลดที่เริ่มก่อนล้าง

/** ล้างแคชสินค้า (เรียกหลังเพิ่ม/แก้ไขสินค้า หรือเมื่อออกจากระบบ) */
export function invalidatePartsCache() {
  partsCache = null;
  partsInflight = null;
  partsGeneration += 1;
}

// ออกจากระบบ → ล้างแคช (ผู้ใช้คนถัดไปอาจมีสิทธิ์ RLS ต่างกัน) — ข้ามเมื่อไม่มี supabase.auth (เช่นในเทสต์)
supabase?.auth?.onAuthStateChange?.((event) => {
  if (event === 'SIGNED_OUT') invalidatePartsCache();
});

/**
 * รายการสินค้าที่เปิดใช้งานทั้งหมด (ใช้ร่วมกันทุกหน้า)
 * - โหลดครั้งแรกจาก Supabase แล้วเก็บไว้ ครั้งต่อไปคืนจากแคชทันที (ไม่เกิน 60 วินาที)
 * - เรียกพร้อมกันหลายที่ → ยิงฐานข้อมูลครั้งเดียว
 * - { force: true } บังคับโหลดใหม่
 * คืนอาร์เรย์ใหม่ทุกครั้ง (แก้ไข/เรียงอาร์เรย์ที่ได้ไม่กระทบหน้าอื่น) แต่ตัวสินค้าแต่ละชิ้นใช้ร่วมกัน — ห้ามแก้ค่าในตัวสินค้าตรง ๆ
 */
export async function loadAllActiveParts({ force = false } = {}) {
  if (!force && partsCache && Date.now() - partsCache.at < PARTS_TTL_MS) {
    return [...partsCache.list];
  }
  if (!force && partsInflight) return [...(await partsInflight)];

  const generation = partsGeneration;
  const promise = fetchActiveParts()
    .then((list) => {
      if (generation === partsGeneration) partsCache = { at: Date.now(), list };
      return list;
    })
    .finally(() => {
      if (partsInflight === promise) partsInflight = null;
    });
  partsInflight = promise;
  return [...(await promise)];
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
  const rows = await fetchAllRows(
    (from, to, withCount) =>
      supabase
        .from('stock_balances')
        .select('part_id, quantity_on_hand, quantity_reserved', withCount ? { count: 'exact' } : undefined)
        .order('part_id').order('warehouse_id').order('location_id')
        .range(from, to),
    { pageSize: DATA_BATCH_SIZE }
  );
  const map = {};
  for (const row of rows) {
    const cur = map[row.part_id] || { onHand: 0, reserved: 0 };
    cur.onHand += Number(row.quantity_on_hand || 0);
    cur.reserved += Number(row.quantity_reserved || 0);
    map[row.part_id] = cur;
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
  invalidatePartsCache();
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
  invalidatePartsCache();
  return { ...res.data, max_stock: maxV };
}
