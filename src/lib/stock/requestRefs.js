import { supabase } from '../core/supabase.js';

const CHUNK = 150;

/** "รายละเอียดเพิ่มเติม" ที่กรอกในใบเบิก (บันทึกต่อท้ายชื่อวัสดุด้วย " — ") */
export function extraDetail(description) {
  const text = String(description || '');
  const at = text.indexOf(' — ');
  return at < 0 ? '' : text.slice(at + 3).trim();
}

async function selectByIds(table, columns, ids) {
  const map = new Map();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data, error } = await supabase.from(table).select(columns).in('id', ids.slice(i, i + CHUNK));
    if (error) console.warn(`Load ${table} failed:`, error.message);
    (data ?? []).forEach((row) => map.set(row.id, row));
  }
  return map;
}

/**
 * แถวความเคลื่อนไหวที่มาจากใบเบิก: เลขที่อ้างอิง = เลขที่ใบเบิก, หมายเหตุ = รายละเอียดเพิ่มเติม
 * แถวอื่น (รับเข้า / ปรับยอด) คงเดิม ไม่แก้ข้อมูลในฐานข้อมูล
 */
export async function applyRequestRefs(rows) {
  const itemIds = [...new Set(rows.map((r) => r.request_item_id).filter(Boolean))];
  if (!itemIds.length) return rows;
  const items = await selectByIds('stock_request_items', 'id, request_id, description', itemIds);
  const requestIds = [...new Set([...items.values()].map((i) => i.request_id).filter(Boolean))];
  const requests = await selectByIds('stock_requests', 'id, request_no', requestIds);
  return rows.map((row) => {
    const item = items.get(row.request_item_id);
    const requestNo = requests.get(item?.request_id)?.request_no;
    if (!requestNo) return row;
    return { ...row, reference_no: requestNo, note: extraDetail(item.description), from_request: true };
  });
}
