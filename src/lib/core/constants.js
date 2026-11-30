// ค่าคงที่เกี่ยวกับสถานะใบเบิก/ใบคืนของ ใช้ร่วมกันในหลายไฟล์

// สถานะใบเบิก (ภาษาไทย + สี) ใช้แสดงในหน้าหลัก
export const STATUS_LABELS = {
  draft: 'ฉบับร่าง',
  pending_department: 'รออนุมัติจากแผนก',
  pending_final: 'รออนุมัติขั้นสุดท้าย',
  pending_approval: 'รออนุมัติ',
  approved: 'อนุมัติแล้ว',
  pending_issue: 'รอคลังจ่าย',
  waiting_stock: 'รอสินค้า',
  reserved: 'จองสินค้าแล้ว',
  partially_issued: 'จ่ายบางส่วน',
  issued: 'จ่ายแล้ว',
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

// กลุ่มสถานะที่ใช้นับในการ์ดสรุปหน้าหลัก
export const APPROVAL_STATUSES = ['pending_department', 'pending_final', 'pending_approval'];
export const ISSUE_STATUSES = ['pending_issue', 'approved', 'reserved', 'waiting_stock', 'partially_issued'];

export const REQUEST_STATUS_LIST = [
  'draft', 'pending_department', 'pending_final', 'pending_approval', 'approved',
  'pending_issue', 'waiting_stock', 'reserved', 'partially_issued', 'issued',
  'partially_returned', 'returned', 'rejected', 'cancelled',
];
export const RETURN_SLIP_STATUS_LIST = ['pending_approval', 'pending', 'received', 'rejected', 'cancelled'];

// สถานะใบคืนของ ที่แสดงในรายการล่าสุด
export const RECENT_RETURN_LABELS = {
  pending_approval: 'รอผู้อนุมัติ',
  pending: 'รอคลังตรวจรับ',
  received: 'รับคืนสมบูรณ์',
  rejected: 'คลังไม่รับคืน',
  cancelled: 'ยกเลิกแล้ว',
};

export const RECENT_RETURN_COLORS = {
  pending_approval: ['#eff6ff', '#1d4ed8'],
  pending: ['#fff7ed', '#9a3412'],
  received: ['#ecfdf5', '#047857'],
  rejected: ['#fef2f2', '#b91c1c'],
  cancelled: ['#f1f5f9', '#667487'],
};
