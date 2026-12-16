// ป้ายสถานะ/สี/ตัวช่วยแสดงผลของหน้าประวัติใบเบิก-ใบคืน (ย้ายมาจาก pages/request/StockRequestPage.jsx ไม่เปลี่ยนตรรกะ)

export const STATUS_LABELS = {
  draft: 'ฉบับร่าง',
  pending_department: 'รออนุมัติจากแผนก',
  pending_final: 'รออนุมัติขั้นสุดท้าย',
  pending_approval: 'รออนุมัติ',
  approved: 'อนุมัติแล้ว',
  pending_issue: 'อนุมัติแล้ว / รอคลังจ่าย',
  waiting_stock: 'รอสินค้า',
  reserved: 'จองสินค้าแล้ว',
  partially_issued: 'จ่ายวัสดุบางส่วน',
  issued: 'จ่ายวัสดุแล้ว',
  partially_returned: 'รับคืนบางส่วน',
  returned: 'รับคืนครบแล้ว',
  rejected: 'ไม่อนุมัติ',
  cancelled: 'ยกเลิกแล้ว',
};

export const STATUS_COLORS = {
  draft: ['#f1f5f9', '#475569'],
  pending_department: ['#fff7ed', '#9a3412'],
  pending_final: ['#fff7ed', '#9a3412'],
  pending_approval: ['#fff7ed', '#9a3412'],
  approved: ['#ecfdf5', '#047857'],
  pending_issue: ['#eff6ff', '#1d4ed8'],
  waiting_stock: ['#fffbeb', '#92400e'],
  reserved: ['#eff6ff', '#1d4ed8'],
  partially_issued: ['#f5f3ff', '#6d28d9'],
  issued: ['#ecfdf5', '#047857'],
  partially_returned: ['#fefce8', '#854d0e'],
  returned: ['#ecfdf5', '#047857'],
  rejected: ['#fef2f2', '#b91c1c'],
  cancelled: ['#f1f5f9', '#667487'],
};

export const RETURN_STATUS_LABELS = {
  pending_approval: 'รอผู้อนุมัติ',
  approval_rejected: 'ผู้อนุมัติไม่อนุมัติ',
  pending: 'รอคลังตรวจรับ',
  received: 'สมบูรณ์',
  rejected: 'คลังไม่รับคืน',
  cancelled: 'ยกเลิกแล้ว',
};

export const RETURN_STATUS_COLORS = {
  pending_approval: ['#dbeafe', '#1d4ed8'],
  approval_rejected: ['#fef2f2', '#b91c1c'],
  pending: ['#fef3c7', '#92400e'],
  received: ['#ecfdf5', '#047857'],
  rejected: ['#fef2f2', '#b91c1c'],
  cancelled: ['#f1f5f9', '#667487'],
};

export function returnNoOf(header) {
  return (
    header.return_request_no ||
    header.return_no ||
    header.document_no ||
    header.request_no ||
    `ใบคืน ${String(header.id).slice(0, 8)}`
  );
}

export function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('th-TH');
}

export function formatNumber(value) {
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toLocaleString('th-TH', { maximumFractionDigits: 4 })
    : '—';
}

export function errorText(error) {
  return error?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่';
}

// ปุ่มกรองของแท็บ "ประวัติใบเบิก": มีเฉพาะสถานะของใบเบิก (ไม่รวมสถานะของใบคืนของ)
export const REQUEST_STAGES = [
  { key: 'approval', label: 'รออนุมัติ' },
  { key: 'issue', label: 'รอคลังจ่าย' },
  { key: 'issued', label: 'จ่ายแล้ว' },
  { key: 'done', label: 'คืนครบแล้ว' },
  { key: 'closed', label: 'ไม่อนุมัติ/ยกเลิก' },
];
// ขั้น "รอตรวจรับคืน" เป็นเรื่องของใบคืนของ จึงนับรวมเป็น "จ่ายแล้ว" ในแท็บใบเบิก
export const requestStageOf = (stage) => (stage === 'return' ? 'issued' : stage);

// ปุ่มกรองของแท็บ "ประวัติใบคืนของ": มีเฉพาะสถานะของใบคืนของ
export const RETURN_STAGES = [
  { key: 'approval', label: 'รออนุมัติ', statuses: ['pending_approval'] },
  { key: 'receive', label: 'รอคลังรับ', statuses: ['pending'] },
  { key: 'done', label: 'รับคืนสมบูรณ์', statuses: ['received'] },
  { key: 'closed', label: 'ไม่รับคืน/ยกเลิก', statuses: ['approval_rejected', 'rejected', 'cancelled'] },
];

export const LIST_PAGE_SIZE = 50;
