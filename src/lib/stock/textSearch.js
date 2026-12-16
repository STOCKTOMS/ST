// ค้นข้อความแบบหลายคำ: ทุกคำที่พิมพ์ (คั่นด้วยช่องว่าง) ต้องปรากฏในข้อมูลของรายการ ลำดับคำไม่สำคัญ
// เช่น "สมชาย คลัง" เจอใบเบิกของสมชายในแผนกคลัง (เดิมค้นทั้งประโยคเป็นข้อความเดียว จึงไม่เจอ)
const normalize = (value) => String(value ?? '').toLocaleLowerCase('th-TH').trim();

export function searchTerms(query) {
  return normalize(query).split(/\s+/).filter(Boolean);
}

/** fields = รายการค่าที่ค้นได้ของรายการนั้น (ค่าว่างถูกข้าม); ไม่มีคำค้น = ตรงทุกรายการ */
export function matchesAllTerms(fields, query) {
  const terms = searchTerms(query);
  if (!terms.length) return true;
  const text = normalize((fields || []).filter((v) => v !== null && v !== undefined && v !== '').join(' '));
  return terms.every((term) => text.includes(term));
}
