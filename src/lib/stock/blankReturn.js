import { supabase } from '../core/supabase.js';
import { fetchAllRows } from '../core/fetchAll.js';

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
    .select('id, slip_no, reason, job_name, job_no, customer_name, department_id, created_by, created_at, items:blank_return_slip_items(quantity, note, part:parts(part_code, part_name, unit))')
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
  const deptMap = await loadDepartmentNames(list.map((row) => row.department_id));
  return list.map((row) => ({
    ...row,
    requesterName: names[row.created_by] || '',
    department: row.department_id && deptMap[row.department_id] ? { name: deptMap[row.department_id] } : null,
  }));
}

/**
 * ใบคืนของเปล่าที่ผู้อนุมัติอนุมัติแล้ว รอ "คลังตรวจรับ" (status = pending) เรียงเก่าสุดขึ้นก่อน
 * แปลงให้อยู่ในรูปเดียวกับใบคืนของปกติ เพื่อแสดงในหน้า "ตรวจรับคืนเข้าคลัง" ด้วยการ์ดและหน้ารายละเอียดแบบเดียวกัน
 * - แถวมี _blank: true, return_request_no = เลขที่ใบ, request = null
 * - ถ้ายังไม่ได้รัน migration จะคืนรายการว่าง ไม่กระทบการรับคืนปกติ
 */
export async function loadPendingBlankReturnReceives() {
  const { data, error } = await supabase
    .from('blank_return_slips')
    .select('id, slip_no, reason, job_name, job_no, customer_name, department_id, created_by, created_at, items:blank_return_slip_items(quantity, note, part:parts(part_code, part_name, unit))')
    .eq('status', 'pending')
    .order('created_at', { ascending: true });
  if (error) {
    console.warn('Load blank return receives failed:', error);
    return [];
  }
  const list = data ?? [];
  const ids = [...new Set(list.map((row) => row.created_by).filter(Boolean))];
  const names = {};
  if (ids.length) {
    const { data: people } = await supabase.from('profiles').select('user_id, full_name').in('user_id', ids);
    for (const person of people ?? []) names[person.user_id] = person.full_name;
  }
  return list.map((row) => ({
    ...row,
    _blank: true,
    return_request_no: row.slip_no,
    request_id: null,
    request: null,
    requesterName: names[row.created_by] || '',
  }));
}

/** จำนวนใบคืนของเปล่าที่รอคลังตรวจรับ (ใช้รวมในตัวเลขแจ้งเตือนของเมนู "ตรวจรับคืนเข้าคลัง") */
export async function countPendingBlankReturnReceives() {
  const { count, error } = await supabase
    .from('blank_return_slips')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending');
  if (error) {
    console.warn('Count blank return receives failed:', error);
    return 0;
  }
  return count ?? 0;
}

// ชื่อแผนกดึงแยก ไม่ใช้ embed (blank_return_slips.department_id อาจยังไม่มี foreign key ทำให้ embed ล้มทั้ง query)
async function loadDepartmentNames(rawIds) {
  const ids = [...new Set((rawIds || []).filter(Boolean))];
  const map = {};
  if (!ids.length) return map;
  const { data } = await supabase.from('departments').select('id, name').in('id', ids);
  for (const d of data ?? []) map[d.id] = d.name;
  return map;
}

/**
 * ประวัติใบคืนของเปล่าทุกสถานะ (เท่าที่ RLS อนุญาต) ในรูปเดียวกับแถวใบคืนของเดิม
 * ใช้รวมในหน้า "ประวัติใบเบิก/ใบคืนของ" — แถวมี _blank: true, return_request_no = เลขที่ใบ, request_id = null
 * ถ้ายังไม่ได้รัน migration จะคืนรายการว่าง ไม่กระทบประวัติอื่น
 */
export async function loadBlankReturnHistory() {
  let list;
  try {
    // ดึงทีละหน้า (Supabase ตอบสูงสุด 1,000 แถวต่อครั้ง) เพื่อไม่ให้ใบเก่าหายเงียบ ๆ
    list = await fetchAllRows(
      (from, to, withCount) =>
        supabase
          .from('blank_return_slips')
          .select(
            '*, items:blank_return_slip_items(quantity, note, part:parts(part_code, part_name, unit))',
            withCount ? { count: 'exact' } : undefined
          )
          .order('created_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to),
      { pageSize: 1000 }
    );
  } catch (error) {
    console.warn('Load blank return history failed:', error);
    return [];
  }
  const ids = [...new Set(list.map((row) => row.created_by).filter(Boolean))];
  const names = {};
  if (ids.length) {
    const { data: people } = await supabase.from('profiles').select('user_id, full_name').in('user_id', ids);
    for (const person of people ?? []) names[person.user_id] = person.full_name;
  }
  const deptMap = await loadDepartmentNames(list.map((row) => row.department_id));
  return list.map((row) => ({
    ...row,
    _blank: true,
    return_request_no: row.slip_no,
    request_id: null,
    responded_at: row.decided_at,
    response_note: row.decision_note,
    requesterName: names[row.created_by] || '',
    departmentName: deptMap[row.department_id] || '',
  }));
}
