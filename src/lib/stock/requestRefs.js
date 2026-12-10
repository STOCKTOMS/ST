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

async function selectRowsBy(table, columns, column, values) {
  const out = [];
  for (let i = 0; i < values.length; i += CHUNK) {
    const { data, error } = await supabase.from(table).select(columns).in(column, values.slice(i, i + CHUNK));
    if (error) console.warn(`Load ${table} failed:`, error.message);
    out.push(...(data ?? []));
  }
  return out;
}

// เลขที่ใบเบิกที่ระบบเขียนไว้ในหมายเหตุตอนจ่ายวัสดุ: "จ่ายวัสดุตามใบเบิก <request_no>"
const REQUEST_NO_IN_NOTE = /ใบเบิก\s*([A-Za-z0-9][A-Za-z0-9\-_/.]*)/;
const requestNoFromNote = (row) => {
  const m = String(row.note || '').match(REQUEST_NO_IN_NOTE);
  return m ? m[1] : '';
};

/**
 * แถวความเคลื่อนไหวที่มาจากใบเบิก: รายการ = ผู้เบิก / ลูกค้า / เลขที่งาน, เลขที่อ้างอิง = เลขที่ใบเบิก, หมายเหตุ = รายละเอียดเพิ่มเติม
 * หมายเหตุ = รายละเอียดเพิ่มเติม + หมายเหตุการจ่ายของผู้จ่ายของ; แถวอื่น (รับเข้า / ปรับยอด) คงเดิม ไม่แก้ข้อมูลในฐานข้อมูล
 */
function withCardNote(row) {
  const edited = String(row.card_note || '').trim();
  // หมายเหตุที่แก้ไขเอง: ใช้ข้อความนี้อย่างเดียว (ไม่ต่อ Vendor / ผู้ทำรายการ)
  // orig_note: หมายเหตุเดิมของระบบ (ใช้ระบุแถวนับสต็อก ดู isCountRow ใน stockCards.js)
  return edited ? { ...row, orig_note: row.orig_note ?? row.note, note: edited, vendor_name: null, from_request: true } : row;
}

/**
 * @param opts.stockCard  true = โหมดสต็อคการ์ด (หน้าสต็อคการ์ด / ส่งออก PDF-Excel)
 *   - หมายเหตุ = เฉพาะที่ผู้จ่ายของกรอก (ตอนจ่ายวัสดุ หรือตอนตรวจรับคืนของ) ไม่ใส่รายละเอียดเพิ่มเติมของผู้เบิก/เหตุผลของผู้คืน
 *   - แถวรับคืนของ: เลขที่อ้างอิง = เลขที่ใบคืนของ (ไม่ใช่เลขใบเบิก)
 *   ที่อื่น (ประวัติความเคลื่อนไหวสินค้า / รายงาน Excel) ใช้ค่าเดิม
 */
export async function applyRequestRefs(rows, { stockCard = false } = {}) {
  if (!stockCard) return (await applyRequestRefsBase(rows)).map(withCardNote);
  // เก็บเลขที่ใบคืนของจากข้อมูลเดิมก่อน (applyRequestRefsBase จะเขียนทับหมายเหตุ/เลขอ้างอิง)
  const originals = rows.map((r) => ({ note: r.note, ref: r.reference_no }));
  const base = await applyRequestRefsBase(rows, true);
  const linked = await applyReturnRefs(base, originals);
  return linked.map(withCardNote);
}

// เลขที่ใบคืนของที่ระบบเขียนไว้ในหมายเหตุตอนรับคืน: "ตามใบคืนของ <return_request_no>: เหตุผล"
const RETURN_NO_IN_NOTE = /ใบคืนของ\s*([A-Za-z0-9][A-Za-z0-9\-_/.]*)/;
const isStockReturnRow = (row) => String(row.transaction_type || '').toLowerCase() === 'return';
const isBlankReturnRow = (row) =>
  String(row.transaction_type || '').toLowerCase() === 'receive' && /รับคืนของ|ใบคืนเปล่า/.test(String(row.note || ''));

/** ช่อง "รายการ" ของสต็อคการ์ด: ผู้เบิก / ลูกค้า / เลขที่งาน (ช่องที่ไม่มีข้อมูลแสดง N/A) */
const requestListLabel = (name, customer, job) =>
  [name, customer, job].map((v) => String(v || '').trim() || 'N/A').join(' / ');

async function loadProfileNames(userIds) {
  const names = {};
  const ids = [...new Set(userIds.filter(Boolean))];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data } = await supabase.from('profiles').select('user_id, full_name').in('user_id', ids.slice(i, i + CHUNK));
    (data ?? []).forEach((p) => {
      names[p.user_id] = p.full_name;
    });
  }
  return names;
}

/** แถวรับคืนของ: เลขที่อ้างอิง = เลขใบคืนของ, หมายเหตุ = หมายเหตุของผู้จ่ายของ (response_note ตอนตรวจรับ) */
async function applyReturnRefs(rows, originals) {
  const numbers = new Set();
  const returnNoOf = rows.map((row, i) => {
    if (!isStockReturnRow(row)) return '';
    const m = String(originals[i].note || '').match(RETURN_NO_IN_NOTE);
    const no = m ? m[1] : String(originals[i].ref || '').trim();
    if (no) numbers.add(no);
    return no;
  });
  const headers = new Map();
  if (numbers.size) {
    (await selectRowsBy('stock_return_requests', 'id, return_request_no, response_note, request_id, requester_id', 'return_request_no', [...numbers])).forEach((h) =>
      headers.set(h.return_request_no, h)
    );
  }

  // ช่อง "รายการ" ของแถวรับคืน = ผู้เบิก / ลูกค้า / เลขที่งาน ของใบเบิกต้นทาง
  const reqIds = [...new Set([...headers.values()].map((h) => h.request_id).filter(Boolean))];
  const reqById = reqIds.length ? await selectByIds('stock_requests', 'id, requester_id, customer_name, job_no', reqIds) : new Map();

  // ช่อง "รายการ" ของแถวใบคืนเปล่า = ผู้ทำใบคืนเปล่า / ลูกค้า / เลขที่งาน (หาจากเลขที่ใบคืนเปล่า)
  const slipNos = [...new Set(rows.filter(isBlankReturnRow).map((r) => String(r.reference_no || '').trim()).filter(Boolean))];
  const slipByNo = new Map();
  if (slipNos.length) {
    (await selectRowsBy('blank_return_slips', 'slip_no, created_by, customer_name, job_no', 'slip_no', slipNos)).forEach((sl) => slipByNo.set(sl.slip_no, sl));
  }

  const profileNames = await loadProfileNames([
    ...[...headers.values()].map((h) => h.requester_id || reqById.get(h.request_id)?.requester_id),
    ...[...slipByNo.values()].map((sl) => sl.created_by),
  ]);

  return rows.map((row, i) => {
    if (isBlankReturnRow(row)) {
      // ใบคืนของเปล่า: เลขอ้างอิง = เลขใบคืนเปล่าอยู่แล้ว / ข้อความของระบบไม่ใช่หมายเหตุผู้จ่ายของ
      const slip = slipByNo.get(String(row.reference_no || '').trim());
      return {
        ...row,
        orig_note: row.note,
        note: '',
        vendor_name: null,
        from_request: true,
        list_label: String(row.list_label || '').trim() || (slip ? requestListLabel(profileNames[slip.created_by], slip.customer_name, slip.job_no) : row.list_label),
      };
    }
    if (!isStockReturnRow(row)) return row;
    const header = headers.get(returnNoOf[i]);
    const req = reqById.get(header?.request_id);
    const who = profileNames[header?.requester_id || req?.requester_id];
    return {
      ...row,
      orig_note: originals[i].note,
      list_label: String(row.list_label || '').trim() || (header ? requestListLabel(who, req?.customer_name, req?.job_no) : row.list_label),
      reference_no: header?.return_request_no || returnNoOf[i] || row.reference_no,
      note: String(header?.response_note || '').trim(),
      vendor_name: null,
      from_request: true,
    };
  });
}

async function applyRequestRefsBase(rows, stockCard = false) {
  if (!rows.length) return rows;

  // 1) หาใบเบิกของแต่ละแถว — ทางหลัก: request_item_id, ทางสำรอง: issue_id (stock_issues.request_id), เลขที่ใบเบิกในหมายเหตุ
  const itemIds = [...new Set(rows.map((r) => r.request_item_id).filter(Boolean))];
  const items = itemIds.length ? await selectByIds('stock_request_items', 'id, request_id, part_id, description', itemIds) : new Map();

  // หมายเหตุการจ่าย (ที่ผู้จ่ายของกรอกตอนจ่ายวัสดุ) เก็บที่ stock_issues.note
  const issueIds = [...new Set(rows.map((r) => r.issue_id).filter(Boolean))];
  const issues = issueIds.length ? await selectByIds('stock_issues', 'id, note, request_id', issueIds) : new Map();

  // แถวที่ยังไม่ทราบใบเบิก → ลองอ่านเลขที่ใบเบิกจากหมายเหตุ
  const noteNos = new Set();
  rows.forEach((r) => {
    const viaItem = items.get(r.request_item_id)?.request_id;
    const viaIssue = issues.get(r.issue_id)?.request_id;
    if (!viaItem && !viaIssue) {
      const no = requestNoFromNote(r);
      if (no) noteNos.add(no);
    }
  });
  const requestsByNo = new Map();
  if (noteNos.size) {
    (await selectRowsBy('stock_requests', 'id, request_no', 'request_no', [...noteNos])).forEach((r) => requestsByNo.set(r.request_no, r.id));
  }

  const requestIdOf = (row) =>
    items.get(row.request_item_id)?.request_id || issues.get(row.issue_id)?.request_id || requestsByNo.get(requestNoFromNote(row)) || null;

  const requestIds = [...new Set(rows.map(requestIdOf).filter(Boolean))];
  if (!requestIds.length) return rows;

  const requests = await selectByIds('stock_requests', 'id, request_no, requester_id, customer_name, job_no', requestIds);

  // แถวที่ไม่มี request_item_id: หารายการวัสดุของใบเบิกนั้นจากคู่ (ใบเบิก, สินค้า) เพื่อดึง "รายละเอียดเพิ่มเติม"
  const needItem = rows.filter((r) => !items.get(r.request_item_id) && requestIdOf(r));
  const itemByRequestPart = new Map();
  if (needItem.length) {
    const reqIds = [...new Set(needItem.map(requestIdOf))];
    (await selectRowsBy('stock_request_items', 'id, request_id, part_id, description', 'request_id', reqIds)).forEach((it) => {
      const key = `${it.request_id}|${it.part_id}`;
      if (!itemByRequestPart.has(key)) itemByRequestPart.set(key, it);
    });
  }

  const userIds = [...new Set([...requests.values()].map((r) => r.requester_id).filter(Boolean))];
  const requesters = {};
  for (let i = 0; i < userIds.length; i += CHUNK) {
    const { data } = await supabase.from('profiles').select('user_id, full_name').in('user_id', userIds.slice(i, i + CHUNK));
    (data ?? []).forEach((p) => {
      requesters[p.user_id] = p.full_name;
    });
  }

  return rows.map((row) => {
    const request = requests.get(requestIdOf(row));
    if (!request?.request_no) return row;
    const item = items.get(row.request_item_id) || itemByRequestPart.get(`${request.id}|${row.part_id}`);
    // ช่อง "รายการ": ชื่อผู้เบิก / ชื่อลูกค้า / เลขที่งาน
    const listLabel = [requesters[request.requester_id], request.customer_name, request.job_no]
      .map((v) => String(v || '').trim() || 'N/A')
      .join(' / ');
    return {
      ...row,
      reference_no: request.request_no,
      note: [stockCard ? '' : extraDetail(item?.description), String(issues.get(row.issue_id)?.note || '').trim()].filter(Boolean).join(' · '),
      list_label: String(row.list_label || '').trim() || listLabel,
      from_request: true,
    };
  });
}
