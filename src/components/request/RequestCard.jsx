import PersonName from './PersonName.jsx';
import { STEPS } from '../../lib/core/workflow.js';
import { lastModifiedValue } from '../../lib/stock/dashboardData.js';
import { STATUS_LABELS, STATUS_COLORS, formatDate } from '../../lib/stock/requestLabels.js';

/**
 * การ์ดใบเบิกหนึ่งใบในรายการประวัติ (กดเพื่อเปิดรายละเอียด)
 *  - flow: ความคืบหน้า { done, current, stopped } จาก buildRequestFlow
 *  - detailLoading: กำลังโหลดรายละเอียดใบนี้ (กดซ้ำไม่ได้)
 */
export default function RequestCard({ request, flow, detailLoading = false, onOpen }) {
  const statusColors = STATUS_COLORS[request.status] || ['#f1f5f9', '#475569'];

  return (
    <article
      className="request-list-card"
      role="button"
      tabIndex={0}
      aria-label={`เปิดรายละเอียดใบเบิก ${request.request_no || String(request.id).slice(0, 8)}`}
      onClick={() => {
        if (!detailLoading) onOpen(request);
      }}
      onKeyDown={(event) => {
        if ((event.key === 'Enter' || event.key === ' ') && !detailLoading) {
          event.preventDefault();
          onOpen(request);
        }
      }}
    >
      <div className="request-list-card-main request-list-card-main-inline">
        <div className="request-list-card-content">
          <div className="request-list-number-row">
            <span className="request-list-number-button">
              {detailLoading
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
              const flowState = flow || { done: 0, current: -1 };
              const cls = flowState.stopped && i === 1 ? 'stop' : i < flowState.done ? 'done' : i === flowState.current ? 'cur' : '';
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
}
