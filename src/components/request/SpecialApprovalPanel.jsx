import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';

/**
 * อนุมัติกรณีพิเศษเป็นรายใบ
 * - Admin / หัวหน้าสโตร์ (canGrant): กำหนดผู้อนุมัติ + เหตุผล หรือยกเลิกการกำหนด (เฉพาะใบที่ยังรออนุมัติ)
 * - ผู้ใช้อื่น: เห็นป้ายและเหตุผลถ้าใบนี้ถูกกำหนดไว้
 * โหลดข้อมูลของตัวเองแยก ถ้ายังไม่ได้รัน migration 20261119 จะซ่อนทั้งหมด ไม่กระทบหน้าอื่น
 */
const PENDING = ['pending_department', 'pending_final'];

export default function SpecialApprovalPanel({ requestId, status, canGrant = false, onChanged }) {
  const [info, setInfo] = useState(null); // null = ไม่มีข้อมูล/ยังไม่มีคอลัมน์
  const [approverName, setApproverName] = useState('');
  const [candidates, setCandidates] = useState([]);
  const [approverId, setApproverId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!requestId) return;
    const { data, error: err } = await supabase
      .from('stock_requests')
      .select('id, special_approval, special_approver_id, special_approval_reason, special_approval_at')
      .eq('id', requestId)
      .maybeSingle();
    if (err || !data) {
      setInfo(null);
      return;
    }
    setInfo(data);
    if (data.special_approval && data.special_approver_id) {
      const { data: profile } = await supabase.from('profiles').select('full_name').eq('user_id', data.special_approver_id).maybeSingle();
      setApproverName(profile?.full_name || '');
    } else {
      setApproverName('');
    }
  }, [requestId]);

  useEffect(() => {
    setError('');
    setReason('');
    setApproverId('');
    load();
  }, [load]);

  const pending = PENDING.includes(status);
  const showForm = canGrant && pending && info && !info.special_approval;

  useEffect(() => {
    if (!showForm) return;
    let active = true;
    supabase.rpc('list_special_approver_candidates', { p_request_id: requestId }).then(({ data, error: err }) => {
      if (!active) return;
      if (err) {
        setError(`โหลดรายชื่อผู้อนุมัติไม่สำเร็จ: ${err.message}`);
        return;
      }
      setCandidates(data ?? []);
    });
    return () => {
      active = false;
    };
  }, [showForm, requestId]);

  async function grant() {
    if (busy) return;
    if (!approverId) return setError('กรุณาเลือกผู้อนุมัติ');
    if (reason.trim().length < 5) return setError('กรุณาระบุเหตุผลอย่างน้อย 5 ตัวอักษร');
    setBusy(true);
    setError('');
    try {
      const { error: err } = await supabase.rpc('set_special_approval', {
        p_request_id: requestId,
        p_approver_id: approverId,
        p_reason: reason.trim(),
      });
      if (err) throw err;
      await load();
      onChanged?.();
    } catch (err) {
      setError(err?.message || 'กำหนดไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    if (busy || !window.confirm('ยกเลิกการอนุมัติกรณีพิเศษของใบเบิกนี้?')) return;
    setBusy(true);
    setError('');
    try {
      const { error: err } = await supabase.rpc('clear_special_approval', { p_request_id: requestId });
      if (err) throw err;
      await load();
      onChanged?.();
    } catch (err) {
      setError(err?.message || 'ยกเลิกไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  }

  if (!info || (!info.special_approval && !showForm)) return null;

  const box = { border: '1px solid #f3d9a4', background: '#fffbeb', borderRadius: 12, padding: '12px 16px', display: 'grid', gap: 8 };

  return (
    <section style={box} aria-label="อนุมัติกรณีพิเศษ">
      <strong style={{ color: '#92400e' }}>อนุมัติกรณีพิเศษ</strong>
      {info.special_approval ? (
        <>
          <div>ผู้อนุมัติที่กำหนด: <strong>{approverName || info.special_approver_id}</strong></div>
          <div>เหตุผล: {info.special_approval_reason || '—'}</div>
          {canGrant && pending && (
            <div>
              <button type="button" className="btn btn-neutral btn-sm" onClick={clear} disabled={busy}>
                {busy ? 'กำลังบันทึก...' : 'ยกเลิกการกำหนด'}
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <p style={{ margin: 0, fontSize: 13, color: '#667487' }}>
            กำหนดผู้อนุมัติให้อนุมัติใบเบิกนี้เป็นกรณีพิเศษ (ใช้ได้เฉพาะใบนี้ และผู้อนุมัติต้องไม่ใช่ผู้ขอเบิก)
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
            <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700 }}>
              ผู้อนุมัติ
              <select className="search-input" value={approverId} onChange={(e) => setApproverId(e.target.value)} disabled={busy} style={{ minWidth: 220 }}>
                <option value="">-- เลือกผู้อนุมัติ --</option>
                {candidates.map((c) => (
                  <option key={c.user_id} value={c.user_id}>{c.full_name}{c.position ? ` (${c.position})` : ''}</option>
                ))}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700, flex: '1 1 260px' }}>
              เหตุผล (จำเป็น)
              <input className="search-input" type="text" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} disabled={busy} placeholder="เช่น งานเร่งด่วน ผู้อนุมัติประจำแผนกลา" />
            </label>
            <button type="button" className="btn btn-primary" onClick={grant} disabled={busy}>
              {busy ? 'กำลังบันทึก...' : 'กำหนดอนุมัติกรณีพิเศษ'}
            </button>
          </div>
        </>
      )}
      {error && <p className="error-message" role="alert" style={{ margin: 0 }}>{error}</p>}
    </section>
  );
}
