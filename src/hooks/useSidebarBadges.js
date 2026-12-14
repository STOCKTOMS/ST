import { useEffect, useState } from 'react';
import { APPROVAL_STATUSES, ISSUE_STATUSES } from '../lib/core/constants.js';
import {
  countOpenReturnRequests,
  countRowsByStatus,
  loadPendingReturnApprovals,
} from '../lib/stock/dashboardData.js';
import { loadPendingBlankReturnApprovals } from '../lib/stock/blankReturn.js';
import { loadStockAlerts } from '../lib/stock/stockAlerts.js';

const STOCK_REFRESH_MS = 180000; // 3 นาที
const EMPTY = { lowStock: 0, approval: 0, returnApproval: 0, issue: 0, returns: 0 };

/**
 * ตัวเลขสีที่แถบเมนูด้านข้าง: "สินค้าใกล้หมด" และ "การอนุมัติ"
 * - ใช้ตรรกะเดียวกับ Dashboard (loadStockAlerts / APPROVAL_STATUSES / ISSUE_STATUSES)
 * - ผู้ใช้ที่ไม่มีสิทธิ์เห็นเมนูนั้นจะไม่ถูกโหลด (ได้ 0 และป้ายไม่แสดง)
 * - ถ้าโหลดไม่สำเร็จจะคงค่าเดิมไว้ ไม่กระทบการใช้งานหน้าอื่น
 */
export default function useSidebarBadges({
  user,
  isAdmin,
  isStoreHead,
  isApprover,
  reloadKey = 0,
  liveRefreshKey = 0,
}) {
  const [badges, setBadges] = useState(EMPTY);
  const userId = user?.id || '';
  const canStore = Boolean(isAdmin || isStoreHead);
  const canApprove = Boolean(isAdmin || isApprover);

  // สินค้าใกล้หมด: โหลดหนักกว่า จึงโหลดตอนเข้าระบบ/กดรีเฟรช และทุก 3 นาที
  useEffect(() => {
    if (!userId || !canStore) {
      setBadges((b) => (b.lowStock ? { ...b, lowStock: 0 } : b));
      return undefined;
    }
    let active = true;
    let lastLoadAt = 0;
    const load = async () => {
      lastLoadAt = Date.now();
      try {
        const { outCount, lowCount } = await loadStockAlerts(0);
        if (active) setBadges((b) => ({ ...b, lowStock: outCount + lowCount }));
      } catch {
        /* คงค่าเดิม */
      }
    };
    load();
    // แท็บถูกซ่อน/ย่ออยู่ไม่ต้องโหลด (ประหยัดแบตและโควตาฐานข้อมูล) กลับมาเปิดแล้วค่อยโหลดถ้าข้อมูลเก่าเกิน 3 นาที
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, STOCK_REFRESH_MS);
    const onVisible = () => {
      if (!document.hidden && Date.now() - lastLoadAt >= STOCK_REFRESH_MS) load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, canStore, reloadKey]);

  // การอนุมัติ: เบา โหลดซ้ำเมื่อมีการอัปเดตแบบเรียลไทม์
  useEffect(() => {
    if (!userId || (!canStore && !canApprove)) {
      setBadges((b) => ({ ...b, approval: 0, returnApproval: 0, issue: 0, returns: 0 }));
      return undefined;
    }
    let active = true;
    (async () => {
      const [req, ret, retApproval, blankApproval] = await Promise.allSettled([
        countRowsByStatus('stock_requests', [...APPROVAL_STATUSES, ...ISSUE_STATUSES]),
        canStore ? countOpenReturnRequests() : Promise.resolve(0),
        // ใบคืนของที่รอผู้อนุมัติ (นับตามแผนกเดียวกับหน้าอนุมัติ)
        canApprove ? loadPendingReturnApprovals() : Promise.resolve([]),
        // ใบคืนของเปล่าที่รอผู้อนุมัติ รวมในตัวเลขเดียวกับใบคืนของ
        canApprove ? loadPendingBlankReturnApprovals() : Promise.resolve([]),
      ]);
      if (!active) return;
      setBadges((b) => {
        const counts = req.status === 'fulfilled' ? req.value.counts : null;
        const sum = (list) => list.reduce((s, k) => s + (counts?.[k] || 0), 0);
        return {
          ...b,
          approval: counts ? (canApprove ? sum(APPROVAL_STATUSES) : 0) : b.approval,
          issue: counts ? (canStore ? sum(ISSUE_STATUSES) : 0) : b.issue,
          returnApproval:
            retApproval.status === 'fulfilled'
              ? retApproval.value.length + (blankApproval.status === 'fulfilled' ? blankApproval.value.length : 0)
              : b.returnApproval,
          returns: ret.status === 'fulfilled' ? ret.value : b.returns,
        };
      });
    })();
    return () => {
      active = false;
    };
  }, [userId, canStore, canApprove, reloadKey, liveRefreshKey]);

  return badges;
}
