import { useEffect, useState } from 'react';
import { supabase } from '../lib/core/supabase.js';
import { APPROVAL_STATUSES, ISSUE_STATUSES } from '../lib/core/constants.js';
import { lastModifiedTime, loadPendingReturnApprovals } from '../lib/stock/dashboardData.js';
import { loadPendingBlankReturnApprovals } from '../lib/stock/blankReturn.js';
import { loadStockAlerts } from '../lib/stock/stockAlerts.js';
import { loadRunoutSoon, RUNOUT_DEFAULTS } from '../lib/stock/runoutSoon.js';

/** ใบที่ค้างเกินจำนวนวันนี้ถือว่า "ค้างนาน" (ตัวอย่าง ปรับตามจังหวะงานจริงได้) */
export const STALE_DAYS = 2;
const DAY_MS = 24 * 60 * 60 * 1000;
const QUEUE_LIMIT = 5;

/** อายุงานค้าง (วัน) นับจากวันที่แก้ไขล่าสุดของใบ */
export function ageInDays(row) {
  const t = lastModifiedTime(row);
  return t ? Math.max(0, Math.floor((Date.now() - t) / DAY_MS)) : 0;
}

/**
 * ข้อมูลเสริมของ Dashboard แบบแยกตามบทบาท (ไม่ต้องเพิ่มตารางใหม่ และไม่แตะ useDashboardCounts)
 * - queue: งานค้างนานสุด (เก่าสุดขึ้นก่อน) ตามสถานะที่บทบาทนั้นต้องทำ
 * - overdueApproval: จำนวนใบรออนุมัติที่ค้างเกิน STALE_DAYS วัน
 * - stock: สินค้าหมด/ใกล้หมด (เฉพาะ admin / store_head)
 * - runout: สินค้าที่ยังมีของแต่คาดว่าจะหมดภายใน RUNOUT_DEFAULTS.horizonDays วัน (เฉพาะ admin / store_head)
 *   โหลดแยกและไม่บล็อกการ์ดอื่น เพราะต้องอ่านประวัติการเบิกย้อนหลัง
 * ทุก query อยู่ภายใต้ RLS ของบัญชีนั้นเหมือนตัวเลขเดิม
 */
export default function useDashboardExtras({
  isAdmin,
  isApprover,
  isStoreHead,
  currentUserId,
  refreshToken,
}) {
  const canSeeStock = isAdmin || isStoreHead;
  const canSeeApprovals = isAdmin || isApprover;
  const isRequesterOnly = !isAdmin && !isApprover && !isStoreHead;

  const [queue, setQueue] = useState([]);
  const [overdueApproval, setOverdueApproval] = useState(0);
  const [returnApprovalCount, setReturnApprovalCount] = useState(0);
  const [stock, setStock] = useState({ outCount: 0, lowCount: 0, top: [] });
  const [runout, setRunout] = useState({ total: 0, critical: 0, items: [] });
  const [runoutLoading, setRunoutLoading] = useState(canSeeStock);
  const [runoutError, setRunoutError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // พยากรณ์สินค้าใกล้หมด: โหลดแยกจากข้อมูลหลัก ถ้าล้มเหลวการ์ดอื่นยังใช้งานได้ตามปกติ
  useEffect(() => {
    if (!canSeeStock) {
      setRunout({ total: 0, critical: 0, items: [] });
      setRunoutLoading(false);
      return undefined;
    }
    let active = true;
    setRunoutLoading(true);
    setRunoutError(false);
    loadRunoutSoon()
      .then((value) => {
        if (active) setRunout(value);
      })
      .catch((err) => {
        console.error('Dashboard runout forecast error:', err);
        if (active) setRunoutError(true);
      })
      .finally(() => {
        if (active) setRunoutLoading(false);
      });
    return () => {
      active = false;
    };
  }, [canSeeStock, refreshToken]);

  useEffect(() => {
    let active = true;

    // สถานะที่แต่ละบทบาทต้องทำ (ผู้เบิก = ใบของตัวเองที่ยังรอคนอื่นดำเนินการ)
    const statuses = isRequesterOnly
      ? [...APPROVAL_STATUSES, ...ISSUE_STATUSES]
      : [
          ...(canSeeApprovals ? APPROVAL_STATUSES : []),
          ...(isAdmin || isStoreHead ? ISSUE_STATUSES : []),
        ];

    async function load() {
      setLoading(true);
      setError('');

      let queueQuery = supabase
        .from('stock_requests')
        .select('*')
        .in('status', statuses)
        .order('updated_at', { ascending: true, nullsFirst: true })
        .limit(30);
      if (isRequesterOnly && currentUserId) {
        queueQuery = queueQuery.eq('requester_id', currentUserId);
      }

      const cutoff = new Date(Date.now() - STALE_DAYS * DAY_MS).toISOString();
      const overdueQuery = canSeeApprovals
        ? supabase
            .from('stock_requests')
            .select('id', { count: 'exact', head: true })
            .in('status', APPROVAL_STATUSES)
            .lt('updated_at', cutoff)
        : Promise.resolve({ count: 0 });

      const [queueRes, overdueRes, stockRes, returnRes, blankRes] = await Promise.allSettled([
        queueQuery,
        overdueQuery,
        canSeeStock ? loadStockAlerts() : Promise.resolve(null),
        // ใบคืนของที่รอผู้อนุมัติ (admin ทุกแผนก / ผู้อนุมัติเฉพาะแผนกตัวเอง)
        canSeeApprovals ? loadPendingReturnApprovals() : Promise.resolve([]),
        // ใบคืนของเปล่าที่รอผู้อนุมัติ (นับรวมกับใบคืนของ)
        canSeeApprovals ? loadPendingBlankReturnApprovals() : Promise.resolve([]),
      ]);

      if (!active) return;

      const blankRows =
        blankRes.status === 'fulfilled'
          ? (blankRes.value ?? []).map((row) => ({
              ...row,
              _kind: 'return',
              return_request_no: row.slip_no,
              request: { request_no: null, department: row.department, job_name: row.job_name, job_no: row.job_no },
            }))
          : [];
      const returnRows = [
        ...(returnRes.status === 'fulfilled'
          ? (returnRes.value ?? []).map((row) => ({ ...row, _kind: 'return' }))
          : []),
        ...blankRows,
      ];
      setReturnApprovalCount(returnRows.length);

      if (queueRes.status === 'fulfilled' && !queueRes.value.error) {
        // รวมใบเบิกกับใบคืนของที่รออนุมัติ แล้วเรียงเก่าสุดขึ้นก่อน (null updated_at ถอยไปใช้ created_at)
        setQueue(
          [...(queueRes.value.data ?? []), ...returnRows]
            .sort((a, b) => lastModifiedTime(a) - lastModifiedTime(b))
            .slice(0, QUEUE_LIMIT)
        );
      } else {
        setQueue(returnRows.slice(0, QUEUE_LIMIT));
      }

      setOverdueApproval(
        overdueRes.status === 'fulfilled' && !overdueRes.value.error
          ? overdueRes.value.count ?? 0
          : 0
      );

      if (stockRes.status === 'fulfilled' && stockRes.value) {
        setStock(stockRes.value);
      } else if (stockRes.status === 'rejected') {
        console.error('Dashboard stock alerts error:', stockRes.reason);
        setError('โหลดข้อมูลสต็อกไม่สำเร็จ กรุณาตรวจสอบสิทธิ์ RLS ของ stock_balances');
      }

      setLoading(false);
    }

    load();
    return () => {
      active = false;
    };
  }, [
    isAdmin,
    isApprover,
    isStoreHead,
    isRequesterOnly,
    canSeeApprovals,
    canSeeStock,
    currentUserId,
    refreshToken,
  ]);

  return {
    queue,
    overdueApproval,
    returnApprovalCount,
    stock,
    runout,
    runoutLoading,
    runoutError,
    horizonDays: RUNOUT_DEFAULTS.horizonDays,
    loading,
    error,
  };
}
