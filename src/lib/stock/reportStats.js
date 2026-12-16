// สถิติสำหรับหน้ารายงาน (ฟังก์ชันล้วน ทดสอบได้ใน reportStats.test.js)
import { APPROVAL_STATUSES, ISSUE_STATUSES } from '../core/constants.js';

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

// ---- ใบเบิกที่ค้างนาน ----

export const STALL_DEFAULTS = {
  approvalHours: 48, // รออนุมัติเกินกี่ชั่วโมงถือว่าค้าง (นับจากวันที่ส่งอนุมัติ)
  issueHours: 72, // รอจ่ายของเกินกี่ชั่วโมงถือว่าค้าง (นับจากวันที่อนุมัติ)
  limit: 8,
};

// คีย์ localStorage ของเกณฑ์ชั่วโมง ใช้ร่วมกันระหว่างหน้ารายงาน (ตั้งค่า) และ Dashboard (อ่านค่า)
export const STALL_STORAGE_KEYS = {
  approvalHours: 'toms.report.approvalHours',
  issueHours: 'toms.report.issueHours',
};

/**
 * ตัวกรอง PostgREST `.or(...)` สำหรับนับใบเบิกที่ค้างเกินเกณฑ์ในฐานข้อมูลโดยตรง (ได้ยอดครบ ไม่ติดลิมิตแถว)
 * ตรรกะตรงกับ findStalledRequests: รออนุมัติใช้ submitted_at (ไม่มีใช้ created_at),
 * รอจ่ายของใช้ approved_at (ไม่มีใช้ submitted_at แล้ว created_at) ค้าง = นานเกินหรือเท่ากับเกณฑ์
 * ใช้ `.in('status', ...)` คู่กันที่ฝั่งผู้เรียก
 */
export function stalledOrFilters(nowMs, approvalHours, issueHours) {
  const iso = (hours) => new Date(nowMs - hours * 36e5).toISOString();
  const a = iso(approvalHours);
  const i = iso(issueHours);
  return {
    approval: `submitted_at.lte.${a},and(submitted_at.is.null,created_at.lte.${a})`,
    issue: [
      `approved_at.lte.${i}`,
      `and(approved_at.is.null,submitted_at.lte.${i})`,
      `and(approved_at.is.null,submitted_at.is.null,created_at.lte.${i})`,
    ].join(','),
  };
}

const toMs = (v) => {
  if (!v) return null;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
};

/**
 * ใบเบิกที่ค้างอยู่ในขั้นรออนุมัติ/รอจ่ายของนานเกินเกณฑ์
 * - รออนุมัติ (APPROVAL_STATUSES): นับจาก submitted_at (ไม่มีใช้ created_at)
 * - รอจ่ายของ (ISSUE_STATUSES): นับจาก approved_at (ไม่มีใช้ submitted_at แล้ว created_at)
 * - ข้ามฉบับร่าง/ปิดแล้ว/วันที่ไม่ถูกต้อง/วันที่อยู่ในอนาคต
 * คืน [{ id, request_no, requester, department, status, stage, since, waitHours }] เรียงค้างนานสุดก่อน
 */
export function findStalledRequests(requests, opts = {}) {
  const o = { ...STALL_DEFAULTS, now: Date.now(), ...opts };
  const out = [];
  for (const r of requests || []) {
    if (!r) continue;
    let stage;
    let sinceRaw;
    let limitHours;
    if (APPROVAL_STATUSES.includes(r.status)) {
      stage = 'approval';
      sinceRaw = r.submitted_at || r.created_at;
      limitHours = o.approvalHours;
    } else if (ISSUE_STATUSES.includes(r.status)) {
      stage = 'issue';
      sinceRaw = r.approved_at || r.submitted_at || r.created_at;
      limitHours = o.issueHours;
    } else continue;
    const since = toMs(sinceRaw);
    if (since == null || since > o.now) continue;
    const waitHours = (o.now - since) / 36e5;
    if (waitHours < limitHours) continue;
    out.push({
      id: r.id,
      request_no: r.request_no || '',
      requester: r.requester?.full_name || '',
      department: r.department?.name || '',
      status: r.status,
      stage,
      since: sinceRaw,
      waitHours,
    });
  }
  return out.sort((a, b) => b.waitHours - a.waitHours).slice(0, Math.max(0, o.limit));
}

/** ชั่วโมง -> ข้อความ เช่น 50 -> "2 วัน 2 ชม.", 5 -> "5 ชม.", 48 -> "2 วัน" */
export function formatWait(hours) {
  const h = Math.max(0, Math.floor(Number(hours) || 0));
  const d = Math.floor(h / 24);
  const rest = h % 24;
  if (d === 0) return `${rest} ชม.`;
  return rest === 0 ? `${d} วัน` : `${d} วัน ${rest} ชม.`;
}

/**
 * แถวสำหรับส่งออก Excel ของรายการใบเบิกค้างนาน (แถวแรกคือหัวคอลัมน์)
 * stalled: ผลจาก findStalledRequests, statusLabels: { status: ป้ายภาษาไทย }
 */
export function buildStalledRows(stalled, statusLabels = {}) {
  const head = ['เลขที่ใบเบิก', 'ผู้เบิก', 'แผนก', 'สถานะ', 'ขั้นตอนที่ค้าง', 'ค้างตั้งแต่', 'ค้างมาแล้ว (ชม.)', 'ค้างมาแล้ว'];
  const stageLabel = { approval: 'รออนุมัติ', issue: 'รอจ่ายของ' };
  const d = (v) => (v ? new Date(v).toLocaleString('th-TH') : '');
  return [
    head,
    ...(stalled || []).map((r) => [
      r.request_no || '',
      r.requester || '',
      r.department || '',
      statusLabels[r.status] || r.status || '',
      stageLabel[r.stage] || '',
      d(r.since),
      Math.floor(r.waitHours),
      formatWait(r.waitHours),
    ]),
  ];
}
