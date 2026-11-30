import { APPROVAL_STATUSES, ISSUE_STATUSES } from './constants.js';

/**
 * ความคืบหน้าของใบเบิก: เบิก → อนุมัติ → จ่าย → คืน
 * ใช้ในหน้า "ใบเบิกทั้งหมด"
 */
export const STEPS = ['เบิก', 'อนุมัติ', 'จ่าย', 'คืน'];

export const STAGES = [
  { key: 'approval', label: 'รออนุมัติ' },
  { key: 'issue', label: 'รอจ่ายของ' },
  { key: 'issued', label: 'จ่ายแล้ว' },
  { key: 'return', label: 'รอตรวจรับคืน' },
  { key: 'done', label: 'เสร็จสิ้น' },
  { key: 'closed', label: 'ไม่อนุมัติ/ยกเลิก' },
];

/** ขั้นปัจจุบันของใบเบิก + จำนวนขั้นที่ผ่านแล้ว (0-4) + ขั้นที่กำลังรอ (index หรือ -1) */
export function classifyRequest(request, hasPendingReturn) {
  const s = request.status;
  if (s === 'rejected' || s === 'cancelled') return { stage: 'closed', done: 1, current: -1, stopped: true };
  if (s === 'draft' || APPROVAL_STATUSES.includes(s)) return { stage: 'approval', done: 1, current: 1 };
  if (ISSUE_STATUSES.includes(s)) return { stage: 'issue', done: 2, current: 2 };
  if (s === 'issued' || s === 'partially_returned') {
    if (hasPendingReturn) return { stage: 'return', done: 3, current: 3 };
    return { stage: s === 'issued' ? 'issued' : 'return', done: 3, current: s === 'partially_returned' ? 3 : -1 };
  }
  if (s === 'returned') return { stage: 'done', done: 4, current: -1 };
  return { stage: 'approval', done: 1, current: 1 };
}
