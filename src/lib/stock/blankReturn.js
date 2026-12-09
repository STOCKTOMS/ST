import { supabase } from '../core/supabase.js';

// สถานะใบคืนของเปล่า: รอผู้อนุมัติ -> รอคลังตรวจรับ -> รับคืน/คลังไม่รับ (ผู้อนุมัติไม่อนุมัติแล้วจบที่ approval_rejected)
// ดู supabase/migrations/20261210_blank_return_approval.sql
export const BLANK_RETURN_STATUS = {
  pending_approval: { label: 'รอผู้อนุมัติ', colors: ['#eff6ff', '#1d4ed8'] },
  approval_rejected: { label: 'ผู้อนุมัติไม่อนุมัติ', colors: ['#fef2f2', '#b91c1c'] },
  pending: { label: 'รอคลังตรวจรับ', colors: ['#fff7ed', '#9a3412'] },
  received: { label: 'รับคืนสมบูรณ์', colors: ['#ecfdf5', '#047857'] },
  rejected: { label: 'คลังไม่รับคืน', colors: ['#fef2f2', '#b91c1c'] },
  cancelled: { label: 'ยกเลิกแล้ว', colors: ['#f1f5f9', '#667487'] },
};

/**
 * ใบคืนของเปล่าที่รอผู้อนุมัติ เรียงเก่าสุดขึ้นก่อน
 * - การจำกัดแผนก (ผู้อนุมัติเห็นเฉพาะแผนกตัวเอง, admin เห็นทั้งหมด) ทำที่ RLS ของฐานข้อมูล
 * - ถ้ายังไม่ได้รัน migration จะคืนรายการว่าง ไม่ให้กระทบหน้าอื่น
 */
export async function loadPendingBlankReturnApprovals() {
  const { data, error } = await supabase
    .from('blank_return_slips')
    .select('id, slip_no, reason, job_name, job_no, customer_name, department_id, created_by, created_at, department:departments(name), items:blank_return_slip_items(quantity, note, part:parts(part_code, part_name, unit))')
    .eq('status', 'pending_approval')
    .order('created_at', { ascending: true });
  if (error) {
    console.warn('Load blank return approvals failed:', error);
    return [];
  }
  const list = data ?? [];
  const ids = [...new Set(list.map((row) => row.created_by).filter(Boolean))];
  const names = {};
  if (ids.length) {
    const { data: people } = await supabase.from('profiles').select('user_id, full_name').in('user_id', ids);
    for (const person of people ?? []) names[person.user_id] = person.full_name;
  }
  return list.map((row) => ({ ...row, requesterName: names[row.created_by] || '' }));
}
