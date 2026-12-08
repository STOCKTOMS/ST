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
 * แถวความเคลื่อนไหวที่มาจากใบเบิก: รายการ = ผู้เบิก / ลูกค้า / เลขที่งาน, เลขที่อ้างอิง = เลขที่ใบเบิก, หมายเหตุ = รายละเอียดเพิ่มเติม
 * หมายเหตุ = รายละเอียดเพิ่มเติม + หมายเหตุการจ่ายของผู้จ่ายของ; แถวอื่น (รับเข้า / ปรับยอด) คงเดิม ไม่แก้ข้อมูลในฐานข้อมูล
 */
function withCardNote(row) {
  const edited = String(row.card_note || '').trim();
  // หมายเหตุที่แก้ไขเอง: ใช้ข้อความนี้อย่างเดียว (ไม่ต่อ Vendor / ผู้ทำรายการ)
  return edited ? { ...row, note: edited, vendor_name: null, from_request: true } : row;
}

export async function applyRequestRefs(rows) {
  return (await applyRequestRefsBase(rows)).map(withCardNote);
}

async function applyRequestRefsBase(rows) {
  const itemIds = [...new Set(rows.map((r) => r.request_item_id).filter(Boolean))];
  if (!itemIds.length) return rows;
  const items = await selectByIds('stock_request_items', 'id, request_id, description', itemIds);
  const requestIds = [...new Set([...items.values()].map((i) => i.request_id).filter(Boolean))];
  // หมายเหตุการจ่าย (ที่ผู้จ่ายของกรอกตอนจ่ายวัสดุ) เก็บที่ stock_issues.note
  const issueIds = [...new Set(rows.map((r) => r.issue_id).filter(Boolean))];
  const issues = issueIds.length ? await selectByIds('stock_issues', 'id, note', issueIds) : new Map();
  const requests = await selectByIds('stock_requests', 'id, request_no, requester_id, customer_name, job_no', requestIds);
  const userIds = [...new Set([...requests.values()].map((r) => r.requester_id).filter(Boolean))];
  const requesters = {};
  for (let i = 0; i < userIds.length; i += CHUNK) {
    const { data } = await supabase.from('profiles').select('user_id, full_name').in('user_id', userIds.slice(i, i + CHUNK));
    (data ?? []).forEach((p) => {
      requesters[p.user_id] = p.full_name;
    });
  }
  return rows.map((row) => {
    const item = items.get(row.request_item_id);
    const request = requests.get(item?.request_id);
    if (!request?.request_no) return row;
    // ช่อง "รายการ": ชื่อผู้เบิก / ชื่อลูกค้า / เลขที่งาน
    const listLabel = [requesters[request.requester_id], request.customer_name, request.job_no]
      .map((v) => String(v || '').trim() || 'N/A')
      .join(' / ');
    return { ...row, reference_no: request.request_no, note: [extraDetail(item.description), String(issues.get(row.issue_id)?.note || '').trim()].filter(Boolean).join(' · '), list_label: String(row.list_label || '').trim() || listLabel, from_request: true };
  });
}
