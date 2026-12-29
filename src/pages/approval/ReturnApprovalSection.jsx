import { matchesAllTerms } from '../../lib/stock/textSearch.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import ReasonSheet from '../../components/common/ReasonSheet.jsx';
import { isPhone } from '../../lib/core/isPhone.js';
import { supabase } from '../../lib/core/supabase.js';
import { clickable } from '../../lib/core/clickable.js';
import { RECENT_RETURN_COLORS, RECENT_RETURN_LABELS } from '../../lib/core/constants.js';
import { loadPendingReturnApprovals } from '../../lib/stock/dashboardData.js';

const num = (v) => Number(v || 0);
const fmtQty = (v) => num(v).toLocaleString('th-TH', { maximumFractionDigits: 4 });
const fmtDate = (v) => (v ? new Date(v).toLocaleString('th-TH') : '—');
const errorText = (e) => e?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่';

/**
 * ใบคืนของที่รอผู้อนุมัติ (สถานะ pending_approval)
 * - ผู้อนุมัติเห็นเฉพาะใบคืนของใบเบิกในแผนกตัวเอง, admin เห็นทั้งหมด
 * - สิทธิ์จริงตรวจซ้ำที่ฐานข้อมูลใน decide_return_approval
 * - อนุมัติแล้วใบคืนจะไปรอคลัง (ผู้รับคืน) ตรวจรับในหน้ารับคืนวัสดุ ยังไม่เพิ่มสต็อก
 */
export default function ReturnApprovalSection({ search = '', refreshKey = 0, onCountChange, standalone = false, extraCount = 0 }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [expandedId, setExpandedId] = useState('');
  const [details, setDetails] = useState({});
  const [detailLoadingId, setDetailLoadingId] = useState('');
  const [comments, setComments] = useState({});
  const [asking, setAsking] = useState(null); // มือถือ: ใบที่กำลังกรอกเหตุผลไม่อนุมัติ
  const [busyId, setBusyId] = useState('');
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await loadPendingReturnApprovals();
      setRows(list);
      onCountChange?.(list.length);
    } catch (err) {
      console.error('Load return approvals error:', err);
      setError(errorText(err));
      setRows([]);
      onCountChange?.(0);
    } finally {
      setLoading(false);
    }
  }, [onCountChange]);

  useEffect(() => { load(); }, [load, refreshKey]);

  const toggle = async (row) => {
    if (expandedId === row.id) { setExpandedId(''); return; }
    setExpandedId(row.id);
    if (details[row.id]) return;
    setDetailLoadingId(row.id);
    try {
      const { data, error: lineError } = await supabase
        .from('stock_return_request_items')
        .select('request_item_id, quantity, item:stock_request_items!stock_return_request_items_request_item_id_fkey(quantity_issued, part:parts!stock_request_items_part_id_fkey(part_code, part_name, unit))')
        .eq('return_request_id', row.id);
      if (lineError) throw lineError;
      setDetails((cur) => ({ ...cur, [row.id]: data ?? [] }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setDetailLoadingId('');
    }
  };

  const decide = async (row, action, sheetReason) => {
    if (busyRef.current) return;
    const comment = (sheetReason ?? comments[row.id] ?? '').trim();
    if (action === 'rejected' && sheetReason === undefined && isPhone()) { setAsking(row); return; }
    if (action === 'rejected' && !comment) {
      setError('กรุณาระบุเหตุผลที่ไม่อนุมัติ');
      return;
    }
    const no = row.return_request_no || String(row.id).slice(0, 8);
    const text = action === 'approved'
      ? `ยืนยันอนุมัติใบคืนของ ${no} ?\n\nอนุมัติแล้วจะส่งต่อให้คลัง (ผู้รับคืน) ตรวจรับ สต็อกยังไม่เพิ่มจนกว่าคลังจะตรวจรับ`
      : `ยืนยันไม่อนุมัติใบคืนของ ${no} ?\n\nเหตุผล: ${comment}`;
    // แผงมือถือเป็นการยืนยันแล้ว ไม่ต้องถามซ้ำ
    if (sheetReason === undefined && !window.confirm(text)) return;

    busyRef.current = true;
    setBusyId(row.id);
    setError('');
    setMessage('');
    try {
      const { error: rpcError } = await supabase.rpc('decide_return_approval', {
        p_return_request_id: row.id,
        p_action: action,
        p_comment: comment || null,
      });
      if (rpcError) throw rpcError;
      setMessage(action === 'approved'
        ? `อนุมัติใบคืนของ ${no} แล้ว — ส่งต่อให้คลังตรวจรับ`
        : `ไม่อนุมัติใบคืนของ ${no} แล้ว`);
      setExpandedId('');
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      busyRef.current = false;
      setBusyId('');
    }
  };

  const shown = rows.filter((row) => matchesAllTerms([row.return_request_no, row.requesterName, row.request?.request_no], search));

  return (
    <section id="return-approvals" className="history-detail-shell" style={{ marginTop: standalone ? 0 : 18, scrollMarginTop: 16 }} aria-label="ใบคืนของที่รออนุมัติ">
      {standalone ? (
        <div className="request-list-count">
          <span>พบ <strong>{(rows.length + extraCount).toLocaleString('th-TH')}</strong> ใบคืนของ</span>
          <span>{loading ? 'กำลังโหลด…' : 'รอพิจารณา'}</span>
        </div>
      ) : (
        <div className="history-section-heading">
          <h3 className="request-list-title" style={{ fontSize: 17 }}>ใบคืนของที่รออนุมัติ</h3>
          <span>{loading ? 'กำลังโหลด…' : `${rows.length.toLocaleString('th-TH')} ใบ`}</span>
        </div>
      )}
      {message && <p className="success-message" role="status">{message}</p>}
      {error && <p className="error-message" role="alert">{error}</p>}
      {!loading && rows.length === 0 && extraCount === 0 && !error && <div className="history-empty">ไม่มีใบคืนของที่รออนุมัติ</div>}

      {search && rows.length > 0 && shown.length === 0 && <p className="empty-state">ไม่พบใบคืนของที่ตรงกับคำค้นหา</p>}
      {shown.map((row) => {
        const open = expandedId === row.id;
        const lines = details[row.id];
        const busy = busyId === row.id;
        const chip = RECENT_RETURN_COLORS.pending_approval;
        return (
          <div key={row.id} style={{ display: 'grid', gap: 10 }}>
            <article
              {...clickable(() => toggle(row), {
                label: `${open ? 'ปิด' : 'เปิด'}ใบคืนของ ${row.return_request_no || ''}`,
                className: 'request-list-card',
                role: 'button',
              })}
            >
              <div className="request-list-card-main request-list-card-main-inline">
                <div className="request-list-card-content">
                  <div className="request-list-number-row">
                    <span className="request-list-number-button">
                      {detailLoadingId === row.id ? 'กำลังโหลด...' : row.return_request_no || String(row.id).slice(0, 8)}
                    </span>
                    <span className="request-list-status" style={{ color: chip[1], background: chip[0] }}>
                      <span className="request-list-status-dot" />
                      {RECENT_RETURN_LABELS.pending_approval}
                    </span>
                    <span className="request-list-inline-meta">
                      <span className="request-list-inline-meta-item">
                        <strong>ผู้ขอคืน:</strong>
                        {row.requesterName || '—'}
                      </span>
                      <span className="request-list-inline-meta-separator">·</span>
                      <span className="request-list-inline-meta-item">
                        <strong>อ้างอิงใบเบิก:</strong>
                        {row.request?.request_no || '—'}
                      </span>
                      <span className="request-list-inline-meta-separator">·</span>
                      <span className="request-list-inline-meta-item">
                        <strong>แผนก:</strong>
                        {row.request?.department?.name || '—'}
                      </span>
                      <span className="request-list-inline-meta-separator">·</span>
                      <span className="request-list-inline-meta-item">
                        <strong>วันที่ส่ง:</strong>
                        {fmtDate(row.created_at)}
                      </span>
                    </span>
                  </div>
                </div>
              </div>
            </article>

            {open && (
              <div style={{ padding: '0 4px 6px', display: 'grid', gap: 10 }}>
                <div style={{ fontSize: 13 }}><strong>เหตุผลที่คืน:</strong> {row.reason || '—'}</div>
                {detailLoadingId === row.id || !lines ? <div className="empty-state">กำลังโหลดรายการ…</div> : (
                  <div className="table-wrap">
                    <table className="parts-table stack-table return-lines">
                      <thead><tr><th>รหัส / ชื่อวัสดุ</th><th>จ่ายแล้ว</th><th>ขอคืน</th></tr></thead>
                      <tbody>
                        {lines.map((line) => (
                          <tr key={line.request_item_id}>
                            <td data-label="วัสดุ"><strong>{line.item?.part?.part_code || '—'}</strong> {line.item?.part?.part_name || ''}</td>
                            <td data-label="จ่ายแล้ว">{fmtQty(line.item?.quantity_issued)} {line.item?.part?.unit || ''}</td>
                            <td data-label="ขอคืน"><strong>{fmtQty(line.quantity)}</strong> {line.item?.part?.unit || ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <input
                  className="request-list-input"
                  value={comments[row.id] || ''}
                  onChange={(e) => setComments((cur) => ({ ...cur, [row.id]: e.target.value }))}
                  placeholder="ความเห็น (จำเป็นเมื่อไม่อนุมัติ)"
                  aria-label="ความเห็นผู้อนุมัติ"
                  disabled={busy}
                />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="btn-action btn-approve" onClick={() => decide(row, 'approved')} disabled={busy}>
                    {busy ? 'กำลังดำเนินการ…' : 'อนุมัติใบคืนของ'}
                  </button>
                  <button type="button" className="btn-action btn-reject" onClick={() => decide(row, 'rejected')} disabled={busy}>
                    ไม่อนุมัติ
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
      {asking && (
        <ReasonSheet
          title={`ไม่อนุมัติใบคืนของ ${asking.return_request_no || ''}`}
          suggestions={['ข้อมูลไม่ครบ', 'จำนวนไม่ถูกต้อง', 'รายการวัสดุไม่ถูกต้อง']}
          initialReason={comments[asking.id] || ''}
          required
          confirmLabel="ยืนยันไม่อนุมัติ"
          onConfirm={(reason) => {
            setAsking(null);
            setComments((cur) => ({ ...cur, [asking.id]: reason }));
            decide(asking, 'rejected', reason);
          }}
          onClose={() => setAsking(null)}
        />
      )}
    </section>
  );
}
