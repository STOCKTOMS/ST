/**
 * ส่งออกเอกสารตามแบบฟอร์มจริงของบริษัท
 *   TOMS-F-ST-03 Rev.02  ใบเบิกและคืนของ   (ใบเบิก / ใบคืน)
 *   TOMS-F-ST-02 Rev.00  บัตรบันทึกรายการสินค้า (สต็อคการ์ด)
 *
 * ไฟล์นี้ใช้ร่วมกัน 2 ทาง:
 *   - Excel: exportStockRequestXlsx / exportReturnRequestXlsx / exportStockCardXlsx
 *   - PDF  : requestFormHtml / stockCardFormHtml (exportPdf.js เอาไปพิมพ์)
 */
import { supabase } from '../core/supabase.js';
import { loadRequestDocument, personLabel, resolveNames, needsName } from '../../components/request/RequestDocument.jsx';
import { saveWorkbook, safeCell } from './excel.js';
import { loadStockCards } from '../stock/stockCards.js';

/* ====================== ตัวช่วยทั่วไป ====================== */
const num = (v) => Number(v || 0);
const fmtQty = (v) => new Intl.NumberFormat('th-TH', { maximumFractionDigits: 3 }).format(num(v));
const shortDate = (v) => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('th-TH', { day: '2-digit', month: '2-digit', year: 'numeric' });
};
const shortDate2 = (v) => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('th-TH', { day: '2-digit', month: '2-digit', year: '2-digit' });
};
const esc = (v) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** data:image/png;base64,... -> { base64, extension } (รองรับ png/jpeg/gif เท่านั้น) */
function parseImage(dataUrl) {
  const m = /^data:image\/(png|jpe?g|gif);base64,/i.exec(dataUrl || '');
  if (!m) return null;
  const ext = m[1].toLowerCase().replace('jpg', 'jpeg');
  return { base64: dataUrl, extension: ext };
}

async function loadSignature(userId) {
  if (!userId) return null;
  try {
    const { data } = await supabase.from('user_signatures').select('signature_data').eq('user_id', userId).maybeSingle();
    return data?.signature_data || null;
  } catch {
    return null;
  }
}

/**
 * ลายเซ็น/ชื่อผู้ลงนามของใบคืนที่ RLS ไม่ให้บางบทบาทอ่านตรง ๆ (ผู้รับของ/คืนของ, ผู้อนุมัติจ่ายของและรับคืน)
 * เรียกฟังก์ชันฐานข้อมูล (security definer, ตรวจสิทธิ์ในฟังก์ชัน) — ต้องรัน migration 20261225_return_slip_signoffs.sql
 * ถ้ายังไม่มีฟังก์ชันจะคืน {} โดยไม่ทำให้การออกเอกสารล้ม
 */
async function fetchSignoffs(fn, args) {
  try {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) throw error;
    return Object.fromEntries((data ?? []).map((row) => [row.slot, row]));
  } catch (error) {
    console.warn(`${fn} failed:`, error?.message || error);
    return {};
  }
}

/** เติมข้อมูลผู้ลงนามที่ยังขาด (id / ชื่อ / ลายเซ็น) จากผลของฟังก์ชัน โดยไม่ทับของที่มีอยู่แล้ว */
function fillSigner(current, row) {
  if (!row) return current;
  const cur = current || { id: null, profile: null, signature: null };
  const profile =
    cur.profile && !needsName(cur.profile)
      ? cur.profile
      : { user_id: row.signer_id, full_name: row.full_name, position: row.position };
  return { id: cur.id || row.signer_id, profile, signature: cur.signature || row.signature_data || null };
}

/* ====================== โมเดลข้อมูลใบเบิก/ใบคืน ====================== */
export const FORM_MIN_ROWS = 6; // จำนวนแถวรายการตามแบบฟอร์ม

/** โมเดลของใบเบิก (ผลจาก loadRequestDocument) */
export function requestModel(doc) {
  const { request, items, actions, issues, returnedByItem } = doc;
  const approved = actions.filter((a) => a.action === 'approved');
  const lastApproval = approved[approved.length - 1];
  const lastIssue = issues[issues.length - 1];
  const legacyOnly = !request.job_name && !request.job_no && !request.customer_name;

  return {
    kind: 'request',
    docNo: request.request_no || '',
    name: request.requester?.full_name || '',
    division: request.department?.name || '',
    date: shortDate(request.submitted_at || request.created_at),
    jobName: request.job_name || '',
    jobNo: request.job_no || '',
    customer: request.customer_name || '',
    remark: request.other_reason || (legacyOnly ? request.purpose : '') || '',
    items: items.map((row) => {
      const issued = num(row.quantity_issued);
      const requested = num(row.quantity_requested);
      const returned = num(returnedByItem?.[row.id]);
      const extra = issued > 0 && issued !== requested ? `จ่ายจริง ${fmtQty(issued)}` : '';
      return {
        code: row.part?.part_code || '',
        desc: row.description || row.part?.part_name || '',
        qty: requested,
        unit: row.part?.unit || '',
        retQty: returned > 0 ? returned : null,
        retUnit: returned > 0 ? row.part?.unit || '' : '',
        note: [row.note, extra].filter(Boolean).join(' · '),
      };
    }),
    sigs: {
      receiver: { name: personLabel(request.requester, request.requester_id), image: request.requester_signature_data },
      approver: lastApproval
        ? { name: personLabel(lastApproval.approver, lastApproval.approver_id), image: lastApproval.signature_data }
        : { name: '', image: null },
      issuer: lastIssue
        ? { name: personLabel(lastIssue.issuer, lastIssue.issued_by), image: lastIssue.signature_data }
        : { name: '', image: null },
    },
  };
}

/** โหลดข้อมูลใบคืน (ใช้ร่วมกันทั้ง Excel และ PDF) */
export async function loadReturnDocument({ returnRequestId, requestId }) {
  let header = null;
  if (returnRequestId) {
    const { data, error } = await supabase.from('stock_return_requests').select('*').eq('id', returnRequestId).maybeSingle();
    if (error) throw error;
    header = data;
  } else if (requestId) {
    const { data, error } = await supabase
      .from('stock_return_requests')
      .select('*')
      .eq('request_id', requestId)
      .order('created_at', { ascending: false })
      .limit(1);
    if (error) throw error;
    header = data?.[0] ?? null;
  }
  if (!header) throw new Error('ไม่พบข้อมูลใบคืนวัสดุ');

  const [requestResult, lineResult] = await Promise.all([
    supabase
      .from('stock_requests')
      .select(`
        id, request_no, requester_id, requester_signature_data, job_name, job_no, customer_name,
        requester:profiles!stock_requests_requester_id_fkey(user_id, full_name, position),
        department:departments!stock_requests_department_id_fkey(name)
      `)
      .eq('id', header.request_id)
      .maybeSingle(),
    supabase.from('stock_return_request_items').select('request_item_id, quantity').eq('return_request_id', header.id),
  ]);
  if (lineResult.error) throw lineResult.error;
  const request = requestResult.error ? null : requestResult.data;
  const lines = lineResult.data ?? [];

  let itemById = {};
  if (lines.length) {
    const { data, error } = await supabase
      .from('stock_request_items')
      .select('id, description, quantity_issued, part:parts!stock_request_items_part_id_fkey(part_code, part_name, unit)')
      .in('id', lines.map((l) => l.request_item_id));
    if (error) throw error;
    itemById = Object.fromEntries((data ?? []).map((row) => [row.id, row]));
  }

  const returnerId = header.requester_id || request?.requester_id;
  let returner = request?.requester ?? null;
  if (returnerId && returnerId !== request?.requester_id) {
    const { data } = await supabase.from('profiles').select('user_id, full_name, position').eq('user_id', returnerId).maybeSingle();
    if (data) returner = data;
  }
  // ลายเซ็นผู้คืน: ใช้สำเนาที่เก็บไว้ที่ใบคืน → สำเนาในใบเบิก (ถ้าผู้คืนคือผู้เบิก) → ลายเซ็นปัจจุบันของผู้ใช้
  // (อ่านลายเซ็นปัจจุบันของคนอื่นอาจติดสิทธิ์ RLS จึงใช้สำเนาก่อนเสมอ)
  if (needsName(returner) && returnerId) returner = (await resolveNames([returnerId])).get(returnerId) ?? returner;
  let signature =
    (parseImage(header.requester_signature_data) ? header.requester_signature_data : null) ||
    (returnerId && returnerId === request?.requester_id && parseImage(request?.requester_signature_data) ? request.requester_signature_data : null) ||
    (await loadSignature(returnerId));

  // ผู้อนุมัติใบคืน (approval_by) และผู้รับคืน/คลัง (responded_by): ใช้ลายเซ็นที่บันทึกไว้ตอนทำรายการ
  // ถ้ายังไม่มี (ใบเก่า) ใช้ลายเซ็นปัจจุบันของผู้ใช้นั้นแทน
  const personFor = async (userId, snapshot) => {
    if (!userId) return { id: null, profile: null, signature: null };
    const [profileResult, sig] = await Promise.all([
      supabase.from('profiles').select('user_id, full_name, position').eq('user_id', userId).maybeSingle(),
      snapshot ? Promise.resolve(snapshot) : loadSignature(userId),
    ]);
    const profile = needsName(profileResult.data) ? (await resolveNames([userId])).get(userId) ?? profileResult.data ?? null : profileResult.data;
    return { id: userId, profile, signature: sig };
  };
  let [approver, receiver] = await Promise.all([
    personFor(header.approval_by, header.approval_signature_data),
    header.status === 'received' ? personFor(header.responded_by, header.responded_signature_data) : personFor(null),
  ]);

  // บางบทบาท (ผู้รับของ/คืนของ, ผู้อนุมัติจ่ายของและรับคืน) อ่านลายเซ็นของผู้อื่นตรง ๆ ไม่ได้ตาม RLS
  // → ถ้ายังขาดลายเซ็น/ชื่อผู้อนุมัติ ให้ดึงผ่านฟังก์ชันฐานข้อมูล (ถ้าใบไม่มี approval_by จะใช้ผู้อนุมัติใบเบิกแทน)
  const received = header.status === 'received';
  const missing =
    !approver.id || !approver.signature || needsName(approver.profile) ||
    !signature ||
    (received && (!receiver.id || !receiver.signature || needsName(receiver.profile)));
  if (missing) {
    const so = await fetchSignoffs('return_slip_signoffs', { p_return_request_id: header.id });
    approver = fillSigner(approver, so.approver);
    if (received) receiver = fillSigner(receiver, so.receiver);
    signature = signature || so.returner?.signature_data || null;
    if (so.returner && needsName(returner)) {
      returner = { user_id: so.returner.signer_id, full_name: so.returner.full_name, position: so.returner.position };
    }
  }
  return { header, request, lines, itemById, returner, returnerId, signature, approver, receiver };
}

export function returnModel(ret) {
  const { header, request, lines, itemById, returner, returnerId, signature, approver, receiver } = ret;
  return {
    kind: 'return',
    docNo: header.return_request_no || header.request_no || header.return_no || String(header.id),
    refNo: request?.request_no || '',
    name: returner?.full_name || '',
    division: request?.department?.name || '',
    date: shortDate(header.created_at),
    jobName: request?.job_name || '',
    jobNo: request?.job_no || '',
    customer: request?.customer_name || '',
    remark: [header.reason, request?.request_no ? `อ้างอิงใบเบิก ${request.request_no}` : ''].filter(Boolean).join(' · '),
    items: lines.map((line) => {
      const item = itemById[line.request_item_id];
      return {
        code: item?.part?.part_code || '',
        desc: item?.description || item?.part?.part_name || '',
        qty: num(item?.quantity_issued), // จำนวนที่ได้รับ (จ่ายจริง) จากใบเบิกเดิม
        unit: item?.part?.unit || '',
        retQty: num(line.quantity),
        retUnit: item?.part?.unit || '',
        note: '',
      };
    }),
    sigs: {
      receiver: { name: personLabel(returner, returnerId), image: signature },
      // ผู้อนุมัติใบคืน และผู้รับคืนของฝั่งคลัง (ช่อง "ผู้จ่ายของ" ในแบบฟอร์ม)
      approver: approver?.id ? { name: personLabel(approver.profile, approver.id), image: approver.signature } : { name: '', image: null },
      issuer: receiver?.id ? { name: personLabel(receiver.profile, receiver.id), image: receiver.signature } : { name: '', image: null },
    },
  };
}

/**
 * โหลดข้อมูล "ใบคืนของเปล่า" (ไม่อ้างอิงใบเบิก) ให้อยู่ในรูปเดียวกับใบคืนของเดิม
 * ลายเซ็น: ผู้คืน = ลายเซ็นปัจจุบันของผู้สร้างใบ / ผู้อนุมัติ และผู้รับคืน (ช่อง "ผู้จ่ายของ") = สำเนาที่เก็บไว้ตอนทำรายการ
 * (ใบที่ยังไม่ผ่านขั้นนั้นจะเว้นลายเซ็นว่าง)
 */
export async function loadBlankReturnDocument({ slipId }) {
  const { data: header, error } = await supabase
    .from('blank_return_slips')
    .select('*, items:blank_return_slip_items(quantity, note, part:parts(part_code, part_name, unit))')
    .eq('id', slipId)
    .maybeSingle();
  if (error) throw error;
  if (!header) throw new Error('ไม่พบข้อมูลใบคืนของเปล่า');
  if (header.department_id) {
    const { data: dept } = await supabase.from('departments').select('name').eq('id', header.department_id).maybeSingle();
    header.department = dept ?? null;
  }

  const personFor = async (userId, snapshot) => {
    if (!userId) return { id: null, profile: null, signature: null };
    const [profileResult, sig] = await Promise.all([
      supabase.from('profiles').select('user_id, full_name, position').eq('user_id', userId).maybeSingle(),
      snapshot ? Promise.resolve(snapshot) : loadSignature(userId),
    ]);
    const profile = needsName(profileResult.data) ? (await resolveNames([userId])).get(userId) ?? profileResult.data ?? null : profileResult.data;
    return { id: userId, profile, signature: sig };
  };
  const received = header.status === 'received';
  let [returner, approver, receiver] = await Promise.all([
    personFor(header.created_by, null),
    personFor(header.approval_by, header.approval_signature_data),
    received ? personFor(header.responded_by || header.decided_by, header.responded_signature_data) : personFor(null),
  ]);

  // ลายเซ็น/ชื่อที่ RLS ไม่ให้บางบทบาทอ่านตรง ๆ → ดึงผ่านฟังก์ชันฐานข้อมูล (migration 20261225)
  const missingSigner = (p) => !p.id || !p.signature || needsName(p.profile);
  if (missingSigner(returner) || missingSigner(approver) || (received && missingSigner(receiver))) {
    const so = await fetchSignoffs('blank_return_slip_signoffs', { p_slip_id: header.id });
    returner = fillSigner(returner, so.returner);
    approver = fillSigner(approver, so.approver);
    if (received) receiver = fillSigner(receiver, so.receiver);
  }
  return { header, returner, approver, receiver };
}

export function blankReturnModel(doc) {
  const { header, returner, approver, receiver } = doc;
  return {
    kind: 'return',
    docNo: header.slip_no,
    refNo: '',
    name: returner.profile?.full_name || '',
    division: header.department?.name || '',
    date: shortDate(header.created_at),
    jobName: header.job_name || '',
    jobNo: header.job_no || '',
    customer: header.customer_name || '',
    remark: [header.reason, 'ใบคืนของเปล่า (ไม่อ้างอิงใบเบิก)'].filter(Boolean).join(' · '),
    items: (header.items ?? []).map((line) => ({
      code: line.part?.part_code || '',
      desc: line.part?.part_name || '',
      qty: '', // ไม่มีใบเบิกอ้างอิง จึงไม่มีจำนวนเบิก/จ่าย (PDF กากบาทช่องนี้เหมือนใบคืนปกติ)
      unit: line.part?.unit || '',
      retQty: num(line.quantity),
      retUnit: line.part?.unit || '',
      note: line.note || '',
    })),
    sigs: {
      receiver: { name: personLabel(returner.profile, returner.id), image: returner.signature },
      approver: approver.id ? { name: personLabel(approver.profile, approver.id), image: approver.signature } : { name: '', image: null },
      issuer: receiver.id ? { name: personLabel(receiver.profile, receiver.id), image: receiver.signature } : { name: '', image: null },
    },
  };
}

export async function loadRequestModelByRef(ref) {
  const r = typeof ref === 'string' ? { id: ref } : ref;
  let id = r.id;
  if (!id) {
    if (!r.requestNo) throw new Error('ไม่พบเลขที่ใบเบิก');
    const { data, error } = await supabase.from('stock_requests').select('id').eq('request_no', r.requestNo).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error(`ไม่พบใบเบิกเลขที่ ${r.requestNo}`);
    id = data.id;
  }
  return requestModel(await loadRequestDocument(id));
}

/* ====================== Excel: ใบเบิกและคืนของ (TOMS-F-ST-03) ====================== */
const FONT = 'Cordia New';
const font = (size, extra = {}) => ({ name: FONT, size, ...extra });
const THIN = { style: 'thin' };

const BOX = { top: THIN, bottom: THIN, left: THIN, right: THIN };
const UNDER = { bottom: THIN };

// ความกว้างคอลัมน์ A..O ตามไฟล์ต้นแบบ
const REQ_COLS = [5.375, 7.125, 6.625, 4.75, 4.625, 3.75, 5.875, 5.875, 5.75, 6.375, 6.375, 6.375, 6.375, 5.625, 13.25];

/**
 * เขียนเซลล์ (และ merge ถ้าจำเป็น) — จัดสไตล์ที่เซลล์หลัก (master) เท่านั้น
 * เพราะ ExcelJS ให้เซลล์ที่ถูก merge ใช้สไตล์ของ master ร่วมกัน (อย่าไปตั้งเส้นขอบที่เซลล์ลูก)
 * r2: ขยาย merge ลงมาหลายแถว (rowspan)
 */
function put(ws, r, c1, c2, value, opts = {}) {
  const r2 = opts.r2 || r;
  if (c2 > c1 || r2 > r) ws.mergeCells(r, c1, r2, c2);
  const cell = ws.getCell(r, c1);
  cell.value = typeof value === 'string' ? safeCell(value) : value;
  cell.font = opts.f || font(14);
  cell.alignment = { vertical: 'middle', horizontal: opts.h || 'left', wrapText: !!opts.wrap, shrinkToFit: !opts.wrap }; // ย่อตัวอักษรอัตโนมัติ กันข้อความถูกตัดเมื่อเครื่องไม่มีฟอนต์ Cordia New
  if (opts.border) cell.border = opts.border;
  if (opts.numFmt) cell.numFmt = opts.numFmt;
  return cell;
}

/** วาด 1 ฉบับของใบเบิก/คืน เริ่มที่แถว t คืนค่าแถวถัดไปหลังฉบับนี้ */
function drawRequestBlock(wb, ws, t, m, nRows) {
  const H = (r, h) => (ws.getRow(r).height = h);
  const isReturn = m.kind === 'return';

  // ชื่อเรื่อง
  H(t, 21.75);
  put(ws, t, 1, 15, 'ใบเบิกและคืนของ / Material Requisition and Return', { f: font(16, { bold: true }), h: 'center' });

  // เลขที่ + ช่องเบิก/คืน
  H(t + 1, 21.75);
  put(ws, t + 1, 11, 12, 'เลขที่/  No.', { h: 'right' });
  put(ws, t + 1, 13, 15, m.docNo, { h: 'center', f: font(14, { bold: true }), border: UNDER });
  H(t + 2, 21.75);
  put(ws, t + 2, 11, 13, `${isReturn ? '☐' : '☒'} เบิก /Requisition`, { h: 'center' });
  put(ws, t + 2, 14, 15, `${isReturn ? '☒' : '☐'} คืน /Return`, { h: 'center' });

  // ข้อมูลหัวเอกสาร
  H(t + 3, 21.75);
  put(ws, t + 3, 1, 2, 'ชื่อ/ Name :');
  put(ws, t + 3, 3, 7, m.name, { shrink: true, border: UNDER });
  put(ws, t + 3, 8, 10, 'แผนก/ Division :', { h: 'right' });
  put(ws, t + 3, 11, 12, m.division, { shrink: true, border: UNDER });
  put(ws, t + 3, 13, 14, 'วันที่/ date :', { h: 'right' });
  put(ws, t + 3, 15, 15, m.date, { h: 'center', border: UNDER });

  H(t + 4, 21.75);
  put(ws, t + 4, 1, 3, 'ชื่องาน/ Job Name :');
  put(ws, t + 4, 4, 15, m.jobName, { shrink: true, border: UNDER });

  H(t + 5, 21.75);
  put(ws, t + 5, 1, 2, 'งาน/ JT no.:');
  put(ws, t + 5, 3, 7, m.jobNo, { shrink: true, border: UNDER });
  put(ws, t + 5, 8, 10, 'ชื่อลูกค้า/ Customer :', { h: 'right' });
  put(ws, t + 5, 11, 15, m.customer, { shrink: true, border: UNDER });

  H(t + 6, 21.75);
  put(ws, t + 6, 1, 3, 'เหตุผลอื่นๆ/ Remark :');
  put(ws, t + 6, 4, 15, m.remark, { shrink: true, border: UNDER });

  H(t + 7, 9.75);

  // หัวตาราง (3 แถว)
  const h0 = t + 8;
  [18, 18, 18].forEach((h, i) => H(h0 + i, h));
  const hc = { h: 'center', border: BOX };
  put(ws, h0, 1, 1, 'ลำดับ\nItem', { ...hc, wrap: true, r2: h0 + 2 });
  put(ws, h0, 2, 3, 'รหัสวัสดุ\nProduct code', { ...hc, wrap: true, r2: h0 + 2 });
  put(ws, h0, 4, 9, 'รายละเอียด /Description', { ...hc, r2: h0 + 2 });
  put(ws, h0, 10, 11, 'จำนวนเบิก', hc);
  put(ws, h0 + 1, 10, 11, 'Qty. Requisition', hc);
  put(ws, h0 + 2, 10, 10, 'Qty.', hc);
  put(ws, h0 + 2, 11, 11, 'Unit', hc);
  put(ws, h0, 12, 13, 'จำนวนคืน', hc);
  put(ws, h0 + 1, 12, 13, 'Qty. Return', hc);
  put(ws, h0 + 2, 12, 12, 'Qty.', hc);
  put(ws, h0 + 2, 13, 13, 'Unit', hc);
  put(ws, h0, 14, 15, 'หมายเหตุ /Remark', { ...hc, r2: h0 + 2 });

  // แถวรายการ
  const r0 = h0 + 3;
  for (let i = 0; i < nRows; i++) {
    const r = r0 + i;
    const it = m.items[i];
    H(r, 18);
    put(ws, r, 1, 1, it ? i + 1 : '', { h: 'center', border: BOX });
    put(ws, r, 2, 3, it?.code ?? '', { shrink: true, border: BOX });
    put(ws, r, 4, 9, it?.desc ?? '', { shrink: true, border: BOX });
    put(ws, r, 10, 10, it ? it.qty : '', { h: 'center', border: BOX, numFmt: '#,##0.###' });
    put(ws, r, 11, 11, it?.unit ?? '', { h: 'center', shrink: true, border: BOX });
    put(ws, r, 12, 12, it?.retQty ?? '', { h: 'center', border: BOX, numFmt: '#,##0.###' });
    put(ws, r, 13, 13, it?.retUnit ?? '', { h: 'center', shrink: true, border: BOX });
    put(ws, r, 14, 15, it?.note ?? '', { shrink: true, border: BOX });
  }

  // ลายเซ็น
  const s = r0 + nRows;
  H(s, 34.5);
  put(ws, s, 1, 3, 'Received by / Returned by :', { f: font(16) });
  put(ws, s, 9, 10, 'Approved by :', { f: font(16) });
  put(ws, s, 13, 14, 'Issued by :', { f: font(16) });
  put(ws, s, 4, 8, '', { border: UNDER });
  put(ws, s, 11, 12, '', { border: UNDER });
  put(ws, s, 15, 15, '', { border: UNDER });
  H(s + 1, 18);
  put(ws, s + 1, 4, 8, m.sigs.receiver.name || 'ผู้รับของ / ผู้คืนของ', { h: 'center', f: font(13) });
  put(ws, s + 1, 11, 12, m.sigs.approver.name || 'ผู้อนุมัติ', { h: 'center', f: font(13), shrink: true });
  put(ws, s + 1, 15, 15, m.sigs.issuer.name || 'ผู้จ่ายของ', { h: 'center', f: font(13), shrink: true });

  const placeImage = (dataUrl, col0, width) => {
    const img = parseImage(dataUrl);
    if (!img) return;
    const id = wb.addImage(img);
    ws.addImage(id, { tl: { col: col0, row: s - 1 + 0.08 }, ext: { width, height: 40 }, editAs: 'oneCell' });
  };
  placeImage(m.sigs.receiver.image, 4.5, 110);
  placeImage(m.sigs.approver.image, 10.2, 80);
  placeImage(m.sigs.issuer.image, 14.2, 100);

  // ท้ายฟอร์ม
  H(s + 2, 21.75);
  put(ws, s + 2, 1, 9, 'TOMS-F-ST-03 Rev.02;Effective  date : 1 June 2015');
  put(ws, s + 2, 10, 15, 'THAI  OIL  TOOL  MACHINERY  SERVICES CO., LTD.', { h: 'right', f: font(12) });
  return s + 3;
}

async function newWorkbook() {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'TOMS STOCK';
  return wb;
}

export async function buildRequestWorkbook(m) {
  const wb = await newWorkbook();
  const ws = wb.addWorksheet(m.kind === 'return' ? 'ใบคืน' : 'ใบเบิก', {
    pageSetup: { paperSize: 9, orientation: 'portrait', margins: { left: 0.24, right: 0.24, top: 0.2, bottom: 0.2, header: 0.1, footer: 0.1 }, horizontalCentered: true },
    views: [{ showGridLines: false }],
  });
  REQ_COLS.forEach((w, i) => (ws.getColumn(i + 1).width = w));

  // ออกเป็นใบเดียวเท่านั้น (ไม่ทำสำเนาซ้ำด้านล่าง)
  const nRows = Math.max(FORM_MIN_ROWS, m.items.length);
  drawRequestBlock(wb, ws, 1, m, nRows);

  // กว้างพอดีหน้า A4 / ถ้ารายการเยอะให้ขึ้นหน้าถัดไปตามปกติ
  ws.pageSetup.fitToPage = true;
  ws.pageSetup.fitToWidth = 1;
  ws.pageSetup.fitToHeight = 0;
  return wb;
}

export async function exportStockRequestXlsx(ref) {
  const m = await loadRequestModelByRef(ref);
  const wb = await buildRequestWorkbook(m);
  await saveWorkbook(wb, `ใบเบิก-${m.docNo || 'request'}`);
}

export async function exportReturnRequestXlsx(ref) {
  const m = returnModel(await loadReturnDocument(ref));
  const wb = await buildRequestWorkbook(m);
  await saveWorkbook(wb, `ใบคืนวัสดุ-${m.docNo}`);
}

export async function exportBlankReturnXlsx(ref) {
  const m = blankReturnModel(await loadBlankReturnDocument(ref));
  const wb = await buildRequestWorkbook(m);
  await saveWorkbook(wb, `ใบคืนของเปล่า-${m.docNo}`);
}

/* ====================== Excel: สต็อคการ์ด (TOMS-F-ST-02) ====================== */
// สีแดง = เส้นและข้อความของแบบฟอร์ม / สีดำ = ข้อมูลที่กรอกลงไป
const RED = { argb: 'FFFF0000' };
const BLACK = { argb: 'FF000000' };
const SC_COLS = [14, 34.125, 12.125, 11, 10.75, 19, 13.625];
// สัดส่วนคอลัมน์ของ PDF: วดป./รายการ แคบลง, อ้างถึง/หมายเหตุ กว้างขึ้น (Excel ใช้ SC_COLS ด้านบน)
const SC_PDF_COLS = [9, 20, 19, 10, 10, 14, 23];
const SC_ROWS_PER_PAGE = 15;
const SC_SHEET_ROWS = 22; // แต่ละหน้าสูง 22 แถวตามแบบฟอร์ม
const redFont = (size, extra = {}) => ({ name: 'Angsana New', size, color: RED, ...extra });
const blackFont = (size, extra = {}) => ({ name: 'Angsana New', size, color: BLACK, ...extra });
const REDB = (style) => ({ style, color: RED });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const orNA = (v) => (v === null || v === undefined || v === '' ? 'N/A' : v);

/** ช่องรับเข้า "มียอด" = ไม่ว่าง ไม่ใช่ N/A และไม่ใช่ 0 (ใช้ทำแถวสีแดงทั้งแถว) */
const hasQtyIn = (v) => {
  if (v === null || v === undefined) return false;
  const t = String(v).trim();
  if (!t || /^n\/?a$/i.test(t) || t === '-') return false;
  const n = Number(t.replace(/,/g, ''));
  return Number.isNaN(n) ? true : n !== 0;
};

/** แปลงข้อมูลสต็อคการ์ดเป็นแถวสำหรับตาราง (มีแถวยอดยกมาเป็นแถวแรก) */
export function stockCardRows({ rows, summary, typeLabels = {}, names = {} }) {
  const out = [{ blank: true, date: '', list: 'ยอดยกมา', ref: '', qin: '', qout: '', bal: num(summary.opening), note: '' }]; // แถวยอดยกมา: ช่องอื่นเว้นว่าง ไม่ใส่ N/A
  rows.forEach((r) => {
    // บรรทัดที่เพิ่มเอง: แสดงเฉพาะช่องที่กรอก ช่องอื่นเว้นว่าง (ไม่ใส่ N/A)
    if (r.extra) {
      const numOrBlank = (v) => (v === null || v === undefined || v === '' ? '' : String(v)); // เป็นข้อความ แสดงตามที่กรอก
      out.push({
        blank: true,
        recv: hasQtyIn(r.extra_qin), // บรรทัดที่เพิ่มเอง + มียอดรับเข้า: สีแดงทั้งแถว
        date: r.created_at ? shortDate2(r.created_at) : '',
        list: r.list_label || '',
        ref: r.extra_ref || '',
        qin: numOrBlank(r.extra_qin),
        qout: numOrBlank(r.extra_qout),
        bal: numOrBlank(r.extra_bal),
        note: [r.extra_note, r.extra_by && `โดย ${r.extra_by}`].filter(Boolean).join(' · '),
      });
      return;
    }
    out.push({
      recv: String(r.transaction_type || '').toLowerCase() === 'receive' || hasQtyIn(r.count_row ? r.count_in : r.qtyIn), // แถวที่ช่องรับเข้ามียอด (ไม่ใช่ N/A): พิมพ์เป็นสีแดงทั้งแถว
      date: shortDate2(r.created_at),
      list: r.list_label || typeLabels[r.transaction_type] || (r.delta < 0 ? 'ตัดสต็อก' : 'เพิ่มสต็อก'),
      ref: r.reference_no || [r.po_no && `PO ${r.po_no}`, r.delivery_note_no && `DN ${r.delivery_note_no}`].filter(Boolean).join(' / '),
      qin: r.count_row ? r.count_in : r.qtyIn ? num(r.qtyIn) : null,
      qout: r.count_row ? r.count_out : r.qtyOut ? num(r.qtyOut) : null,
      bal: r.count_row && r.count_bal != null ? r.count_bal : num(r.balanceAfter),
      note: r.count_row ? r.count_note || 'N/A' : r.from_request ? r.note : [r.vendor_name && !String(r.note || '').includes(r.vendor_name) && `Vendor: ${r.vendor_name}`, r.note, names[r.performed_by] ? `โดย ${names[r.performed_by]}` : ''].filter(Boolean).join(' · '),
    });
  });
  // ช่องที่ไม่มีข้อมูลในแถวรายการ แสดง N/A (แถวว่างที่ยังไม่มีรายการปล่อยว่างไว้)
  return out.map((line) => (line.blank ? line : Object.fromEntries(Object.entries(line).map(([k, v]) => [k, k === 'recv' ? v : orNA(v)]))));
}

/**
 * วาดสต็อคการ์ด 1 สินค้า (ได้ 1 หน้าขึ้นไป) ลงชีตที่แถว startRow
 * คืนค่าแถวถัดไปที่ว่าง — ใช้ซ้ำทั้งสต็อคการ์ดเดี่ยวและการรวมทุกสินค้าไว้ไฟล์เดียว
 * breakAfter: ใส่ตัวแบ่งหน้าหลังหน้าสุดท้ายของสินค้านี้ด้วย (ใช้เมื่อยังมีสินค้าถัดไป)
 */
function drawStockCard(ws, startRow, { part, rows, summary, typeLabels, names }, { breakAfter = false } = {}) {
  const lines = stockCardRows({ rows, summary, typeLabels, names });
  const pages = Math.max(1, Math.ceil(lines.length / SC_ROWS_PER_PAGE));

  const setC = (r, c, v, opts = {}) => {
    const cell = ws.getCell(r, c);
    cell.value = typeof v === 'string' ? safeCell(v) : v;
    cell.font = opts.f || redFont(14);
    cell.alignment = { vertical: opts.v || 'middle', horizontal: opts.h || 'left', wrapText: !!opts.wrap, shrinkToFit: opts.shrink ?? !opts.wrap, indent: opts.h === 'right' ? 1 : 0 };
    if (opts.border) cell.border = opts.border;
    if (opts.numFmt) cell.numFmt = opts.numFmt;
    return cell;
  };

  for (let p = 0; p < pages; p++) {
    const t = startRow + p * SC_SHEET_ROWS;
    const hs = [18, 38.25, 9, 21.75, 12.75];
    hs.forEach((h, i) => (ws.getRow(t + i).height = h));

    setC(t, 1, 'บัตรบันทึกรายการสินค้า / Stock Card', { f: redFont(14, { bold: true }), shrink: false });
    setC(t, 7, `หน้า/ Page : ${p + 1}/${pages}`);

    setC(t + 1, 1, 'ชื่อสินค้า/\n Product Name :', { wrap: true, f: redFont(12) });
    ws.mergeCells(t + 1, 2, t + 1, 4);
    setC(t + 1, 2, `${orNA(part.part_name)}`, { f: blackFont(16), h: 'center', shrink: true, border: { bottom: REDB('hair') } });
    setC(t + 1, 5, 'รหัสสินค้า/\nProduct Code:', { wrap: true, f: redFont(12) });
    setC(t + 1, 6, orNA(part.part_code), { f: blackFont(16), h: 'center', border: { bottom: REDB('hair') } });
    // ป้ายกำกับเป็นสีแดง / หน่วยนับที่กรอกเป็นสีดำ
    setC(t + 1, 7, { richText: [{ text: 'หน่วยนับ/\nUnit : ', font: redFont(12) }, { text: orNA(part.unit), font: blackFont(12) }] }, { wrap: true, f: redFont(12) });

    // หัวตาราง
    const th = ['วดป.', 'รายการ', 'อ้างถึง', 'จำนวนนับ', 'จำนวนจ่าย', 'จำนวนเหลือ', 'หมายเหตุ'];
    const en = ['Date', 'List', 'Ref.', 'Qty In', 'Qty Out', 'Current Units', 'Remark'];
    th.forEach((txt, i) => {
      setC(t + 3, i + 1, txt, { h: 'center', border: { left: REDB('thin'), right: REDB('thin'), top: REDB('double') } });
      setC(t + 4, i + 1, en[i], { h: 'center', border: { left: REDB('thin'), right: REDB('thin'), bottom: REDB('thin') } });
    });

    // แถวข้อมูล 15 แถว (ข้อมูลเป็นสีดำ)
    const chunk = lines.slice(p * SC_ROWS_PER_PAGE, (p + 1) * SC_ROWS_PER_PAGE);
    for (let i = 0; i < SC_ROWS_PER_PAGE; i++) {
      const r = t + 5 + i;
      ws.getRow(r).height = 20.25;
      const L = chunk[i];
      const last = i === SC_ROWS_PER_PAGE - 1;
      const b = { left: REDB('thin'), right: REDB('thin'), bottom: REDB(last ? 'thin' : 'hair') };
      const f = L?.recv ? redFont(13) : blackFont(13); // แถวรับเข้า = สีแดงทั้งแถว
      setC(r, 1, L?.date ?? '', { f, h: 'center', border: b });
      setC(r, 2, L?.list ?? '', { f, border: b, shrink: true });
      setC(r, 3, L?.ref ?? '', { f, h: 'center', border: b, shrink: true });
      setC(r, 4, L?.qin ?? '', { f, h: 'center', border: b, numFmt: '#,##0.###' });
      setC(r, 5, L?.qout ?? '', { f, h: 'center', border: b, numFmt: '#,##0.###' });
      setC(r, 6, L ? L.bal : '', { f, h: 'center', border: b, numFmt: '#,##0.###' });
      setC(r, 7, L?.note ?? '', { f, h: 'center', border: b, shrink: true });
    }

    // Par stock / Min / Max
    const fr = t + 20;
    ws.getRow(fr).height = 18;
    const minStock = num(part.min_stock) > 0 ? num(part.min_stock) : 'N/A';
    const maxStock = part.max_stock != null && part.max_stock !== '' ? num(part.max_stock) : 'N/A';
    setC(fr, 3, 'Par Stock', { f: redFont(16), h: 'right' });
    setC(fr, 4, 'Min Level :', { f: redFont(16), h: 'right' });
    setC(fr, 5, minStock, { f: blackFont(16), h: 'left' });
    setC(fr, 6, 'Max Level :', { f: redFont(16), h: 'right' });
    setC(fr, 7, maxStock, { f: blackFont(16), h: 'left' });
    ws.getRow(fr + 1).height = 23.25;
    setC(fr + 1, 1, 'TOMS-F-ST-02   Rev.00; Effective  date : 25 April  2014', { f: redFont(16), shrink: false });
    setC(fr + 1, 4, 'THAI  OIL  TOOL  MACHINERY  SERVICES  CO., LTD.', { f: redFont(16), shrink: false });
    if (p < pages - 1 || breakAfter) ws.getRow(fr + 1).addPageBreak();
  }
  return startRow + pages * SC_SHEET_ROWS;
}

/** สร้าง workbook ที่มีสต็อคการ์ดหลายสินค้าต่อกันในชีตเดียว (1 สินค้า = 1 หน้าขึ้นไป ขึ้นหน้าใหม่ทุกสินค้า) */
export async function buildStockCardsWorkbook(cards, { onProgress } = {}) {
  const wb = await newWorkbook();
  const ws = wb.addWorksheet('Stock Card', {
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.2, right: 0.2, top: 0.2, bottom: 0.2, header: 0.1, footer: 0.1 } },
    views: [{ showGridLines: false }],
  });
  SC_COLS.forEach((w, i) => (ws.getColumn(i + 1).width = w));

  let row = 1;
  for (let i = 0; i < cards.length; i++) {
    row = drawStockCard(ws, row, cards[i], { breakAfter: i < cards.length - 1 });
    if (i % 25 === 24) {
      onProgress?.({ stage: 'build', done: i + 1, total: cards.length });
      await tick(); // ให้หน้าจอได้อัปเดตความคืบหน้า
    }
  }
  onProgress?.({ stage: 'build', done: cards.length, total: cards.length });
  return wb;
}

export async function buildStockCardWorkbook(card) {
  return buildStockCardsWorkbook([card]);
}

export async function exportStockCardXlsx(args) {
  const wb = await buildStockCardWorkbook(args);
  await saveWorkbook(wb, `สต็อคการ์ด-${args.part.part_code}`);
}

/* ====================== รายการสินค้าทั้งหมด = สต็อคการ์ดของทุกสินค้ารวมเป็นไฟล์เดียว ====================== */

/** args: { parts, stockMap, onProgress } — โหลดความเคลื่อนไหวของทุกสินค้าแล้วรวมเป็น workbook เดียว */
export async function buildAllProductsWorkbook({ parts, stockMap, onProgress }) {
  const cards = await loadStockCards(parts, stockMap, onProgress);
  return buildStockCardsWorkbook(cards, { onProgress });
}

export async function exportAllProductsXlsx(args) {
  const wb = await buildAllProductsWorkbook(args);
  args?.onProgress?.({ stage: 'save', done: 1, total: 1 });
  await saveWorkbook(wb, `สต็อคการ์ด-รายการสินค้าทั้งหมด-${new Date().toISOString().slice(0, 10)}`);
}

/* ====================== PDF (HTML): หน้าตาเดียวกับแบบฟอร์ม ====================== */
const colgroup = (widths) => {
  const total = widths.reduce((a, b) => a + b, 0);
  return `<colgroup>${widths.map((w) => `<col style="width:${((w / total) * 100).toFixed(3)}%">`).join('')}</colgroup>`;
};
const td = (span, content, cls = '', extra = '') => `<td colspan="${span}" class="${cls}" ${extra}>${content}</td>`;

const sigImg = (sig) => (parseImage(sig.image) ? `<img src="${esc(sig.image)}" alt="" />` : '');
const sigName = (sig, fallback) => (sig.name ? esc(sig.name) : esc(fallback));

function requestBlockHtml(m, nRows) {
  const isReturn = m.kind === 'return';
  // เบิก → กากบาทช่อง "จำนวนคืน" (Qty. และ Unit) / คืน → กากบาทช่อง "จำนวนเบิก" (Qty. และ Unit)
  // กากบาทเฉพาะแถวที่มีรายการ แถวละ 2 ช่อง (Qty. 1 ช่อง + Unit 1 ช่อง) แถวว่างไม่กากบาท
  const crossReq = isReturn;
  const crossRet = !isReturn;
  // วาดกากบาทด้วย SVG ในเซลล์ (html2canvas เรนเดอร์ gradient แบบเส้นบางไม่ได้ จึงออกมาเป็นสีดำทึบ)
  const crossSvg = '<svg viewBox="0 0 100 100" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg"><line x1="0" y1="0" x2="100" y2="100" stroke="#000" stroke-width="1.2" vector-effect="non-scaling-stroke"/><line x1="0" y1="100" x2="100" y2="0" stroke="#000" stroke-width="1.2" vector-effect="non-scaling-stroke"/></svg>';
  const crossed = () => td(1, crossSvg, 'c b xx');
  const rows = [];
  for (let i = 0; i < nRows; i++) {
    const it = m.items[i];
    const reqCells = it && crossReq ? `${crossed()}${crossed()}` : `${td(1, it ? esc(fmtQty(it.qty)) : '', 'c b')}${td(1, esc(it?.unit ?? ''), 'c b')}`;
    const retCells = it && crossRet ? `${crossed()}${crossed()}` : `${td(1, it?.retQty != null ? esc(fmtQty(it.retQty)) : '', 'c b')}${td(1, esc(it?.retUnit ?? ''), 'c b')}`;
    rows.push(`<tr class="it">
      ${td(1, it ? i + 1 : '', 'c b')}${td(2, esc(it?.code ?? ''), 'b')}${td(6, esc(it?.desc ?? ''), 'b')}
      ${reqCells}${retCells}
      ${td(2, esc(it?.note ?? ''), 'b')}
    </tr>`);
  }
  return `<div class="blk"><table class="f">${colgroup(REQ_COLS)}
    <tr class="tt">${td(15, 'ใบเบิกและคืนของ / Material Requisition and Return', 'c title')}</tr>
    <tr>${td(10, '')}${td(2, 'เลขที่/&nbsp; No.', 'r')}${td(3, esc(m.docNo), 'c ul bold')}</tr>
    <tr>${td(10, '')}${td(3, `${isReturn ? '☐' : '☒'} เบิก /Requisition`, 'c')}${td(2, `${isReturn ? '☒' : '☐'} คืน /Return`, 'c')}</tr>
    <tr>${td(2, 'ชื่อ/ Name :')}${td(5, esc(m.name), 'ul')}${td(3, 'แผนก/ Division :', 'r')}${td(2, esc(m.division), 'ul')}${td(2, 'วันที่/ date :', 'r')}${td(1, esc(m.date), 'c ul')}</tr>
    <tr>${td(3, 'ชื่องาน/ Job Name :')}${td(12, esc(m.jobName), 'ul')}</tr>
    <tr>${td(2, 'งาน/ JT no.:')}${td(5, esc(m.jobNo), 'ul')}${td(3, 'ชื่อลูกค้า/ Customer :', 'r')}${td(5, esc(m.customer), 'ul')}</tr>
    <tr>${td(3, 'เหตุผลอื่นๆ/ Remark :')}${td(12, esc(m.remark), 'ul')}</tr>
    <tr class="sp"><td colspan="15"></td></tr>
    <tr class="hd">${td(1, 'ลำดับ<br>Item', 'c b', 'rowspan="3"')}${td(2, 'รหัสวัสดุ<br>Product code', 'c b', 'rowspan="3"')}${td(6, 'รายละเอียด /Description', 'c b', 'rowspan="3"')}${td(2, 'จำนวนเบิก', 'c b')}${td(2, 'จำนวนคืน', 'c b')}${td(2, 'หมายเหตุ /Remark', 'c b', 'rowspan="3"')}</tr>
    <tr class="hd">${td(2, 'Qty. Requisition', 'c b')}${td(2, 'Qty. Return', 'c b')}</tr>
    <tr class="hd">${td(1, 'Qty.', 'c b')}${td(1, 'Unit', 'c b')}${td(1, 'Qty.', 'c b')}${td(1, 'Unit', 'c b')}</tr>
    ${rows.join('')}
    <tr class="sg">${td(3, 'Received by / Returned by :', 'lab')}${td(5, sigImg(m.sigs.receiver), 'c sgn')}${td(2, 'Approved by :', 'lab')}${td(2, sigImg(m.sigs.approver), 'c sgn')}${td(2, 'Issued by :', 'lab')}${td(1, sigImg(m.sigs.issuer), 'c sgn')}</tr>
    <tr class="sn">${td(3, '')}${td(5, sigName(m.sigs.receiver, 'ผู้รับของ / ผู้คืนของ'), 'c')}${td(2, '')}${td(2, sigName(m.sigs.approver, 'ผู้อนุมัติ'), 'c')}${td(2, '')}${td(1, sigName(m.sigs.issuer, 'ผู้จ่ายของ'), 'c')}</tr>
    <tr class="ft">${td(9, 'TOMS-F-ST-03 Rev.02;Effective&nbsp; date : 1 June 2015')}${td(6, 'THAI&nbsp; OIL&nbsp; TOOL&nbsp; MACHINERY&nbsp; SERVICES CO., LTD.', 'r small')}</tr>
  </table></div>`;
}

const FORM_FONT = `'Noto Sans Thai','Sarabun','Tahoma','Cordia New',sans-serif`; // ใช้ Noto Sans Thai ที่แอปฝังไว้ เพื่อให้ผลพิมพ์เหมือนกันทุกเครื่อง

export function requestFormHtml(m, fontCss = '') {
  const nRows = Math.max(FORM_MIN_ROWS, m.items.length);
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><title>${esc(m.docNo)}</title><style>
  ${fontCss}
  @page { size: A4 portrait; margin: 6mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: ${FORM_FONT}; font-size: 10pt; color: #000; }
  .blk { width: 100%; color: #000; }
  table.f { width: 100%; border-collapse: collapse; table-layout: fixed; }
  table.f td { padding: 0 2px; height: 6mm; vertical-align: middle; overflow: hidden; white-space: nowrap; line-height: 1.15; }
  td.c { text-align: center; } td.r { text-align: right; } td.bold { font-weight: 700; }
  td.b { border: 1px solid #000; white-space: normal; }
  td.ul { border-bottom: 1px solid #000; }
  td.title { font-size: 14pt; font-weight: 700; height: 8mm; }
  td.small { font-size: 8pt; }
  td.xx { position: relative; padding: 0; } td.xx svg { position: absolute; left: 0; top: 0; width: 100%; height: 100%; display: block; }
  tr.sp td { height: 2.5mm; } tr.it td { height: 6mm; font-size: 9.5pt; } tr.hd td { height: 5.5mm; font-size: 9pt; }
  tr.sg td { height: 13mm; vertical-align: bottom; } td.lab { font-size: 9pt; vertical-align: bottom; white-space: normal; overflow: visible; overflow-wrap: anywhere; line-height: 1.1; }
  td.sgn { border-bottom: 1px solid #000; font-size: 9pt; padding-bottom: 0; }
  td.sgn img { display: block; margin: 0 auto 0.5mm; max-height: 9mm; max-width: 100%; }
  tr.sn td { height: 5mm; font-size: 8.5pt; vertical-align: top; white-space: normal; overflow: visible; overflow-wrap: anywhere; line-height: 1.15; }
  tr.ft td { height: 6mm; font-size: 9pt; }
  </style></head><body>${requestBlockHtml(m, nRows)}</body></html>`;
}

/** CSS ของสต็อคการ์ด: เส้นและป้ายกำกับสีแดง / ข้อมูลที่กรอก (.val, tr.d, td.hl) สีดำ */
export function stockCardCss(fontCss = '') {
  return `
  ${fontCss}
  @page { size: A4 portrait; margin: 6mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: 'Noto Sans Thai','Sarabun','Tahoma','Angsana New',sans-serif; font-size: 10pt; color: #f00; }
  .pg { color: #f00; font-family: 'Noto Sans Thai','Sarabun','Tahoma','Angsana New',sans-serif; font-size: 10pt; background: #fff; }
  .pg { page-break-after: always; } .pg:last-child { page-break-after: auto; }
  table.s { width: 100%; border-collapse: collapse; table-layout: fixed; }
  table.s td { padding: 1px 3px; height: 7mm; vertical-align: middle; overflow: visible; white-space: normal; overflow-wrap: anywhere; text-overflow: clip; line-height: 1.2; }
  td.c { text-align: center; } td.r { text-align: right; } td.n { text-align: right; padding-right: 6px; }
  td.ttl { font-weight: 700; font-size: 13pt; } td.page-no { text-align: right; font-weight: 700; font-size: 10pt; white-space: nowrap; overflow: visible; }
  tr.pn td { height: 13mm; } td.hl { border-bottom: 1px dotted #f00; font-size: 11pt; color: #000; }
  tr.pn td { font-size: 9pt; white-space: normal; }
  tr.sp td { height: 3mm; }
  tr.h1 td { border-left: 1px solid #f00; border-right: 1px solid #f00; border-top: 3px double #f00; height: 7.5mm; }
  tr.h2 td { border: 1px solid #f00; border-top: 0; height: 5mm; }
  tr.d td { border-left: 1px solid #f00; border-right: 1px solid #f00; border-bottom: 1px dotted #f00; height: 7.2mm; font-size: 9.5pt; color: #000; }
  tr.d.last td { border-bottom: 1px solid #f00; }
  tr.d.recv td { color: #f00; }
  tr.h1 td, tr.h2 td { white-space: nowrap; }
  tr.d td:nth-child(2), tr.d td:nth-child(3) { font-size: 8.5pt; line-height: 1.15; }
  tr.lv td { font-size: 10.5pt; height: 7mm; overflow: visible; text-overflow: clip; white-space: nowrap; } tr.ft td { font-size: 8pt; height: 8mm; white-space: nowrap; }
  .val { color: #000; }
  `;
}

const qtyCell = (v) => (typeof v === 'number' ? fmtQty(v) : v);

/** HTML ของสต็อคการ์ด 1 สินค้า — แบ่งเป็นหลายหน้า (.pg) ถ้ารายการเคลื่อนไหวเกิน 14 แถว */
export function stockCardBlocksHtml({ part, rows, summary, typeLabels, names }) {
  const lines = stockCardRows({ rows, summary, typeLabels, names });
  const pages = Math.max(1, Math.ceil(lines.length / SC_ROWS_PER_PAGE));
  const min = Number(part.min_stock) > 0 ? fmtQty(part.min_stock) : 'N/A';
  const max = part.max_stock != null && part.max_stock !== '' ? fmtQty(part.max_stock) : 'N/A';
  const blocks = [];
  for (let p = 0; p < pages; p++) {
    const chunk = lines.slice(p * SC_ROWS_PER_PAGE, (p + 1) * SC_ROWS_PER_PAGE);
    const body = [];
    for (let i = 0; i < SC_ROWS_PER_PAGE; i++) {
      const L = chunk[i];
      body.push(`<tr class="d${i === SC_ROWS_PER_PAGE - 1 ? ' last' : ''}${L?.recv ? ' recv' : ''}">
        <td class="c">${esc(L?.date ?? '')}</td><td>${esc(L?.list ?? '')}</td><td class="c">${esc(L?.ref ?? '')}</td>
        <td class="c">${L ? esc(qtyCell(L.qin)) : ''}</td><td class="c">${L ? esc(qtyCell(L.qout)) : ''}</td>
        <td class="c">${L ? esc(qtyCell(L.bal)) : ''}</td><td class="c">${esc(L?.note ?? '')}</td></tr>`);
    }
    blocks.push(`<div class="pg"><table class="s">${colgroup(SC_PDF_COLS)}
      <tr><td colspan="5" class="ttl">บัตรบันทึกรายการสินค้า / Stock Card</td><td colspan="2" class="page-no">หน้า / Page : ${p + 1} / ${pages}</td></tr>
      <tr class="pn"><td>ชื่อสินค้า/<br>Product Name :</td><td colspan="3" class="hl c">${esc(orNA(part.part_name))}</td><td>รหัสสินค้า/<br>Product Code:</td><td class="hl c">${esc(orNA(part.part_code))}</td><td>หน่วยนับ/<br>Unit : <span class="val">${esc(orNA(part.unit))}</span></td></tr>
      <tr class="sp"><td colspan="7"></td></tr>
      <tr class="h1"><td class="c">วดป.</td><td class="c">รายการ</td><td class="c">อ้างถึง</td><td class="c">จำนวนนับ</td><td class="c">จำนวนจ่าย</td><td class="c">จำนวนเหลือ</td><td class="c">หมายเหตุ</td></tr>
      <tr class="h2"><td class="c">Date</td><td class="c">List</td><td class="c">Ref.</td><td class="c">Qty In</td><td class="c">Qty Out</td><td class="c">Current Units</td><td class="c">Remark</td></tr>
      ${body.join('')}
      <tr class="lv"><td></td><td></td><td class="r">Par Stock</td><td class="r">Min Level :</td><td class="val c">${esc(min)}</td><td class="r">Max Level :</td><td class="val c">${esc(max)}</td></tr>
      <tr class="ft"><td colspan="3" style="text-align:left">TOMS-F-ST-02&nbsp;&nbsp; Rev.00; Effective&nbsp; date : 25 April&nbsp; 2014</td><td colspan="4" class="r">THAI&nbsp; OIL&nbsp; TOOL&nbsp; MACHINERY&nbsp; SERVICES&nbsp; CO., LTD.</td></tr>
    </table></div>`);
  }
  return blocks.join('');
}

export function stockCardFormHtml(card, fontCss = '') {
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><title>Stock Card ${esc(card.part.part_code)}</title><style>${stockCardCss(fontCss)}</style></head><body>${stockCardBlocksHtml(card)}</body></html>`;
}
