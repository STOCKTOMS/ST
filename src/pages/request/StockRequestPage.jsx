import '../../styles/request-history.css';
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
import { matchesAllTerms } from '../../lib/stock/textSearch.js';
import { lastModifiedValue } from '../../lib/stock/dashboardData.js';
import { RequestOwnerActions } from '../../components/request/RequestOwnerActions.jsx';

import PersonName from '../../components/request/PersonName.jsx';
import {
  STATUS_LABELS,
  STATUS_COLORS,
  RETURN_STATUS_LABELS,
  RETURN_STATUS_COLORS,
  REQUEST_STAGES,
  RETURN_STAGES,
  LIST_PAGE_SIZE,
  requestStageOf,
  returnNoOf,
  formatDate,
  formatNumber,
  errorText,
} from '../../lib/stock/requestLabels.js';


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
    return requests.filter((request) => {
      if (statusFilter !== 'all' && request.status !== statusFilter) {
        return false;
      }

      if (stageFilter !== 'all' && requestStageOf(flowById[request.id]?.stage) !== stageFilter) {
        return false;
      }

      return matchesAllTerms(
        [
          request.request_no,
          request.status,
          STATUS_LABELS[request.status],
          request.requester?.full_name,
          request.requester?.position,
          request.department?.name,
          request.job_name,
          request.job_no,
          request.customer_name,
          request.purpose,
        ],
        search
      );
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
    const stage = RETURN_STAGES.find((item) => item.key === returnStageFilter);

    return returnHeaders.filter((header) => {
      if (stage && !stage.statuses.includes(header.status)) return false;
      if (returnStatusFilter !== 'all' && header.status !== returnStatusFilter) return false;
      const request = requestById[header.request_id];
      return matchesAllTerms(
        [
          returnNoOf(header),
          header._blank ? 'ใบคืนของเปล่า' : request?.request_no,
          RETURN_STATUS_LABELS[header.status],
          header._blank ? header.requesterName : request?.requester?.full_name,
          header._blank ? header.departmentName : request?.department?.name,
          header.reason,
        ],
        search
      );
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
