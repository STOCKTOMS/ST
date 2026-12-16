// สถิติสำหรับหน้ารายงาน (ฟังก์ชันล้วน ทดสอบได้ใน reportStats.test.js)

/**
 * ผู้เบิกมากสุด: นับจำนวนใบเบิกต่อคน
 * requests: [{ requester_id, requester?: { full_name } }]
 * คืน [{ id, name, count }] เรียงจากมากไปน้อย (จำนวนเท่ากันเรียงชื่อตามภาษาไทย) ตัดเหลือ limit
 * ใบที่ไม่มีผู้เบิก (ไม่มีทั้ง id และชื่อ) ข้าม ไม่รวมเป็น "ไม่ระบุ"
 */
export function topRequesters(requests, limit = 5) {
  const map = new Map();
  for (const r of requests || []) {
    const name = String(r?.requester?.full_name || '').trim();
    const id = r?.requester_id ?? (name ? `name:${name}` : null);
    if (id == null) continue;
    const prev = map.get(id) || { id, name: name || 'ไม่ทราบชื่อ', count: 0 };
    if (prev.name === 'ไม่ทราบชื่อ' && name) prev.name = name;
    prev.count += 1;
    map.set(id, prev);
  }
  return [...map.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'th'))
    .slice(0, Math.max(0, limit));
}
