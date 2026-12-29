import { useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import ReasonSheet from '../common/ReasonSheet.jsx';

/**
 * อนุมัติหลายใบพร้อมกัน — เรียก decide_stock_request ทีละใบ (ฟังก์ชันเดิม ตรวจสิทธิ์ที่ฐานข้อมูลตามเดิม)
 * ใช้ใน ApprovalPage: <BatchApproveBar selectedIds={...} hasSignature={Boolean(mySignature)} onDone={loadRequests} />
 */
export default function BatchApproveBar({ selectedIds, hasSignature, onDone, onClear }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [asking, setAsking] = useState(false); // มือถือ: แผงกรอกเหตุผลไม่อนุมัติ
  // หลังทำรายการเสร็จ รายการที่เลือกถูกล้าง จึงต้องแสดงผลลัพธ์ต่อแม้ไม่มีใบที่เลือกแล้ว
  if (!selectedIds.length) {
    if (!msg) return null;
    return (
      <p className="message" role="status">
        {msg}{' '}
        <button type="button" className="text-action" onClick={() => setMsg('')}>ปิด</button>
      </p>
    );
  }

  async function run(action) {
    if (action === 'approved' && !hasSignature) { setMsg('กรุณาเพิ่มลายเซ็นก่อนอนุมัติ'); return; }
    if (action === 'rejected' && window.matchMedia?.('(max-width: 768px)').matches) { setAsking(true); return; }
    const comment = action === 'rejected' ? window.prompt('เหตุผลที่ไม่อนุมัติ (ใช้กับทุกใบที่เลือก)') : null;
    if (action === 'rejected' && !comment?.trim()) return;
    if (!window.confirm(`${action === 'approved' ? 'อนุมัติ' : 'ไม่อนุมัติ'} ${selectedIds.length} ใบ?`)) return;
    await decide(action, comment);
  }

  async function decide(action, comment) {
    setAsking(false);
    setBusy(true); setMsg('');
    let ok = 0; const fails = [];
    for (const id of selectedIds) {
      const { error } = await supabase.rpc('decide_stock_request', { p_request_id: id, p_action: action, p_comment: comment?.trim() || null });
      if (error) fails.push(error.message); else ok += 1;
    }
    setBusy(false);
    setMsg(`สำเร็จ ${ok} ใบ${fails.length ? ` · ไม่สำเร็จ ${fails.length}: ${fails[0]}` : ''}`);
    onClear?.();
    await onDone?.();
  }

  return (
    <div role="region" aria-label="อนุมัติหลายใบ" style={{ position: 'sticky', bottom: 8, zIndex: 5, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '10px 14px', borderRadius: 16, background: '#0f2744', color: '#fff', boxShadow: '0 8px 24px rgba(0,0,0,.2)' }}>
      <b>เลือกแล้ว {selectedIds.length} ใบ</b>
      <button type="button" className="btn btn-success" disabled={busy} onClick={() => run('approved')}>อนุมัติทั้งหมด</button>
      <button type="button" className="btn btn-danger-solid" disabled={busy} onClick={() => run('rejected')}>ไม่อนุมัติทั้งหมด</button>
      <button type="button" className="refresh-button" disabled={busy} onClick={onClear}>ล้างที่เลือก</button>
      {msg && <span style={{ fontSize: 13 }}>{msg}</span>}
      {asking && (
        <ReasonSheet
          title={`ไม่อนุมัติ ${selectedIds.length} ใบ`}
          message="เหตุผลนี้ใช้กับทุกใบที่เลือก"
          suggestions={['ข้อมูลงานไม่ครบ', 'จำนวนมากเกินไป', 'เลือกวัสดุไม่ถูกต้อง']}
          required
          confirmLabel="ยืนยันไม่อนุมัติ"
          onConfirm={(reason) => decide('rejected', reason)}
          onClose={() => setAsking(false)}
        />
      )}
    </div>
  );
}
