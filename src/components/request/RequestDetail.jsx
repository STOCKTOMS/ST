import Icon from '../common/Icon.jsx';
import SpecialApprovalPanel from './SpecialApprovalPanel.jsx';
import PersonName from './PersonName.jsx';
import { RequestOwnerActions } from './RequestOwnerActions.jsx';
import {
  STATUS_LABELS,
  STATUS_COLORS,
  formatDate,
  formatNumber,
} from '../../lib/stock/requestLabels.js';

/**
 * หน้ารายละเอียดใบเบิก (ผู้ขอเบิก + รายการวัสดุที่ขอเบิก)
 * ส่วนแสดงผลล้วน: ข้อมูลและตัวจัดการมาจาก props
 *  - request: แถวใบเบิกที่เลือก
 *  - detail: { items, actions, issues } (undefined = ยังโหลดไม่เสร็จ)
 *  - detailLoading: กำลังโหลดรายละเอียดของใบนี้อยู่
 */
export default function RequestDetail({
  request: selectedRequest,
  detail: selectedDetail,
  detailLoading = false,
  pageError = '',
  currentUserId = '',
  canGrantSpecial = false,
  exportingPdf = false,
  onBack,
  onExportPdf,
  onExportXlsx,
  onCopyRequest,
  onOwnerDone,
  onError,
}) {
  const selectedStatusColors = STATUS_COLORS[selectedRequest.status] || ['#f1f5f9', '#475569'];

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
            onClick={onBack}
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
          onClick={() => onExportPdf(selectedRequest.id)}
          disabled={exportingPdf}
        >
          {exportingPdf ? 'กำลังสร้าง PDF...' : <><Icon name="download" size={16} /> ดาวน์โหลด PDF</>}
        </button>
        <button
          type="button"
          className="refresh-button"
          style={{ marginLeft: 8 }}
          onClick={() => onExportXlsx(selectedRequest.id)}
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
        onDone={onOwnerDone}
        onError={onError}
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

      {detailLoading && !selectedDetail ? (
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
