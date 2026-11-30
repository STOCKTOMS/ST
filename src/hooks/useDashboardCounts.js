import { useEffect, useState } from 'react';
import { supabase } from '../lib/core/supabase.js';
import {
  APPROVAL_STATUSES,
  ISSUE_STATUSES,
  REQUEST_STATUS_LIST,
  RETURN_SLIP_STATUS_LIST,
} from '../lib/core/constants.js';
import {
  countOpenReturnRequests,
  countRowsByStatus,
  lastModifiedTime,
} from '../lib/stock/dashboardData.js';

/**
 * โหลดข้อมูลสำหรับหน้า Dashboard (ตัวเลขการ์ดสรุป กราฟสถานะ และรายการล่าสุด)
 * ย้ายมาจาก MainApp ใน App.jsx โดยไม่แก้ตรรกะ
 */
export default function useDashboardCounts({ user, activePage, reloadKey, hideStoreCards }) {
  const [dashboardRequests, setDashboardRequests] = useState([]);
  const [dashboardStatusCounts, setDashboardStatusCounts] = useState({});
  const [dashboardReturnStatusCounts, setDashboardReturnStatusCounts] = useState({});
  const [dashboardRequestCounts, setDashboardRequestCounts] = useState({
    total: 0,
    returnSlips: 0,
    approval: 0,
    issue: 0,
    returning: 0,
    returnApproval: 0,
  });
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState('');

  useEffect(() => {
    if (!user || activePage !== 'dashboard') return;

    let active = true;

    async function loadDashboard() {
      setDashboardLoading(true);
      setDashboardError('');

      try {
        const [
          requestsResult,
          statusesResult,
          returnsResult,
          returnSlipsResult,
          recentReturnsResult,
        ] = await Promise.allSettled([
            supabase
              .from('stock_requests')
              .select('*')
              .order('updated_at', { ascending: false, nullsFirst: false })
              .limit(6),
            countRowsByStatus('stock_requests', REQUEST_STATUS_LIST),
            countOpenReturnRequests(),
            countRowsByStatus('stock_return_requests', RETURN_SLIP_STATUS_LIST),
            (async () => {
              // เรียงตามวันที่แก้ไขล่าสุด ถ้าตารางไม่มีคอลัมน์ updated_at ให้ถอยกลับไปใช้ created_at
              const byUpdated = await supabase
                .from('stock_return_requests')
                .select('*')
                .order('updated_at', { ascending: false, nullsFirst: false })
                .limit(6);
              if (!byUpdated.error) return byUpdated;
              return supabase
                .from('stock_return_requests')
                .select('*')
                .order('created_at', { ascending: false })
                .limit(6);
            })(),
          ]);

        if (!active) return;

        const requestsOk =
          requestsResult.status === 'fulfilled' &&
          !requestsResult.value.error;
        const statusesOk = statusesResult.status === 'fulfilled';

        // ใบเบิกและใบคืนของล่าสุด: รวมสองรายการ เรียงตามวันที่ใหม่สุด แล้วเอา 6 รายการ
        const recentReturnsOk =
          recentReturnsResult.status === 'fulfilled' &&
          !recentReturnsResult.value.error;
        const recentRequestRows = (
          requestsOk ? (requestsResult.value.data ?? []) : []
        ).map((row) => ({ ...row, _kind: 'request' }));
        // ผู้อนุมัติล้วนไม่เห็นใบคืนของ
        const recentReturnRows =
          recentReturnsOk && !hideStoreCards
            ? (recentReturnsResult.value.data ?? []).map((row) => ({
                ...row,
                _kind: 'return',
              }))
            : [];
        setDashboardRequests(
          [...recentRequestRows, ...recentReturnRows]
            .sort((a, b) => lastModifiedTime(b) - lastModifiedTime(a))
            .slice(0, 6)
        );

        const requestSummary = statusesOk
          ? statusesResult.value
          : { total: 0, counts: {} };
        const returnSummary =
          returnSlipsResult.status === 'fulfilled'
            ? returnSlipsResult.value
            : { total: 0, counts: {} };
        const countBy = (list) =>
          list.reduce((sum, key) => sum + (requestSummary.counts[key] || 0), 0);

        setDashboardRequestCounts({
          // จำนวนใบเบิก และ จำนวนใบคืนของ แยกกัน
          total: requestSummary.total,
          returnSlips: returnSummary.total,
          approval: countBy(APPROVAL_STATUSES),
          issue: countBy(ISSUE_STATUSES),
          returning:
            returnsResult.status === 'fulfilled' ? returnsResult.value : 0,
          // ใบคืนของที่รอผู้อนุมัติ (ใช้กับมุมมองผู้เบิก ซึ่งนับเฉพาะใบของตัวเองตาม RLS)
          returnApproval: returnSummary.counts.pending_approval || 0,
        });

        const statusCounts = {};
        Object.entries(requestSummary.counts).forEach(([status, value]) => {
          let key = status;
          // รออนุมัติจากแผนก / รออนุมัติขั้นสุดท้าย รวมเป็น "รออนุมัติ"
          if (key === 'pending_department' || key === 'pending_final') {
            key = 'pending_approval';
          }
          statusCounts[key] = (statusCounts[key] || 0) + value;
        });
        setDashboardStatusCounts(statusCounts);

        // ใบคืนของ แยกกราฟของตัวเอง
        const returnStatusCounts = {};
        Object.entries(returnSummary.counts).forEach(([status, value]) => {
          returnStatusCounts[`return_${status}`] = value;
        });
        setDashboardReturnStatusCounts(returnStatusCounts);

        if (!requestsOk && !statusesOk) {
          setDashboardError(
            'ไม่สามารถอ่านข้อมูลใบเบิกได้ กรุณาตรวจสอบสิทธิ์ RLS'
          );
        }
      } catch (err) {
        console.error('Dashboard load error:', err);

        if (active) {
          setDashboardError(
            'โหลด Dashboard ไม่สำเร็จ กรุณาลองรีเฟรชหน้า'
          );
        }
      } finally {
        if (active) setDashboardLoading(false);
      }
    }

    loadDashboard();

    return () => {
      active = false;
    };
  }, [user, activePage, reloadKey, hideStoreCards]);

  return {
    dashboardRequests,
    dashboardStatusCounts,
    dashboardReturnStatusCounts,
    dashboardRequestCounts,
    dashboardLoading,
    dashboardError,
  };
}
