import { useIsMobile } from '../../components/layout/MobileMenu.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { loadAllActiveParts, getCategoryCode } from '../../lib/stock/parts.js';
import { matchesPart } from '../../lib/stock/partSearch.js';
import { notify } from '../../lib/core/toast.js';
import { exportRowsToXlsx } from '../../lib/export/excel.js';
import { ScanButton } from '../../components/stock/BarcodeScanner.jsx';
import { countNote } from '../../lib/stock/stockCards.js';

/**
 * นับสต็อกประจำงวด (Cycle count) ผ่านมือถือ
 * 1) เลือกคลัง (และประเภทหลักถ้าต้องการนับเป็นโซน)  2) สแกน/ค้นหาสินค้า -> กรอกจำนวนที่นับได้
 * 3) ดูสรุปส่วนต่าง  4) ยืนยันผลนับ (เรียก adjust_stock ทุกรายการที่นับ รวมรายการที่ยอดตรง)
 * ทุกรายการที่ยืนยันจะขึ้นในสต็อคการ์ดเป็นแถว: รายการ = ข้อความที่ตั้งไว้, เลขที่อ้างอิง = ที่ตั้งไว้,
 *   รับเข้า/จ่ายออก = N/A, คงเหลือ = จำนวนที่นับได้, หมายเหตุ = N/A (ดู markCountRow ใน stockCards.js)
 * ข้อมูลที่นับค้างไว้เก็บในเครื่อง (localStorage) กันเน็ตหลุด/ปิดหน้า
 */
const num = (v) => Number(v || 0);
const fmt = (v) => num(v).toLocaleString('th-TH', { maximumFractionDigits: 3 });
const storeKey = (wh) => `toms-cycle-count:${wh}`;
const LABELS_KEY = 'toms-cycle-count-labels';
const SESSION_KEY = 'toms-cycle-count-session'; // คลัง/วันที่/โซนที่นับค้างไว้ (ใช้บนมือถือ)
const SESSION_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
const DEFAULT_LABEL = 'Annual Assesment (Sudarath)';
const DEFAULT_REF = 'Stock List';
function readLabels() {
  try { return JSON.parse(localStorage.getItem(LABELS_KEY) || 'null') || {}; } catch { return {}; }
}
const uid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `cc-${Date.now()}-${Math.random().toString(16).slice(2)}`);

function readDraft(wh) {
  try { return JSON.parse(localStorage.getItem(storeKey(wh)) || 'null'); } catch { return null; }
}

function readSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    return s && Date.now() - s.savedAt < SESSION_MAX_AGE_MS ? s : null;
  } catch { return null; }
}

// กด Enter/ถัดไป บนแป้นตัวเลข → ไปช่องนับของรายการถัดไป (รายการสุดท้าย = ปิดแป้นพิมพ์)
function focusNext(event) {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  const inputs = [...document.querySelectorAll('.cc-item input')];
  const next = inputs[inputs.indexOf(event.currentTarget) + 1];
  if (next) next.focus();
  else event.currentTarget.blur();
}

export default function CycleCountPage({ openPage }) {
  const mobile = useIsMobile();
  const [parts, setParts] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [warehouseId, setWarehouseId] = useState('');
  const [system, setSystem] = useState(new Map()); // part_id -> ยอดในระบบ
  const [systemFor, setSystemFor] = useState(''); // คลังที่ยอดใน system เป็นของ (ว่าง = ยังไม่ทราบ/โหลดไม่สำเร็จ)
  const systemSeq = useRef(0);
  const [counts, setCounts] = useState({}); // part_id -> { qty, key }
  // ข้อความที่จะขึ้นในสต็อคการ์ด (ช่อง รายการ / เลขที่อ้างอิง) — จำค่าล่าสุดไว้ในเครื่อง
  const [listLabel, setListLabel] = useState(() => readLabels().label ?? DEFAULT_LABEL);
  const [refNo, setRefNo] = useState(() => readLabels().ref ?? DEFAULT_REF);
  const [countDate, setCountDate] = useState(() => new Date().toLocaleDateString('en-CA')); // YYYY-MM-DD ตามเวลาเครื่อง
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [onlyCounted, setOnlyCounted] = useState(false); // มือถือ: ดูเฉพาะรายการที่นับ/สแกนแล้ว
  const [scanned, setScanned] = useState({ id: null, missing: '' }); // ผลสแกนล่าสุดที่แสดงในจอกล้อง

  useEffect(() => {
    let active = true;
    Promise.all([loadAllActiveParts(), supabase.from('warehouses').select('id, name').order('name')])
      .then(([p, w]) => {
        if (!active) return;
        setParts(p);
        const list = w.data ?? [];
        setWarehouses(list);
        if (list.length === 1) setWarehouseId(list[0].id);
        // หน้าโหลดใหม่ระหว่างนับ (มือถือ) → กลับมาที่คลัง/วันที่/โซนเดิม
        const s = window.matchMedia?.('(max-width: 768px)').matches ? readSession() : null;
        if (s && list.some((x) => x.id === s.warehouseId) && Object.keys(readDraft(s.warehouseId)?.counts || {}).length) {
          setWarehouseId(s.warehouseId);
          setCountDate(s.countDate);
          setCategory(s.category || '');
        }
      })
      .catch((e) => active && setError(`โหลดข้อมูลไม่สำเร็จ: ${e?.message || e}`))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, []);

  const loadSystem = useCallback(async (wh) => {
    const seq = ++systemSeq.current; // คำตอบของคำขอเก่า (เปลี่ยนคลังเร็ว ๆ) ต้องไม่เขียนทับ
    if (!wh) return;
    const map = new Map();
    for (let from = 0; from < 50000; from += 1000) {
      const { data, error: err } = await supabase.from('stock_balances').select('part_id, quantity_on_hand').eq('warehouse_id', wh).order('part_id').order('warehouse_id').order('location_id').range(from, from + 999);
      if (seq !== systemSeq.current) return;
      if (err) { setError(`โหลดยอดในระบบไม่สำเร็จ: ${err.message}`); return; }
      for (const b of data ?? []) map.set(b.part_id, (map.get(b.part_id) || 0) + num(b.quantity_on_hand));
      if ((data ?? []).length < 1000) break;
    }
    setSystem(map);
    setSystemFor(wh);
  }, []);

  useEffect(() => {
    if (!warehouseId) return;
    // ล้างยอดของคลังก่อนหน้าทันที ไม่ให้ส่วนต่างคำนวณจากยอดของคลังอื่นระหว่างรอโหลด
    setSystem(new Map());
    setSystemFor('');
    loadSystem(warehouseId);
    const d = readDraft(warehouseId);
    setCounts(d?.counts || {});
  }, [warehouseId, loadSystem]);

  useEffect(() => {
    if (!warehouseId) return;
    try { localStorage.setItem(storeKey(warehouseId), JSON.stringify({ counts })); } catch { /* เต็ม/ปิดไว้ ข้ามได้ */ }
  }, [counts, warehouseId]);

  useEffect(() => {
    if (!warehouseId || !Object.keys(counts).length) return;
    try { localStorage.setItem(SESSION_KEY, JSON.stringify({ warehouseId, countDate, category, savedAt: Date.now() })); } catch { /* ข้ามได้ */ }
  }, [counts, warehouseId, countDate, category]);

  useEffect(() => {
    try { localStorage.setItem(LABELS_KEY, JSON.stringify({ label: listLabel, ref: refNo })); } catch { /* ข้ามได้ */ }
  }, [listLabel, refNo]);

  const categories = useMemo(() => [...new Set(parts.map(getCategoryCode).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th', { numeric: true })), [parts]);
  const byCode = useMemo(() => new Map(parts.map((p) => [String(p.part_code).toLowerCase(), p])), [parts]);

  const setQty = (partId, value) => setCounts((c) => {
    const next = { ...c };
    if (value === '' || value == null) delete next[partId];
    else next[partId] = { qty: value, key: c[partId]?.key || uid() };
    return next;
  });

  function onScan(code) {
    const p = byCode.get(String(code).trim().toLowerCase());
    if (!p) { notify.error?.(`ไม่พบสินค้ารหัส ${code}`); setSearch(code); setScanned({ id: null, missing: String(code) }); return; }
    setCounts((c) => (c[p.id] ? c : { ...c, [p.id]: { qty: '', key: uid() } }));
    if (mobile && warehouseId) {
      // มือถือ: กรอกจำนวนในจอกล้องได้เลย ; ปิดกล้องแล้วเห็นรายการที่สแกนทั้งหมด
      setScanned({ id: p.id, missing: '' });
      setSearch('');
      setOnlyCounted(true);
      return;
    }
    setSearch(p.part_code);
    setTimeout(() => document.getElementById(`cc-${p.id}`)?.focus(), 50);
  }

  const showCounted = mobile && onlyCounted;
  const list = useMemo(() => {
    if (showCounted) return parts.filter((p) => counts[p.id] && matchesPart(p, search));
    return parts.filter((p) => (!category || getCategoryCode(p) === category) && matchesPart(p, search)).slice(0, 80);
  }, [parts, category, search, showCounted, counts]);
  const countedIds = Object.keys(counts).length;
  const scannedPart = scanned.id ? parts.find((p) => p.id === scanned.id) : null;

  const counted = useMemo(() => parts
    .filter((p) => counts[p.id] && counts[p.id].qty !== '' && !Number.isNaN(Number(counts[p.id].qty)))
    .map((p) => {
      const sys = system.get(p.id) || 0;
      const qty = Number(counts[p.id].qty);
      return { p, sys, qty, diff: qty - sys, key: counts[p.id].key };
    }), [parts, counts, system]);
  const diffs = counted.filter((r) => r.diff !== 0);

  async function commit() {
    const label = listLabel.trim();
    const ref = refNo.trim();
    if (!counted.length) { setError('ยังไม่ได้กรอกจำนวนที่นับ'); return; }
    if (!label) { setError('กรุณากรอกช่อง "รายการ" ที่จะแสดงในสต็อคการ์ด'); return; }
    if (!countDate) { setError('กรุณาเลือกวันที่นับ'); return; }
    if (systemFor !== warehouseId) { setError('ยังไม่ได้โหลดยอดในระบบของคลังนี้ จึงยืนยันผลนับไม่ได้ กรุณารอสักครู่ หรือเลือกคลังใหม่อีกครั้งเพื่อโหลดยอด'); return; }
    const negative = counted.find((r) => r.qty < 0);
    if (negative) { setError(`จำนวนที่นับของ ${negative.p.part_code} ติดลบไม่ได้`); return; }
    if (!window.confirm(`ยืนยันผลนับ ${counted.length} รายการ (ยอดต่างจากระบบ ${diffs.length} รายการ)\nวันที่นับ: ${countDate}\nรายการ: ${label}\nเลขที่อ้างอิง: ${ref || '-'}`)) return;
    setBusy(true); setError(''); setResult(null);
    const ok = []; const fail = [];
    // บันทึกทุกรายการที่นับ (รวมที่ยอดตรง) เพื่อให้ทุกสินค้ามีแถวผลนับในสต็อคการ์ด
    for (const r of counted) {
      // ยอดต่าง → ปรับยอดจริงผ่าน adjust_stock · ยอดตรง (รวมระบบ 0 นับได้ 0) → บันทึกแถวผลนับอย่างเดียว
      const recordOnly = () => supabase.rpc('record_stock_count', {
        p_part_id: r.p.id, p_warehouse_id: warehouseId,
        p_reference_no: ref || null, p_note: countNote(label, fmt(r.qty), fmt(r.qty), countDate), p_idempotency_key: r.key,
      });
      let err;
      if (Math.abs(r.diff) > 1e-9) {
        ({ error: err } = await supabase.rpc('adjust_stock', {
          p_part_id: r.p.id, p_warehouse_id: warehouseId, p_mode: 'adjust', p_quantity: r.qty,
          p_reference_no: ref || null, p_note: countNote(label, fmt(r.sys), fmt(r.qty), countDate),
          p_idempotency_key: r.key, // กดซ้ำ/ส่งซ้ำไม่ทำให้ปรับสองรอบ
        }));
        // ฐานข้อมูลแจ้งว่ายอดเท่าเดิมอยู่แล้ว (ยอดในหน้านี้อาจไม่ตรงกับฐานข้อมูล) → บันทึกเป็นผลนับยอดตรงแทน
        if (err && /เท่ากับยอดในระบบ/.test(err.message || '')) ({ error: err } = await recordOnly());
      } else {
        ({ error: err } = await recordOnly());
      }
      const missing = err && /record_stock_count/i.test(err.message || '') && /not exist|schema cache|could not find/i.test(err.message || '');
      if (err) fail.push({ ...r, message: missing ? 'ยังไม่ได้รัน migration 20261221_stock_count_records.sql' : err.message });
      else ok.push(r);
    }
    setBusy(false);
    setResult({ ok: ok.length, fail });
    if (ok.length) {
      setCounts((c) => { const n = { ...c }; ok.forEach((r) => delete n[r.p.id]); return n; });
      loadSystem(warehouseId);
      notify.success(`บันทึกผลนับสำเร็จ ${ok.length} รายการ`);
    }
  }

  const scanPanel = !mobile ? null : !warehouseId ? (
    <p className="cc-scan-warn" role="alert">เลือกคลังก่อน จึงจะกรอกจำนวนได้</p>
  ) : scanned.missing ? (
    <p className="cc-scan-warn" role="alert">ไม่พบสินค้ารหัส {scanned.missing}</p>
  ) : scannedPart ? (
    <label className="cc-scan-card">
      <span><b>{scannedPart.part_code}</b> {scannedPart.part_name}<small>ในระบบ {systemFor === warehouseId ? fmt(system.get(scannedPart.id)) : '…'} {scannedPart.unit || ''}</small></span>
      <input type="number" inputMode="decimal" min="0" step="any" placeholder="นับได้" aria-label={`จำนวนที่นับได้ ${scannedPart.part_code}`} enterKeyHint="done" onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} value={counts[scannedPart.id]?.qty ?? ''} onChange={(e) => setQty(scannedPart.id, e.target.value)} />
    </label>
  ) : null;

  const exportSummary = () => exportRowsToXlsx('cycle-count', 'สรุปการนับ', [
    ['รหัส', 'ชื่อสินค้า', 'หน่วย', 'ยอดในระบบ', 'นับได้', 'ส่วนต่าง'],
    ...counted.map((r) => [r.p.part_code, r.p.part_name, r.p.unit || '', r.sys, r.qty, r.diff]),
  ]);

  const exportButton = (
    <button type="button" className="refresh-button" onClick={exportSummary} disabled={!counted.length}>ส่งออกสรุป Excel</button>
  );
  const adjustButton = (
    <button type="button" className="refresh-button" onClick={() => openPage?.('stock-adjust')}>ไปหน้ารับเข้า/ปรับยอด</button>
  );

  return (
    <section className="parts-panel cc-page">
      <style>{`
        .cc-grid { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); margin-bottom: 12px; }
        .cc-item { display: grid; grid-template-columns: 1fr 110px; gap: 10px; align-items: center; padding: 10px 12px; border: 1px solid #dbe6f3; border-radius: 14px; background: #fff; margin-bottom: 8px; }
        .cc-item input { min-height: 46px; font-size: 18px; text-align: right; padding: 0 10px; border: 1.5px solid #c9d7e8; border-radius: 12px; }
        .cc-item small { color: #667487; } .cc-item small .cc-diff-pos, .cc-item small .cc-diff-neg { white-space: nowrap; } .cc-diff-pos { color: #047857; font-weight: 700; } .cc-diff-neg { color: #b91c1c; font-weight: 700; }
        .cc-view { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 10px; }
        .cc-view button { min-height: 44px; border: 1.5px solid #c9d7e8; border-radius: 12px; background: #fff; color: #14508c; font: inherit; font-weight: 700; }
        .cc-view button[aria-pressed='true'] { background: #14508c; border-color: #14508c; color: #fff; }
        .scan-bottom .cc-scan-card { display: grid; grid-template-columns: minmax(0, 1fr) 110px; gap: 10px; align-items: center; padding: 10px 12px; border-radius: 14px; background: #fff; color: #172033; }
        .scan-bottom .cc-scan-card small { display: block; color: #667487; }
        .scan-bottom .cc-scan-card input { width: 100%; min-width: 0; box-sizing: border-box; min-height: 48px; font-size: 20px; text-align: right; border: 1.5px solid #14508c; }
        .cc-scan-warn { margin: 0; color: #fecaca; font-weight: 700; }
        .cc-sum { position: sticky; bottom: 0; background: #fff; border-top: 1px solid #dbe6f3; padding: 10px 0; display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
      `}</style>
      <div className="parts-heading"><div><h3>นับสต็อกประจำงวด</h3><p className="description">สแกนหรือค้นหาสินค้า กรอกจำนวนที่นับได้จริง แล้วดูส่วนต่างก่อนยืนยัน — ทุกรายการที่ยืนยันจะขึ้นในสต็อคการ์ดตามช่อง "รายการ" และ "เลขที่อ้างอิง" · บันทึกค้างไว้ในเครื่องอัตโนมัติ</p></div></div>
      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="cc-grid">
        <label>คลัง<select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} disabled={loading}><option value="">-- เลือกคลัง --</option>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
        <label>วันที่นับ<input type="date" value={countDate} onChange={(e) => setCountDate(e.target.value)} /></label>
        <label>รายการ (แสดงในสต็อคการ์ด)<input value={listLabel} maxLength={300} placeholder={DEFAULT_LABEL} onChange={(e) => setListLabel(e.target.value)} /></label>
        <label>เลขที่อ้างอิง<input value={refNo} maxLength={100} placeholder={DEFAULT_REF} onChange={(e) => setRefNo(e.target.value)} /></label>
        <label>ประเภทหลัก (โซนที่นับ)<select value={category} onChange={(e) => setCategory(e.target.value)}><option value="">ทุกประเภท</option>{categories.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label>ค้นหา / สแกน<div style={{ display: 'flex', gap: 6 }}><input style={{ flex: 1, minWidth: 0 }} type="search" value={search} onChange={(e) => setSearch(e.target.value)} /><ScanButton continuous onDetected={onScan} onOpen={() => setScanned({ id: null, missing: '' })} note={mobile && countedIds ? `นับ/สแกนแล้ว ${countedIds} รายการ` : ''} label="">{scanPanel}</ScanButton></div></label>
      </div>

      {!warehouseId ? <p className="empty-state">เลือกคลังก่อนเริ่มนับ</p> : (
        <>
          {mobile && (
            <div className="cc-view" role="group" aria-label="รายการที่แสดง">
              <button type="button" aria-pressed={!onlyCounted} onClick={() => { setOnlyCounted(false); setSearch(''); }}>ทั้งหมด</button>
              <button type="button" aria-pressed={onlyCounted} onClick={() => { setOnlyCounted(true); setSearch(''); }}>นับ/สแกนแล้ว ({countedIds})</button>
            </div>
          )}
          {showCounted && !list.length && <p className="empty-state">{countedIds ? 'ไม่พบในรายการที่นับแล้ว' : 'ยังไม่มีรายการ สแกนหรือกรอกจำนวนในแท็บ "ทั้งหมด"'}</p>}
          {list.map((p) => {
            const sys = system.get(p.id) || 0; const c = counts[p.id]; const diff = c && c.qty !== '' ? Number(c.qty) - sys : null;
            return (
              <div className="cc-item" key={p.id}>
                <div><b>{p.part_code}</b> {p.part_name}<br /><small>ในระบบ {fmt(sys)} {p.unit || ''}{diff != null && diff !== 0 && <> · <span className={diff > 0 ? 'cc-diff-pos' : 'cc-diff-neg'}>ต่าง {diff > 0 ? '+' : ''}{fmt(diff)}</span></>}</small></div>
                <input id={`cc-${p.id}`} type="number" inputMode="decimal" min="0" step="any" placeholder="นับได้" enterKeyHint="next" onKeyDown={focusNext} value={c?.qty ?? ''} onChange={(e) => setQty(p.id, e.target.value)} />
              </div>
            );
          })}
          <div className="cc-sum">
            <span>นับแล้ว <b>{counted.length}</b> · ต่างจากระบบ <b>{diffs.length}</b> รายการ</span>
            {!mobile && exportButton}
            <button type="button" className="btn btn-primary" onClick={commit} disabled={busy || !counted.length}>{busy ? 'กำลังบันทึก...' : `ยืนยันผลนับ (${counted.length})`}</button>
            {!mobile && adjustButton}
          </div>
          {mobile && <div className="cc-more">{exportButton}{adjustButton}</div>}
          {diffs.length > 0 && (
            <div className="table-wrap"><table className="parts-table stack-table cc-diff-table"><thead><tr><th>รหัส</th><th>ชื่อ</th><th className="num">ระบบ</th><th className="num">นับได้</th><th className="num">ต่าง</th></tr></thead>
              <tbody>{diffs.map((r) => <tr key={r.p.id}><td data-label="รหัส">{r.p.part_code}</td><td data-label="ชื่อ">{r.p.part_name}</td><td data-label="ระบบ" className="num">{fmt(r.sys)}</td><td data-label="นับได้" className="num">{fmt(r.qty)}</td><td data-label="ต่าง" className={`num ${r.diff > 0 ? 'cc-diff-pos' : 'cc-diff-neg'}`}>{r.diff > 0 ? '+' : ''}{fmt(r.diff)}</td></tr>)}</tbody></table></div>
          )}
          {result && <p role="status">สำเร็จ {result.ok} รายการ{result.fail.length > 0 && <> · ไม่สำเร็จ {result.fail.length}: {result.fail.map((f) => `${f.p.part_code} (${f.message})`).join(', ')}</>}</p>}
        </>
      )}
    </section>
  );
}
