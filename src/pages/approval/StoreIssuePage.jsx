import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReasonSheet from '../../components/common/ReasonSheet.jsx';
import { issuedStamp, readIssueDraft, saveIssueDraft, clearIssueDraft, closeIssueDraft, openIssueDraftId } from '../../lib/stock/issueDraft.js';
import { isPhone } from '../../lib/core/isPhone.js';
import { supabase } from '../../lib/core/supabase.js';
import { ScanButton } from '../../components/stock/BarcodeScanner.jsx';
import { clickable } from '../../lib/core/clickable.js';
import { RequestListStyle } from '../../components/request/RequestListStyle.jsx';
import { STATUS_COLORS } from '../../lib/core/constants.js';
import { PhotoGallery } from '../../components/request/PhotoAttach.jsx';
import { PHOTO_ATTACH_ENABLED } from '../../lib/core/features.js';

const PAGE_SIZE = 20;
const ISSUABLE_STATUSES = ['pending_issue', 'approved', 'waiting_stock', 'reserved', 'partially_issued'];
const STATUS_LABELS = {
  pending_issue: 'รอจ่ายวัสดุ',
  approved: 'อนุมัติแล้ว',
  waiting_stock: 'รอสินค้า',
  reserved: 'จองสินค้าแล้ว',
  partially_issued: 'จ่ายบางส่วน',
};

const fmtDate = (v) => (v ? new Date(v).toLocaleString('th-TH') : '—');
const num = (v) => Number(v || 0);
const round = (v) => Math.round(v * 10000) / 10000;
const fmtQty = (v) => num(v).toLocaleString('th-TH', { maximumFractionDigits: 4 });
const newKey = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

function errorText(error) {
  if (error?.code === 'PGRST202' && /reject_stock_request_issue/.test(error?.message || '')) {
    return 'ยังไม่ได้ติดตั้งฟังก์ชัน reject_stock_request_issue ในฐานข้อมูล (รัน supabase/migrations/20261121_reject_stock_request_issue.sql ก่อน)';
  }
  if (error?.code === 'PGRST202' || error?.code === '42883') {
    return 'ยังไม่ได้ติดตั้งฟังก์ชัน issue_stock_request ในฐานข้อมูล (รัน supabase/migrations/20261112_issue_stock_request.sql ก่อน)';
  }
  if (error?.message && /reject_stock_request_issue/.test(error.message) && /not exist|does not exist|find the function/i.test(error.message)) {
    return 'ยังไม่ได้ติดตั้งฟังก์ชัน reject_stock_request_issue ในฐานข้อมูล (รัน supabase/migrations/20261121_reject_stock_request_issue.sql ก่อน)';
  }
  return error?.message || 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ';
}

/** แผงจ่ายวัสดุของใบเบิกหนึ่งใบ: กรอกจำนวนจ่ายจริง แล้วเรียก issue_stock_request (ตัดสต็อกใน transaction เดียว) */
function IssuePanel({ request, onDone, onCancel }) {
  const [items, setItems] = useState([]);
  const [scan, setScan] = useState(null); // { itemId, text }
  const [balances, setBalances] = useState(new Map());
  const [qty, setQty] = useState({});
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState(false); // มือถือ: แผงกรอกเหตุผลไม่อนุมัติ
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const submittingRef = useRef(false);
  const editedRef = useRef(false); // เก็บเฉพาะเมื่อผู้ใช้แก้เอง
  const [restored, setRestored] = useState(false);
  const keyRef = useRef(null); // ใช้ key เดิมเมื่อกดซ้ำ เพื่อให้ฐานข้อมูลกันตัดสต็อกซ้ำ

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data: itemRows, error: itemError } = await supabase
      .from('stock_request_items')
      .select('id, part_id, location_id, description, quantity_requested, quantity_reserved, quantity_issued, note, part:parts!stock_request_items_part_id_fkey(part_code, part_name, unit)')
      .eq('request_id', request.id)
      .order('created_at', { ascending: true });
    if (itemError) { setError(errorText(itemError)); setLoading(false); return; }

    const partIds = [...new Set((itemRows || []).map((row) => row.part_id))];
    const map = new Map();
    if (partIds.length) {
      const { data: balanceRows, error: balanceError } = await supabase
        .from('stock_balances')
        .select('part_id, location_id, quantity_on_hand, quantity_reserved')
        .eq('warehouse_id', request.warehouse_id)
        .in('part_id', partIds);
      if (balanceError) { setError(errorText(balanceError)); setLoading(false); return; }
      for (const row of balanceRows || []) map.set(`${row.part_id}|${row.location_id || ''}`, row);
    }

    const initial = {};
    for (const item of itemRows || []) {
      const balance = map.get(`${item.part_id}|${item.location_id || ''}`);
      const remaining = num(item.quantity_requested) - num(item.quantity_issued);
      const available = balance ? num(balance.quantity_on_hand) - num(balance.quantity_reserved) + num(item.quantity_reserved) : 0;
      const suggest = Math.max(0, Math.min(remaining, available));
      initial[item.id] = suggest > 0 ? String(round(suggest)) : '';
    }
    setItems(itemRows || []);
    setBalances(map);
    const draft = isPhone() ? readIssueDraft(request.id, issuedStamp(itemRows || [])) : null;
    editedRef.current = Boolean(draft);
    setRestored(Boolean(draft));
    if (draft) setNote(draft.note || '');
    setQty(draft ? draft.qty : initial);
    setLoading(false);
  }, [request.id, request.warehouse_id]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!loading && editedRef.current && isPhone()) saveIssueDraft(request.id, { qty, note, stamp: issuedStamp(items) });
  }, [loading, qty, note, items, request.id]);

  const startOver = () => {
    clearIssueDraft(request.id);
    setNote('');
    load();
  };

  const rows = useMemo(() => items.map((item) => {
    const balance = balances.get(`${item.part_id}|${item.location_id || ''}`);
    const remaining = round(num(item.quantity_requested) - num(item.quantity_issued));
    const onHand = balance ? num(balance.quantity_on_hand) : 0;
    // ยอดพร้อมจ่าย = คงเหลือ - ยอดจองทั้งหมด + ยอดจองของรายการนี้เอง (ตรงกับตรรกะในฐานข้อมูล)
    const available = balance ? round(onHand - num(balance.quantity_reserved) + num(item.quantity_reserved)) : 0;
    return { item, remaining, onHand, available, hasBalance: !!balance };
  }), [items, balances]);

  const pending = rows.filter((row) => row.remaining > 0);
  const short = pending.filter((row) => row.available < row.remaining);
  const editQty = (next) => { editedRef.current = true; setQty(next); };
  const fillSuggested = () => editQty(Object.fromEntries(pending.map(({ item, remaining, available }) => {
    const suggest = Math.max(0, Math.min(remaining, available));
    return [item.id, suggest > 0 ? String(round(suggest)) : ''];
  })));

  // สแกนเพื่อหารายการในใบ: ไฮไลต์และไปช่องจำนวน ไม่แก้จำนวนให้เอง
  const findScanned = (code) => {
    const key = String(code).trim().toLowerCase();
    const same = rows.filter((row) => String(row.item.part?.part_code || '').trim().toLowerCase() === key);
    const hit = same.find((row) => row.remaining > 0) || same[0];
    if (!hit) { setScan({ text: `ไม่พบรหัส ${code} ในใบเบิกนี้` }); return; }
    setScan({ itemId: hit.item.id, text: hit.remaining > 0 ? `พบ ${hit.item.part.part_code} ค้างจ่าย ${fmtQty(hit.remaining)}` : `${hit.item.part.part_code} จ่ายครบแล้ว` });
    setTimeout(() => {
      const input = document.getElementById(`issue-qty-${hit.item.id}`);
      input?.scrollIntoView?.({ block: 'center' });
      input?.focus();
    }, 50);
  };

  const submit = async () => {
    if (submittingRef.current) return;
    setError('');

    const payload = [];
    for (const row of rows) {
      const raw = String(qty[row.item.id] ?? '').trim();
      if (raw === '') continue;
      const value = Number(raw);
      const label = row.item.part?.part_code || row.item.description || 'รายการ';
      if (!Number.isFinite(value) || value < 0) { setError(`จำนวนจ่ายของ ${label} ไม่ถูกต้อง`); return; }
      if (value === 0) continue;
      if (value > row.remaining) { setError(`จำนวนจ่ายของ ${label} เกินจำนวนที่ค้างจ่าย (${fmtQty(row.remaining)})`); return; }
      if (value > row.available) { setError(`สต็อกของ ${label} ไม่พอ (พร้อมจ่าย ${fmtQty(row.available)})`); return; }
      payload.push({ request_item_id: row.item.id, quantity_to_issue: value });
    }
    if (payload.length === 0) { setError('กรุณากรอกจำนวนจ่ายอย่างน้อย 1 รายการ'); return; }

    const requestNo = request.request_no || String(request.id).slice(0, 8);
    if (!window.confirm(`ยืนยันอนุมัติจ่ายของ ${payload.length} รายการ ตามใบเบิก ${requestNo} และตัดสต็อกทันที?`)) return;

    submittingRef.current = true;
    setSubmitting(true);
    try {
      if (!keyRef.current) keyRef.current = newKey();
      const { data, error: rpcError } = await supabase.rpc('issue_stock_request', {
        p_request_id: request.id,
        p_items: payload,
        p_note: note.trim() || null,
        p_idempotency_key: keyRef.current,
      });
      if (rpcError) throw rpcError;
      const result = Array.isArray(data) ? data[0] : data;
      keyRef.current = null;
      clearIssueDraft(request.id);
      onDone(result?.out_duplicate
        ? `รายการนี้ถูกบันทึกไปแล้ว (เลขที่จ่าย ${result.out_issue_no}) ไม่มีการตัดสต็อกซ้ำ`
        : `จ่ายวัสดุตามใบเบิก ${requestNo} สำเร็จ เลขที่จ่าย ${result?.out_issue_no || '—'}`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  // ไม่อนุมัติจ่ายของ: ต้องระบุเหตุผล แล้วปิดใบเบิกเป็น "ไม่อนุมัติ" และปล่อยยอดจอง (ไม่ตัดสต็อก)
  const reject = async (sheetReason) => {
    if (submittingRef.current) return;
    setError('');
    const reason = (sheetReason ?? note).trim();
    const useSheet = sheetReason === undefined && isPhone();
    if (!reason && !useSheet) { setError(`กรุณาระบุเหตุผลที่ไม่อนุมัติจ่ายของใบเบิก ${request.request_no || ''}`); return; }
    if (items.some((item) => num(item.quantity_issued) > 0)) {
      setError('ใบเบิกนี้จ่ายวัสดุไปบางส่วนแล้ว ไม่สามารถไม่อนุมัติได้');
      return;
    }
    if (useSheet) { setAsking(true); return; }
    const requestNo = request.request_no || String(request.id).slice(0, 8);
    // แผงมือถือเป็นการยืนยันแล้ว ไม่ต้องถามซ้ำ
    if (sheetReason === undefined && !window.confirm(`ยืนยันไม่อนุมัติจ่ายของใบเบิก ${requestNo} หรือไม่?\n\nเหตุผล: ${reason}\n(ระบบจะไม่ตัดสต็อก และปล่อยยอดจองของใบเบิกนี้)`)) return;

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const { error: rpcError } = await supabase.rpc('reject_stock_request_issue', {
        p_request_id: request.id,
        p_reason: reason,
      });
      if (rpcError) throw rpcError;
      clearIssueDraft(request.id);
      onDone(`ไม่อนุมัติจ่ายของใบเบิก ${requestNo} แล้ว — ไม่มีการตัดสต็อก`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (loading) return <div className="empty-state">กำลังโหลดรายการวัสดุ…</div>;

  return (
    <div style={{ padding: '4px 0 8px' }}>
      {restored && (
        <div role="status" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 10, padding: 12, borderRadius: 12, border: '1px solid #fcd34d', background: '#fffbeb', color: '#78350f' }}>
          <span style={{ flex: '1 1 150px', fontWeight: 600 }}>เติมจำนวนที่กรอกค้างไว้ให้แล้ว กรุณาตรวจก่อนจ่าย</span>
          <button type="button" className="refresh-button" onClick={startOver} disabled={submitting}>เริ่มกรอกใหม่</button>
        </div>
      )}
      {pending.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 10 }}>
          <strong style={{ flex: '1 1 200px', color: short.length ? '#b45309' : '#047857' }}>
            {short.length ? `สต็อกไม่พอ ${short.length} จาก ${pending.length} รายการ` : `จ่ายครบได้ทั้ง ${pending.length} รายการ`}
          </strong>
          <button type="button" className="refresh-button" onClick={fillSuggested} disabled={submitting}>เติมตามที่จ่ายได้</button>
          <button type="button" className="refresh-button" onClick={() => editQty({})} disabled={submitting}>ล้างจำนวน</button>
        </div>
      )}
      {pending.length > 0 && <ScanButton label="สแกนหารายการ" onDetected={findScanned} style={{ marginBottom: 10 }} />}
      {scan && <p role="status" style={{ margin: '0 0 10px', fontWeight: 600, color: scan.itemId ? '#047857' : '#b45309' }}>{scan.text}</p>}
      <div className="table-wrap">
        <table className="parts-table stack-table issue-table">
          <thead><tr><th>รหัส / ชื่อวัสดุ</th><th>ขอเบิก</th><th>จ่ายแล้ว</th><th>ค้างจ่าย</th><th>พร้อมจ่าย</th><th>จ่ายครั้งนี้</th></tr></thead>
          <tbody>
            {rows.map(({ item, remaining, available, hasBalance }) => {
              const done = remaining <= 0;
              return (
                <tr key={item.id} className={scan?.itemId === item.id ? 'issue-scanned' : undefined}>
                  <td><strong>{item.part?.part_code || '—'}</strong> {item.part?.part_name || item.description || ''}</td>
                  <td data-label="ขอเบิก">{fmtQty(item.quantity_requested)} {item.part?.unit || ''}</td>
                  <td data-label="จ่ายแล้ว">{fmtQty(item.quantity_issued)}</td>
                  <td data-label="ค้างจ่าย">{fmtQty(remaining)}</td>
                  <td data-label="พร้อมจ่าย" style={{ color: !hasBalance || available < remaining ? '#b45309' : undefined }}>
                    <span>{hasBalance ? fmtQty(available) : 'ไม่พบยอดสต็อก'}
                      {hasBalance && !done && available < remaining && <small style={{ display: 'block' }}>ขาด {fmtQty(round(remaining - Math.max(0, available)))}</small>}
                    </span>
                  </td>
                  <td data-label="จ่ายครั้งนี้">
                    {done ? <span className="description">จ่ายครบแล้ว</span> : (
                      <input
                        id={`issue-qty-${item.id}`} type="number" min="0" step="any" inputMode="decimal"
                        className="search-input" style={{ width: 110 }}
                        value={qty[item.id] ?? ''} disabled={submitting || !hasBalance}
                        aria-label={`จำนวนจ่าย ${item.part?.part_code || ''}`}
                        onChange={(e) => editQty((cur) => ({ ...cur, [item.id]: e.target.value }))}
                      />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <label htmlFor={`issue-note-${request.id}`} style={{ display: 'block', marginTop: 18, fontWeight: 600 }}>
        หมายเหตุการจ่าย / เหตุผลที่ไม่อนุมัติจ่ายของ
      </label>
      <textarea
        id={`issue-note-${request.id}`}
        className="search-input"
        rows={3}
        value={note}
        onChange={(e) => { editedRef.current = true; setNote(e.target.value); }}
        placeholder="หากไม่อนุมัติจ่ายของ กรุณาระบุเหตุผล"
        disabled={submitting}
        style={{ width: '100%', marginTop: 8, boxSizing: 'border-box' }}
      />
      {error && <div className="error-message" role="alert" style={{ marginTop: 10 }}>{error}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
        <button type="button" className="btn-action btn-approve" onClick={submit} disabled={submitting}>
          {submitting ? 'กำลังบันทึก...' : 'อนุมัติจ่ายของและตัดสต็อก'}
        </button>
        <button type="button" className="btn-action btn-reject" onClick={() => reject()} disabled={submitting}>
          {submitting ? 'กำลังบันทึก...' : 'ไม่อนุมัติจ่ายของ'}
        </button>
        <button type="button" className="btn-action btn-cancel" onClick={() => { clearIssueDraft(request.id); onCancel(); }} disabled={submitting}>
          ยกเลิก
        </button>
      </div>
      {asking && (
        <ReasonSheet
          title={`ไม่อนุมัติจ่ายของ ${request.request_no || ''}`}
          message="ระบบจะไม่ตัดสต็อก และปล่อยยอดจองของใบเบิกนี้"
          suggestions={['สินค้าไม่พอ', 'เลือกวัสดุไม่ถูกต้อง', 'ข้อมูลงานไม่ครบ']}
          initialReason={note}
          required
          confirmLabel="ยืนยันไม่อนุมัติ"
          onConfirm={(reason) => { setAsking(false); editedRef.current = true; setNote(reason); reject(reason); }}
          onClose={() => setAsking(false)}
        />
      )}
    </div>
  );
}

export default function StoreIssuePage({ focusId = '', refreshKey = 0 }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [statusFilter, setStatusFilter] = useState('all');
  const [now] = useState(() => Date.now());
  const [expandedId, setExpandedId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: queryError } = await supabase
      .from('stock_requests')
      .select('id, request_no, status, created_at, submitted_at, warehouse_id, job_name, requester:profiles!stock_requests_requester_id_fkey(full_name), department:departments!stock_requests_department_id_fkey(name)')
      .in('status', ISSUABLE_STATUSES)
      .order('created_at', { ascending: true });
    if (queryError) {
      setError(queryError.message || 'ไม่สามารถโหลดรายการรอจ่ายได้');
      setRows([]);
    } else setRows(data || []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load, refreshKey]);

  useEffect(() => {
    if (focusId && rows.some((row) => row.id === focusId)) setExpandedId(focusId);
  }, [focusId, rows]);

  // มือถือ: หน้าโหลดใหม่ระหว่างกรอก → เปิดใบเดิม (ครั้งเดียว)
  const reopenedRef = useRef(false);
  useEffect(() => {
    if (reopenedRef.current || !rows.length) return;
    reopenedRef.current = true;
    if (focusId || !isPhone()) return;
    const index = rows.findIndex((row) => row.id === openIssueDraftId());
    if (index < 0) return;
    setPage(Math.floor(index / PAGE_SIZE));
    setExpandedId(rows[index].id);
  }, [focusId, rows]);

  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    const byStatus = statusFilter === 'all' ? rows : rows.filter((row) => row.status === statusFilter);
    if (!term) return byStatus;
    return byStatus.filter((row) => `${row.request_no || ''} ${row.id || ''} ${row.job_name || ''} ${row.requester?.full_name || ''} ${row.department?.name || ''} ${STATUS_LABELS[row.status] || row.status}`.toLocaleLowerCase().includes(term));
  }, [rows, search, statusFilter]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1); // จ่ายจนหน้าสุดท้ายว่าง ให้ถอยมาหน้าก่อน
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const statuses = [...new Set(rows.map((row) => row.status))];

  const handleDone = (text) => {
    setMessage(text);
    setExpandedId('');
    load();
  };

  return (
    <section className="parts-panel stock-request-history request-list-page">
      <RequestListStyle />

      <header className="request-list-header">
        <div>
          <h2 className="request-list-title">รายการรอจ่ายวัสดุ</h2>
          <p className="request-list-subtitle">ตรวจสอบและจ่ายวัสดุตามใบเบิกที่อนุมัติแล้ว (จ่ายบางส่วนได้)</p>
        </div>
        <button type="button" className="request-list-refresh" onClick={load} disabled={loading}>
          <span aria-hidden="true">↻</span>
          {loading ? 'กำลังโหลด...' : 'รีเฟรช'}
        </button>
      </header>

      <div className="request-list-toolbar">
        <label className="request-list-label">
          ค้นหาใบเบิก
          <input
            type="search"
            className="request-list-input"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            placeholder="เลขที่ใบเบิก ผู้เบิก แผนก หรืองาน"
            aria-label="ค้นหาใบเบิก"
          />
        </label>
      </div>

      {(statuses.length > 1 || statusFilter !== 'all') && (
        <div className="list-tools">
          {['all', ...statuses].map((status) => (
            <button key={status} type="button" className="chip" aria-pressed={statusFilter === status} onClick={() => { setStatusFilter(status); setPage(0); }}>
              {`${status === 'all' ? 'ทั้งหมด' : STATUS_LABELS[status] || status} ${status === 'all' ? rows.length : rows.filter((row) => row.status === status).length}`}
            </button>
          ))}
        </div>
      )}

      {message && <div role="status" style={{ margin: '0 0 12px', padding: 12, borderRadius: 10, background: '#ecfdf5', color: '#047857', fontSize: 14 }}>{message}</div>}
      {error && <div className="error-message" role="alert">โหลดข้อมูลไม่สำเร็จ: {error}</div>}

      <div className="request-list-count">
        <span>พบ <strong>{filtered.length.toLocaleString('th-TH')}</strong> ใบเบิก</span>
        <span>ทั้งหมด {rows.length.toLocaleString('th-TH')} ใบ</span>
      </div>

      {loading ? (
        <div className="request-list-empty">กำลังโหลดรายการ...</div>
      ) : visible.length === 0 ? (
        <div className="request-list-empty">
          <span className="request-list-empty-title">ไม่พบรายการรอจ่ายวัสดุ</span>
          {rows.length === 0 ? 'ไม่มีใบเบิกที่รอจ่ายวัสดุในตอนนี้' : 'ลองเปลี่ยนคำค้นหา'}
        </div>
      ) : (
        <div className="request-list-cards">
          {visible.map((row) => {
            const open = expandedId === row.id;
            const chip = STATUS_COLORS[row.status] || ['#f1f5f9', '#475569'];
            const toggle = () => { setMessage(''); if (open) closeIssueDraft(); setExpandedId(open ? '' : row.id); };
            return (
              <div key={row.id} style={{ display: 'grid', gap: 10, minWidth: 0 }}>
                <article
                  id={`request-${row.id}`}
                  {...clickable(toggle, {
                    label: `${open ? 'ปิด' : 'เปิดจ่ายวัสดุ'} ใบเบิก ${row.request_no || ''}`,
                    className: 'request-list-card',
                    role: 'button',
                  })}
                >
                  <div className="request-list-card-main request-list-card-main-inline">
                    <div className="request-list-card-content">
                      <div className="request-list-number-row">
                        <span className="request-list-number-button">
                          {row.request_no || `REQ-${String(row.id).slice(0, 8)}`}
                        </span>
                        <span className="request-list-status" style={{ color: chip[1], background: chip[0] }}>
                          <span className="request-list-status-dot" />
                          {STATUS_LABELS[row.status] || row.status}
                        </span>
                        {Math.floor((now - new Date(row.submitted_at || row.created_at).getTime()) / 86400000) > 0 && (
                          <span className="request-list-status" style={{ color: '#475569', background: '#f1f5f9' }}>
                            ส่งมาแล้ว {Math.floor((now - new Date(row.submitted_at || row.created_at).getTime()) / 86400000)} วัน
                          </span>
                        )}
                        <span className="request-list-inline-meta">
                          <span className="request-list-inline-meta-item">
                            <strong>ผู้ขอเบิก:</strong>
                            {row.requester?.full_name || '—'}
                          </span>
                          <span className="request-list-inline-meta-separator">·</span>
                          <span className="request-list-inline-meta-item">
                            <strong>แผนก:</strong>
                            {row.department?.name || '—'}
                          </span>
                          <span className="request-list-inline-meta-separator">·</span>
                          <span className="request-list-inline-meta-item">
                            <strong>งาน:</strong>
                            {row.job_name || '—'}
                          </span>
                          <span className="request-list-inline-meta-separator">·</span>
                          <span className="request-list-inline-meta-item">
                            <strong>วันที่ส่ง:</strong>
                            {fmtDate(row.submitted_at || row.created_at)}
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>
                  <button type="button" className="btn-action" onClick={toggle}>{open ? 'ปิด' : 'จ่ายวัสดุ'}</button>
                </article>
                {open && PHOTO_ATTACH_ENABLED && (
                  <div style={{ padding: '8px 14px 0' }}><PhotoGallery refType="stock_request" refId={row.id} /></div>
                )}
                {open && <IssuePanel request={row} onDone={handleDone} onCancel={() => setExpandedId('')} />}
              </div>
            );
          })}
        </div>
      )}
      {!loading && filtered.length > PAGE_SIZE && <div style={{ display:'flex', justifyContent:'center', alignItems:'center', gap:12, padding:14 }}>
        <button type="button" className="btn-action" disabled={currentPage===0} onClick={() => setPage(Math.max(0,currentPage-1))}>ก่อนหน้า</button>
        <span className="description">หน้า {currentPage+1} / {pages}</span>
        <button type="button" className="btn-action" disabled={currentPage>=pages-1} onClick={() => setPage(currentPage+1)}>ถัดไป</button>
      </div>}
    </section>
  );
}
