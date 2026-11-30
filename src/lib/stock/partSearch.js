import { getCategoryCode } from './parts.js';
import { PART_SEARCH_ALIASES } from './partSearchAliases.js';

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

const haystackCache = new WeakMap();
function haystack(part) {
  if (!part || typeof part !== 'object') return '';
  let value = haystackCache.get(part);
  if (value === undefined) {
    const alias = PART_SEARCH_ALIASES[String(part.part_code ?? '').trim()] ?? '';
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
