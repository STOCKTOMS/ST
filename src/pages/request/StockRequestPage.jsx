import '../../styles/request-history.css';
import RequestCard from '../../components/request/RequestCard.jsx';
import RequestDetail from '../../components/request/RequestDetail.jsx';
import ReturnCard from '../../components/request/ReturnCard.jsx';
import ReturnDetail from '../../components/request/ReturnDetail.jsx';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRequestHistory } from '../../hooks/useRequestHistory.js';
import { useRequestExports } from '../../hooks/useRequestExports.js';
import { prefetchPdfExport } from '../../lib/export/exportPdfLazy.js';
import {
  buildRequestFlow,
  countRequestStages,
  filterRequests,
  indexRequestsById,
  requestStatusOptions,
  countReturnStages,
  returnStatusOptions as returnStatusOptionsOf,
  filterReturns,
} from '../../lib/stock/requestHistoryView.js';

import {
  STATUS_LABELS,
  RETURN_STATUS_LABELS,
  REQUEST_STAGES,
  RETURN_STAGES,
  LIST_PAGE_SIZE,
  requestStageOf,
} from '../../lib/stock/requestLabels.js';


export default function StockRequestPage({ showReturnHistory = true, currentUserId = '', focusId = '', canGrantSpecial = false, restrictReturnsToMine = false, onCopyRequest }) {
  useEffect(() => {
    prefetchPdfExport(); // โหลดตัวส่งออก PDF ล่วงหน้าตอนว่าง ให้กดครั้งแรกไม่ต้องรอ
  }, []);
  const {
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
  } = useRequestHistory({ restrictReturnsToMine, currentUserId });
  const {
    exportingPdf,
    exportingReturnPdf,
    exportSelectedPdf,
    exportSelectedXlsx,
    exportReturnPdf,
    exportReturnXlsx,
  } = useRequestExports({ setPageError });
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
  const dismissedFocusRef = useRef('');
  // แสดงรายการทีละส่วน (ข้อมูลมากไม่ทำให้หน้าค้าง) กด "แสดงเพิ่ม" เพื่อดูต่อ
  const [visibleRequests, setVisibleRequests] = useState(LIST_PAGE_SIZE);
  const [visibleReturns, setVisibleReturns] = useState(LIST_PAGE_SIZE);

  // ความคืบหน้าของแต่ละใบเบิก (เบิก → อนุมัติ → จ่าย → คืน)
  const flowById = useMemo(() => buildRequestFlow(requests, returnHeaders), [requests, returnHeaders]);
  const stageCounts = useMemo(() => countRequestStages(flowById), [flowById]);
  const filteredRequests = useMemo(
    () => filterRequests({ requests, flowById, search, statusFilter, stageFilter }),
    [requests, search, statusFilter, stageFilter, flowById]
  );
  const requestById = useMemo(() => indexRequestsById(requests), [requests]);
  const returnStageCounts = useMemo(() => countReturnStages(returnHeaders), [returnHeaders]);
  const returnStatusOptions = useMemo(() => returnStatusOptionsOf(returnHeaders), [returnHeaders]);
  const filteredReturns = useMemo(
    () => filterReturns({ returnHeaders, requestById, search, returnStageFilter, returnStatusFilter }),
    [returnHeaders, requestById, search, returnStageFilter, returnStatusFilter]
  );

  // เปลี่ยนคำค้น/ตัวกรอง → กลับไปแสดงชุดแรก
  useEffect(() => {
    setVisibleRequests(LIST_PAGE_SIZE);
  }, [search, statusFilter, stageFilter]);
  useEffect(() => {
    setVisibleReturns(LIST_PAGE_SIZE);
  }, [search, returnStageFilter, returnStatusFilter]);

  const shownRequests = useMemo(() => filteredRequests.slice(0, visibleRequests), [filteredRequests, visibleRequests]);
  const shownReturns = useMemo(() => filteredReturns.slice(0, visibleReturns), [filteredReturns, visibleReturns]);

  const statusOptions = useMemo(() => requestStatusOptions(requests), [requests]);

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

  /*
   * หน้ารายละเอียดใบคืนของ (เปิดจากประวัติใบคืนของ)
   */
  const selectedReturn = returnHeaders.find((header) => header.id === expandedReturnId);
  if (expandedReturnId && selectedReturn) {
    return (
      <ReturnDetail
        header={selectedReturn}
        request={requestById[selectedReturn.request_id]}
        lines={returnLines[selectedReturn.id]}
        pageError={pageError}
        exportingReturnPdf={exportingReturnPdf}
        onBack={() => {
          setExpandedReturnId('');
          setPageError('');
        }}
        onExportPdf={exportReturnPdf}
        onExportXlsx={exportReturnXlsx}
      />
    );
  }

  /*
   * หน้ารายละเอียดใบเบิก
   * แสดงเฉพาะข้อมูลผู้ขอเบิกและรายการวัสดุที่ขอเบิก
   */
  if (selectedRequestId && selectedRequest) {
    return (
      <RequestDetail
        request={selectedRequest}
        detail={selectedDetail}
        detailLoading={detailLoadingId === selectedRequestId}
        pageError={pageError}
        currentUserId={currentUserId}
        canGrantSpecial={canGrantSpecial}
        exportingPdf={exportingPdf}
        onBack={() => {
          dismissedFocusRef.current = focusId;
          setSelectedRequestId('');
          setPageError('');
        }}
        onExportPdf={exportSelectedPdf}
        onExportXlsx={exportSelectedXlsx}
        onCopyRequest={onCopyRequest}
        onOwnerDone={handleOwnerDone}
        onError={setPageError}
      />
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
          onClick={reload}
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
          {shownRequests.map((request) => (
            <RequestCard
              key={request.id}
              request={request}
              flow={flowById[request.id]}
              detailLoading={detailLoadingId === request.id}
              onOpen={openDetails}
            />
          ))}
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
          {shownReturns.map((header) => (
            <div key={header.id}>
              <ReturnCard
                header={header}
                request={requestById[header.request_id]}
                loading={returnLoadingId === header.id}
                onToggle={toggleReturn}
              />
            </div>
          ))}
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
