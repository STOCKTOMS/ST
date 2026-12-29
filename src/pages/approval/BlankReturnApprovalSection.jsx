import { matchesAllTerms } from '../../lib/stock/textSearch.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import ReasonSheet from '../../components/common/ReasonSheet.jsx';
import { isPhone } from '../../lib/core/isPhone.js';
import { supabase } from '../../lib/core/supabase.js';
import { clickable } from '../../lib/core/clickable.js';
import { PhotoGallery } from '../../components/request/PhotoAttach.jsx';
import { PHOTO_ATTACH_ENABLED } from '../../lib/core/features.js';
import { BLANK_RETURN_STATUS, loadPendingBlankReturnApprovals } from '../../lib/stock/blankReturn.js';

const numberText = (v) => Number(v || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });
const dateText = (v) => (v ? new Date(v).toLocaleString('th-TH') : '—');
const errorText = (e) => e?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่';

/**
 * ใบคืนของเปล่า (ไม่อ้างอิงใบเบิก) ที่รอผู้อนุมัติ
 * - อนุมัติแล้วส่งต่อให้คลังตรวจรับ สต็อกยังไม่เพิ่มจนกว่าคลังจะรับคืน
 * - สิทธิ์จริงตรวจซ้ำที่ฐานข้อมูลใน decide_blank_return_approval
 */
export default function BlankReturnApprovalSection({ search = '', refreshKey = 0, onChanged, onCountChange }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [comments, setComments] = useState({});
  const [asking, setAsking] = useState(null); // มือถือ: ใบที่กำลังกรอกเหตุผลไม่อนุมัติ
  const [busyId, setBusyId] = useState('');
  const [expandedId, setExpandedId] = useState('');
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await loadPendingBlankReturnApprovals();
      setRows(list);
      onCountChange?.(list.length);
    } catch (e) {
      setError(errorText(e));
      setRows([]);
      onCountChange?.(0);
    } finally {
      setLoading(false);
    }
  }, [onCountChange]);

  useEffect(() => { load(); }, [load, refreshKey]);

  const decide = async (row, action, sheetReason) => {
    if (busyRef.current) return;
    const comment = (sheetReason ?? comments[row.id] ?? '').trim();
    if (action === 'rejected' && sheetReason === undefined && isPhone()) { setAsking(row); return; }
    if (action === 'rejected' && !comment) {
      setError('กรุณาระบุเหตุผลที่ไม่อนุมัติ');
      return;
    }
    const text = action === 'approved'
      ? `ยืนยันอนุมัติใบคืนของเปล่า ${row.slip_no} ?\n\nอนุมัติแล้วจะส่งต่อให้คลังตรวจรับ สต็อกยังไม่เพิ่มจนกว่าคลังจะรับคืน`
      : `ยืนยันไม่อนุมัติใบคืนของเปล่า ${row.slip_no} ?\n\nเหตุผล: ${comment}`;
    // แผงมือถือเป็นการยืนยันแล้ว ไม่ต้องถามซ้ำ
    if (sheetReason === undefined && !window.confirm(text)) return;

    busyRef.current = true;
    setBusyId(row.id);
    setError('');
    setMessage('');
    try {
      const { error: rpcError } = await supabase.rpc('decide_blank_return_approval', {
        p_slip_id: row.id,
        p_action: action,
        p_comment: comment || null,
      });
      if (rpcError) throw rpcError;
      setMessage(action === 'approved'
        ? `อนุมัติใบคืนของเปล่า ${row.slip_no} แล้ว — ส่งต่อให้คลังตรวจรับ`
        : `ไม่อนุมัติใบคืนของเปล่า ${row.slip_no} แล้ว`);
      setExpandedId('');
      await load();
      onChanged?.();
    } catch (e) {
      setError(errorText(e));
    } finally {
      busyRef.current = false;
      setBusyId('');
    }
  };

  // ไม่มีใบรออนุมัติและไม่มีข้อความ: ไม่แสดงส่วนนี้ (หน้าหลักแสดงข้อความ "ไม่มีใบคืนของที่รออนุมัติ" ให้แล้ว)
  if (!loading && rows.length === 0 && !message && !error) return null;

  const chip = BLANK_RETURN_STATUS.pending_approval;
  const shown = rows.filter((row) => matchesAllTerms([row.slip_no, row.requesterName, row.job_name, row.job_no, row.customer_name], search));

  return (
    <section id="blank-return-approvals" className="history-detail-shell" style={{ marginTop: 0, scrollMarginTop: 16 }} aria-label="ใบคืนของเปล่าที่รออนุมัติ">
      {message && <p className="success-message" role="status">{message}</p>}
      {error && <p className="error-message" role="alert">{error}</p>}

      {search && rows.length > 0 && shown.length === 0 && <p className="empty-state">ไม่พบใบคืนของที่ตรงกับคำค้นหา</p>}
      {shown.map((row) => {
        const busy = busyId === row.id;
        const open = expandedId === row.id;
        return (
          <div key={row.id} style={{ display: 'grid', gap: 10 }}>
            <article
              {...clickable(() => setExpandedId(open ? '' : row.id), {
                label: `${open ? 'ปิด' : 'เปิด'}ใบคืนของเปล่า ${row.slip_no || ''}`,
                className: 'request-list-card',
                role: 'button',
              })}
            >
              <div className="request-list-card-main request-list-card-main-inline">
                <div className="request-list-card-content">
                  <div className="request-list-number-row">
                    <span className="request-list-number-button">{row.slip_no}</span>
                    <span className="request-list-status" style={{ color: chip.colors[1], background: chip.colors[0] }}>
                      <span className="request-list-status-dot" />
                      {chip.label}
                    </span>
                    <span className="request-list-status" style={{ color: '#475569', background: '#f1f5f9' }}>ใบคืนของเปล่า</span>
                    <span className="request-list-inline-meta">
                      <span className="request-list-inline-meta-item"><strong>ผู้ขอคืน:</strong>{row.requesterName || '—'}</span>
                      <span className="request-list-inline-meta-separator">·</span>
                      <span className="request-list-inline-meta-item"><strong>อ้างอิงใบเบิก:</strong>— (ไม่อ้างอิง)</span>
                      <span className="request-list-inline-meta-separator">·</span>
                      <span className="request-list-inline-meta-item"><strong>แผนก:</strong>{row.department?.name || '—'}</span>
                      <span className="request-list-inline-meta-separator">·</span>
                      <span className="request-list-inline-meta-item"><strong>วันที่ส่ง:</strong>{dateText(row.created_at)}</span>
                    </span>
                  </div>
                </div>
              </div>
            </article>

            {open && (
              <div style={{ padding: '0 4px 6px', display: 'grid', gap: 10 }}>
                <div style={{ fontSize: 13 }}>
                  <strong>เหตุผลที่คืน:</strong> {row.reason || '—'}
                  {row.job_name ? ` · งาน ${row.job_name}` : ''}{row.job_no ? ` (${row.job_no})` : ''}{row.customer_name ? ` · ลูกค้า ${row.customer_name}` : ''}
                </div>
                <div className="table-wrap">
                  <table className="parts-table stack-table">
                    <thead><tr><th>รหัส / ชื่อวัสดุ</th><th>ขอคืน</th><th>หมายเหตุ</th></tr></thead>
                    <tbody>
                      {(row.items ?? []).map((it, i) => (
                        <tr key={i}>
                          <td data-label="วัสดุ"><strong>{it.part?.part_code || '—'}</strong> {it.part?.part_name || ''}</td>
                          <td data-label="ขอคืน"><strong>{numberText(it.quantity)}</strong> {it.part?.unit || ''}</td>
                          <td data-label="หมายเหตุ">{it.note || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {PHOTO_ATTACH_ENABLED && <PhotoGallery refType="blank_return" refId={row.id} />}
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
                    {busy ? 'กำลังดำเนินการ…' : 'อนุมัติใบคืนของเปล่า'}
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
          title={`ไม่อนุมัติใบคืนของเปล่า ${asking.slip_no || ''}`}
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
