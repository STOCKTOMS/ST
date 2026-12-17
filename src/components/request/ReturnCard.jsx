import {
  RETURN_STATUS_LABELS,
  RETURN_STATUS_COLORS,
  returnNoOf,
  formatDate,
} from '../../lib/stock/requestLabels.js';

/**
 * การ์ดใบคืนของหนึ่งใบในรายการประวัติ (กดเพื่อเปิดรายละเอียด)
 *  - request: ใบเบิกอ้างอิง (ไม่มีสำหรับใบคืนเปล่า)
 *  - loading: กำลังโหลดรายการวัสดุของใบนี้
 */
export default function ReturnCard({ header, request, loading = false, onToggle }) {
  const colors = RETURN_STATUS_COLORS[header.status] || ['#f1f5f9', '#475569'];

  return (
    <article
      className="request-list-card"
      role="button"
      tabIndex={0}
      onClick={() => onToggle(header)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onToggle(header);
        }
      }}
    >
      <div className="request-list-card-main request-list-card-main-inline">
        <div className="request-list-card-content">
          <div className="request-list-number-row">
            <span className="request-list-number-button">
              {loading ? 'กำลังโหลด...' : returnNoOf(header)}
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

  );
}
