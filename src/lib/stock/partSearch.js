import { getCategoryCode } from './parts.js';

// คำแปลชื่อเรียกภาษาไทยที่ใช้แสดงประกอบชื่อสินค้าเมื่อชื่อเป็นภาษาอังกฤษ
// เพิ่มคำได้โดยคงรูปแบบ key เป็นคำภาษาอังกฤษตัวพิมพ์เล็ก
const THAI_PART_NAMES = {
  bearing: 'แบริ่ง',
  bolt: 'โบลท์',
  nut: 'น็อต',
  screw: 'สกรู',
  washer: 'แหวนรอง',
  gasket: 'ปะเก็น',
  seal: 'ซีล',
  belt: 'สายพาน',
  chain: 'โซ่',
  pulley: 'พูลเลย์',
  coupling: 'คัปปลิ้ง',
  motor: 'มอเตอร์',
  pump: 'ปั๊ม',
  valve: 'วาล์ว',
  filter: 'ไส้กรอง',
  hose: 'สายยาง',
  pipe: 'ท่อ',
  switch: 'สวิตช์',
  sensor: 'เซนเซอร์',
  relay: 'รีเลย์',
  fuse: 'ฟิวส์',
  cable: 'สายไฟ',
  connector: 'ข้อต่อ',
};

const normalize = (value) => String(value ?? '').toLocaleLowerCase('th-TH').trim();

/** คืนคำแปลไทยสำหรับชื่อสินค้าภาษาอังกฤษที่รู้จัก; ถ้าไม่รู้จักคืนค่าว่าง */
export function thaiPartName(partName) {
  const words = normalize(partName).match(/[a-z]+/g) || [];
  const translated = [...new Set(words.map((word) => THAI_PART_NAMES[word]).filter(Boolean))];
  return translated.join(' / ');
}

// ตารางชื่อพ้อง (partSearchAliases.js ~53 KB) โหลดแยกหลังหน้าแรกแสดงแล้ว เพื่อให้เปิดแอปเร็วขึ้น
// ก่อนโหลดเสร็จ ค้นหาได้ตามปกติ (รหัส/ชื่อ/ชื่อไทย/ประเภท) พอโหลดเสร็จจะรวมชื่อพ้องให้อัตโนมัติ
let aliases = {};
let aliasVersion = 0;
let aliasPromise = null;
const aliasListeners = new Set();

export function loadPartSearchAliases() {
  if (!aliasPromise) {
    aliasPromise = import('./partSearchAliases.js')
      .then((mod) => {
        aliases = mod.PART_SEARCH_ALIASES || {};
        haystackCache = new WeakMap(); // ล้างข้อความค้นที่เคยคำนวณไว้ (ยังไม่มีชื่อพ้อง)
        aliasVersion += 1;
        aliasListeners.forEach((listener) => listener());
      })
      .catch(() => {
        aliasPromise = null; // โหลดไม่สำเร็จ → ลองใหม่ได้ครั้งหน้า ค้นหาแบบไม่มีชื่อพ้องไปก่อน
      });
  }
  return aliasPromise;
}

/** ใช้กับ useSyncExternalStore เพื่อให้หน้าจอคำนวณผลค้นหาใหม่เมื่อชื่อพ้องโหลดเสร็จ */
export function subscribePartSearch(listener) {
  aliasListeners.add(listener);
  return () => aliasListeners.delete(listener);
}
export const getPartSearchVersion = () => aliasVersion;

let haystackCache = new WeakMap();
function haystack(part) {
  if (!part || typeof part !== 'object') return '';
  let value = haystackCache.get(part);
  if (value === undefined) {
    const alias = aliases[String(part.part_code ?? '').trim()] ?? '';
    value = normalize([
      part.part_code,
      part.part_name,
      thaiPartName(part.part_name),
      getCategoryCode(part),
      alias,
    ].filter(Boolean).join(' '));
    haystackCache.set(part, value);
  }
  return value;
}

/** ค้นหาแบบหลายคำ: สินค้าต้องตรงกับทุกคำค้น โดยค้นจากรหัส ชื่อ ชื่อไทย ประเภท และ alias */
export function matchesPart(part, query) {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const text = haystack(part);
  return terms.every((term) => text.includes(term));
}

/** คืนรายการสินค้าที่ตรงกับคำค้น โดยจำกัดจำนวนผลลัพธ์ได้ */
export function matchParts(parts, query, limit = Infinity) {
  if (!Array.isArray(parts)) return [];
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const max = Number.isFinite(Number(limit)) ? Math.max(0, Number(limit)) : Infinity;
  if (max === 0) return [];
  const results = [];
  for (const part of parts) {
    if (matchesPart(part, query)) {
      results.push(part);
      if (results.length >= max) break;
    }
  }
  return results;
}
