import SpecialApprovalPanel from '../../components/request/SpecialApprovalPanel.jsx';
import Icon from '../../components/common/Icon.jsx';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { fetchAllRows } from '../../lib/core/fetchAll.js';
import { prefetchPdfExport, exportStockRequestPdf, exportReturnRequestPdf, exportBlankReturnPdf } from '../../lib/export/exportPdfLazy.js';
import { exportStockRequestXlsx, exportReturnRequestXlsx, exportBlankReturnXlsx } from '../../lib/export/exportForms.js';
import { loadBlankReturnHistory } from '../../lib/stock/blankReturn.js';
import { RequestDetailStyle } from '../../components/request/RequestListStyle.jsx';
import { STEPS, classifyRequest } from '../../lib/core/workflow.js';
import { lastModifiedValue } from '../../lib/stock/dashboardData.js';
import { RequestOwnerActions } from '../../components/request/RequestOwnerActions.jsx';

const STATUS_LABELS = {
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

const STATUS_COLORS = {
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

const RETURN_STATUS_LABELS = {
  pending_approval: 'รอผู้อนุมัติ',
  approval_rejected: 'ผู้อนุมัติไม่อนุมัติ',
  pending: 'รอคลังตรวจรับ',
  received: 'สมบูรณ์',
  rejected: 'คลังไม่รับคืน',
  cancelled: 'ยกเลิกแล้ว',
};

const RETURN_STATUS_COLORS = {
  pending_approval: ['#dbeafe', '#1d4ed8'],
  approval_rejected: ['#fef2f2', '#b91c1c'],
  pending: ['#fef3c7', '#92400e'],
  received: ['#ecfdf5', '#047857'],
  rejected: ['#fef2f2', '#b91c1c'],
  cancelled: ['#f1f5f9', '#667487'],
};

function returnNoOf(header) {
  return (
    header.return_request_no ||
    header.return_no ||
    header.document_no ||
    header.request_no ||
    `ใบคืน ${String(header.id).slice(0, 8)}`
  );
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('th-TH');
}

function formatNumber(value) {
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toLocaleString('th-TH', { maximumFractionDigits: 4 })
    : '—';
}

function errorText(error) {
  return error?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่';
}

function PersonName({ person, fallbackId }) {
  const name = person?.full_name?.trim();

  return (
    <span>
      {name ||
        (fallbackId
          ? `ไม่พบข้อมูลพนักงาน (${String(fallbackId).slice(0, 8)}…)`
          : 'ไม่ระบุ')}

      {person?.position ? (
        <small className="request-person-sub">
          {person.position}
        </small>
      ) : null}
    </span>
  );
}

// ปุ่มกรองของแท็บ "ประวัติใบเบิก": มีเฉพาะสถานะของใบเบิก (ไม่รวมสถานะของใบคืนของ)
const REQUEST_STAGES = [
  { key: 'approval', label: 'รออนุมัติ' },
  { key: 'issue', label: 'รอคลังจ่าย' },
  { key: 'issued', label: 'จ่ายแล้ว' },
  { key: 'done', label: 'คืนครบแล้ว' },
  { key: 'closed', label: 'ไม่อนุมัติ/ยกเลิก' },
];
// ขั้น "รอตรวจรับคืน" เป็นเรื่องของใบคืนของ จึงนับรวมเป็น "จ่ายแล้ว" ในแท็บใบเบิก
const requestStageOf = (stage) => (stage === 'return' ? 'issued' : stage);

// ปุ่มกรองของแท็บ "ประวัติใบคืนของ": มีเฉพาะสถานะของใบคืนของ
const RETURN_STAGES = [
  { key: 'approval', label: 'รออนุมัติ', statuses: ['pending_approval'] },
  { key: 'receive', label: 'รอคลังรับ', statuses: ['pending'] },
  { key: 'done', label: 'รับคืนสมบูรณ์', statuses: ['received'] },
  { key: 'closed', label: 'ไม่รับคืน/ยกเลิก', statuses: ['approval_rejected', 'rejected', 'cancelled'] },
];

const LIST_PAGE_SIZE = 50;

export default function StockRequestPage({ showReturnHistory = true, currentUserId = '', focusId = '', canGrantSpecial = false, restrictReturnsToMine = false, onCopyRequest }) {
  useEffect(() => {
    prefetchPdfExport(); // โหลดตัวส่งออก PDF ล่วงหน้าตอนว่าง ให้กดครั้งแรกไม่ต้องรอ
  }, []);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [pageNotice, setPageNotice] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  // แท็บของหน้าประวัติ: ใบเบิก / ใบคืนของ (แยกกัน เพื่อให้หาง่ายเมื่อมีรายการมาก)
  const [historyTab, setHistoryTab] = useState(() =>
    showReturnHistory && new URLSearchParams(window.location.search).get('tab') === 'returns'
      ? 'returns'
      : 'requests'
  );
  const [stageFilter, setStageFilter] = useState(() => {
    // เปิดจากหน้าหลักด้วย /requests?stage=issue เพื่อกรองตามขั้นที่กด
    const wanted = new URLSearchParams(window.location.search).get('stage');
    const mapped = requestStageOf(wanted);
    return REQUEST_STAGES.some((stage) => stage.key === mapped) ? mapped : 'all';
  });
  const [returnStageFilter, setReturnStageFilter] = useState('all');
  const [returnStatusFilter, setReturnStatusFilter] = useState('all');
  const [selectedRequestId, setSelectedRequestId] = useState('');
  const [details, setDetails] = useState({});
  const [detailLoadingId, setDetailLoadingId] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [returnHeaders, setReturnHeaders] = useState([]);
  const [expandedReturnId, setExpandedReturnId] = useState('');
  const [returnLines, setReturnLines] = useState({});
  const [returnLoadingId, setReturnLoadingId] = useState('');
  const [exportingReturnPdf, setExportingReturnPdf] = useState(false);
  const dismissedFocusRef = useRef('');
  // แสดงรายการทีละส่วน (ข้อมูลมากไม่ทำให้หน้าค้าง) กด "แสดงเพิ่ม" เพื่อดูต่อ
  const [visibleRequests, setVisibleRequests] = useState(LIST_PAGE_SIZE);
  const [visibleReturns, setVisibleReturns] = useState(LIST_PAGE_SIZE);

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
      const isRelatedToMe = (header) => {
        if (!restrictReturnsToMine) return true;
        if (!currentUserId) return false;
        if (
          header.requester_id === currentUserId ||
          header.created_by === currentUserId ||
          header.approval_by === currentUserId
        ) {
          return true;
        }
        const department = header._blank ? header.department_id : departmentByRequest.get(header.request_id);
        return Boolean(myDepartmentId) && department === myDepartmentId;
      };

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
          setReturnHeaders((current) =>
            [...current, ...blankRows].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
          );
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

  // ความคืบหน้าของแต่ละใบเบิก (เบิก → อนุมัติ → จ่าย → คืน)
  const flowById = useMemo(() => {
    const pendingReturn = new Set(
      returnHeaders.filter((h) => !h._blank && (h.status === 'pending' || h.status === 'pending_approval')).map((h) => h.request_id)
    );
    return Object.fromEntries(
      requests.map((request) => [request.id, classifyRequest(request, pendingReturn.has(request.id))])
    );
  }, [requests, returnHeaders]);

  const stageCounts = useMemo(() => {
    const counts = {};
    Object.values(flowById).forEach((flow) => {
      const key = requestStageOf(flow.stage);
      counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
  }, [flowById]);

  const filteredRequests = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();

    return requests.filter((request) => {
      if (statusFilter !== 'all' && request.status !== statusFilter) {
        return false;
      }

      if (stageFilter !== 'all' && requestStageOf(flowById[request.id]?.stage) !== stageFilter) {
        return false;
      }

      if (!term) return true;

      const searchable = [
        request.request_no,
        request.status,
        STATUS_LABELS[request.status],
        request.requester?.full_name,
        request.requester?.position,
        request.department?.name,
      ]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase();

      return searchable.includes(term);
    });
  }, [requests, search, statusFilter, stageFilter, flowById]);

  const requestById = useMemo(
    () => Object.fromEntries(requests.map((row) => [row.id, row])),
    [requests]
  );

  const returnStageCounts = useMemo(() => {
    const counts = {};
    RETURN_STAGES.forEach((stage) => {
      counts[stage.key] = returnHeaders.filter((header) => stage.statuses.includes(header.status)).length;
    });
    return counts;
  }, [returnHeaders]);

  const returnStatusOptions = useMemo(() => {
    const found = new Set(returnHeaders.map((header) => header.status).filter(Boolean));
    return Object.keys(RETURN_STATUS_LABELS).filter((status) => found.has(status));
  }, [returnHeaders]);

  const filteredReturns = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    const stage = RETURN_STAGES.find((item) => item.key === returnStageFilter);

    return returnHeaders.filter((header) => {
      if (stage && !stage.statuses.includes(header.status)) return false;
      if (returnStatusFilter !== 'all' && header.status !== returnStatusFilter) return false;
      if (!term) return true;

      const request = requestById[header.request_id];
      return [
        returnNoOf(header),
        header._blank ? 'ใบคืนของเปล่า' : request?.request_no,
        RETURN_STATUS_LABELS[header.status],
        header._blank ? header.requesterName : request?.requester?.full_name,
        header._blank ? header.departmentName : request?.department?.name,
        header.reason,
      ]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase()
        .includes(term);
    });
  }, [returnHeaders, requestById, search, returnStageFilter, returnStatusFilter]);

  // เปลี่ยนคำค้น/ตัวกรอง → กลับไปแสดงชุดแรก
  useEffect(() => {
    setVisibleRequests(LIST_PAGE_SIZE);
  }, [search, statusFilter, stageFilter]);
  useEffect(() => {
    setVisibleReturns(LIST_PAGE_SIZE);
  }, [search, returnStageFilter, returnStatusFilter]);

  const shownRequests = useMemo(() => filteredRequests.slice(0, visibleRequests), [filteredRequests, visibleRequests]);
  const shownReturns = useMemo(() => filteredReturns.slice(0, visibleReturns), [filteredReturns, visibleReturns]);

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

  const statusOptions = useMemo(() => {
    const found = new Set(
      requests.map((request) => request.status).filter(Boolean)
    );

    return Object.keys(STATUS_LABELS).filter((status) =>
      found.has(status)
    );
  }, [requests]);

  const exportSelectedPdf = async (requestId) => {
    if (exportingPdf) return;
    setExportingPdf(true);
    setPageError('');
    try {
      await exportStockRequestPdf({ id: requestId });
    } catch (error) {
      console.error('Export request PDF error:', error);
      setPageError(`ดาวน์โหลด PDF ไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      setExportingPdf(false);
    }
  };

  const exportSelectedXlsx = async (requestId) => {
    if (exportingPdf) return;
    setExportingPdf(true);
    setPageError('');
    try {
      await exportStockRequestXlsx({ id: requestId });
    } catch (error) {
      console.error('Export request Excel error:', error);
      setPageError(`ดาวน์โหลด Excel ไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      setExportingPdf(false);
    }
  };

  const exportReturnXlsx = async (header) => {
    if (exportingReturnPdf) return;
    setExportingReturnPdf(true);
    setPageError('');
    try {
      if (header._blank) await exportBlankReturnXlsx({ slipId: header.id });
      else await exportReturnRequestXlsx({ returnRequestId: header.id, requestId: header.request_id });
    } catch (error) {
      console.error('Export return Excel error:', error);
      setPageError(`ดาวน์โหลด Excel ไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      setExportingReturnPdf(false);
    }
  };

  const exportReturnPdf = async (header) => {
    if (exportingReturnPdf) return;
    setExportingReturnPdf(true);
    setPageError('');
    try {
      if (header._blank) {
        await exportBlankReturnPdf({ slipId: header.id });
      } else {
        await exportReturnRequestPdf({
          returnRequestId: header.id,
          requestId: header.request_id,
        });
      }
    } catch (error) {
      console.error('Export return PDF error:', error);
      setPageError(`ดาวน์โหลด PDF ไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      setExportingReturnPdf(false);
    }
  };

  // หลังแก้ไข/ยกเลิกสำเร็จ: โหลดรายการใหม่ (กลับไปหน้ารายการ) แล้วแสดงข้อความ
  const handleOwnerDone = async (text) => {
    await loadRequests();
    setPageNotice(text);
  };

  // เปิดใบเบิกตามลิงก์ (เช่น /requests/<id> จากหน้าสถานะการเบิกจ่าย) ทันทีที่โหลดรายการเสร็จ
  // เปิดซ้ำได้หลังโหลดรายการใหม่ ยกเว้นผู้ใช้กดย้อนกลับออกมาเองแล้ว
  useEffect(() => {
    if (!focusId || loading || dismissedFocusRef.current === focusId) return;
    if (String(selectedRequestId) === String(focusId)) return;
    const target = requests.find((request) => String(request.id) === String(focusId));
    if (!target) return;
    openDetails(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, loading, requests]);

  const selectedRequest = requests.find(
    (request) => request.id === selectedRequestId
  );

  const selectedDetail = selectedRequestId
    ? details[selectedRequestId]
    : null;

  const selectedStatusColors = selectedRequest
    ? STATUS_COLORS[selectedRequest.status] || ['#f1f5f9', '#475569']
    : ['#f1f5f9', '#475569'];

  /*
   * หน้ารายละเอียดใบคืนของ (เปิดจากประวัติใบคืนของ)
   */
  const selectedReturn = returnHeaders.find((header) => header.id === expandedReturnId);
  if (expandedReturnId && selectedReturn) {
    const header = selectedReturn;
    const request = requestById[header.request_id];
    const colors = RETURN_STATUS_COLORS[header.status] || ['#f1f5f9', '#475569'];
    const lines = returnLines[header.id];
    const fields = [
      ['ใบเบิกอ้างอิง', header._blank ? 'ใบคืนของเปล่า (ไม่อ้างอิงใบเบิก)' : request?.request_no],
      ['ผู้ขอคืน', header._blank ? header.requesterName : request?.requester?.full_name],
      ['แผนก', header._blank ? header.departmentName : request?.department?.name],
      ['วันที่ส่ง', formatDate(header.created_at)],
      ['วันที่คลังตอบ', header.responded_at ? formatDate(header.responded_at) : 'ยังไม่มีข้อมูล'],
      ...(header._blank
        ? [
            ['ชื่องาน', header.job_name],
            ['เลขที่งาน', header.job_no],
            ['ลูกค้า', header.customer_name],
            ['ความเห็นผู้อนุมัติ', header.approval_note],
          ]
        : []),
    ];

    return (
      <section
        className="parts-panel stock-request-history"
        style={{ display: 'grid', gap: 16, minWidth: 0, width: '100%', boxSizing: 'border-box' }}
      >
        <RequestDetailStyle />
        <style>{`
        `}</style>

        <div className="history-detail-header">
          <div style={{ display: 'grid', gap: 8 }}>
            <button
              type="button"
              className="history-back-button"
              onClick={() => {
                setExpandedReturnId('');
                setPageError('');
              }}
            >
              ← กลับไปประวัติใบคืนของ
            </button>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 9 }}>
                <h2 className="history-detail-title" style={{ margin: 0 }}>
                  ใบคืนของ {returnNoOf(header)}
                </h2>
                <span
                  style={{
                    display: 'inline-block',
                    borderRadius: 999,
                    padding: '5px 10px',
                    fontSize: 12,
                    fontWeight: 700,
                    color: colors[1],
                    background: colors[0],
                  }}
                >
                  {RETURN_STATUS_LABELS[header.status] || header.status || 'ไม่ระบุสถานะ'}
                </span>
              </div>
              <p style={{ color: '#667487', margin: '6px 0 0', fontSize: 13 }}>
                รายละเอียดเอกสารใบคืนของ
              </p>
            </div>
          </div>
        </div>

        <div style={{ margin: '0 0 4px' }}>
          <button
            type="button"
            className="refresh-button"
            onClick={() => exportReturnPdf(header)}
            disabled={exportingReturnPdf}
          >
            {exportingReturnPdf ? 'กำลังสร้าง PDF...' : <><Icon name="download" size={16} /> ดาวน์โหลด PDF</>}
          </button>
          <button
            type="button"
            className="refresh-button"
            style={{ marginLeft: 8 }}
            onClick={() => exportReturnXlsx(header)}
            disabled={exportingReturnPdf}
          >
            <Icon name="download" size={16} /> ดาวน์โหลด Excel
          </button>
        </div>

        {pageError && <p className="error-message" role="alert">{pageError}</p>}

        <div
          style={{
            display: 'grid',
            gap: 12,
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            padding: 14,
            border: '1px solid #e2e8f0',
            borderRadius: 10,
            background: '#f8fafc',
          }}
        >
          {fields.map(([label, value]) => (
            <div key={label} style={{ minWidth: 0 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8' }}>{label}</div>
              <div style={{ fontSize: 14, color: '#0f172a', overflowWrap: 'anywhere' }}>{value || '—'}</div>
            </div>
          ))}
        </div>

        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
          <div style={{ padding: 14, border: '1px solid #dbe3ee', borderRadius: 10, background: '#fff' }}>
            <strong style={{ fontSize: 13 }}>เหตุผลในการคืน</strong>
            <p style={{ margin: '6px 0 0', color: '#334155', fontSize: 14 }}>{header.reason || '—'}</p>
          </div>
          <div style={{ padding: 14, border: '1px solid #dbe3ee', borderRadius: 10, background: '#fff' }}>
            <strong style={{ fontSize: 13 }}>หมายเหตุจากคลัง</strong>
            <p style={{ margin: '6px 0 0', color: '#334155', fontSize: 14 }}>{header.response_note || '—'}</p>
          </div>
        </div>

        <div>
          <h4 style={{ margin: '0 0 8px' }}>รายการวัสดุที่คืน</h4>
          {!lines ? (
            <p className="empty-state">กำลังโหลดรายการ...</p>
          ) : lines.length === 0 ? (
            <p className="empty-state">ไม่พบรายการในใบคืนของนี้</p>
          ) : (
            <div className="table-wrap">
              <table className="parts-table">
                <thead>
                  <tr>
                    <th>ลำดับ</th>
                    <th>รหัสวัสดุ</th>
                    <th>รายละเอียด</th>
                    <th>จำนวนคืน</th>
                    <th>หน่วย</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, index) => (
                    <tr key={line.request_item_id}>
                      <td>{index + 1}</td>
                      <td>{line.part?.part_code || '—'}</td>
                      <td>{line.part?.part_name || '—'}</td>
                      <td>{formatNumber(line.quantity)}</td>
                      <td>{line.part?.unit || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    );
  }

  /*
   * หน้ารายละเอียดใบเบิก
   * แสดงเฉพาะข้อมูลผู้ขอเบิกและรายการวัสดุที่ขอเบิก
   */
  if (selectedRequestId && selectedRequest) {
    return (
      <section
        className="parts-panel stock-request-history"
        style={{
          display: 'grid',
          gap: 16,
          minWidth: 0,
          width: '100%',
          boxSizing: 'border-box',
        }}
      >
        <style>{`
          .stock-request-history,
          .stock-request-history * {
            box-sizing: border-box;
          }

          .history-detail-shell {
            min-width: 0;
            display: grid;
            gap: 14px;
          }

          .history-detail-header {
            display: flex;
            gap: 14px;
            align-items: flex-start;
            justify-content: space-between;
            flex-wrap: wrap;
            padding-bottom: 14px;
            border-bottom: 1px solid #e2e8f0;
          }

          .history-detail-title {
            color: #0f172a;
            font-size: 21px;
            line-height: 1.4;
            font-weight: 800;
            letter-spacing: -0.25px;
            overflow-wrap: anywhere;
          }

          .history-requester-meta {
            display: grid;
            grid-template-columns: repeat(5, minmax(0, 1fr));
            gap: 10px 18px;
            padding: 12px 14px;
            border: 1px solid #e2e8f0;
            border-radius: 12px;
            background: #fbfdff;
          }

          .history-requester-meta-item {
            min-width: 0;
            color: #334155;
            font-size: 12px;
            line-height: 1.5;
            overflow-wrap: anywhere;
          }

          .history-requester-meta-item strong {
            font-size: 12px;
            font-weight: 600;
          }

          .history-requester-meta .history-field-label {
            margin-bottom: 3px;
            font-size: 10px;
            letter-spacing: 0.15px;
          }



          .history-summary-grid {
            display: grid;
            grid-template-columns: repeat(5, minmax(0, 1fr));
            gap: 12px;
            padding: 12px 0;
            border-top: 1px solid #e2e8f0;
            border-bottom: 1px solid #e2e8f0;
          }

          .history-summary-tile {
            padding: 8px 12px 10px;
            border: 0;
            border-left: 2px solid #dbeafe;
            border-radius: 0;
            background: transparent;
            min-width: 0;
            box-shadow: none;
          }

          .history-summary-value {
            display: flex;
            align-items: baseline;
            flex-wrap: wrap;
            gap: 6px;
            color: #0f172a;
            font-size: 22px;
            font-weight: 800;
            line-height: 1.35;
          }

          .history-summary-value small {
            color: #667487;
            font-size: 11px;
            font-weight: 500;
          }

          .history-summary-value-issued { color: #0f766e; }

          .history-summary-date {
            margin-top: 5px;
            color: #667487;
            font-size: 11px;
            line-height: 1.5;
            overflow-wrap: anywhere;
          }

          .history-section-heading {
            display: flex;
            align-items: baseline;
            justify-content: space-between;
            flex-wrap: wrap;
            gap: 8px;
            padding-bottom: 10px;
            border-bottom: 1px solid #e2e8f0;
          }

          .history-section-heading h3 {
            margin: 0;
            color: #0f172a;
            font-size: 15px;
            font-weight: 800;
          }

          .history-section-heading > span {
            color: #667487;
            font-size: 11px;
          }

          .history-items-list { display: grid; gap: 0; }

          .history-item-line {
            display: grid;
            grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
            gap: 14px;
            align-items: center;
            padding: 12px 0;
            border-bottom: 1px solid #edf2f7;
            min-width: 0;
          }

          .history-item-line:last-child { border-bottom: 0; }

          .history-item-description {
            display: flex;
            align-items: center;
            gap: 9px;
            min-width: 0;
          }

          .history-item-index {
            display: inline-grid;
            place-items: center;
            flex: 0 0 25px;
            width: 25px;
            height: 25px;
            border-radius: 7px;
            background: #eff6ff;
            color: #1d4ed8;
            font-size: 11px;
            font-weight: 800;
          }

          .history-item-name-wrap { min-width: 0; }
          .history-item-name {
            display: flex;
            align-items: baseline;
            flex-wrap: wrap;
            gap: 7px;
            color: #1e293b;
            font-size: 13px;
            font-weight: 700;
            overflow-wrap: anywhere;
          }
          .history-item-unit {
            color: #667487;
            font-size: 11px;
            font-weight: 500;
            white-space: nowrap;
          }
          .history-item-code {
            margin-top: 2px;
            color: #94a3b8;
            font-size: 10px;
            overflow-wrap: anywhere;
          }
          .history-item-quantities {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
            min-width: 0;
          }
          .history-item-quantities .history-quantity {
            padding: 5px 7px;
            border-radius: 6px;
            font-size: 11px;
            white-space: nowrap;
          }
          .history-quantity-reserved { background: #f5f3ff; color: #6d28d9; }
          .history-item-note {
            color: #667487;
            font-size: 11px;
            overflow-wrap: anywhere;
          }

          .history-activity-record {
            padding: 10px 0;
            border: 0;
            border-bottom: 1px solid #edf2f7;
            border-radius: 0;
            background: transparent;
            box-shadow: none;
          }
          .history-action-status {
            display: inline-flex;
            padding: 4px 8px;
            border-radius: 999px;
            background: #f1f5f9;
            color: #475569;
            font-size: 11px;
            font-weight: 700;
          }
          .history-action-status.is-approved { background: #ecfdf5; color: #047857; }
          .history-action-status.is-rejected { background: #fef2f2; color: #b91c1c; }
          .history-activity-meta {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 10px 16px;
            margin-top: 10px;
            color: #334155;
            font-size: 12px;
          }
          .history-activity-meta > div { min-width: 0; overflow-wrap: anywhere; }
          .history-activity-meta > div > span:first-child {
            display: block;
            margin-bottom: 3px;
            color: #94a3b8;
            font-size: 10px;
          }
          .history-activity-comment { grid-column: 1 / -1; }


          .history-summary-tile .history-field-label {
            font-size: 11px;
            margin-bottom: 5px;
          }

          .history-record {
            border: 1px solid #e2e8f0;
            border-radius: 13px;
            padding: 14px;
            background: #fff;
            min-width: 0;
            box-shadow: 0 1px 3px rgba(15, 23, 42, 0.025);
          }

          .history-record-top {
            display: flex;
            gap: 10px;
            align-items: flex-start;
            justify-content: space-between;
            flex-wrap: wrap;
          }

          .history-record-grid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 10px;
            margin-top: 12px;
          }

          .history-field {
            background: #f8fafc;
            border-radius: 9px;
            padding: 10px;
            min-width: 0;
            overflow-wrap: anywhere;
          }

          .history-field-label {
            color: #667487;
            font-size: 11px;
            font-weight: 600;
            margin-bottom: 4px;
          }

          .history-quantity-row {
            display: flex;
            gap: 7px;
            flex-wrap: wrap;
            margin-top: 12px;
          }

          .history-quantity {
            border-radius: 8px;
            background: #eff6ff;
            color: #1d4ed8;
            padding: 7px 9px;
            font-size: 12px;
            font-weight: 700;
          }

          .history-timeline {
            display: grid;
            gap: 12px;
          }

          .history-empty {
            padding: 22px 14px;
            text-align: center;
            color: #667487;
            border: 1px dashed #cbd5e1;
            border-radius: 12px;
          }

          @media (max-width: 760px) {
            .history-requester-meta {
              grid-template-columns: repeat(2, minmax(0, 1fr));
            }

            .history-summary-grid {
              grid-template-columns: repeat(2, minmax(0, 1fr));
            }
            .history-item-line { grid-template-columns: minmax(0, 1fr); gap: 7px; }
            .history-activity-meta { grid-template-columns: minmax(0, 1fr); }
            .history-activity-comment { grid-column: auto; }
          }

          @media (max-width: 640px) {
            .stock-request-history {
              padding: 12px !important;
            }

            .history-detail-title {
              font-size: 19px;
            }

            .history-requester-meta {
              grid-template-columns: minmax(0, 1fr);
              gap: 9px;
              padding: 11px 12px;
            }

            .history-record {
              padding: 12px;
            }

            .history-record-grid {
              grid-template-columns: minmax(0, 1fr);
            }
          }
        `}</style>

        <div className="history-detail-header">
          <div style={{ display: 'grid', gap: 8 }}>
            <button
              type="button"
              className="history-back-button"
              onClick={() => {
                dismissedFocusRef.current = focusId;
                setSelectedRequestId('');
                setPageError('');
              }}
            >
              ← กลับไปประวัติใบเบิก
            </button>

            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 9,
                }}
              >
                <h2 className="history-detail-title" style={{ margin: 0 }}>
                  {selectedRequest.request_no ||
                    `ใบเบิก ${String(selectedRequest.id).slice(0, 8)}`}
                </h2>

                <span
                  style={{
                    display: 'inline-block',
                    borderRadius: 999,
                    padding: '5px 10px',
                    fontSize: 12,
                    fontWeight: 700,
                    color: selectedStatusColors[1],
                    background: selectedStatusColors[0],
                  }}
                >
                  {STATUS_LABELS[selectedRequest.status] ||
                    selectedRequest.status ||
                    'ไม่ระบุสถานะ'}
                </span>
              </div>

              <p
                style={{
                  color: '#667487',
                  margin: '6px 0 0',
                  fontSize: 13,
                }}
              >
                รายละเอียดและลำดับเหตุการณ์ของใบเบิกนี้
              </p>
            </div>
          </div>
        </div>

        <div style={{ margin: '0 0 12px' }}>
          <button
            type="button"
            className="refresh-button"
            onClick={() => exportSelectedPdf(selectedRequest.id)}
            disabled={exportingPdf}
          >
            {exportingPdf ? 'กำลังสร้าง PDF...' : <><Icon name="download" size={16} /> ดาวน์โหลด PDF</>}
          </button>
          <button
            type="button"
            className="refresh-button"
            style={{ marginLeft: 8 }}
            onClick={() => exportSelectedXlsx(selectedRequest.id)}
            disabled={exportingPdf}
          >
            <Icon name="download" size={16} /> ดาวน์โหลด Excel
          </button>
          {onCopyRequest && currentUserId && selectedRequest.requester_id === currentUserId && selectedRequest.status !== 'draft' && (
            <button
              type="button"
              className="refresh-button"
              style={{ marginLeft: 8 }}
              onClick={() => onCopyRequest(selectedRequest.id)}
              title="สร้างใบเบิกใหม่โดยคัดลอกงานและรายการสินค้าจากใบนี้"
            >
              <Icon name="repeat" size={16} /> เบิกซ้ำ
            </button>
          )}
        </div>

        <RequestOwnerActions
          request={selectedRequest}
          items={selectedDetail?.items || []}
          currentUserId={currentUserId}
          onDone={handleOwnerDone}
          onError={setPageError}
        />

        <section className="history-requester-meta" aria-label="รายละเอียดผู้ขอเบิก">
          <div className="history-requester-meta-item">
            <div className="history-field-label">ผู้ขอเบิก</div>
            <PersonName
              person={selectedRequest.requester}
              fallbackId={selectedRequest.requester_id}
            />
          </div>

          <div className="history-requester-meta-item">
            <div className="history-field-label">แผนก</div>
            <strong>{selectedRequest.department?.name || '—'}</strong>
          </div>

          <div className="history-requester-meta-item">
            <div className="history-field-label">วันที่สร้าง</div>
            <span>{formatDate(selectedRequest.created_at)}</span>
          </div>

          <div className="history-requester-meta-item">
            <div className="history-field-label">วันที่อนุมัติ</div>
            <span>
              {(() => {
                const approvalDate = (selectedDetail?.actions || [])
                  .filter((action) => action.acted_at && action.action === 'approved')
                  .sort((a, b) => new Date(b.acted_at) - new Date(a.acted_at))[0]?.acted_at;
                return approvalDate
                  ? formatDate(approvalDate)
                  : selectedRequest.approved_at
                    ? formatDate(selectedRequest.approved_at)
                    : 'ยังไม่มีข้อมูล';
              })()}
            </span>
          </div>

          <div className="history-requester-meta-item">
            <div className="history-field-label">วันที่จ่ายวัสดุ</div>
            <span>
              {(() => {
                const issueDate = (selectedDetail?.issues || [])
                  .filter((issue) => issue.issued_at)
                  .sort((a, b) => new Date(b.issued_at) - new Date(a.issued_at))[0]?.issued_at;
                return issueDate ? formatDate(issueDate) : 'ยังไม่มีข้อมูล';
              })()}
            </span>
          </div>
        </section>

        {pageError && (
          <p className="error-message" role="alert">
            {pageError}
          </p>
        )}

        <SpecialApprovalPanel requestId={selectedRequest.id} status={selectedRequest.status} canGrant={canGrantSpecial} />

        {detailLoadingId === selectedRequestId && !selectedDetail ? (
          <p className="empty-state">กำลังโหลดรายละเอียดใบเบิก...</p>
        ) : null}

        {selectedDetail && (
          <>
            <section className="history-detail-shell history-items-section">
              <div className="history-section-heading">
                <h3>รายการวัสดุที่ขอเบิก</h3>
                <span>{selectedDetail.items.length.toLocaleString('th-TH')} รายการ</span>
              </div>

              {selectedDetail.items.length === 0 ? (
                <div className="history-empty">ไม่พบรายการวัสดุในใบเบิกนี้</div>
              ) : (
                <div className="history-items-list">
                  {selectedDetail.items.map((item, index) => (
                    <article key={item.id} className="history-item-line">
                      <div className="history-item-description">
                        <span className="history-item-index">{index + 1}</span>
                        <div className="history-item-name-wrap">
                          <div className="history-item-name">
                            {item.part?.part_name || 'ไม่พบชื่อวัสดุ'}
                            <span className="history-item-unit">{item.part?.unit || 'ไม่ระบุหน่วย'}</span>
                          </div>
                          <div className="history-item-code">
                            {item.part?.part_code || item.part_id || '—'}
                            {item.part?.['ประเภทหลัก'] ? ` · ${item.part['ประเภทหลัก']}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="history-item-quantities">
                        <span className="history-quantity">ขอเบิก <strong>{formatNumber(item.quantity_requested)}</strong></span>
                        <span className="history-quantity history-quantity-reserved">จองแล้ว <strong>{formatNumber(item.quantity_reserved)}</strong></span>
                        <span className="history-item-note">หมายเหตุ: {item.note || '—'}</span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>


          </>
        )}
      </section>
    );
  }

  /*
   * หน้ารายการประวัติใบเบิก
   * ปรับดีไซน์ให้เป็นการ์ดที่อ่านง่ายทั้งคอมพิวเตอร์และมือถือ
   */
  return (
    <section className="parts-panel stock-request-history request-list-page">
      <style>{`
        .request-list-page,
        .request-list-page * {
          box-sizing: border-box;
        }

        .request-list-page {
          display: grid;
          gap: 20px;
          width: 100%;
          min-width: 0;
          padding: 20px;
        }

        .request-list-page .request-person-sub {
          display: block;
          color: #667487;
          margin-top: 3px;
          font-size: 11px;
          font-weight: 400;
        }

        .request-list-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 14px;
        }

        .request-list-title {
          margin: 0;
          color: #0f172a;
          font-size: 22px;
          font-weight: 800;
          letter-spacing: -0.3px;
        }

        .request-list-subtitle {
          margin: 6px 0 0;
          color: #667487;
          font-size: 13px;
          line-height: 1.7;
        }

        .request-list-refresh {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          min-height: 40px;
          padding: 9px 14px;
          border: 1px solid #cbd5e1;
          border-radius: 10px;
          background: #fff;
          color: #334155;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          transition: background 0.15s ease;
        }

        .request-list-refresh:hover {
          background: #f8fafc;
        }

        .request-list-refresh:disabled {
          cursor: wait;
          opacity: 0.6;
        }

        .request-list-toolbar {
          display: grid;
          grid-template-columns: minmax(0, 1.5fr) minmax(200px, 0.8fr);
          gap: 12px;
          padding: 15px;
          border: 1px solid #e2e8f0;
          border-radius: 14px;
          background: #f8fafc;
        }

        .request-list-label {
          display: grid;
          gap: 7px;
          color: #475569;
          font-size: 12px;
          font-weight: 700;
          min-width: 0;
        }

        .request-list-input {
          display: block;
          width: 100%;
          min-width: 0;
          min-height: 43px;
          padding: 10px 12px;
          border: 1px solid #cbd5e1;
          border-radius: 10px;
          background: #fff;
          color: #0f172a;
          font-family: inherit;
          font-size: 14px;
          outline: none;
          transition: border-color 0.15s ease, box-shadow 0.15s ease;
        }

        .request-list-input:focus {
          border-color: #7fa6cf;
          box-shadow: 0 0 0 3px #dbeafe;
        }

        .request-list-count {
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;
          color: #667487;
          font-size: 13px;
        }

        .request-list-count strong {
          color: #0f172a;
          font-weight: 800;
        }

        .request-list-cards {
          display: grid;
          gap: 12px;
        }

        .request-list-card {
          min-width: 0;
          overflow: hidden;
          border: 1px solid #e2e8f0;
          border-radius: 15px;
          background: #fff;
          box-shadow: 0 2px 8px rgba(15, 23, 42, 0.035);
          transition: border-color 0.15s ease, box-shadow 0.15s ease;
          cursor: pointer;
          outline: none;
        }

        .request-list-card:hover,
        .request-list-card:focus-visible {
          border-color: #93c5fd;
          box-shadow: 0 5px 16px rgba(15, 23, 42, 0.09);
        }

        .request-list-card:focus-visible {
          box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.22),
            0 5px 16px rgba(15, 23, 42, 0.09);
        }

        .request-list-card-main {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          align-items: start;
          gap: 12px;
          padding: 16px;
        }

        .request-list-card-content {
          min-width: 0;
        }

        .request-list-number-row {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 9px 12px;
        }

        .request-list-number {
          margin: 0;
          color: #0f172a;
          font-size: 17px;
          font-weight: 800;
          overflow-wrap: anywhere;
        }

        .request-list-status {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          max-width: 100%;
          padding: 5px 9px;
          border-radius: 999px;
          font-size: 11px;
          font-weight: 800;
          line-height: 1.5;
        }

        .request-list-status-dot {
          width: 6px;
          height: 6px;
          flex: 0 0 6px;
          border-radius: 50%;
          background: currentColor;
        }

        .request-list-number-button {
          display: inline;
          margin: 0;
          padding: 0;
          border: 0;
          background: transparent;
          color: #1d4ed8;
          font: inherit;
          text-align: left;
          text-decoration: underline;
          text-decoration-color: #bfdbfe;
          text-underline-offset: 4px;
          overflow-wrap: anywhere;
          cursor: pointer;
        }

        .request-list-number-button:hover {
          color: #1e40af;
          text-decoration-color: currentColor;
        }

        .request-list-number-button:disabled {
          opacity: 0.6;
          cursor: wait;
        }

        .request-list-inline-meta {
          display: inline-flex;
          align-items: baseline;
          flex-wrap: wrap;
          gap: 5px;
          color: #475569;
          font-size: 12px;
          line-height: 1.6;
        }

        .request-list-inline-meta strong {
          color: #94a3b8;
          font-size: 11px;
          font-weight: 700;
        }

        .request-list-inline-meta-item {
          display: inline-flex;
          align-items: baseline;
          flex-wrap: wrap;
          gap: 4px;
          min-width: 0;
        }

        .request-list-inline-meta-separator {
          color: #cbd5e1;
        }

        .request-list-meta {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px;
          padding: 14px 16px;
          border-top: 1px solid #f1f5f9;
          background: #f8fafc;
        }

        .request-list-meta-item {
          min-width: 0;
        }

        .request-list-meta-label {
          margin-bottom: 5px;
          color: #94a3b8;
          font-size: 11px;
          font-weight: 700;
        }

        .request-list-meta-value {
          color: #334155;
          font-size: 13px;
          line-height: 1.6;
          overflow-wrap: anywhere;
        }

        .request-list-person {
          color: #0f172a;
          font-weight: 700;
        }

        .request-list-date {
          color: #667487;
        }

        .request-list-empty {
          padding: 32px 16px;
          border: 1px dashed #cbd5e1;
          border-radius: 14px;
          background: #f8fafc;
          color: #667487;
          text-align: center;
          line-height: 1.7;
        }

        .request-list-empty-title {
          display: block;
          margin-bottom: 5px;
          color: #334155;
          font-size: 15px;
          font-weight: 800;
        }

        @media (max-width: 900px) {
          .request-list-meta {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }

        @media (max-width: 640px) {
          .request-list-page {
            padding: 12px !important;
            gap: 15px;
          }

          .request-list-title {
            font-size: 20px;
          }

          .request-list-toolbar {
            grid-template-columns: minmax(0, 1fr);
            padding: 12px;
            gap: 12px;
          }

          .request-list-card-main {
            grid-template-columns: minmax(0, 1fr);
            gap: 10px;
            padding: 14px;
          }

          .request-list-meta {
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 12px;
            padding: 12px 14px;
          }
        }

        @media (max-width: 380px) {
          .request-list-meta {
            grid-template-columns: minmax(0, 1fr);
          }
        }
      `}</style>

      <header className="request-list-header">
        <div>
          <h2 className="request-list-title">{showReturnHistory && historyTab === 'returns' ? 'ประวัติใบคืนของ' : 'ประวัติใบเบิก'}</h2>
        </div>

        <button
          type="button"
          className="request-list-refresh"
          onClick={() => setRefreshKey((value) => value + 1)}
          disabled={loading || !!detailLoadingId}
        >
          <span aria-hidden="true">↻</span>
          {loading ? 'กำลังโหลด...' : 'รีเฟรชประวัติ'}
        </button>
      </header>

      <style>{`
        .rq-stages { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; margin-bottom: 14px; }
        .rq-stage { padding: 10px; border: 1px solid #e2e8f0; border-radius: 12px; background: #fff; text-align: center; cursor: pointer; font: inherit; color: inherit; }
        .rq-stage b { display: block; font-size: 24px; }
        .rq-stage span { font-size: 13px; color: #475569; }
        .rq-stage.on { border-color: #1d4ed8; background: #eff6ff; }
        .rq-steps { display: flex; align-items: center; gap: 4px; margin-top: 10px; overflow-x: auto; -webkit-overflow-scrolling: touch; }
        .rq-step { padding: 2px 10px; border-radius: 99px; font-size: 12px; font-weight: 600; background: #f1f5f9; color: #475569; white-space: nowrap; }
        .rq-step.done { background: #dcfce7; color: #166534; }
        .rq-step.cur { background: #fef3c7; color: #92400e; }
        .rq-step.stop { background: #fee2e2; color: #991b1b; }
        .rq-line { width: 10px; height: 2px; background: #cbd5e1; flex: none; }
        .rq-tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
      `}</style>
      {showReturnHistory && (
        <div className="rq-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={historyTab === 'requests'} className={`rq-tab ${historyTab === 'requests' ? 'on' : ''}`} onClick={() => setHistoryTab('requests')}>
            ประวัติใบเบิก<span>{requests.length.toLocaleString('th-TH')}</span>
          </button>
          <button type="button" role="tab" aria-selected={historyTab === 'returns'} className={`rq-tab ${historyTab === 'returns' ? 'on' : ''}`} onClick={() => setHistoryTab('returns')}>
            ประวัติใบคืนของ<span>{returnHeaders.length.toLocaleString('th-TH')}</span>
          </button>
        </div>
      )}

      {!showReturnHistory || historyTab === 'requests' ? (
        <>
      <div className="rq-stages">
        <button type="button" className={`rq-stage ${stageFilter === 'all' ? 'on' : ''}`} onClick={() => setStageFilter('all')}>
          <b>{requests.length}</b><span>ทั้งหมด</span>
        </button>
        {REQUEST_STAGES.map((stage) => (
          <button
            key={stage.key}
            type="button"
            className={`rq-stage ${stageFilter === stage.key ? 'on' : ''}`}
            onClick={() => setStageFilter(stageFilter === stage.key ? 'all' : stage.key)}
          >
            <b>{stageCounts[stage.key] || 0}</b><span>{stage.label}</span>
          </button>
        ))}
      </div>

      <div className="request-list-toolbar">
        <label className="request-list-label">
          ค้นหาใบเบิก
          <input
            type="search"
            className="request-list-input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="เลขที่ใบเบิก ชื่อผู้เบิก หรือแผนก"
          />
        </label>

        <label className="request-list-label">
          กรองตามสถานะ
          <select
            className="request-list-input"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="all">ทุกสถานะ</option>
            {statusOptions.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status] || status}
              </option>
            ))}
          </select>
        </label>
      </div>
        </>
      ) : (
        <>
          <div className="rq-stages">
            <button type="button" className={`rq-stage ${returnStageFilter === 'all' ? 'on' : ''}`} onClick={() => setReturnStageFilter('all')}>
              <b>{returnHeaders.length}</b><span>ทั้งหมด</span>
            </button>
            {RETURN_STAGES.map((stage) => (
              <button
                key={stage.key}
                type="button"
                className={`rq-stage ${returnStageFilter === stage.key ? 'on' : ''}`}
                onClick={() => setReturnStageFilter(returnStageFilter === stage.key ? 'all' : stage.key)}
              >
                <b>{returnStageCounts[stage.key] || 0}</b><span>{stage.label}</span>
              </button>
            ))}
          </div>

          <div className="request-list-toolbar">
            <label className="request-list-label">
              ค้นหาใบคืนของ
              <input
                type="search"
                className="request-list-input"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="เลขที่ใบคืน เลขที่ใบเบิก ชื่อผู้ขอคืน หรือแผนก"
              />
            </label>

            <label className="request-list-label">
              กรองตามสถานะ
              <select
                className="request-list-input"
                value={returnStatusFilter}
                onChange={(event) => setReturnStatusFilter(event.target.value)}
              >
                <option value="all">ทุกสถานะ</option>
                {returnStatusOptions.map((status) => (
                  <option key={status} value={status}>
                    {RETURN_STATUS_LABELS[status] || status}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </>
      )}

      {pageNotice && (
        <p className="success-message" role="status">
          {pageNotice}
        </p>
      )}

      {pageError && (
        <p className="error-message" role="alert">
          {pageError}
        </p>
      )}

      {(!showReturnHistory || historyTab === 'requests') && (
        <>
      <div className="request-list-count">
        <span>
          พบ <strong>{filteredRequests.length.toLocaleString('th-TH')}</strong> ใบเบิก
        </span>
        <span>
          ทั้งหมด {requests.length.toLocaleString('th-TH')} ใบ
        </span>
      </div>

      {loading ? (
        <div className="request-list-empty">
          กำลังโหลดประวัติใบเบิก...
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="request-list-empty">
          <span className="request-list-empty-title">ไม่พบใบเบิก</span>
          ลองเปลี่ยนคำค้นหา หรือเลือกสถานะเป็น “ทุกสถานะ”
        </div>
      ) : (
        <div className="request-list-cards">
          {shownRequests.map((request) => {
            const statusColors =
              STATUS_COLORS[request.status] || ['#f1f5f9', '#475569'];

            return (
              <article
                key={request.id}
                className="request-list-card"
                role="button"
                tabIndex={0}
                aria-label={`เปิดรายละเอียดใบเบิก ${request.request_no || String(request.id).slice(0, 8)}`}
                onClick={() => {
                  if (detailLoadingId !== request.id) openDetails(request);
                }}
                onKeyDown={(event) => {
                  if ((event.key === 'Enter' || event.key === ' ') && detailLoadingId !== request.id) {
                    event.preventDefault();
                    openDetails(request);
                  }
                }}
              >
                <div className="request-list-card-main request-list-card-main-inline">
                  <div className="request-list-card-content">
                    <div className="request-list-number-row">
                      <span className="request-list-number-button">
                        {detailLoadingId === request.id
                          ? 'กำลังโหลด...'
                          : request.request_no || `ใบเบิก ${String(request.id).slice(0, 8)}`}
                      </span>

                      <span
                        className="request-list-status"
                        style={{
                          color: statusColors[1],
                          background: statusColors[0],
                        }}
                      >
                        <span className="request-list-status-dot" />
                        {STATUS_LABELS[request.status] ||
                          request.status ||
                          'ไม่ระบุสถานะ'}
                      </span>

                      <span className="request-list-inline-meta">
                        <span className="request-list-inline-meta-item">
                          <strong>ผู้ขอเบิก:</strong>
                          <PersonName
                            person={request.requester}
                            fallbackId={request.requester_id}
                          />
                        </span>
                        <span className="request-list-inline-meta-separator">·</span>
                        <span className="request-list-inline-meta-item">
                          <strong>แผนก:</strong>
                          {request.department?.name || '—'}
                        </span>
                        <span className="request-list-inline-meta-separator">·</span>
                        <span className="request-list-inline-meta-item">
                          <strong>วันที่สร้าง:</strong>
                          {formatDate(request.created_at)}
                        </span>
                        <span className="request-list-inline-meta-separator">·</span>
                        <span className="request-list-inline-meta-item">
                          <strong>อัปเดตล่าสุด:</strong>
                          {formatDate(lastModifiedValue(request))}
                        </span>
                      </span>
                    </div>

                    <div className="rq-steps" aria-label={`ความคืบหน้า: ${STATUS_LABELS[request.status] || request.status}`}>
                      {STEPS.map((label, i) => {
                        const flow = flowById[request.id] || { done: 0, current: -1 };
                        const cls = flow.stopped && i === 1 ? 'stop' : i < flow.done ? 'done' : i === flow.current ? 'cur' : '';
                        return (
                          <span key={label} style={{ display: 'contents' }}>
                            {i > 0 && <span className="rq-line" />}
                            <span className={`rq-step ${cls}`}>{label}</span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
          {filteredRequests.length > shownRequests.length && (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ justifySelf: 'center', margin: '12px 0' }}
              onClick={() => setVisibleRequests((n) => n + LIST_PAGE_SIZE)}
            >
              แสดงเพิ่ม ({(filteredRequests.length - shownRequests.length).toLocaleString('th-TH')} ใบที่เหลือ)
            </button>
          )}
        </div>
      )}
        </>
      )}

      {showReturnHistory && historyTab === 'returns' && (
        <>

      <div className="request-list-count">
        <span>
          พบ <strong>{filteredReturns.length.toLocaleString('th-TH')}</strong> ใบคืนของ
        </span>
        <span>
          ทั้งหมด {returnHeaders.length.toLocaleString('th-TH')} ใบ
        </span>
      </div>

      {loading ? null : filteredReturns.length === 0 ? (
        <div className="request-list-empty">
          <span className="request-list-empty-title">ไม่พบใบคืนของ</span>
        </div>
      ) : (
        <div className="request-list-cards">
          {shownReturns.map((header) => {
            const request = requestById[header.request_id];
            const colors = RETURN_STATUS_COLORS[header.status] || ['#f1f5f9', '#475569'];

            return (
              <div key={header.id}>
                <article
                  className="request-list-card"
                  role="button"
                  tabIndex={0}
                  onClick={() => toggleReturn(header)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      toggleReturn(header);
                    }
                  }}
                >
                  <div className="request-list-card-main request-list-card-main-inline">
                    <div className="request-list-card-content">
                      <div className="request-list-number-row">
                        <span className="request-list-number-button">
                          {returnLoadingId === header.id ? 'กำลังโหลด...' : returnNoOf(header)}
                        </span>
                        <span
                          className="request-list-status"
                          style={{ color: colors[1], background: colors[0] }}
                        >
                          <span className="request-list-status-dot" />
                          {RETURN_STATUS_LABELS[header.status] || header.status || 'ไม่ระบุสถานะ'}
                        </span>
                        <span className="request-list-inline-meta">
                          <span className="request-list-inline-meta-item">
                            <strong>ใบเบิก:</strong>
                            {header._blank ? 'ใบคืนของเปล่า' : request?.request_no || '—'}
                          </span>
                          <span className="request-list-inline-meta-separator">·</span>
                          <span className="request-list-inline-meta-item">
                            <strong>ผู้ขอคืน:</strong>
                            {(header._blank ? header.requesterName : request?.requester?.full_name) || '—'}
                          </span>
                          <span className="request-list-inline-meta-separator">·</span>
                          <span className="request-list-inline-meta-item">
                            <strong>วันที่ส่ง:</strong>
                            {formatDate(header.created_at)}
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>
                </article>

              </div>
            );
          })}
          {filteredReturns.length > shownReturns.length && (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ justifySelf: 'center', margin: '12px 0' }}
              onClick={() => setVisibleReturns((n) => n + LIST_PAGE_SIZE)}
            >
              แสดงเพิ่ม ({(filteredReturns.length - shownReturns.length).toLocaleString('th-TH')} ใบที่เหลือ)
            </button>
          )}
        </div>
      )}
        </>
      )}
    </section>
  );
}
