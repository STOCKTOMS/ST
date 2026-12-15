import { STATUS_LABELS } from './constants.js';

// ติดตามการเพิ่ม/แก้ไข/ลบข้อมูลทุกอย่างที่ทำผ่าน supabase client
// แล้วส่งเป็น "การแจ้งเตือน" ให้ App.jsx โดยไม่ต้องแก้ทีละหน้า
//
// ใช้งาน: installActivityTracking(supabase) หนึ่งครั้ง แล้ว setActivityListener(fn)
// fn ถูกเรียกด้วย { message, category } เมื่อการทำงานสำเร็จ
//
// ข้อความแจ้งเตือนจะมีรายละเอียดของรายการนั้นๆ เช่น เลขที่ใบเบิก ชื่อสินค้า ชื่อผู้ใช้
// ถ้าข้อมูลในคำสั่งไม่พอ ระบบจะ select ข้อมูลเพิ่มจากฐานข้อมูล (ไม่นับเป็นการแจ้งเตือน)

/* =========================
   ตารางและชื่อภาษาไทย
========================= */

const fmt = {
  quoted: (value) => (value ? `"${String(value).trim()}"` : ''),
  join: (...parts) => parts.filter((part) => part && String(part).trim()).join(' '),
};

// name(row) = ข้อความระบุรายการนั้นๆ
const TABLES = {
  parts: {
    label: 'สินค้า',
    name: (r) => fmt.quoted(fmt.join(r.part_code, r.part_name)),
  },
  part_categories: { label: 'ประเภทสินค้า', name: (r) => fmt.quoted(r.name) },
  departments: { label: 'แผนก', name: (r) => fmt.quoted(r.name) },
  warehouses: { label: 'คลังสินค้า', name: (r) => fmt.quoted(r.name) },
  profiles: {
    label: 'ข้อมูลผู้ใช้',
    name: (r) => fmt.quoted(r.full_name),
  },
  user_roles: { label: 'บทบาทผู้ใช้', refUser: true },
  user_signatures: { label: 'ลายเซ็น', refUser: true },
  signatures: { label: 'ลายเซ็น', refUser: true },
  stock_requests: { label: 'ใบเบิก', name: (r) => (r.request_no ? `เลขที่ ${r.request_no}` : '') },
  stock_request_items: { label: 'รายการในใบเบิก', refRequest: true },
  stock_issues: { label: 'การจ่ายวัสดุ', refRequest: true },
  stock_returns: { label: 'การรับคืนวัสดุ', refRequest: true },
  stock_return_items: { label: 'รายการรับคืนวัสดุ', refRequest: true },
  stock_return_requests: { label: 'ใบคืนของ', name: (r) => (returnNoOf(r) ? `เลขที่ ${returnNoOf(r)}` : ''), refRequest: true },
  stock_return_request_items: { label: 'รายการในใบคืนของ', refReturn: true },
  approval_actions: { label: 'การลงนามอนุมัติใบเบิก', refRequest: true },
  line_links: { label: 'การเชื่อมต่อ LINE' },
  admin_watch_settings: { label: 'การตั้งค่าติดตามความเคลื่อนไหวทั้งระบบ' },
  stock_return_drafts: { label: 'ฉบับร่างใบคืนของ' },
  stock_transactions: { label: 'ประวัติสต็อก' },
  stock_balances: { label: 'ยอดคงเหลือสต็อก' },
  employee_directory: { label: 'ทะเบียนพนักงาน', name: (r) => fmt.quoted(r.full_name) },
  employee_department_access: { label: 'สิทธิ์แผนกของผู้ใช้', refUser: true },
  employee_directory_department_access: { label: 'สิทธิ์แผนกในทะเบียนพนักงาน' },
  employee_directory_signatures: { label: 'ลายเซ็นในทะเบียนพนักงาน' },
  push_subscriptions: { label: 'การแจ้งเตือนผ่านเบราว์เซอร์ (Push)' },
  request_photos: { label: 'รูปแนบเอกสาร' },
};

// จำเลขที่ใบคืนของที่หน้าเว็บรู้อยู่แล้ว เพื่อใช้ในข้อความแจ้งเตือน
const returnNoCache = new Map();
export function rememberReturnNo(id, no) {
  if (id && no) returnNoCache.set(String(id), no);
}

function returnNoOf(r) {
  return r.return_request_no || r.return_no || r.document_no || '';
}

const ACTION_LABELS = { insert: 'เพิ่ม', update: 'แก้ไข', delete: 'ลบ', upsert: 'บันทึก' };
const ACTION_CATEGORY = { insert: 'create', update: 'update', delete: 'delete', upsert: 'update' };

// ชื่อฟิลด์ที่แสดงในวงเล็บ "(แก้ไข: ...)" เมื่อแก้ไขข้อมูล
const FIELD_LABELS = {
  full_name: 'ชื่อ-สกุล',
  department_id: 'แผนก',
  position: 'ตำแหน่ง',
  name: 'ชื่อ',
  part_name: 'ชื่อสินค้า',
  part_code: 'รหัสสินค้า',
  unit: 'หน่วย',
  reason: 'เหตุผล',
  description: 'รายละเอียด',
  job_name: 'ชื่องาน',
  job_no: 'เลขที่งาน',
  customer_name: 'ชื่อลูกค้า',
  quantity_requested: 'จำนวนเบิก',
  note: 'หมายเหตุ',
  username: 'Username',
  role: 'บทบาท',
};

const ROLE_LABELS = {
  admin: 'ผู้ดูแลระบบ',
  requester: 'ผู้รับของหรือคืนของ',
  approver: 'ผู้อนุมัติใบเบิก',
  department_approver: 'ผู้อนุมัติใบเบิก (แผนก)',
  store_head: 'ผู้อนุมัติจ่ายของหรือรับคืน',
};

const RETURN_STATUS_VERBS = {
  received: 'ยืนยันรับคืนของ',
  rejected: 'ไม่รับคืนของ',
  not_received: 'ไม่รับคืนของ',
  cancelled: 'ยกเลิก',
  pending: 'ตั้งสถานะรอตรวจรับ',
};

// ตารางที่ไม่ต้องแจ้งเตือน (กันวนซ้ำ)
const IGNORED_TABLES = ['user_notifications'];

const GROUP_WINDOW_MS = 1500;

/* =========================
   ตัวช่วยพื้นฐาน
========================= */

let listener = null;
let rawFrom = null; // supabase.from ตัวเดิม (ไม่ถูกดักจับ) ใช้ดึงรายละเอียด
const recentKeys = new Map();

export function setActivityListener(fn) {
  listener = typeof fn === 'function' ? fn : null;
}

// ส่งการแจ้งเตือนเอง สำหรับการกระทำที่ไม่ผ่าน supabase เช่น ส่งออก PDF
export function notifyActivity(message, category = 'info') {
  if (listener && message) listener({ message, category });
}

// ข้อความเดียวกันที่เกิดซ้ำภายในช่วงสั้นๆ (เช่น วนเพิ่มทีละรายการ) ให้แจ้งครั้งเดียว
function emit(message, category) {
  if (!listener || !message) return;

  const now = Date.now();
  const last = recentKeys.get(message);
  if (last && now - last < GROUP_WINDOW_MS) return;

  recentKeys.set(message, now);
  setTimeout(() => recentKeys.delete(message), GROUP_WINDOW_MS);

  listener({ message, category });
}

async function fetchOne(table, column, value, columns = '*') {
  if (!rawFrom || value === undefined || value === null || value === '') return null;
  try {
    const { data } = await rawFrom(table).select(columns).eq(column, value).limit(1);
    return Array.isArray(data) ? data[0] ?? null : data ?? null;
  } catch {
    return null;
  }
}

async function fetchByFilters(table, filters) {
  if (!rawFrom || !filters.length) return null;
  try {
    let query = rawFrom(table).select('*');
    for (const [kind, a, b] of filters) {
      if (kind === 'eq') query = query.eq(a, b);
      else if (kind === 'in') query = query.in(a, b);
      else if (kind === 'match') query = query.match(a);
    }
    const { data } = await query.limit(1);
    return Array.isArray(data) ? data[0] ?? null : data ?? null;
  } catch {
    return null;
  }
}

// เลขที่ใบเบิกไม่เปลี่ยนหลังสร้าง จึงจำไว้ได้ (หนึ่งการกระทำมักถามเลขเดียวกันหลายครั้ง) และดึงเฉพาะคอลัมน์ที่ใช้
const requestNoCache = new Map();
const REQUEST_NO_CACHE_MAX = 200;

async function requestNoById(id) {
  const key = String(id ?? '');
  if (requestNoCache.has(key)) return requestNoCache.get(key);
  const row = await fetchOne('stock_requests', 'id', id, 'request_no');
  const no = row?.request_no || '';
  if (no && key) {
    if (requestNoCache.size >= REQUEST_NO_CACHE_MAX) requestNoCache.delete(requestNoCache.keys().next().value);
    requestNoCache.set(key, no);
  }
  return no;
}

async function userNameById(userId) {
  const row = await fetchOne('profiles', 'user_id', userId, 'full_name');
  if (!row) return '';
  return fmt.quoted(row.full_name);
}

async function returnInfoById(id) {
  const row = await fetchOne('stock_return_requests', 'id', id);
  if (!row) return { no: '', requestNo: '' };
  const requestNo = row.request_id ? await requestNoById(row.request_id) : '';
  return { no: returnNoOf(row) || returnNoCache.get(String(id)) || `ใบคืน ${String(id).slice(0, 8)}`, requestNo };
}

const withRef = (text) => (text ? ` ${text}` : '');

function changedFields(payload) {
  if (!payload || Array.isArray(payload) || typeof payload !== 'object') return '';
  const names = Object.keys(payload)
    .map((key) => FIELD_LABELS[key])
    .filter(Boolean);
  return names.length ? ` (แก้ไข: ${names.join(', ')})` : '';
}

/* =========================
   ข้อความของการ insert / update / delete / upsert
========================= */

async function describeMutation({ table, method, payload, filters, result, prefetched }) {
  const info = TABLES[table] || {};
  const label = info.label || 'ข้อมูล';
  const verb = ACTION_LABELS[method];

  const payloadRow = Array.isArray(payload) ? payload[0] || {} : payload || {};
  const resultRows = Array.isArray(result?.data)
    ? result.data
    : result?.data && typeof result.data === 'object'
      ? [result.data]
      : [];

  let row = { ...payloadRow, ...(prefetched || {}), ...(resultRows[0] || {}) };

  // update / upsert ที่ไม่ได้ select กลับมา: ดึงแถวที่แก้ไขเพื่อให้รู้ว่าเป็นรายการไหน
  if (!prefetched && !resultRows.length && method !== 'insert' && filters.length) {
    const fetched = await fetchByFilters(table, filters);
    if (fetched) row = { ...row, ...fetched, ...payloadRow };
  }

  let count = 1;
  if (Array.isArray(payload)) count = payload.length || 1;
  else if (resultRows.length > 1) count = resultRows.length;
  else {
    const inFilter = filters.find(([kind, , value]) => kind === 'in' && Array.isArray(value));
    if (inFilter) count = inFilter[2].length || 1;
  }

  // ข้อมูลอ้างอิง (ใบเบิก / ใบคืนของ / ผู้ใช้)
  let ref = '';
  if (info.refRequest && row.request_id) {
    const no = await requestNoById(row.request_id);
    if (no) ref = `ในใบเบิก เลขที่ ${no}`;
  }
  if (info.refReturn && row.return_request_id) {
    const { no, requestNo } = await returnInfoById(row.return_request_id);
    if (no) ref = `ในใบคืนของ เลขที่ ${no}${requestNo ? ` (ใบเบิก ${requestNo})` : ''}`;
  }
  let userName = '';
  if (info.refUser || table === 'profiles') {
    userName = row.full_name
      ? fmt.quoted(row.full_name)
      : row.user_id
        ? await userNameById(row.user_id)
        : '';
  }

  // ---------- ข้อความเฉพาะบางกรณี ----------
  if (table === 'departments' && method === 'update' && typeof payloadRow.is_active === 'boolean' && Object.keys(payloadRow).length === 1) {
    return `${payloadRow.is_active ? 'เปิดใช้งาน' : 'ปิดใช้งาน'}แผนก ${info.name(row)} สำเร็จ`;
  }

  if (table === 'stock_return_requests' && method === 'update' && payloadRow.status) {
    const action = RETURN_STATUS_VERBS[payloadRow.status];
    const reqNo = ref || (row.request_id ? `ในใบเบิก เลขที่ ${await requestNoById(row.request_id)}` : '');

    // หาเลขที่ใบคืน: จากแถว -> จาก cache ที่หน้าเว็บบอกไว้ -> ดึงจากฐานข้อมูล -> id ย่อ
    let returnLabel = info.name(row);
    if (!returnLabel && row.id && returnNoCache.has(String(row.id))) {
      returnLabel = `เลขที่ ${returnNoCache.get(String(row.id))}`;
    }
    if (!returnLabel && row.id) {
      const full = await fetchOne('stock_return_requests', 'id', row.id);
      if (full) returnLabel = info.name(full);
    }
    returnLabel = returnLabel || `ใบคืน ${String(row.id || '').slice(0, 8)}`;

    const base = action
      ? `${action}ตามใบคืนของ ${returnLabel}`
      : `แก้ไขสถานะใบคืนของ ${returnLabel} เป็น "${RETURN_STATUS_VERBS[payloadRow.status] || 'สถานะใหม่'}"`;
    const note = payloadRow.response_note ? ` (หมายเหตุ: ${String(payloadRow.response_note).slice(0, 60)})` : '';
    return `${base}${reqNo && !/เลขที่\s*$/.test(reqNo) ? ` ${reqNo}` : ''}${note} สำเร็จ`;
  }

  if (table === 'stock_requests' && method === 'update' && payloadRow.status) {
    return `เปลี่ยนสถานะใบเบิก ${info.name(row)} เป็น "${STATUS_LABELS[payloadRow.status] || payloadRow.status}" สำเร็จ`;
  }

  if (table === 'user_signatures' || table === 'signatures') {
    return `${method === 'delete' ? 'ลบ' : 'บันทึก'}ลายเซ็น${userName ? `ของ ${userName}` : ''} สำเร็จ`;
  }

  if (table === 'user_roles') {
    const role = row.role ? ` เป็น "${ROLE_LABELS[row.role] || row.role}"` : '';
    return `${verb}บทบาทผู้ใช้${userName ? ` ${userName}` : ''}${role} สำเร็จ`;
  }

  // ---------- สิทธิ์แผนก: ระบบลบแล้วเพิ่มใหม่ทุกครั้งที่บันทึก จึงแจ้งเฉพาะตอนเพิ่ม ----------
  if (table === 'employee_department_access' || table === 'employee_directory_department_access') {
    if (method === 'delete') return '';
    let who = userName;
    if (table === 'employee_directory_department_access' && row.directory_id) {
      const dir = await fetchOne('employee_directory', 'id', row.directory_id);
      who = dir?.full_name ? fmt.quoted(dir.full_name) : '';
    }
    return `กำหนดสิทธิ์แผนกของ${who ? ` ${who}` : 'ผู้ใช้'} (${count} แผนก) สำเร็จ`;
  }

  if (table === 'employee_directory_signatures') {
    return `${method === 'delete' ? 'ลบ' : 'บันทึก'}ลายเซ็นในทะเบียนพนักงาน สำเร็จ`;
  }

  if (table === 'push_subscriptions') {
    return `${method === 'delete' ? 'ปิด' : 'เปิด'}การแจ้งเตือนผ่านเบราว์เซอร์ (Push) สำเร็จ`;
  }

  if (table === 'request_photos') {
    return `แนบรูปประกอบเอกสาร ${count} รูป สำเร็จ`;
  }

  // ---------- ข้อความทั่วไป ----------
  if (count > 1) {
    return `${verb}${label} ${count} รายการ${withRef(ref)} สำเร็จ`;
  }

  const name = info.name ? info.name(row) : '';
  const detail = name && name.trim() ? ` ${name.trim()}` : '';
  const edited = method === 'update' ? changedFields(payloadRow) : '';

  return `${verb}${label}${detail}${withRef(ref)}${edited} สำเร็จ`;
}

/* =========================
   ข้อความของ rpc
========================= */

const SHORT = (text, max = 60) => {
  const value = String(text || '').trim();
  return value.length > max ? `${value.slice(0, max)}…` : value;
};

// rpc ที่ทำงานเบื้องหลังอัตโนมัติ ไม่ต้องแจ้งเตือน (เช่น ล้างฉบับร่างเก่าทุกครั้งที่เปิดหน้า "ฉบับร่างของฉัน")
// record_receive_details เป็นการบันทึกรายละเอียด (PO/ใบส่งของ/ผู้ขาย) ต่อท้าย adjust_stock ซึ่งแจ้งไปแล้ว จึงไม่แจ้งซ้ำ
// count_rows_by_status เป็นการนับตัวเลขบนหน้าหลัก (อ่านอย่างเดียว) ถูกเรียกทุกครั้งที่เปิด/รีเฟรชหน้าหลัก
const SILENT_RPCS = new Set(['purge_my_stale_drafts', 'record_receive_details', 'count_rows_by_status']);

// rpc ที่ชื่อขึ้นต้นแบบนี้คืออ่านข้อมูลอย่างเดียว ไม่ใช่การเปลี่ยนแปลง จึงไม่ต้องแจ้งเตือน
// (กัน rpc อ่านข้อมูลตัวใหม่ที่เพิ่มในอนาคตหลุดมาเป็น "ดำเนินการในระบบ สำเร็จ")
const READ_ONLY_RPC_PREFIX = /^(count|get|list|search|fetch|find|check|is|has|can|load|read|stat|summary|report)_/;

// Edge Function ที่ไม่ใช่การเปลี่ยนแปลงข้อมูล (login เกิดก่อนมีผู้ใช้ / AI แค่แยกข้อความเป็นรายการ)
const SILENT_FUNCTIONS = new Set(['login-with-username', 'ai-parse-request']);

const RPC_HANDLERS = {
  async create_stock_request(args, result) {
    const row = Array.isArray(result?.data) ? result.data[0] : result?.data;
    const no = row?.request_no;
    const job = args.p_job_name ? `งาน: ${SHORT(args.p_job_name, 40)}` : '';
    const items = Array.isArray(args.p_items) ? `${args.p_items.length} รายการ` : '';
    const extra = [job, items].filter(Boolean).join(', ');
    return `ส่งใบเบิก${no ? ` เลขที่ ${no}` : ''}${extra ? ` (${extra})` : ''} สำเร็จ`;
  },

  async decide_stock_request(args) {
    const no = await requestNoById(args.p_request_id);
    const verb =
      args.p_action === 'approved' ? 'อนุมัติ' : args.p_action === 'rejected' ? 'ไม่อนุมัติ' : 'ดำเนินการ';
    const comment = args.p_comment ? ` (ความเห็น: ${SHORT(args.p_comment)})` : '';
    return `${verb}ใบเบิก${no ? ` เลขที่ ${no}` : ''}${comment} สำเร็จ`;
  },

  async cancel_stock_request(args) {
    const no = await requestNoById(args.p_request_id);
    const reason = args.p_reason ? ` (เหตุผล: ${SHORT(args.p_reason)})` : '';
    return `ยกเลิกใบเบิก${no ? ` เลขที่ ${no}` : ''}${reason} สำเร็จ`;
  },

  async update_stock_request(args) {
    const no = await requestNoById(args.p_request_id);
    const items = Array.isArray(args.p_items) ? ` (${args.p_items.length} รายการ)` : '';
    return `แก้ไขใบเบิก${no ? ` เลขที่ ${no}` : ''}${items} สำเร็จ`;
  },

  async receive_stock_return(args) {
    const no = await requestNoById(args.p_request_id);
    const items = Array.isArray(args.p_items) ? ` (${args.p_items.length} รายการ)` : '';
    return `รับคืนวัสดุเข้าคลังตามใบเบิก${no ? ` เลขที่ ${no}` : ''}${items} สำเร็จ`;
  },

  async create_return_request(args, result) {
    const row = Array.isArray(result?.data) ? result.data[0] : result?.data;
    const requestNo = await requestNoById(args.p_request_id);
    const items = Array.isArray(args.p_items) ? `${args.p_items.length} รายการ` : '';
    const extra = [requestNo ? `ใบเบิก ${requestNo}` : '', items].filter(Boolean).join(', ');
    return `สร้างใบคืนของ${row?.return_request_no ? ` เลขที่ ${row.return_request_no}` : ''}${extra ? ` (${extra})` : ''} สำเร็จ`;
  },

  async create_return_for_approval(args, result) {
    const row = Array.isArray(result?.data) ? result.data[0] : result?.data;
    const requestNo = await requestNoById(args.p_request_id);
    const items = Array.isArray(args.p_items) ? `${args.p_items.length} รายการ` : '';
    const extra = [requestNo ? `ใบเบิก ${requestNo}` : '', items].filter(Boolean).join(', ');
    return `ส่งใบคืนของ${row?.result_return_request_no ? ` เลขที่ ${row.result_return_request_no}` : ''}${extra ? ` (${extra})` : ''} เพื่อขออนุมัติสำเร็จ`;
  },

  async decide_return_approval(args, result) {
    const row = Array.isArray(result?.data) ? result.data[0] : result?.data;
    const no = row?.result_return_request_no;
    return `${args.p_action === 'approved' ? 'อนุมัติ' : 'ไม่อนุมัติ'}ใบคืนของ${no ? ` เลขที่ ${no}` : ''} สำเร็จ`;
  },

  async create_return_and_restock(args, result) {
    const row = Array.isArray(result?.data) ? result.data[0] : result?.data;
    const requestNo = await requestNoById(args.p_request_id);
    const items = Array.isArray(args.p_items) ? `${args.p_items.length} รายการ` : '';
    const extra = [requestNo ? `ใบเบิก ${requestNo}` : '', items].filter(Boolean).join(', ');
    return `สร้างใบคืนของ${row?.return_request_no ? ` เลขที่ ${row.return_request_no}` : ''}${extra ? ` (${extra})` : ''} และเพิ่มสต็อกสำเร็จ`;
  },

  async cancel_return_request(args) {
    const { no, requestNo } = await returnInfoById(args.p_return_request_id);
    const reason = args.p_reason ? ` (เหตุผล: ${SHORT(args.p_reason)})` : '';
    return `ยกเลิกใบคืนของ${no ? ` เลขที่ ${no}` : ''}${requestNo ? ` (ใบเบิก ${requestNo})` : ''}${reason} สำเร็จ`;
  },

  async update_return_request(args) {
    const { no, requestNo } = await returnInfoById(args.p_return_request_id);
    const items = Array.isArray(args.p_items) ? ` ${args.p_items.length} รายการ` : '';
    return `แก้ไขใบคืนของ${no ? ` เลขที่ ${no}` : ''}${requestNo ? ` (ใบเบิก ${requestNo})` : ''}${items ? ` (${items.trim()})` : ''} สำเร็จ`;
  },

  async create_stock_request_draft(args, result) {
    const row = Array.isArray(result?.data) ? result.data[0] : result?.data;
    const no = row?.request_no;
    const job = args.p_job_name ? `งาน: ${SHORT(args.p_job_name, 40)}` : '';
    const items = Array.isArray(args.p_items) ? `${args.p_items.length} รายการ` : '';
    const extra = [job, items].filter(Boolean).join(', ');
    return `บันทึกฉบับร่างใบเบิก${no ? ` เลขที่ ${no}` : ''}${extra ? ` (${extra})` : ''} สำเร็จ`;
  },

  async submit_stock_request_draft(args) {
    const no = await requestNoById(args.p_request_id);
    return `ส่งฉบับร่างใบเบิก${no ? ` เลขที่ ${no}` : ''} เพื่อขออนุมัติ สำเร็จ`;
  },

  async issue_stock_request(args) {
    const no = await requestNoById(args.p_request_id);
    const items = Array.isArray(args.p_items) ? ` (${args.p_items.length} รายการ)` : '';
    return `จ่ายวัสดุและตัดสต็อกตามใบเบิก${no ? ` เลขที่ ${no}` : ''}${items} สำเร็จ`;
  },

  async receive_stock_return_and_close(args) {
    const no = await requestNoById(args.p_request_id);
    const items = Array.isArray(args.p_items) ? ` (${args.p_items.length} รายการ)` : '';
    return `รับคืนวัสดุเข้าคลังและปิดใบคืนของตามใบเบิก${no ? ` เลขที่ ${no}` : ''}${items} สำเร็จ`;
  },

  async save_return_draft(args) {
    const no = await requestNoById(args.p_request_id);
    const items = Array.isArray(args.p_items) ? ` (${args.p_items.length} รายการ)` : '';
    return `บันทึกฉบับร่างใบคืนของ${no ? ` อ้างอิงใบเบิก ${no}` : ''}${items} สำเร็จ`;
  },

  async submit_return_draft(args, result) {
    const row = Array.isArray(result?.data) ? result.data[0] : result?.data;
    return `ส่งฉบับร่างเป็นใบคืนของ${row?.return_request_no ? ` เลขที่ ${row.return_request_no}` : ''} เพื่อขออนุมัติ สำเร็จ`;
  },

  async delete_return_draft() {
    return 'ลบฉบับร่างใบคืนของ สำเร็จ';
  },

  async purge_my_stale_drafts(args) {
    return `ล้างฉบับร่างเก่าที่ไม่ได้แก้ไขเกิน ${args?.p_days ?? ''} วัน สำเร็จ`.replace('เกิน  วัน', 'เกินกำหนด');
  },

  async create_line_link_code() {
    return 'สร้างรหัสเชื่อมต่อ LINE สำเร็จ';
  },

  async create_purchase_request(args, result) {
    const row = Array.isArray(result?.data) ? result.data[0] : result?.data;
    const items = Array.isArray(args.p_items) ? ` (${args.p_items.length} รายการ)` : '';
    return `สร้างใบขอซื้อ${row?.pr_no ? ` เลขที่ ${row.pr_no}` : ''}${items} สำเร็จ`;
  },

  async adjust_stock(args) {
    const part = args.p_part_id ? await fetchOne('parts', 'id', args.p_part_id) : null;
    const partText = part ? ` สินค้า ${fmt.quoted(fmt.join(part.part_code, part.part_name))}` : '';
    const mode = args.p_mode === 'receive' ? 'บันทึกรับสินค้าเข้าคลัง' : args.p_mode === 'adjust' ? 'ปรับยอดสต็อก' : 'บันทึกรับเข้า/ปรับยอดสต็อก';
    return `${mode}${partText} สำเร็จ`;
  },
};

// rpc ที่ยังไม่มีข้อความเฉพาะ: ดึงรายละเอียดจากพารามิเตอร์ที่รู้จัก
async function describeGenericRpc(fn, args) {
  const parts = [];
  if (args?.p_request_id) {
    const no = await requestNoById(args.p_request_id);
    if (no) parts.push(`ใบเบิก เลขที่ ${no}`);
  }
  if (args?.p_return_request_id) {
    const { no } = await returnInfoById(args.p_return_request_id);
    if (no) parts.push(`ใบคืนของ เลขที่ ${no}`);
  }
  if (args?.p_part_id) {
    const part = await fetchOne('parts', 'id', args.p_part_id);
    if (part) parts.push(`สินค้า ${fmt.quoted(fmt.join(part.part_code, part.part_name))}`);
  }
  return `ดำเนินการในระบบ${parts.length ? ` ${parts.join(' ')}` : ''} สำเร็จ`;
}

/* =========================
   ข้อความของ Edge Functions
========================= */

// pre = ข้อมูลที่ต้องดึงไว้ก่อนเรียก (เช่น ชื่อผู้ใช้ก่อนถูกลบ)
async function describeFunction(name, body, data, pre = '') {
  const action = body?.action;

  if (name === 'admin-delete-user') {
    return `ลบบัญชีผู้ใช้${pre ? ` ${pre}` : ''} สำเร็จ`;
  }

  if (name === 'invite-employee') {
    const person = fmt.quoted(body?.full_name);
    const role = body?.role ? ` บทบาท ${ROLE_LABELS[body.role] || body.role}` : '';
    let dept = '';
    if (body?.department_id) {
      const row = await fetchOne('departments', 'id', body.department_id);
      if (row?.name) dept = ` แผนก ${row.name}`;
    }
    return `สร้างบัญชีพนักงาน${person ? ` ${person}` : ''}${dept}${role} สำเร็จ`;
  }

  if (name === 'admin-manage-user') {
    const user = body?.user_id ? await userNameById(body.user_id) : '';
    const who = user ? ` ${user}` : '';
    switch (action) {
      case 'update_password':
        return `เปลี่ยนรหัสผ่านของผู้ใช้${who} สำเร็จ`;
      case 'update_role':
        return `เปลี่ยนบทบาทของผู้ใช้${who}${body?.new_role ? ` เป็น "${ROLE_LABELS[body.new_role] || body.new_role}"` : ''} สำเร็จ`;
      case 'create_login':
        return `สร้างบัญชี Login ให้พนักงาน${body?.username ? ` ${fmt.quoted(body.username)}` : ''} สำเร็จ`;
      case 'activate':
        return `เปิดใช้งานบัญชีผู้ใช้${who} สำเร็จ`;
      case 'deactivate':
        return `ปิดใช้งานบัญชีผู้ใช้${who} สำเร็จ`;
      default:
        return `จัดการผู้ใช้${who} สำเร็จ`;
    }
  }

  return 'ดำเนินการในระบบ สำเร็จ';
}

/* =========================
   ครอบ builder ให้รู้ว่าสำเร็จเมื่อไร
========================= */

// beforeRun: ทำก่อนส่งคำสั่งจริง (ใช้ดึงข้อมูลก่อนลบ)
function trackBuilder(builder, onSuccess, beforeRun) {
  const originalThen = builder.then.bind(builder);
  let reported = false;
  let started = null;

  const wrap = (onFulfilled) => (result) => {
    if (!reported && result && !result.error) {
      reported = true;
      Promise.resolve()
        .then(() => onSuccess(result))
        .catch((err) => console.warn('Activity tracking error:', err));
    }
    return onFulfilled ? onFulfilled(result) : result;
  };

  builder.then = (onFulfilled, onRejected) => {
    if (!beforeRun) return originalThen(wrap(onFulfilled), onRejected);

    // ดึงข้อมูลก่อน (ครั้งเดียว) แล้วค่อยส่งคำสั่งจริง
    if (!started) {
      started = Promise.resolve()
        .then(beforeRun)
        .catch(() => {})
        .then(() => new Promise((resolve, reject) => originalThen(resolve, reject)));
    }
    return started.then(wrap(onFulfilled), onRejected);
  };

  return builder;
}

// จดตัวกรอง (.eq / .in / .match) ไว้ เพื่อรู้ว่าแก้ไข/ลบแถวไหน
function recordFilters(builder, filters) {
  ['eq', 'in', 'match'].forEach((name) => {
    if (typeof builder[name] !== 'function') return;
    const original = builder[name].bind(builder);
    builder[name] = (...args) => {
      filters.push([name, ...args]);
      return original(...args);
    };
  });
}

export function installActivityTracking(supabase) {
  if (!supabase || supabase.__activityTracked) return;
  supabase.__activityTracked = true;

  // 1) ตาราง: insert / update / delete / upsert
  const originalFrom = supabase.from.bind(supabase);
  rawFrom = originalFrom;

  supabase.from = (table) => {
    const queryBuilder = originalFrom(table);

    if (IGNORED_TABLES.includes(table)) return queryBuilder;

    Object.keys(ACTION_LABELS).forEach((method) => {
      if (typeof queryBuilder[method] !== 'function') return;

      const originalMethod = queryBuilder[method].bind(queryBuilder);

      queryBuilder[method] = (...args) => {
        const builder = originalMethod(...args);
        const payload = args[0];
        const filters = [];
        let prefetched = null;

        recordFilters(builder, filters);

        const beforeRun =
          method === 'delete'
            ? async () => {
                prefetched = await fetchByFilters(table, filters);
              }
            : null;

        return trackBuilder(
          builder,
          async (result) => {
            const message = await describeMutation({
              table,
              method,
              payload,
              filters,
              result,
              prefetched,
            });
            emit(message, ACTION_CATEGORY[method]);
          },
          beforeRun
        );
      };
    });

    return queryBuilder;
  };

  // 2) rpc
  if (typeof supabase.rpc === 'function') {
    const originalRpc = supabase.rpc.bind(supabase);

    supabase.rpc = (fn, args, ...rest) => {
      const builder = originalRpc(fn, args, ...rest);

      // rpc ที่กำหนดให้เงียบ: เรียกใช้งานตามปกติ แต่ไม่สร้างการแจ้งเตือน
      if (SILENT_RPCS.has(fn) || READ_ONLY_RPC_PREFIX.test(fn)) return builder;

      return trackBuilder(builder, async (result) => {
        const handler = RPC_HANDLERS[fn];
        const message = handler
          ? await handler(args || {}, result)
          : await describeGenericRpc(fn, args || {});
        const category = fn.startsWith('create') ? 'create' : 'update';
        emit(message, category);
      });
    };
  }

  // 3) Edge Functions (supabase.functions เป็น getter ที่สร้างตัวใหม่ทุกครั้ง จึงต้องครอบที่ getter)
  const proto = Object.getPrototypeOf(supabase);
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'functions');

  const wrapFunctionsClient = (client) => {
    if (!client || client.__activityTracked) return client;

    const originalInvoke = client.invoke.bind(client);

    client.invoke = async (name, options) => {
      if (SILENT_FUNCTIONS.has(name)) return originalInvoke(name, options);

      // ผู้ใช้ที่ถูกลบจะหาชื่อไม่เจอหลังลบ จึงดึงชื่อก่อน
      const pre = name === 'admin-delete-user' && options?.body?.user_id
        ? await userNameById(options.body.user_id)
        : '';

      const result = await originalInvoke(name, options);

      if (!result?.error && result?.data?.success !== false) {
        const category = name === 'invite-employee' || options?.body?.action === 'create_login' ? 'create' : name === 'admin-delete-user' ? 'delete' : 'update';
        describeFunction(name, options?.body, result?.data, pre)
          .then((message) => emit(message, category))
          .catch((err) => console.warn('Activity tracking error:', err));
      }

      return result;
    };

    client.__activityTracked = true;
    return client;
  };

  if (descriptor?.get) {
    Object.defineProperty(supabase, 'functions', {
      configurable: true,
      get() {
        return wrapFunctionsClient(descriptor.get.call(supabase));
      },
    });
  } else if (supabase.functions) {
    wrapFunctionsClient(supabase.functions);
  }
}
