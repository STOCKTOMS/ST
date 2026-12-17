import Icon from '../common/Icon.jsx';
import { RequestDetailStyle } from './RequestListStyle.jsx';
import {
  RETURN_STATUS_LABELS,
  RETURN_STATUS_COLORS,
  returnNoOf,
  formatDate,
  formatNumber,
} from '../../lib/stock/requestLabels.js';

/**
 * หน้ารายละเอียดใบคืนของ (เปิดจากประวัติใบคืนของ)
 * ส่วนแสดงผลล้วน: ข้อมูลทั้งหมดและตัวจัดการมาจาก props
 *  - header: แถวใบคืนของ (ใบเปล่ามี `_blank`)
 *  - request: ใบเบิกอ้างอิง (ไม่มีสำหรับใบคืนเปล่า)
 *  - lines: รายการวัสดุที่คืน (undefined = กำลังโหลด)
 */
export default function ReturnDetail({
  header,
  request,
  lines,
  pageError = '',
  exportingReturnPdf = false,
  onBack,
  onExportPdf,
  onExportXlsx,
}) {
  const colors = RETURN_STATUS_COLORS[header.status] || ['#f1f5f9', '#475569'];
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
            onClick={onBack}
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
          onClick={() => onExportPdf(header)}
          disabled={exportingReturnPdf}
        >
          {exportingReturnPdf ? 'กำลังสร้าง PDF...' : <><Icon name="download" size={16} /> ดาวน์โหลด PDF</>}
        </button>
        <button
          type="button"
          className="refresh-button"
          style={{ marginLeft: 8 }}
          onClick={() => onExportXlsx(header)}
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
            <table className="parts-table stack-table">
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
                    <td data-label="ลำดับ">{index + 1}</td>
                    <td data-label="รหัสวัสดุ">{line.part?.part_code || '—'}</td>
                    <td data-label="รายละเอียด">{line.part?.part_name || '—'}</td>
                    <td data-label="จำนวนคืน">{formatNumber(line.quantity)}</td>
                    <td data-label="หน่วย">{line.part?.unit || '—'}</td>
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
