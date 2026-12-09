import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { BLANK_RETURN_STATUS, loadPendingBlankReturnApprovals } from '../../lib/stock/blankReturn.js';

const numberText = (v) => Number(v || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });
const dateText = (v) => (v ? new Date(v).toLocaleString('th-TH') : '—');
const errorText = (e) => e?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่';

/**
 * ใบคืนของเปล่า (ไม่อ้างอิงใบเบิก) ที่รอผู้อนุมัติ
 * - อนุมัติแล้วส่งต่อให้คลังตรวจรับ สต็อกยังไม่เพิ่มจนกว่าคลังจะรับคืน
 * - สิทธิ์จริงตรวจซ้ำที่ฐานข้อมูลใน decide_blank_return_approval
 */
export default function BlankReturnApprovalSection({ refreshKey = 0, onChanged }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [comments, setComments] = useState({});
  const [busyId, setBusyId] = useState('');
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await loadPendingBlankReturnApprovals());
    } catch (e) {
      setError(errorText(e));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load, refreshKey]);

  const decide = async (row, action) => {
    if (busyRef.current) return;
    const comment = (comments[row.id] || '').trim();
    if (action === 'rejected' && !comment) {
      setError('กรุณาระบุเหตุผลที่ไม่อนุมัติ');
      return;
    }
    const text = action === 'approved'
      ? `ยืนยันอนุมัติใบคืนของเปล่า ${row.slip_no} ?\n\nอนุมัติแล้วจะส่งต่อให้คลังตรวจรับ สต็อกยังไม่เพิ่มจนกว่าคลังจะรับคืน`
      : `ยืนยันไม่อนุมัติใบคืนของเปล่า ${row.slip_no} ?\n\nเหตุผล: ${comment}`;
    if (!window.confirm(text)) return;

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
      await load();
      onChanged?.();
    } catch (e) {
      setError(errorText(e));
    } finally {
      busyRef.current = false;
      setBusyId('');
    }
  };

  // ไม่มีใบรออนุมัติและไม่มีข้อความ: ไม่แสดงส่วนนี้ (ไม่รบกวนหน้าอนุมัติใบคืนของปกติ)
  if (!loading && rows.length === 0 && !message && !error) return null;

  const chip = BLANK_RETURN_STATUS.pending_approval;
  return (
    <section className="history-detail-shell" style={{ marginTop: 18 }} aria-label="ใบคืนของเปล่าที่รออนุมัติ">
      <div className="history-section-heading">
        <h3 className="request-list-title" style={{ fontSize: 17 }}>ใบคืนของเปล่าที่รออนุมัติ</h3>
        <span>{loading ? 'กำลังโหลด…' : `${rows.length.toLocaleString('th-TH')} ใบ`}</span>
      </div>
      {message && <p className="success-message" role="status">{message}</p>}
      {error && <p className="error-message" role="alert">{error}</p>}

      {rows.map((row) => {
        const busy = busyId === row.id;
        return (
          <div key={row.id} className="request-list-card" style={{ display: 'grid', gap: 8, cursor: 'default', marginBottom: 10 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
              <strong>{row.slip_no}</strong>
              <span className="request-list-status" style={{ color: chip.colors[1], background: chip.colors[0] }}>
                <span className="request-list-status-dot" />
                {chip.label}
              </span>
            </div>
            <small style={{ color: '#475569' }}>
              ผู้ขอคืน: {row.requesterName || '—'} · แผนก: {row.department?.name || '—'} · {dateText(row.created_at)}
            </small>
            <div style={{ fontSize: 13 }}>
              <strong>เหตุผลที่คืน:</strong> {row.reason || '—'}
              {row.job_name ? ` · งาน ${row.job_name}` : ''}{row.job_no ? ` (${row.job_no})` : ''}{row.customer_name ? ` · ลูกค้า ${row.customer_name}` : ''}
            </div>
            <div className="table-wrap">
              <table className="parts-table">
                <thead><tr><th>รหัส / ชื่อวัสดุ</th><th>ขอคืน</th><th>หมายเหตุ</th></tr></thead>
                <tbody>
                  {(row.items ?? []).map((it, i) => (
                    <tr key={i}>
                      <td><strong>{it.part?.part_code || '—'}</strong> {it.part?.part_name || ''}</td>
                      <td><strong>{numberText(it.quantity)}</strong> {it.part?.unit || ''}</td>
                      <td>{it.note || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
        );
      })}
    </section>
  );
}
