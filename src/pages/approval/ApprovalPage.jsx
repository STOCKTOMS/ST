import Icon from '../../components/common/Icon.jsx';
import { useCallback, useEffect, useState, useRef } from 'react';
import ReasonSheet from '../../components/common/ReasonSheet.jsx';
import { isPhone } from '../../lib/core/isPhone.js';
import { supabase } from '../../lib/core/supabase.js';
import { RequestListStyle, RequestDetailStyle } from '../../components/request/RequestListStyle.jsx';
import {
  ItemsTable,
  RequestInfo,
  formatDateTime,
  loadMySignature,
  loadRequestDocument,
  personLabel,
} from '../../components/request/RequestDocument.jsx';
import { matchesAllTerms } from '../../lib/stock/textSearch.js';
import { exportStockRequestPdf } from '../../lib/export/exportPdfLazy.js';
import SpecialApprovalPanel from '../../components/request/SpecialApprovalPanel.jsx';
import BatchApproveBar from '../../components/request/BatchApproveBar.jsx';
import { STATUS_LABELS as BASE_STATUS_LABELS, STATUS_COLORS } from '../../lib/core/constants.js';

const STATUS_LABELS = { ...BASE_STATUS_LABELS, pending_issue: 'อนุมัติแล้ว / รอคลังจ่าย' };

function errorText(error) {
  return error?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่';
}

export default function ApprovalPage({ onOpenSignature, focusId = '', refreshKey = 0 }) {
  const [mySignature, setMySignature] = useState(undefined); // undefined=กำลังตรวจ, null=ไม่มี
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [pageMessage, setPageMessage] = useState('');
  const [expandedId, setExpandedId] = useState('');
  const [details, setDetails] = useState({});
  const [detailLoadingId, setDetailLoadingId] = useState('');
  const [comments, setComments] = useState({});
  const [asking, setAsking] = useState(null); // มือถือ: ใบที่กำลังกรอกเหตุผลไม่อนุมัติ
  const [submittingId, setSubmittingId] = useState('');
  const [search, setSearch] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [now] = useState(() => Date.now()); // เวลาตอนเปิดหน้า ใช้คำนวณใบค้าง
  const [statusFilter, setStatusFilter] = useState('all');
  const [approvedDoc, setApprovedDoc] = useState(null); // { id, request_no } ใบเบิกที่เพิ่งอนุมัติ
  const [exporting, setExporting] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]); // เลือกอนุมัติหลายใบพร้อมกัน

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setPageError('');
    try {
      const { data, error } = await supabase
        .from('stock_requests')
        .select(`
          id, request_no, requester_id, department_id, warehouse_id, purpose,
          job_name, job_no, customer_name, status, submitted_at, created_at, approved_at,
          requester:profiles!stock_requests_requester_id_fkey(user_id, full_name, position)
        `)
        .in('status', ['pending_department', 'pending_final'])
        .order('submitted_at', { ascending: true, nullsFirst: false });

      if (error) throw error;
      let list = data ?? [];

      // ใบที่ถูกกำหนดให้เราอนุมัติเป็นกรณีพิเศษ (ถ้ายังไม่ได้รัน migration จะไม่มีคอลัมน์ ก็ข้ามไป)
      try {
        const { data: authData } = await supabase.auth.getUser();
        const me = authData?.user?.id;
        if (me) {
          const special = await supabase
            .from('stock_requests')
            .select(`
              id, request_no, requester_id, department_id, warehouse_id, purpose,
              job_name, job_no, customer_name, status, submitted_at, created_at, approved_at,
              requester:profiles!stock_requests_requester_id_fkey(user_id, full_name, position)
            `)
            .eq('special_approval', true)
            .eq('special_approver_id', me)
            .in('status', ['pending_department', 'pending_final']);
          if (!special.error && special.data?.length) {
            const specialIds = new Set(special.data.map((row) => row.id));
            const merged = new Map(list.map((row) => [row.id, row]));
            special.data.forEach((row) => merged.set(row.id, row));
            list = [...merged.values()].map((row) => (specialIds.has(row.id) ? { ...row, special: true } : row));
            list.sort((a, b) => new Date(a.submitted_at || a.created_at || 0) - new Date(b.submitted_at || b.created_at || 0));
          }
        }
      } catch (specialError) {
        console.warn('Load special approval requests skipped:', specialError);
      }

      setRequests(list);
    } catch (error) {
      console.error('Load approval requests error:', error);
      setPageError(errorText(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    let active = true;
    loadMySignature().then((value) => {
      if (active) setMySignature(value);
    });
    return () => {
      active = false;
    };
  }, []);

  const toggleDetails = async (requestId) => {
    if (expandedId === requestId) {
      setExpandedId('');
      return;
    }

    setExpandedId(requestId);
    if (details[requestId]) return;

    setDetailLoadingId(requestId);
    setPageError('');
    try {
      const doc = await loadRequestDocument(requestId);
      setDetails((current) => ({ ...current, [requestId]: doc }));
    } catch (error) {
      console.error('Load approval request details error:', error);
      setPageError(`โหลดรายละเอียดใบเบิกไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      setDetailLoadingId('');
    }
  };

  const exportPdf = async (target) => {
    if (!target || exporting) return;
    setExporting(true);
    setPageError('');
    try {
      await exportStockRequestPdf({ id: target.id, requestNo: target.request_no });
    } catch (error) {
      console.error('Export approved request PDF error:', error);
      setPageError(`ดาวน์โหลด PDF ไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      setExporting(false);
    }
  };

  const decide = async (request, action, sheetReason) => {
    const comment = (sheetReason ?? comments[request.id] ?? '').trim();
    if (action === 'rejected' && sheetReason === undefined && isPhone()) { setAsking(request); return; }
    if (action === 'rejected' && !comment) {
      setPageError(`กรุณาระบุเหตุผลที่ไม่อนุมัติใบเบิก ${request.request_no || ''}`);
      return;
    }

    if (action === 'approved' && !mySignature) {
      setPageError('กรุณาเพิ่มลายเซ็นในเมนู “จัดการลายเซ็น” ก่อนอนุมัติใบเบิก');
      return;
    }

    const confirmText =
      action === 'approved'
        ? `ยืนยันอนุมัติใบเบิก ${request.request_no || ''} หรือไม่?\nลายเซ็นของคุณจะถูกใส่อัตโนมัติ และใบเบิกจะถูกส่งต่อให้คลังจ่ายวัสดุ\n(การอนุมัติจะไม่ตัดสต็อกสินค้า)`
        : `ยืนยันไม่อนุมัติใบเบิก ${request.request_no || ''} หรือไม่?`;
    // แผงมือถือเป็นการยืนยันแล้ว ไม่ต้องถามซ้ำ
    if (sheetReason === undefined && !window.confirm(confirmText)) return;

    setSubmittingId(request.id);
    setPageError('');
    setPageMessage('');
    setApprovedDoc(null);
    try {
      const { data, error } = await supabase.rpc('decide_stock_request', {
        p_request_id: request.id,
        p_action: action,
        p_comment: comment || null,
      });
      if (error) throw error;

      const result = Array.isArray(data) ? data[0] : data;
      const nextStatus = result?.status;
      const nextLabel = STATUS_LABELS[nextStatus] || nextStatus || 'บันทึกแล้ว';
      setPageMessage(`${request.request_no || 'ใบเบิก'}: ลงนามและบันทึกผลแล้ว — ${nextLabel}`);
      if (action === 'approved') setApprovedDoc({ id: request.id, request_no: request.request_no });
      setComments((current) => ({ ...current, [request.id]: '' }));
      setDetails((current) => {
        const copy = { ...current };
        delete copy[request.id];
        return copy;
      });
      setExpandedId('');
      await loadRequests();
    } catch (error) {
      console.error('Decide stock request error:', error);
      setPageError(errorText(error));
    } finally {
      setSubmittingId('');
    }
  };

  const statusOptions = [...new Set(requests.map((row) => row.status).filter(Boolean))];
  const isOverdue = (row) => now - new Date(row.submitted_at || row.created_at).getTime() > 3 * 86400000;
  const overdueCount = requests.filter(isOverdue).length;
  const filteredRequests = requests.filter((row) => {
    if (overdueOnly && !isOverdue(row)) return false;
    if (statusFilter !== 'all' && row.status !== statusFilter) return false;
    return matchesAllTerms(
      [row.request_no, row.requester?.full_name, row.job_no, row.job_name, row.customer_name, row.purpose],
      search
    );
  });

  // นับเฉพาะใบที่ยังอยู่ในรายการ (ใบที่อนุมัติไปแล้วต้องไม่ค้างในที่เลือก)
  const activeSelectedIds = selectedIds.filter((id) => requests.some((row) => row.id === id));
  const hiddenSelected = activeSelectedIds.filter((id) => !filteredRequests.some((row) => row.id === id)).length;
  const allShownSelected = filteredRequests.length > 0 && filteredRequests.every((row) => selectedIds.includes(row.id));
  const toggleAllShown = () => {
    const shown = filteredRequests.map((row) => row.id);
    setSelectedIds((cur) => (allShownSelected ? cur.filter((id) => !shown.includes(id)) : [...new Set([...cur, ...shown])]));
  };
  const waitingDays = (row) => Math.max(0, Math.floor((now - new Date(row.submitted_at || row.created_at).getTime()) / 86400000));

  const messages = (
    <>
      {pageError && <p className="error-message" role="alert">{pageError}</p>}
      {mySignature === null && (
        <p className="error-message" role="alert">
          คุณยังไม่มีลายเซ็นในระบบ จึงยังไม่สามารถอนุมัติใบเบิก ได้
          {onOpenSignature && (
            <>
              {' '}
              <button type="button" className="text-action" onClick={onOpenSignature}>
                ไปเพิ่มลายเซ็น
              </button>
            </>
          )}
        </p>
      )}
      {pageMessage && <p className="message" role="status">{pageMessage}</p>}
      {approvedDoc && (
        <div style={{ margin: '4px 0 12px' }}>
          <button type="button" className="refresh-button" onClick={() => exportPdf(approvedDoc)} disabled={exporting}>
            {exporting ? 'กำลังสร้าง PDF...' : <><Icon name="download" size={16} /> {`ดาวน์โหลด PDF ${approvedDoc.request_no || ''} (ที่อนุมัติแล้ว)`}</>}
          </button>
        </div>
      )}
    </>
  );

  /* ---------- หน้ารายละเอียด (เหมือนหน้าใบเบิกทั้งหมด) ---------- */
  // รีโหลดรายการเมื่อมีแจ้งเตือนใหม่เข้ามา (refreshKey เปลี่ยน)
  const firstRefreshRef = useRef(true);
  useEffect(() => {
    if (firstRefreshRef.current) {
      firstRefreshRef.current = false;
      return;
    }
    loadRequests();
  }, [refreshKey, loadRequests]);

  // เปิดใบที่ระบุใน URL (เช่น /approvals/<id>) อัตโนมัติเมื่อโหลดรายการเสร็จ
  const focusedRef = useRef('');
  useEffect(() => {
    if (!focusId || loading || focusedRef.current === focusId) return;
    focusedRef.current = focusId;
    const target = requests.find((row) => row.id === focusId);
    if (target) {
      if (expandedId !== target.id) toggleDetails(target.id);
    } else {
      setPageMessage('ไม่พบใบเบิกที่ระบุในรายการที่รอดำเนินการ (อาจถูกดำเนินการไปแล้ว)');
    }
    // focusedRef กันไม่ให้เปิดซ้ำ จึงตั้งใจไม่ใส่ expandedId/toggleDetails ใน deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, loading, requests]);

  const selected = requests.find((row) => row.id === expandedId);
  if (expandedId && selected) {
    const request = selected;
    const detail = details[request.id];
    const isSubmitting = submittingId === request.id;
    const chip = STATUS_COLORS[request.status] || ['#f1f5f9', '#475569'];

    const position = filteredRequests.findIndex((row) => row.id === request.id);
    const previous = position > 0 ? filteredRequests[position - 1] : null;
    const next = position >= 0 ? filteredRequests[position + 1] : null;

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
              onClick={() => setExpandedId('')}
              disabled={Boolean(submittingId)}
            >
              ← กลับไปรายการใบเบิกที่รออนุมัติ
            </button>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 9 }}>
                <h2 className="history-detail-title" style={{ margin: 0 }}>
                  {request.request_no || `ใบเบิก ${String(request.id).slice(0, 8)}`}
                </h2>
                <span
                  style={{
                    display: 'inline-block',
                    borderRadius: 999,
                    padding: '5px 10px',
                    fontSize: 12,
                    fontWeight: 700,
                    color: chip[1],
                    background: chip[0],
                  }}
                >
                  {STATUS_LABELS[request.status] || request.status}
                </span>
                {request.special && (
                  <span style={{ display: 'inline-block', borderRadius: 999, padding: '5px 10px', fontSize: 12, fontWeight: 700, color: '#92400e', background: '#fffbeb' }}>
                    อนุมัติกรณีพิเศษ
                  </span>
                )}
              </div>
              <p style={{ color: '#667487', margin: '6px 0 0', fontSize: 13 }}>
                ผู้ขอเบิก {personLabel(request.requester, request.requester_id)} · ส่งใบเบิก {formatDateTime(request.submitted_at || request.created_at)}
              </p>
            </div>
          </div>
        </div>

        {position >= 0 && filteredRequests.length > 1 && (
          <nav aria-label="เลื่อนดูใบเบิก" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="refresh-button" onClick={() => toggleDetails(previous.id)} disabled={!previous || Boolean(submittingId)}>ใบก่อนหน้า</button>
            <span>{position + 1} จาก {filteredRequests.length}</span>
            <button type="button" className="refresh-button" onClick={() => toggleDetails(next.id)} disabled={!next || Boolean(submittingId)}>ใบถัดไป</button>
          </nav>
        )}

        {messages}

        {request.special && <SpecialApprovalPanel requestId={request.id} status={request.status} />}

        <div style={{ minWidth: 0 }}>
                    {!detail ? (
                      <p className="empty-state">กำลังโหลดข้อมูลใบเบิก...</p>
                    ) : (
                      <>
                        <RequestInfo request={detail.request} />
                        <h4 style={{ margin: '16px 0 8px' }}>รายการวัสดุ</h4>
                        <ItemsTable items={detail.items} returnedByItem={detail.returnedByItem} />
                      </>
                    )}

                    <label htmlFor={`approval-comment-${request.id}`} style={{ display: 'block', marginTop: 18, fontWeight: 600 }}>
                      ความคิดเห็น / เหตุผลที่ไม่อนุมัติ
                    </label>
                    <textarea
                      id={`approval-comment-${request.id}`}
                      className="search-input"
                      rows={3}
                      value={comments[request.id] || ''}
                      onChange={(event) => setComments((current) => ({ ...current, [request.id]: event.target.value }))}
                      placeholder="หากไม่อนุมัติ กรุณาระบุเหตุผล"
                      disabled={isSubmitting}
                      style={{ width: '100%', marginTop: 8, boxSizing: 'border-box' }}
                    />
                    <div className="decide-bar" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
                      <button type="button" className="btn-action btn-approve" onClick={() => decide(request, 'approved')} disabled={isSubmitting || !detail || !mySignature}>
                        {isSubmitting ? 'กำลังบันทึก...' : 'ลงนามอนุมัติ'}
                      </button>
                      <button type="button" className="btn-action btn-reject" onClick={() => decide(request, 'rejected')} disabled={isSubmitting || !detail}>
                        {isSubmitting ? 'กำลังบันทึก...' : 'ไม่อนุมัติ'}
                      </button>
                      <button type="button" className="btn-action btn-cancel" onClick={() => setExpandedId('')} disabled={isSubmitting}>
                        ยกเลิก
                      </button>
                    </div>
        </div>
      </section>
    );
  }

  /* ---------- หน้ารายการ (เหมือนหน้าใบเบิกทั้งหมด) ---------- */
  return (
    <section className="parts-panel stock-request-history request-list-page">
      <RequestListStyle />

      <header className="request-list-header">
        <div>
          <h2 className="request-list-title">ใบเบิกที่รออนุมัติ</h2>
          <p className="request-list-subtitle">
            ตรวจสอบรายการก่อนตัดสินใจ เมื่ออนุมัติ ระบบจะใส่ลายเซ็นของคุณอัตโนมัติและส่งต่อให้คลังจ่ายวัสดุ (การอนุมัติไม่ปรับยอดสต็อก)
          </p>
        </div>
        <button
          type="button"
          className="request-list-refresh"
          onClick={loadRequests}
          disabled={loading || Boolean(submittingId)}
        >
          <span aria-hidden="true">↻</span>
          {loading ? 'กำลังโหลด...' : 'รีเฟรช'}
        </button>
      </header>

      <div className="request-list-toolbar">
        <label className="request-list-label">
          ค้นหาใบเบิก
          <input
            type="search"
            className="request-list-input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="เลขที่ใบเบิก ชื่อผู้เบิก หรือชื่องาน"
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

      <div className="list-tools">
        <button type="button" className="chip" aria-pressed={overdueOnly} onClick={() => setOverdueOnly((v) => !v)}>ค้างเกิน 3 วัน {overdueCount}</button>
        {filteredRequests.length > 0 && (
          <button type="button" className="chip" aria-pressed={allShownSelected} onClick={toggleAllShown}>เลือกทั้งหมดที่แสดง</button>
        )}
      </div>

      {messages}

      <div className="request-list-count">
        <span>พบ <strong>{filteredRequests.length.toLocaleString('th-TH')}</strong> ใบเบิก</span>
        <span>ทั้งหมด {requests.length.toLocaleString('th-TH')} ใบ</span>
      </div>

      {loading ? (
        <div className="request-list-empty">กำลังโหลดใบเบิก...</div>
      ) : filteredRequests.length === 0 ? (
        <div className="request-list-empty">
          <span className="request-list-empty-title">ไม่พบใบเบิก</span>
          {requests.length === 0
            ? 'ไม่มีใบเบิกที่รออนุมัติ หรือบัญชีนี้ไม่มีสิทธิ์อนุมัติรายการที่รออยู่'
            : 'ลองเปลี่ยนคำค้นหา หรือเลือกสถานะเป็น “ทุกสถานะ”'}
        </div>
      ) : (
        <div className="request-list-cards">
          {filteredRequests.map((request) => {
            const chip = STATUS_COLORS[request.status] || ['#f1f5f9', '#475569'];
            const open = () => {
              if (detailLoadingId !== request.id) toggleDetails(request.id);
            };
            return (
              <article
                key={request.id}
                className="request-list-card"
                role="button"
                tabIndex={0}
                aria-label={`เปิดใบเบิก ${request.request_no || ''}`}
                onClick={open}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    open();
                  }
                }}
              >
                <div className="request-list-card-main request-list-card-main-inline">
                  <div className="request-list-card-content">
                    <div className="request-list-number-row">
                      <label className="approval-pick" onClick={(event) => event.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`เลือกใบเบิก ${request.request_no || ''}`}
                          checked={selectedIds.includes(request.id)}
                          onClick={(event) => event.stopPropagation()}
                          onKeyDown={(event) => event.stopPropagation()}
                          onChange={() =>
                            setSelectedIds((cur) =>
                              cur.includes(request.id) ? cur.filter((x) => x !== request.id) : [...cur, request.id]
                            )
                          }
                          style={{ width: 20, height: 20, flex: '0 0 auto' }}
                        />
                      </label>
                      <span className="request-list-number-button">
                        {detailLoadingId === request.id ? 'กำลังโหลด...' : request.request_no || 'ไม่พบเลขที่ใบเบิก'}
                      </span>
                      <span className="request-list-status" style={{ color: chip[1], background: chip[0] }}>
                        <span className="request-list-status-dot" />
                        {STATUS_LABELS[request.status] || request.status}
                      </span>
                      {waitingDays(request) > 0 && (
                        <span className="request-list-status" style={isOverdue(request) ? { color: '#9b1c1c', background: '#fdecec' } : { color: '#475569', background: '#f1f5f9' }}>
                          รอมา {waitingDays(request)} วัน
                        </span>
                      )}
                      {request.special && (
                        <span className="request-list-status" style={{ color: '#92400e', background: '#fffbeb' }}>
                          อนุมัติกรณีพิเศษ
                        </span>
                      )}
                      <span className="request-list-inline-meta">
                        <span className="request-list-inline-meta-item">
                          <strong>ผู้ขอเบิก:</strong>
                          {personLabel(request.requester, request.requester_id)}
                        </span>
                        <span className="request-list-inline-meta-separator">·</span>
                        <span className="request-list-inline-meta-item">
                          <strong>งาน:</strong>
                          {[request.job_no, request.job_name].filter(Boolean).join(' · ') || request.purpose || '—'}
                        </span>
                        <span className="request-list-inline-meta-separator">·</span>
                        <span className="request-list-inline-meta-item">
                          <strong>วันที่ส่ง:</strong>
                          {formatDateTime(request.submitted_at || request.created_at)}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {hiddenSelected > 0 && (
        <p className="error-message" role="alert">มี {hiddenSelected} ใบที่เลือกไว้แต่ถูกตัวกรองซ่อนอยู่ การอนุมัติหลายใบจะรวมใบเหล่านั้นด้วย</p>
      )}
      <BatchApproveBar
        selectedIds={activeSelectedIds}
        hasSignature={Boolean(mySignature)}
        onDone={loadRequests}
        onClear={() => setSelectedIds([])}
      />
      {asking && (
        <ReasonSheet
          title={`ไม่อนุมัติใบเบิก ${asking.request_no || ''}`}
          suggestions={['ข้อมูลไม่ครบ', 'จำนวนไม่ถูกต้อง', 'รายการวัสดุไม่ถูกต้อง']}
          initialReason={comments[asking.id] || ''}
          required
          confirmLabel="ยืนยันไม่อนุมัติ"
          onConfirm={(reason) => {
            setAsking(null);
            setComments((current) => ({ ...current, [asking.id]: reason }));
            decide(asking, 'rejected', reason);
          }}
          onClose={() => setAsking(null)}
        />
      )}
    </section>
  );
}
