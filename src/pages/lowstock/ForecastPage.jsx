import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { clickable } from '../../lib/core/clickable.js';
import { loadAllActiveParts, getCategoryCode } from '../../lib/stock/parts.js';
import { matchesPart } from '../../lib/stock/partSearch.js';
import { fetchAllRows } from '../../lib/core/fetchAll.js';
import {
  loadUsageSince, summarizeUsageRobust, backtestForecast, detectUnusualUsage,
  reorderPoint, suggestedQty, daysLeft, forecastText,
} from '../../lib/stock/forecast.js';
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
  // strict: ถ้ายอดคงเหลือเกิน 50,000 แถว ให้หยุดพร้อมแจ้ง แทนการคำนวณจุดสั่งซื้อจากยอดที่อ่านไม่ครบ
  const rows = await fetchAllRows(
    (from, to, withCount) => supabase
      .from('stock_balances')
      .select('part_id, quantity_on_hand, quantity_reserved', withCount ? { count: 'exact' } : undefined)
      .order('part_id').order('warehouse_id').order('location_id')
      .range(from, to),
    { pageSize: BATCH, maxRows: 50000, strict: true }
  );
  const sums = new Map();
  for (const b of rows) {
    const c = sums.get(b.part_id) || { onHand: 0, reserved: 0 };
    c.onHand += num(b.quantity_on_hand);
    c.reserved += num(b.quantity_reserved);
    sums.set(b.part_id, c);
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
  // robust = ตัดงานใหญ่ครั้งเดียวที่สูงผิดปกติออกและถ่วงน้ำหนักช่วงล่าสุด (แนะนำ) / plain = เฉลี่ยเรียบทั้งช่วงแบบเดิม
  const [method, setMethod] = useState('robust');
  const [leadTime, setLeadTime] = useState(7);
  const [safety, setSafety] = useState(7);
  const [cover, setCover] = useState(30);
  const [onlyReorder, setOnlyReorder] = useState(true);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [saving, setSaving] = useState(false);
  const [loadedAt, setLoadedAt] = useState(() => Date.now());
  const loadSeq = useRef(0); // เลขคำขอล่าสุด: เปลี่ยนช่วงดูย้อนหลังเร็ว ๆ แล้วคำตอบเก่ามาช้ากว่า ต้องไม่เขียนทับข้อมูลของช่วงที่เลือกล่าสุด

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoading(true);
    setError('');
    try {
      const [p, b, u] = await Promise.all([
        loadAllActiveParts(),
        loadBalancesSum(),
        loadUsageSince(windowDays),
      ]);
      if (seq !== loadSeq.current) return;
      setParts(p);
      setBalances(b);
      setUsageRows(u);
      setLoadedAt(Date.now());
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setError(`โหลดข้อมูลไม่สำเร็จ: ${err?.message || err}`);
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [windowDays]);

  useEffect(() => {
    load();
  }, [load]);

  const rows = useMemo(() => {
    const cutoff = loadedAt - windowDays * 86400000;
    const usage = summarizeUsageRobust(usageRows.filter((r) => new Date(r.created_at).getTime() >= cutoff), windowDays, loadedAt);
    return parts.map((p) => {
      const bal = balances.get(p.id) || { onHand: 0, reserved: 0 };
      const u = usage.get(p.id);
      const avgDaily = (method === 'robust' ? u?.avgDaily : u?.plainAvgDaily) || 0;
      const rop = reorderPoint({ avgDaily, minStock: p.min_stock, leadTimeDays: leadTime, safetyDays: safety });
      const available = bal.onHand - bal.reserved;
      const need = rop > 0 && available <= rop;
      return {
        id: p.id, part_code: p.part_code, part_name: p.part_name, unit: p.unit, category: getCategoryCode(p),
        onHand: bal.onHand, reserved: bal.reserved, available, avgDaily, rop, need,
        spike: Boolean(u?.spike), confidence: u?.confidence || null,
        left: daysLeft(available, avgDaily),
        qty: need ? Math.max(1, suggestedQty({ avgDaily, onHand: available, rop, coverDays: cover })) : 0,
        text: forecastText(available, avgDaily, p.unit || ''),
      };
    });
  }, [parts, balances, usageRows, windowDays, leadTime, safety, cover, loadedAt, method]);

  // ทดสอบย้อนหลังกับข้อมูลจริงของคุณ (ต้องดูย้อนหลังตั้งแต่ 60 วัน): วิธีใหม่ vs เฉลี่ยเรียบเดิม
  const backtest = useMemo(() => backtestForecast(usageRows, windowDays, { now: loadedAt }), [usageRows, windowDays, loadedAt]);

  // สินค้าที่ 7 วันล่าสุดถูกเบิกสูงผิดปกติเมื่อเทียบกับรายสัปดาห์ก่อนหน้า
  const unusual = useMemo(() => {
    const byId = new Map(parts.map((p) => [p.id, p]));
    const baselineWeeks = Math.max(3, Math.floor((windowDays - 7) / 7));
    return detectUnusualUsage(usageRows, { now: loadedAt, baselineWeeks })
      .map((u) => ({ ...u, part: byId.get(u.part_id) }))
      .filter((u) => u.part)
      .slice(0, 20);
  }, [usageRows, parts, windowDays, loadedAt]);

  const visible = useMemo(() => {
    return rows
      .filter((r) => (!onlyReorder || r.need) && matchesPart(r, search))
      .sort((a, b) => (a.available <= 0 ? -1 : a.left ?? 9999) - (b.available <= 0 ? -1 : b.left ?? 9999)) // หมดแล้วขึ้นก่อน (แม้ไม่มีประวัติการเบิก)
      .slice(0, 500);
  }, [rows, onlyReorder, search]);

  // นับเฉพาะรายการที่เลือกไว้และยังต้องสั่งอยู่ (ปรับค่าแล้วบางตัวอาจไม่ต้องสั่งแล้ว) ให้ตัวนับตรงกับสิ่งที่จะส่งจริง
  const selectedCount = useMemo(() => rows.filter((r) => selected.has(r.id) && r.qty > 0).length, [rows, selected]);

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
    try {
      await exportRowsToXlsx('reorder-forecast', 'พยากรณ์', [
      ['รหัส', 'ชื่อสินค้า', 'ประเภท', 'หน่วย', 'คงเหลือ', 'จอง', 'พร้อมเบิก', 'ใช้เฉลี่ย/วัน', 'หมดใน (วัน)', 'จุดสั่งซื้อ', 'ควรสั่ง'],
      ...visible.map((r) => [r.part_code, r.part_name, r.category, r.unit || '', r.onHand, r.reserved, r.available, Number(r.avgDaily.toFixed(2)), r.left ?? '', r.rop, Math.ceil(r.qty)]),
      ]);
    } catch (err) {
      setError(err?.message || 'ดาวน์โหลด Excel ไม่สำเร็จ');
    }
  }

  return (
    <section className="parts-panel">
      <style>{`
        .fc-controls { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 12px; }
        .fc-pill { padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; }
        .fc-pill.red { background: #fef2f2; color: #b91c1c; } .fc-pill.amber { background: #fffbeb; color: #92400e; } .fc-pill.green { background: #ecfdf5; color: #047857; } .fc-pill.gray { background: #f1f5f9; color: #475569; }
        .fc-bar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 10px 0; }
        .fc-note { margin: 0 0 10px; padding: 8px 12px; border-radius: 10px; background: #f1f6fb; color: #2f5d8f; font-size: 13px; }
        .fc-unusual { margin: 0 0 12px; border: 1px solid #fde68a; background: #fffbeb; border-radius: 12px; padding: 8px 12px; }
        .fc-unusual summary { cursor: pointer; font-weight: 700; color: #92400e; }
        .fc-unusual ul { list-style: none; margin: 8px 0 2px; padding: 0; display: grid; gap: 6px; }
        .fc-unusual li { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 13px; color: #44403c; }
        .fc-tag { font-size: 11px; color: #92400e; background: #fffbeb; border: 1px solid #fde68a; border-radius: 999px; padding: 0 8px; margin-left: 6px; }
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
        <label>วิธีคำนวณการใช้<select value={method} onChange={(e) => setMethod(e.target.value)}><option value="robust">แนะนำ (ตัดค่าสูงผิดปกติ)</option><option value="plain">เฉลี่ยเรียบแบบเดิม</option></select></label>
        <label>Lead time (วัน)<input type="number" inputMode="numeric" min="0" value={leadTime} onChange={(e) => setLeadTime(Math.max(0, Number(e.target.value) || 0))} /></label>
        <label>วันสำรอง<input type="number" inputMode="numeric" min="0" value={safety} onChange={(e) => setSafety(Math.max(0, Number(e.target.value) || 0))} /></label>
        <label>สั่งให้พอใช้ (วัน)<input type="number" inputMode="numeric" min="1" value={cover} onChange={(e) => setCover(Math.max(1, Number(e.target.value) || 1))} /></label>
      </div>

      {!loading && backtest && (
        <p className="fc-note">
          ทดสอบย้อนหลังกับข้อมูลจริง ({backtest.parts.toLocaleString('th-TH')} รายการ): พยากรณ์ 14 วันล่าสุดด้วยข้อมูลก่อนหน้านั้น แล้วเทียบกับที่เบิกจริง —
          วิธีแนะนำคลาดเคลื่อน {Math.round(backtest.wapeNew * 100)}% เทียบกับเฉลี่ยเรียบเดิม {Math.round(backtest.wapeOld * 100)}%
          {backtest.improvement > 0.02
            ? ` (แม่นขึ้น ${Math.round(backtest.improvement * 100)}%)`
            : backtest.improvement < -0.02
              ? ' (ช่วงนี้ไม่ดีกว่าเดิม ลองเลือก "เฉลี่ยเรียบแบบเดิม" เทียบดู)'
              : ' (ใกล้เคียงกัน)'}
        </p>
      )}

      {!loading && unusual.length > 0 && (
        <details className="fc-unusual">
          <summary>เบิกสูงผิดปกติใน 7 วันล่าสุด ({unusual.length} รายการ)</summary>
          <ul>
            {unusual.map((u) => (
              <li key={u.part_id}>
                <b>{u.part.part_code}</b> {u.part.part_name}
                <span>เบิก {fmt(u.recent)} {u.part.unit || ''} (ปกติ ~{fmt(u.weeklyMean)}/สัปดาห์{Number.isFinite(u.ratio) ? ` · ${u.ratio.toLocaleString('th-TH', { maximumFractionDigits: 1 })} เท่า` : ''})</span>
                <button type="button" className="refresh-button btn-sm" onClick={() => openPage?.('stock-card', u.part_id)}>ดูการ์ด</button>
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="fc-bar">
        <input type="search" className="search-input" style={{ flex: 1, minWidth: 160 }} placeholder="ค้นหารหัสหรือชื่อสินค้า" value={search} onChange={(e) => setSearch(e.target.value)} />
        <ScanButton onDetected={(code) => setSearch(code)} />
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 14 }}>
          <input type="checkbox" checked={onlyReorder} onChange={(e) => setOnlyReorder(e.target.checked)} /> เฉพาะที่ถึงจุดสั่งซื้อ ({rows.filter((r) => r.need).length})
        </label>
        <button type="button" className="refresh-button" onClick={exportXlsx} disabled={!visible.length}>ส่งออก Excel</button>
        <button type="button" className="btn btn-primary" onClick={createPurchaseRequest} disabled={saving || selectedCount === 0}>{saving ? 'กำลังสร้าง...' : `สร้างใบขอซื้อ (${selectedCount})`}</button>
      </div>

      {loading ? <p className="empty-state">กำลังคำนวณ...</p> : visible.length === 0 ? <p className="empty-state">ไม่มีสินค้าที่ถึงจุดสั่งซื้อ</p> : (
        <div className="table-wrap table-wrap-sticky">
          <table className="parts-table stack-table fc-table">
            <thead><tr><th /><th>รหัส</th><th>ชื่อสินค้า</th><th className="num">พร้อมเบิก</th><th className="num">ใช้/วัน</th><th>พยากรณ์</th><th className="num">จุดสั่งซื้อ</th><th className="num">ควรสั่ง</th><th /></tr></thead>
            <tbody>
              {visible.map((r) => {
                const tone = r.available <= 0 ? 'red' : r.left == null ? 'gray' : r.left <= leadTime ? 'red' : r.left <= leadTime + safety ? 'amber' : 'green';
                return (
                  <tr key={r.id} {...clickable(() => openPage?.('stock-card', r.id), { role: null, label: `ดูสต็อคการ์ด ${r.part_code}` })}>
                    <td data-label="เลือก"><input type="checkbox" checked={selected.has(r.id)} disabled={r.qty <= 0} onChange={() => toggle(r.id)} aria-label={`เลือก ${r.part_code}`} /></td>
                    <td data-label="รหัส">{r.part_code}</td><td data-label="ชื่อสินค้า">{r.part_name}</td>
                    <td data-label="พร้อมเบิก" className="num"><b>{fmt(r.available)}</b> {r.unit}</td>
                    <td data-label="ใช้/วัน" className="num">{fmt(r.avgDaily)}</td>
                    <td data-label="พยากรณ์"><div><span className={`fc-pill ${tone}`}>{r.available <= 0 ? 'หมดแล้ว' : r.left == null ? 'ไม่มีข้อมูลการใช้' : `หมดใน ${r.left} วัน`}</span><div style={{ fontSize: 12, color: '#667487' }}>{r.text}{method === 'robust' && r.spike && <span className="fc-tag" title="มีสัปดาห์ที่เบิกสูงผิดปกติ ระบบตัดส่วนเกินออกก่อนคำนวณ">ตัดค่าสูงผิดปกติ</span>}{r.confidence === 'low' && r.avgDaily > 0 && <span className="fc-tag" title="มีรายการเบิกน้อยกว่า 3 ครั้งในช่วงที่ดู ค่าพยากรณ์ยังไม่แน่นอน">ข้อมูลน้อย</span>}</div></div></td>
                    <td data-label="จุดสั่งซื้อ" className="num">{fmt(r.rop)}</td>
                    <td data-label="ควรสั่ง" className="num"><b>{r.qty > 0 ? Math.ceil(r.qty).toLocaleString('th-TH') : '-'}</b></td>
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
