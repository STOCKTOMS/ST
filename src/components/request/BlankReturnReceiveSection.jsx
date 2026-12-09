import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';

// ส่วนของหน้า "ตรวจรับคืนเข้าคลัง": ใบคืนของเปล่า (ไม่อ้างอิงใบเบิก) ที่รอคลังตรวจรับ
function errorText(error) {
  return error?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่';
}
const numberText = (v) => Number(v || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });

export default function BlankReturnReceiveSection({ refreshKey = 0 }) {
  const [slips, setSlips] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [names, setNames] = useState({});
  const [warehouseId, setWarehouseId] = useState('');
  const [notes, setNotes] = useState({});
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    const [slipRes, whRes] = await Promise.all([
      supabase
        .from('blank_return_slips')
        .select('id, slip_no, reason, job_name, job_no, customer_name, created_by, created_at, items:blank_return_slip_items(quantity, note, part:parts(part_code, part_name, unit))')
        .eq('status', 'pending')
        .order('created_at', { ascending: true }),
      supabase.from('warehouses').select('id, name').order('name'),
    ]);
    if (slipRes.error) {
      // ยังไม่ได้รัน migration: ไม่ให้กระทบการรับคืนปกติ
      console.warn('Load blank return slips failed:', slipRes.error);
      setSlips([]);
      return;
    }
    const list = slipRes.data ?? [];
    setSlips(list);
    setWarehouses(whRes.data ?? []);
    setWarehouseId((current) => current || whRes.data?.[0]?.id || '');
    const ids = [...new Set(list.map((s) => s.created_by))];
    if (ids.length) {
      const { data } = await supabase.from('profiles').select('user_id, full_name').in('user_id', ids);
      setNames(Object.fromEntries((data ?? []).map((p) => [p.user_id, p.full_name])));
    }
  }, []);

  useEffect(() => { load(); }, [load, refreshKey]);

  async function receive(slip) {
    if (busyRef.current) return;
    if (!warehouseId) return setError('กรุณาเลือกคลังที่รับคืน');
    if (!window.confirm(`ยืนยันรับคืนของตามใบ ${slip.slip_no} เข้าคลังหรือไม่?\n\nสต็อกจะเพิ่มทันที`)) return;
    busyRef.current = true;
    setBusyId(slip.id);
    setError('');
    setMessage('');
    try {
      const { error: rpcError } = await supabase.rpc('receive_blank_return', {
        p_slip_id: slip.id,
        p_warehouse_id: warehouseId,
        p_note: (notes[slip.id] || '').trim() || null,
      });
      if (rpcError) throw rpcError;
      setMessage(`รับคืนของตามใบ ${slip.slip_no} เข้าคลังแล้ว`);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      busyRef.current = false;
      setBusyId('');
    }
  }

  async function reject(slip) {
    if (busyRef.current) return;
    const note = (notes[slip.id] || '').trim();
    if (!note) return setError('กรุณาระบุเหตุผลที่ไม่รับคืนในช่องหมายเหตุ');
    if (!window.confirm(`ไม่รับคืนของตามใบ ${slip.slip_no} ใช่หรือไม่?`)) return;
    busyRef.current = true;
    setBusyId(slip.id);
    setError('');
    setMessage('');
    try {
      const { error: rpcError } = await supabase.rpc('reject_blank_return', { p_slip_id: slip.id, p_note: note });
      if (rpcError) throw rpcError;
      setMessage(`ปฏิเสธการรับคืนตามใบ ${slip.slip_no} แล้ว`);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      busyRef.current = false;
      setBusyId('');
    }
  }

  if (slips.length === 0 && !message && !error) return null;

  return (
    <div style={{ display: 'grid', gap: 10, margin: '12px 0 20px' }}>
      <h3 style={{ margin: 0 }}>ใบคืนของเปล่าที่รอตรวจรับ ({slips.length})</h3>
      {error && <p className="error-message" role="alert">{error}</p>}
      {message && <p className="message" role="status">{message}</p>}
      {slips.length > 0 && (
        <label className="request-list-label" style={{ maxWidth: 320 }}>
          คลังที่รับคืนเข้า
          <select className="request-list-input" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} disabled={Boolean(busyId)}>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </label>
      )}
      {slips.map((slip) => (
        <div key={slip.id} className="request-list-card" style={{ display: 'grid', gap: 8, cursor: 'default' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' }}>
            <strong>{slip.slip_no}</strong>
            <small style={{ color: '#667487' }}>
              ผู้คืน: {names[slip.created_by] || '—'} · {new Date(slip.created_at).toLocaleString('th-TH')}
            </small>
          </div>
          <small style={{ color: '#475569' }}>
            เหตุผล: {slip.reason}
            {slip.job_name ? ` · งาน ${slip.job_name}` : ''}{slip.job_no ? ` (${slip.job_no})` : ''}{slip.customer_name ? ` · ลูกค้า ${slip.customer_name}` : ''}
          </small>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
            {(slip.items ?? []).map((it, i) => (
              <li key={i}>{it.part?.part_code} {it.part?.part_name}: <b>{numberText(it.quantity)}</b> {it.part?.unit || ''}{it.note ? ` (${it.note})` : ''}</li>
            ))}
          </ul>
          <input
            type="text"
            className="request-list-input"
            placeholder="หมายเหตุ (จำเป็นเมื่อไม่รับคืน)"
            value={notes[slip.id] || ''}
            onChange={(e) => setNotes((current) => ({ ...current, [slip.id]: e.target.value }))}
            disabled={Boolean(busyId)}
          />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-success" onClick={() => receive(slip)} disabled={Boolean(busyId)}>
              {busyId === slip.id ? 'กำลังบันทึก...' : 'รับคืนเข้าคลัง'}
            </button>
            <button type="button" className="btn btn-danger-solid" onClick={() => reject(slip)} disabled={Boolean(busyId)}>
              ไม่รับคืน
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
