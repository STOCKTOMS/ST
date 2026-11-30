import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { clickable } from '../../lib/core/clickable.js';
import { loadAllActiveParts, getCategoryCode } from '../../lib/stock/parts.js';
import { loadUsageSince, summarizeUsage, reorderPoint, suggestedQty, daysLeft, forecastText } from '../../lib/stock/forecast.js';
import { notify } from '../../lib/core/toast.js';
import { exportRowsToXlsx } from '../../lib/export/excel.js';
import { ScanButton } from '../../components/stock/BarcodeScanner.jsx';

/**
 * พยากรณ์วันหมด + จุดสั่งซื้อ (Reorder point) + สร้างใบขอซื้อ
 * - ใช้ประวัติการเบิกย้อนหลังคำนวณค่าเฉลี่ยต่อวัน
 * - สินค้าที่ต่ำกว่าจุดสั่งซื้อ ติ๊กเลือกแล้วกด "สร้างใบขอซื้อ" -> purchase_requests (ดู migration)
 */
const num = (v) => Number(v || 0);
const fmt = (v) => num(v).toLocaleString('th-TH', { maximumFractionDigits: 1 });
const BATCH = 1000;

async function loadBalancesSum() {
  const sums = new Map();
  for (let from = 0; from < 50000; from += BATCH) {
    const { data, error } = await supabase.from('stock_balances').select('part_id, quantity_on_hand, quantity_reserved').range(from, from + BATCH - 1);
    if (error) throw error;
    for (const b of data ?? []) {
      const c = sums.get(b.part_id) || { onHand: 0, reserved: 0 };
      c.onHand += num(b.quantity_on_hand);
      c.reserved += num(b.quantity_reserved);
      sums.set(b.part_id, c);
    }
    if ((data ?? []).length < BATCH) break;
  }
  return sums;
}

export default function ForecastPage({ openPage }) {
  const [parts, setParts] = useState([]);
  const [balances, setBalances] = useState(new Map());
  const [usageRows, setUsageRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [windowDays, setWindowDays] = useState(60);
  const [leadTime, setLeadTime] = useState(7);
  const [safety, setSafety] = useState(7);
  const [cover, setCover] = useState(30);
  const [onlyReorder, setOnlyReorder] = useState(true);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [saving, setSaving] = useState(false);
  const [loadedAt, setLoadedAt] = useState(() => Date.now());

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [p, b, u] = await Promise.all([
        loadAllActiveParts(),
        loadBalancesSum(),
        loadUsageSince(windowDays),
      ]);
      setParts(p);
      setBalances(b);
      setUsageRows(u);
      setLoadedAt(Date.now());
    } catch (err) {
      setError(`โหลดข้อมูลไม่สำเร็จ: ${err?.message || err}`);
    } finally {
      setLoading(false);
    }
  }, [windowDays]);

  useEffect(() => {
    load();
  }, [load]);

  const rows = useMemo(() => {
    const cutoff = loadedAt - windowDays * 86400000;
    const usage = summarizeUsage(usageRows.filter((r) => new Date(r.created_at).getTime() >= cutoff), windowDays);
    return parts.map((p) => {
      const bal = balances.get(p.id) || { onHand: 0, reserved: 0 };
      const u = usage.get(p.id);
      const avgDaily = u?.avgDaily || 0;
      const rop = reorderPoint({ avgDaily, minStock: p.min_stock, leadTimeDays: leadTime, safetyDays: safety });
      const available = bal.onHand - bal.reserved;
      const need = rop > 0 && available <= rop;
      return {
        id: p.id, part_code: p.part_code, part_name: p.part_name, unit: p.unit, category: getCategoryCode(p),
        onHand: bal.onHand, reserved: bal.reserved, available, avgDaily, rop, need,
        left: daysLeft(available, avgDaily),
        qty: need ? Math.max(1, suggestedQty({ avgDaily, onHand: available, rop, coverDays: cover })) : 0,
        text: forecastText(available, avgDaily, p.unit || ''),
      };
    });
  }, [parts, balances, usageRows, windowDays, leadTime, safety, cover, loadedAt]);

  const visible = useMemo(() => {
    const t = search.trim().toLowerCase();
    return rows
      .filter((r) => (!onlyReorder || r.need) && (!t || `${r.part_code} ${r.part_name}`.toLowerCase().includes(t)))
      .sort((a, b) => (a.left ?? 9999) - (b.left ?? 9999))
      .slice(0, 500);
  }, [rows, onlyReorder, search]);

  const toggle = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function createPurchaseRequest() {
    const items = rows.filter((r) => selected.has(r.id) && r.qty > 0);
    if (!items.length) { setError('กรุณาเลือกสินค้าที่ต้องการสั่งซื้อ'); return; }
    if (!window.confirm(`สร้างใบขอซื้อ ${items.length} รายการ?`)) return;
    setSaving(true);
    setError('');
    try {
      const { data, error: err } = await supabase.rpc('create_purchase_request', {
        p_items: items.map((r) => ({ part_id: r.id, quantity: Math.ceil(r.qty), note: r.text })),
        p_note: `สร้างจากจุดสั่งซื้ออัตโนมัติ (lead ${leadTime} วัน, สำรอง ${safety} วัน, ครอบคลุม ${cover} วัน)`,
      });
      if (err) throw err;
      notify.success(`สร้างใบขอซื้อแล้ว ${data?.pr_no || ''}`);
      setSelected(new Set());
    } catch (err) {
      setError(`สร้างใบขอซื้อไม่สำเร็จ: ${err?.message || err} (ต้องรัน migration 20261107_upgrade_pack.sql ก่อน)`);
    } finally {
      setSaving(false);
    }
  }

  async function exportXlsx() {
    await exportRowsToXlsx('reorder-forecast', 'พยากรณ์', [
      ['รหัส', 'ชื่อสินค้า', 'ประเภท', 'หน่วย', 'คงเหลือ', 'จอง', 'พร้อมเบิก', 'ใช้เฉลี่ย/วัน', 'หมดใน (วัน)', 'จุดสั่งซื้อ', 'ควรสั่ง'],
      ...visible.map((r) => [r.part_code, r.part_name, r.category, r.unit || '', r.onHand, r.reserved, r.available, Number(r.avgDaily.toFixed(2)), r.left ?? '', r.rop, Math.ceil(r.qty)]),
    ]);
  }

  return (
    <section className="parts-panel">
      <style>{`
        .fc-controls { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 12px; }
        .fc-controls label { display: grid; gap: 4px; font-size: 12px; font-weight: 700; color: #3b5273; }
        .fc-controls input, .fc-controls select { min-height: 40px; padding: 6px 10px; border: 1.5px solid #c9d7e8; border-radius: 10px; font: inherit; }
        .fc-pill { padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; }
        .fc-pill.red { background: #fef2f2; color: #b91c1c; } .fc-pill.amber { background: #fffbeb; color: #92400e; } .fc-pill.green { background: #ecfdf5; color: #047857; } .fc-pill.gray { background: #f1f5f9; color: #475569; }
        .fc-bar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 10px 0; }
      `}</style>
      <div className="parts-heading">
        <div>
          <h3>พยากรณ์สต็อกและจุดสั่งซื้อ</h3>
          <p className="description">คำนวณจากประวัติการเบิกจริง: ใช้เฉลี่ยต่อวัน → จะหมดในอีกกี่วัน → ควรสั่งเท่าไหร่</p>
        </div>
      </div>
      {error && <p className="error-message" role="alert">{error}</p>}

      <div className="fc-controls">
        <label>ดูย้อนหลัง (วัน)<select value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value))}>{[30, 60, 90].map((d) => <option key={d} value={d}>{d}</option>)}</select></label>
        <label>Lead time (วัน)<input type="number" min="0" value={leadTime} onChange={(e) => setLeadTime(Number(e.target.value) || 0)} /></label>
        <label>วันสำรอง<input type="number" min="0" value={safety} onChange={(e) => setSafety(Number(e.target.value) || 0)} /></label>
        <label>สั่งให้พอใช้ (วัน)<input type="number" min="1" value={cover} onChange={(e) => setCover(Number(e.target.value) || 1)} /></label>
      </div>

      <div className="fc-bar">
        <input type="search" className="search-input" style={{ flex: 1, minWidth: 160 }} placeholder="ค้นหารหัสหรือชื่อสินค้า" value={search} onChange={(e) => setSearch(e.target.value)} />
        <ScanButton onDetected={(code) => setSearch(code)} />
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 14 }}>
          <input type="checkbox" checked={onlyReorder} onChange={(e) => setOnlyReorder(e.target.checked)} /> เฉพาะที่ถึงจุดสั่งซื้อ ({rows.filter((r) => r.need).length})
        </label>
        <button type="button" className="refresh-button" onClick={exportXlsx} disabled={!visible.length}>ส่งออก Excel</button>
        <button type="button" className="refresh-button" onClick={createPurchaseRequest} disabled={saving || selected.size === 0}>{saving ? 'กำลังสร้าง...' : `สร้างใบขอซื้อ (${selected.size})`}</button>
      </div>

      {loading ? <p className="empty-state">กำลังคำนวณ...</p> : visible.length === 0 ? <p className="empty-state">ไม่มีสินค้าที่ถึงจุดสั่งซื้อ</p> : (
        <div className="table-wrap">
          <table className="parts-table">
            <thead><tr><th /><th>รหัส</th><th>ชื่อสินค้า</th><th className="num">พร้อมเบิก</th><th className="num">ใช้/วัน</th><th>พยากรณ์</th><th className="num">จุดสั่งซื้อ</th><th className="num">ควรสั่ง</th><th /></tr></thead>
            <tbody>
              {visible.map((r) => {
                const tone = r.available <= 0 ? 'red' : r.left == null ? 'gray' : r.left <= leadTime ? 'red' : r.left <= leadTime + safety ? 'amber' : 'green';
                return (
                  <tr key={r.id} {...clickable(() => openPage?.('stock-card', r.id), { role: null, label: `ดูสต็อคการ์ด ${r.part_code}` })}>
                    <td><input type="checkbox" checked={selected.has(r.id)} disabled={r.qty <= 0} onChange={() => toggle(r.id)} aria-label={`เลือก ${r.part_code}`} /></td>
                    <td>{r.part_code}</td><td>{r.part_name}</td>
                    <td className="num"><b>{fmt(r.available)}</b> {r.unit}</td>
                    <td className="num">{fmt(r.avgDaily)}</td>
                    <td><span className={`fc-pill ${tone}`}>{r.left == null ? 'ไม่มีข้อมูลการใช้' : r.available <= 0 ? 'หมดแล้ว' : `หมดใน ${r.left} วัน`}</span><div style={{ fontSize: 12, color: '#667487' }}>{r.text}</div></td>
                    <td className="num">{fmt(r.rop)}</td>
                    <td className="num"><b>{r.qty > 0 ? Math.ceil(r.qty).toLocaleString('th-TH') : '-'}</b></td>
                    <td><button className="refresh-button btn-sm" type="button" onClick={() => openPage?.('stock-card', r.id)}>การ์ด</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
