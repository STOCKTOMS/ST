import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/core/supabase.js';
import { fetchAllRows } from '../lib/core/fetchAll.js';
import { loadBlankReturnHistory } from '../lib/stock/blankReturn.js';
import { makeRelatedToMe, mergeBlankReturns } from '../lib/stock/requestHistoryView.js';
import { errorText } from '../lib/stock/requestLabels.js';

/*
 * โหลดและถือข้อมูลของหน้าประวัติใบเบิก / ใบคืนของ (แยกจาก StockRequestPage ใน REV.25)
 * - รายการใบเบิก + ใบคืนของ (รวมใบคืนเปล่า) โหลดใหม่ได้ด้วย reload()
 * - รายละเอียดใบเบิก (openDetails) และรายการในใบคืนของ (toggleReturn) โหลดทีละใบแล้วเก็บไว้
 * - pageError / pageNotice เป็นของ hook แต่หน้าตั้งค่าเองได้ (เช่น ตอนส่งออกไฟล์พลาด)
 * ย้ายโค้ดมาตรง ๆ จากหน้าเดิม ไม่เปลี่ยนตรรกะ
 */
export function useRequestHistory({ restrictReturnsToMine = false, currentUserId = '' } = {}) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [pageNotice, setPageNotice] = useState('');
  const [selectedRequestId, setSelectedRequestId] = useState('');
  const [details, setDetails] = useState({});
  const [detailLoadingId, setDetailLoadingId] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [returnHeaders, setReturnHeaders] = useState([]);
  const [expandedReturnId, setExpandedReturnId] = useState('');
  const [returnLines, setReturnLines] = useState({});
  const [returnLoadingId, setReturnLoadingId] = useState('');

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setPageError('');
    setPageNotice('');

    try {
      // Supabase ตอบกลับสูงสุด 1,000 แถวต่อครั้ง จึงดึงทีละหน้าแล้วรวมกัน (ไม่ให้ใบเก่าหายเงียบ ๆ)
      const data = await fetchAllRows(
        (from, to, withCount) =>
          supabase
            .from('stock_requests')
            .select(
              `
          id, request_no, requester_id, department_id,
          purpose, job_name, job_no, customer_name,
          status, submitted_at, approved_at, completed_at,
          created_at, updated_at,
          requester:profiles!stock_requests_requester_id_fkey(user_id, full_name, position, department_id),
          department:departments!stock_requests_department_id_fkey(name)
        `,
              withCount ? { count: 'exact' } : undefined
            )
            .order('created_at', { ascending: false })
            .order('id', { ascending: true })
            .range(from, to),
        { pageSize: 1000 }
      );

      setRequests(data ?? []);
      setDetails({});
      setSelectedRequestId('');

      // ผู้อนุมัติล้วน (ไม่ใช่ admin/คลัง) เห็นประวัติใบคืนของเฉพาะที่เกี่ยวข้องกับตัวเอง:
      // ใบที่ตัวเองเป็นผู้ขอคืน/ผู้อนุมัติ หรือเป็นใบคืนของใบเบิกในแผนกของตัวเอง
      let myDepartmentId = null;
      if (restrictReturnsToMine && currentUserId) {
        const { data: me } = await supabase
          .from('profiles')
          .select('department_id')
          .eq('user_id', currentUserId)
          .maybeSingle();
        myDepartmentId = me?.department_id || null;
      }
      const departmentByRequest = new Map((data ?? []).map((row) => [row.id, row.department_id]));
      const isRelatedToMe = makeRelatedToMe({
        restrict: restrictReturnsToMine,
        currentUserId,
        myDepartmentId,
        departmentByRequest,
      });

      // ประวัติใบคืนของ (ทุกสถานะ) — ถ้าโหลดไม่สำเร็จจะไม่กระทบประวัติใบเบิก
      try {
        const returnRows = await fetchAllRows(
          (from, to, withCount) =>
            supabase
              .from('stock_return_requests')
              .select('*', withCount ? { count: 'exact' } : undefined)
              .order('created_at', { ascending: false })
              .order('id', { ascending: true })
              .range(from, to),
          { pageSize: 1000 }
        );
        setReturnHeaders(returnRows.filter(isRelatedToMe));
      } catch (returnError) {
        console.error('Load return history error:', returnError);
        setReturnHeaders([]);
      }
      // รวมใบคืนของเปล่า (ไม่อ้างอิงใบเบิก) เข้าประวัติใบคืนของ — โหลดไม่สำเร็จก็ไม่กระทบรายการอื่น
      try {
        const blankRows = (await loadBlankReturnHistory()).filter(isRelatedToMe);
        if (blankRows.length) {
          setReturnHeaders((current) => mergeBlankReturns(current, blankRows));
        }
      } catch (blankError) {
        console.warn('Load blank return history error:', blankError);
      }
      setExpandedReturnId('');
      setReturnLines({});
    } catch (error) {
      console.error('Load stock request history error:', error);
      setPageError(
        `โหลดประวัติใบเบิกไม่สำเร็จ: ${errorText(error)}`
      );
      setRequests([]);
    } finally {
      setLoading(false);
    }
  }, [restrictReturnsToMine, currentUserId]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests, refreshKey]);

  const reload = useCallback(() => setRefreshKey((value) => value + 1), []);

  const toggleReturn = async (header) => {
    setExpandedReturnId(header.id);
    if (returnLines[header.id]) return;

    if (header._blank) {
      setReturnLines((current) => ({
        ...current,
        [header.id]: (header.items ?? []).map((line, index) => ({
          request_item_id: `blank-${index}`,
          quantity: line.quantity,
          note: line.note,
          part: line.part || null,
        })),
      }));
      return;
    }

    setReturnLoadingId(header.id);
    try {
      const lineResult = await supabase
        .from('stock_return_request_items')
        .select('request_item_id, quantity')
        .eq('return_request_id', header.id);
      if (lineResult.error) throw lineResult.error;
      const lines = lineResult.data ?? [];
      const ids = lines.map((line) => line.request_item_id);

      let itemById = {};
      if (ids.length) {
        const itemResult = await supabase
          .from('stock_request_items')
          .select('id, part:parts!stock_request_items_part_id_fkey(part_code, part_name, unit)')
          .in('id', ids);
        if (itemResult.error) throw itemResult.error;
        itemById = Object.fromEntries((itemResult.data ?? []).map((item) => [item.id, item]));
      }

      setReturnLines((current) => ({
        ...current,
        [header.id]: lines.map((line) => ({
          ...line,
          part: itemById[line.request_item_id]?.part || null,
        })),
      }));
    } catch (error) {
      console.error('Load return lines error:', error);
      setPageError(`โหลดรายการในใบคืนของไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      setReturnLoadingId('');
    }
  };

  const openDetails = async (request) => {
    setSelectedRequestId(request.id);

    if (details[request.id]) return;

    setDetailLoadingId(request.id);
    setPageError('');

    try {
      const [itemsResult, actionsResult, issuesResult] =
        await Promise.all([
          supabase
            .from('stock_request_items')
            .select(`
              id, part_id, location_id, quantity_requested,
              quantity_reserved, quantity_issued, note, created_at,
              part:parts!stock_request_items_part_id_fkey(part_code, part_name, unit, "ประเภทหลัก"),
              location:locations!stock_request_items_location_id_fkey(code, name)
            `)
            .eq('request_id', request.id)
            .order('created_at', { ascending: true }),

          supabase
            .from('approval_actions')
            .select(`
              id, approver_id, action, step_no, comment, acted_at,
              approver:profiles!approval_actions_approver_id_fkey(user_id, full_name, position)
            `)
            .eq('request_id', request.id)
            .order('step_no', { ascending: true }),

          supabase
            .from('stock_issues')
            .select(`
              id, issue_no, issued_by, issued_at, note,
              issuer:profiles!stock_issues_issued_by_fkey(user_id, full_name, position)
            `)
            .eq('request_id', request.id)
            .order('issued_at', { ascending: true }),
        ]);

      if (itemsResult.error) throw itemsResult.error;
      if (actionsResult.error) throw actionsResult.error;
      if (issuesResult.error) throw issuesResult.error;

      setDetails((current) => ({
        ...current,
        [request.id]: {
          items: itemsResult.data ?? [],
          actions: actionsResult.data ?? [],
          issues: issuesResult.data ?? [],
        },
      }));
    } catch (error) {
      console.error('Load stock request details error:', error);
      setPageError(
        `โหลดรายละเอียดใบเบิก ${request.request_no || ''} ไม่สำเร็จ: ${errorText(error)}`
      );
    } finally {
      setDetailLoadingId('');
    }
  };

  return {
    requests,
    returnHeaders,
    loading,
    pageError,
    setPageError,
    pageNotice,
    setPageNotice,
    selectedRequestId,
    setSelectedRequestId,
    details,
    detailLoadingId,
    expandedReturnId,
    setExpandedReturnId,
    returnLines,
    returnLoadingId,
    loadRequests,
    reload,
    openDetails,
    toggleReturn,
  };
}
