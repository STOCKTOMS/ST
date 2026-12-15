// ตัวช่วยของ "พิมพ์ให้ระบบกรอกให้" (AiDraftBox): จับคู่คำที่ AI สกัดได้กับสินค้าจริง และรวมเข้ารายการในใบเบิก
import { matchParts } from './partSearch.js';

/**
 * หาสินค้าที่น่าจะตรงกับคำที่ AI สกัดมา ใช้การค้นหาเดียวกับช่องค้นหาในหน้าเบิก (รหัส ชื่อ ชื่อไทย ประเภท และชื่อพ้อง)
 * ถ้าค้นทั้งวลีแล้วไม่เจอ จะตัดคำท้ายทีละคำ (เช่น "สกรู 4x20 ดำ" → "สกรู 4x20" → "สกรู") จนกว่าจะเจอ
 */
export function candidatesFor(parts, query, limit = 6) {
  const terms = String(query ?? '').trim().split(/\s+/).filter(Boolean);
  for (let n = terms.length; n >= 1; n -= 1) {
    const hits = matchParts(parts, terms.slice(0, n).join(' '), limit);
    if (hits.length) return hits;
  }
  return [];
}

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * รวมรายการจากฉบับร่าง AI เข้ารายการเดิมของฟอร์ม (1 สินค้าต่อ 1 แถว สินค้าซ้ำจะบวกจำนวนเข้าแถวเดิม)
 * drafts: [{ part, quantity }] — คืน { items, added, merged } โดยไม่แก้ current
 */
export function mergeDraftItems(current, drafts) {
  const items = current.map((row) => ({ ...row }));
  let added = 0;
  let merged = 0;
  for (const { part, quantity } of drafts) {
    const q = round2(Number(quantity));
    if (!part || !(q > 0)) continue;
    const existing = items.find((row) => row.part.id === part.id);
    if (existing) {
      existing.quantity = String(round2(Number(existing.quantity) + q));
      merged += 1;
    } else {
      items.push({ part, description: part.part_name || '', extra: '', quantity: String(q), note: '' });
      added += 1;
    }
  }
  return { items, added, merged };
}
