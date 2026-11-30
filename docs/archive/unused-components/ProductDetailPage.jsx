import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../../src/lib/core/supabase.js';
import Icon from '../../../src/components/common/Icon.jsx';
import { TYPE_LABELS } from '../../../src/components/stock/PartStockInfo.jsx';
import { buildLedger } from '../../../src/pages/warehouse/StockCardPage.jsx';
import { loadAllActiveParts, getCategoryCode } from '../../../src/lib/stock/parts.js';
import { STATUS_LABELS, STATUS_COLORS } from '../../../src/lib/core/constants.js';

/**
 * หน้ารายละเอียดสินค้า
 * - เลือกสินค้า (หรือเปิดจาก URL /product-detail/<part_id>)
 * - ยอดคงเหลือ / จอง / พร้อมเบิก / จุดสั่งซื้อ จาก stock_balances
 * - ความเคลื่อนไหวล่าสุดจาก stock_transactions
 * - ใบเบิกที่ยังค้างอยู่ที่มีสินค้านี้
 */
const num = (v) => Number(v || 0);
const fmt = (v) => num(v).toLocaleString('th-TH', { maximumFractionDigits: 3 });
const fmtDate = (v) => {
  const d = new Date(v);
  return !v || Number.isNaN(d.getTime())
    ? '-'
    : d.toLocaleString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });
};
const OPEN_STATUSES = [
  'pending_department', 'pending_final', 'pending_approval', 'approved',
  'pending_issue', 'waiting_stock', 'reserved', 'partially_issued',
];
const RECENT_LIMIT = 15;

export default function ProductDetailPage({ focusId, openPage }) {
  const [parts, setParts] = useState([]);
  const [partsLoading, setPartsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [partId, setPartId] = useState(focusId || '');
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    loadAllActiveParts()
      .then((data) => active && setParts(data))
      .catch((err) => active && setError(`โหลดรายการสินค้าไม่สำเร็จ: ${err?.message || err}`))
      .finally(() => active && setPartsLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const part = useMemo(() => parts.find((p) => String(p.id) === String(partId)) || null, [parts, partId]);

  const options = useMemo(() => {
    const text = search.trim().toLowerCase();
    const list = text
      ? parts.filter((p) => `${p.part_code} ${p.part_name}`.toLowerCase().includes(text))
      : parts;
    return list.slice(0, 200);
  }, [parts, search]);

  const load = useCallback(async (target) => {
    setLoading(true);
    setError('');
    try {
      const [balRes, whRes, txRes, itemRes] = await Promise.all([
        supabase.from('stock_balances').select('*').eq('part_id', target.id),
        supabase.from('warehouses').select('id, name'),
        supabase
          .from('stock_transactions')
          .select('*')
          .eq('part_id', target.id)
          .order('created_at', { ascending: false })
          .limit(RECENT_LIMIT),
        supabase.from('stock_request_items').select('request_id, quantity_requested').eq('part_id', target.id).limit(500),
      ]);
      if (balRes.error) throw balRes.error;

      const balances = balRes.data ?? [];
      const onHand = balances.reduce((s, b) => s + num(b.quantity_on_hand), 0);
      const reserved = balances.reduce((s, b) => s + num(b.quantity_reserved), 0);
      const whName = {};
      (whRes.data ?? []).forEach((w) => {
        whName[w.id] = w.name;
      });

      const txRows = txRes.error ? [] : txRes.data ?? [];
      const ledger = buildLedger(txRows, balances.length ? onHand : null).reverse();

      const userIds = [...new Set(txRows.map((r) => r.performed_by).filter(Boolean))];
      const names = {};
      if (userIds.length) {
        const { data } = await supabase.from('profiles').select('user_id, full_name').in('user_id', userIds);
        (data ?? []).forEach((p) => {
          names[p.user_id] = p.full_name || '';
        });
      }

      // ใบเบิกที่ยังค้างอยู่
      const qtyByRequest = {};
      (itemRes.error ? [] : itemRes.data ?? []).forEach((r) => {
        qtyByRequest[r.request_id] = (qtyByRequest[r.request_id] || 0) + num(r.quantity_requested);
      });
      const ids = Object.keys(qtyByRequest);
      let pending = [];
      for (let i = 0; i < ids.length; i += 150) {
        const { data } = await supabase
          .from('stock_requests')
          .select('id, request_no, status, created_at')
          .in('id', ids.slice(i, i + 150))
          .in('status', OPEN_STATUSES);
        pending = pending.concat(data ?? []);
      }
      pending.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

      setDetail({
        balances: balances.map((b) => ({ ...b, whName: whName[b.warehouse_id] || '' })),
        onHand,
        reserved,
        ledger,
        names,
        pending: pending.map((r) => ({ ...r, qty: qtyByRequest[r.id] })),
        hasBalance: balances.length > 0,
      });
    } catch (err) {
      console.error('Load product detail error:', err);
      setError(`โหลดรายละเอียดสินค้าไม่สำเร็จ: ${err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS'}`);
      setDetail(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
     
    if (part) load(part);
    else setDetail(null);
  }, [part, load]);

  const available = detail ? detail.onHand - detail.reserved : 0;
  const low = detail?.hasBalance && detail.onHand <= 0;

  return (
    <section className="parts-panel">
      <style>{`
        .pd-pick { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 16px; }
        .pd-pick input, .pd-pick select { padding: 9px 12px; border: 1px solid #cbd5e1; border-radius: 10px; font: inherit; min-width: 220px; }
        .pd-pick select { flex: 1; min-width: 280px; }
        .pd-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
        .pd-head h3 { margin: 0; }
        .pd-sub { color: #475569; font-size: 13px; margin-top: 2px; }
        .pd-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-bottom: 16px; }
        .pd-kpi { padding: 14px 16px; border: 1px solid #e2e8f0; border-radius: 12px; background: #fff; }
        .pd-kpi span { color: #475569; font-size: 13px; }
        .pd-kpi b { display: block; font-size: 26px; margin-top: 4px; }
        .pd-kpi.warn { background: #fff7ed; border-color: #fdba74; }
        .pd-grid { display: grid; grid-template-columns: minmax(0, 2fr) minmax(260px, 1fr); gap: 16px; }
        @media (max-width: 900px) { .pd-grid { grid-template-columns: 1fr; } }
        .pd-card { padding: 16px; border: 1px solid #e2e8f0; border-radius: 12px; background: #fff; overflow-x: auto; }
        .pd-card h4 { margin: 0 0 10px; font-size: 15px; }
        .pd-table { width: 100%; border-collapse: collapse; font-size: 14px; }
        .pd-table th { text-align: left; font-size: 12px; color: #475569; padding: 8px; border-bottom: 1px solid #e2e8f0; white-space: nowrap; }
        .pd-table td { padding: 9px 8px; border-bottom: 1px solid #f1f5f9; }
        .pd-in { color: #047857; font-weight: 600; } .pd-out { color: #b91c1c; font-weight: 600; }
        .pd-pill { display: inline-block; padding: 2px 10px; border-radius: 99px; font-size: 12px; font-weight: 600; }
        .pd-list { display: grid; gap: 8px; }
        .pd-list a { color: #1d4ed8; cursor: pointer; text-decoration: underline; background: none; border: 0; padding: 0; font: inherit; text-align: left; }
      `}</style>

      <div className="parts-heading">
        <div>
          <h3>รายละเอียดสินค้า</h3>
          <p className="description">ดูยอดคงเหลือ ความเคลื่อนไหว และใบเบิกที่ค้างอยู่ของสินค้าแต่ละรายการ</p>
        </div>
      </div>

      {error && <p className="error-message">{error}</p>}

      <div className="pd-pick">
        <input
          type="search"
          placeholder="ค้นหารหัส/ชื่อสินค้า"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="ค้นหาสินค้า"
        />
        <select value={partId} onChange={(e) => setPartId(e.target.value)} disabled={partsLoading} aria-label="เลือกสินค้า">
          <option value="">{partsLoading ? 'กำลังโหลด...' : '-- เลือกสินค้า --'}</option>
          {part && !options.some((p) => p.id === part.id) && (
            <option value={part.id}>{part.part_code} {part.part_name}</option>
          )}
          {options.map((p) => (
            <option key={p.id} value={p.id}>{p.part_code} {p.part_name}</option>
          ))}
        </select>
      </div>

      {!part && !partsLoading && <p className="empty-state">เลือกสินค้าเพื่อดูรายละเอียด</p>}
      {part && loading && <p className="empty-state">กำลังโหลด...</p>}

      {part && detail && !loading && (
        <>
          <div className="pd-head">
            <div>
              <h3>{part.part_name}</h3>
              <div className="pd-sub">
                รหัส {part.part_code}
                {getCategoryCode(part) ? ` · ประเภท ${getCategoryCode(part)}` : ''}
                {part.unit ? ` · หน่วย ${part.unit}` : ''}
              </div>
            </div>
            <button type="button" className="refresh-button" onClick={() => openPage?.('stock-card')}>
              <Icon name="book-open" size={15} /> ไปหน้าสต็อคการ์ด
            </button>
          </div>

          <div className="pd-kpis">
            <div className={`pd-kpi ${low ? 'warn' : ''}`}>
              <span>คงเหลือในคลัง</span>
              <b>{detail.hasBalance ? `${fmt(detail.onHand)} ${part.unit || ''}` : '-'}</b>
              {low && <span>สินค้าหมด</span>}
            </div>
            <div className="pd-kpi"><span>จองไว้</span><b>{fmt(detail.reserved)} {part.unit || ''}</b></div>
            <div className="pd-kpi"><span>พร้อมเบิก</span><b>{detail.hasBalance ? `${fmt(available)} ${part.unit || ''}` : '-'}</b></div>
          </div>

          <div className="pd-grid">
            <div className="pd-card">
              <h4>ความเคลื่อนไหวล่าสุด ({RECENT_LIMIT} รายการ)</h4>
              {detail.ledger.length === 0 ? (
                <p className="empty-state">ยังไม่มีความเคลื่อนไหว</p>
              ) : (
                <table className="pd-table">
                  <thead>
                    <tr><th>วันที่</th><th>รายการ</th><th>เอกสาร</th><th>จำนวน</th><th>คงเหลือ</th><th>ผู้ทำรายการ</th></tr>
                  </thead>
                  <tbody>
                    {detail.ledger.map((r) => (
                      <tr key={r.id || `${r.created_at}-${r.reference_no}`}>
                        <td>{fmtDate(r.created_at)}</td>
                        <td>{TYPE_LABELS[r.transaction_type] || (r.delta < 0 ? 'ตัดสต็อก' : 'เพิ่มสต็อก')}</td>
                        <td>{r.reference_no || '-'}</td>
                        <td className={r.delta < 0 ? 'pd-out' : 'pd-in'}>{r.delta > 0 ? '+' : ''}{fmt(r.delta)}</td>
                        <td>{fmt(r.balanceAfter)}</td>
                        <td>{detail.names[r.performed_by] || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
              <div className="pd-card">
                <h4>ยอดแยกตามคลัง</h4>
                {detail.balances.length === 0 ? (
                  <p className="empty-state">ไม่มีข้อมูลยอดคงเหลือ</p>
                ) : (
                  <div className="pd-list">
                    {detail.balances.map((b) => (
                      <div key={b.id || b.warehouse_id}>
                        {b.whName || 'คลัง'}: <b>{fmt(b.quantity_on_hand)}</b> (จอง {fmt(b.quantity_reserved)})
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pd-card">
                <h4>ใบเบิกที่ค้างอยู่</h4>
                {detail.pending.length === 0 ? (
                  <p className="empty-state">ไม่มีใบเบิกค้าง</p>
                ) : (
                  <div className="pd-list">
                    {detail.pending.slice(0, 10).map((r) => {
                      const [bg, color] = STATUS_COLORS[r.status] || ['#f1f5f9', '#475569'];
                      return (
                        <div key={r.id}>
                          <button type="button" className="pd-list-link" style={{ all: 'unset', cursor: 'pointer', color: '#1d4ed8', textDecoration: 'underline' }} onClick={() => openPage?.('requests', r.id)}>
                            {r.request_no}
                          </button>{' '}
                          <span className="pd-pill" style={{ background: bg, color }}>{STATUS_LABELS[r.status] || r.status}</span>{' '}
                          <span className="pd-sub">{fmt(r.qty)} {part.unit || ''}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
