import { supabase } from '../core/supabase.js';
import { countPendingBlankReturnReceives } from './blankReturn.js';

/**
 * นับใบคืนของที่ยัง "รอคืนของ" จริง
 * - นับเฉพาะใบคืนของสถานะ pending (รอคลังตรวจรับ)
 * - ไม่นับใบที่ใบเบิกต้นทางคืนเสร็จสิ้นแล้ว (returned) หรือถูกยกเลิก
 *   แม้ใบคืนของนั้นจะคืนเพียงบางส่วนก็ตาม
 * - รวมใบคืนของเปล่าที่รอคลังตรวจรับด้วย (แสดงในหน้าเดียวกัน)
 */
export async function countOpenReturnRequests() {
  const { data, error } = await supabase
    .from('stock_return_requests')
    .select('request_id')
    .eq('status', 'pending');

  if (error) throw error;

  const blankCount = await countPendingBlankReturnReceives();
  const slips = data ?? [];
  if (slips.length === 0) return blankCount;

  const requestIds = [...new Set(slips.map((row) => row.request_id).filter(Boolean))];
  const closedIds = new Set();

  for (let i = 0; i < requestIds.length; i += 150) {
    const chunk = requestIds.slice(i, i + 150);
    const { data: requests, error: requestError } = await supabase
      .from('stock_requests')
      .select('id, status')
      .in('id', chunk);

    if (requestError) throw requestError;

    (requests ?? []).forEach((row) => {
      if (['returned', 'cancelled', 'rejected'].includes(row.status)) {
        closedIds.add(row.id);
      }
    });
  }

  return slips.filter((row) => !closedIds.has(row.request_id)).length + blankCount;
}

// ถ้าฐานข้อมูลยังไม่มีฟังก์ชัน count_rows_by_status จะจำไว้และใช้วิธีเดิมต่อ ไม่ยิงซ้ำทุกครั้ง
let statusCountRpcMissing = false;

/**
 * นับจำนวนแถวต่อสถานะที่ฐานข้อมูล (ไม่ดึงข้อมูลทุกแถวมานับที่เบราว์เซอร์)
 * คืนค่า { total, counts: { สถานะ: จำนวน } }
 * แถวที่มีสถานะนอกรายการจะรวมอยู่ใน total และ counts.unknown
 *
 * วิธีเร็ว: เรียก RPC count_rows_by_status ครั้งเดียว (ดู supabase/migrations/20261112_count_rows_by_status.sql)
 * ถ้ายังไม่ได้รัน migration หรือเรียกไม่สำเร็จ จะถอยกลับไปนับทีละสถานะแบบเดิม
 */
export async function countRowsByStatus(table, statuses) {
  if (!statusCountRpcMissing) {
    const { data, error } = await supabase.rpc('count_rows_by_status', { p_table: table });
    if (!error && Array.isArray(data)) {
      const byStatus = {};
      let total = 0;
      for (const row of data) {
        const n = Number(row.total || 0);
        total += n;
        if (row.status != null) byStatus[row.status] = (byStatus[row.status] || 0) + n;
      }
      const counts = {};
      let known = 0;
      statuses.forEach((status) => {
        const value = byStatus[status] || 0;
        if (value > 0) counts[status] = value;
        known += value;
      });
      if (total > known) counts.unknown = total - known;
      return { total, counts };
    }
    // ไม่พบฟังก์ชัน (ยังไม่ได้รัน migration): ข้ามการลอง RPC ในรอบถัดไป
    if (error && (error.code === 'PGRST202' || error.code === '42883' || /count_rows_by_status/.test(error.message || ''))) {
      statusCountRpcMissing = true;
    }
  }

  const countQuery = (status) => {
    let query = supabase.from(table).select('id', { count: 'exact', head: true });
    if (status) query = query.eq('status', status);
    return query;
  };

  const results = await Promise.all([
    countQuery(null),
    ...statuses.map((status) => countQuery(status)),
  ]);

  const failed = results.find((result) => result.error);
  if (failed) throw failed.error;

  const total = results[0].count ?? 0;
  const counts = {};
  let known = 0;
  statuses.forEach((status, index) => {
    const value = results[index + 1].count ?? 0;
    if (value > 0) counts[status] = value;
    known += value;
  });
  if (total > known) counts.unknown = total - known;

  return { total, counts };
}

// วันที่แก้ไขล่าสุดของเอกสาร: ใช้ updated_at (ใบคืนของใช้วันที่คลังตอบถ้ามีและใหม่กว่า) ไม่มีค่อยใช้วันที่สร้าง
export function lastModifiedValue(row) {
  const times = [row?.updated_at, row?.responded_at]
    .map((value) => (value ? new Date(value).getTime() : NaN))
    .filter((value) => !Number.isNaN(value));
  if (times.length) return new Date(Math.max(...times)).toISOString();
  return row?.created_at || null;
}

export function lastModifiedTime(row) {
  const value = lastModifiedValue(row);
  return value ? new Date(value).getTime() : 0;
}

/**
 * ใบคืนของที่รอผู้อนุมัติ (สถานะ pending_approval) เรียงเก่าสุดขึ้นก่อน
 * - admin เห็นทุกแผนก, ผู้อนุมัติเห็นเฉพาะใบเบิกต้นทางในแผนกตัวเอง
 * - ใช้ร่วมกันทั้งหน้าอนุมัติ แดชบอร์ด และตัวเลขที่เมนูด้านข้าง เพื่อให้ตัวเลขตรงกันเสมอ
 * - สิทธิ์จริงตรวจซ้ำที่ฐานข้อมูลใน decide_return_approval
 * คืนค่า [{ id, return_request_no, request_id, requester_id, reason, created_at, request, requesterName }]
 */
export async function loadPendingReturnApprovals() {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth?.user?.id;
  if (!uid) throw new Error('ไม่พบผู้ใช้ที่เข้าสู่ระบบ');

  const [roleResult, profileResult] = await Promise.all([
    supabase.from('user_roles').select('role').eq('user_id', uid),
    supabase.from('profiles').select('department_id').eq('user_id', uid).maybeSingle(),
  ]);
  if (roleResult.error) throw roleResult.error;
  // โหลดแผนกพลาด ต้องแจ้งผิดพลาด ไม่ใช่ถือว่าไม่มีแผนกแล้วให้ผู้อนุมัติเห็นรายการว่างเงียบ ๆ
  if (profileResult.error) throw profileResult.error;
  const isAdmin = (roleResult.data ?? []).some((r) => r.role === 'admin');
  const myDepartment = profileResult.data?.department_id || null;

  const { data: headers, error: headerError } = await supabase
    .from('stock_return_requests')
    .select('id, return_request_no, request_id, requester_id, reason, created_at')
    .eq('status', 'pending_approval')
    .order('created_at', { ascending: true });
  if (headerError) throw headerError;

  const list = headers ?? [];
  const requestIds = [...new Set(list.map((h) => h.request_id).filter(Boolean))];
  const requesterIds = [...new Set(list.map((h) => h.requester_id).filter(Boolean))];

  const requestMap = {};
  if (requestIds.length) {
    const { data, error: requestError } = await supabase
      .from('stock_requests')
      .select(
        'id, request_no, department_id, job_name, job_no, department:departments!stock_requests_department_id_fkey(name)'
      )
      .in('id', requestIds);
    if (requestError) throw requestError;
    for (const row of data ?? []) requestMap[row.id] = row;
  }

  const personMap = {};
  if (requesterIds.length) {
    const { data } = await supabase
      .from('profiles')
      .select('user_id, full_name')
      .in('user_id', requesterIds);
    for (const row of data ?? []) personMap[row.user_id] = row.full_name;
  }

  return list
    .map((h) => ({
      ...h,
      request: requestMap[h.request_id] || null,
      requesterName: personMap[h.requester_id] || '',
    }))
    .filter((h) => isAdmin || (myDepartment && h.request?.department_id === myDepartment));
}
