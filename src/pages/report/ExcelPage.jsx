import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { loadAllActiveParts, getCategoryCode } from '../../lib/stock/parts.js';
import { exportRowsToXlsx, readXlsxRows, prefetchExcelLib } from '../../lib/export/excel.js';
import { notify } from '../../lib/core/toast.js';
import { applyRequestRefs } from '../../lib/stock/requestRefs.js';
import { localYmd } from '../../lib/core/localDate.js';
import DateRangeChips from '../../components/common/DateRangeChips.jsx';

/**
 * นำเข้า/ส่งออก Excel (admin และหัวหน้าคลัง)
 * ส่งออก: สินค้า, ยอดคงเหลือ, ความเคลื่อนไหวตามช่วงวันที่
 * นำเข้า: แก้ไขจุดขั้นต่ำ/ชื่อ/หน่วยของสินค้าที่มีอยู่ (อ้างรหัสสินค้า) และนำเข้ายอดนับ (ปรับยอดผ่าน adjust_stock)
 * ทุกการนำเข้าแสดงตัวอย่างก่อนยืนยัน ไม่เขียนข้อมูลจนกว่าผู้ใช้กดยืนยัน
 */
const num = (v) => Number(v || 0);
const uid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `x-${Date.now()}-${Math.random().toString(16).slice(2)}`);
// เซลล์ว่าง/ข้อความว่าง/เว้นวรรคล้วน (เช่น สูตรที่ได้ผลเป็น "") ต้องไม่ถูกตีเป็น 0 เพราะ Number('') === 0
const isBlank = (v) => v == null || String(v).trim() === '';
// รหัสซ้ำในไฟล์: เก็บเฉพาะแถวแรกที่ใช้ได้ แถวหลัง ๆ ทำเครื่องหมายเป็นปัญหา ไม่ให้เขียนทับกันเงียบ ๆ
function markDuplicates(rows) {
  const seen = new Set();
  return rows.map((r) => {
    if (r.problem || !r.part) return r;
    if (seen.has(r.part.id)) return { ...r, problem: 'รหัสซ้ำในไฟล์ (ใช้เฉพาะแถวแรก)' };
    seen.add(r.part.id);
    return r;
  });
}
// อ่านแถวยอดคงเหลือของคลังทั้งหมดทีละ 1,000 แถว ถ้าชนเพดานแล้วหน้าสุดท้ายยังเต็ม แสดงว่าอาจอ่านไม่ครบ
// ต้องหยุดพร้อมแจ้ง ไม่ปล่อยให้ทำต่อด้วยข้อมูลไม่ครบ (เช่น รีเซ็ตยอดแล้วเข้าใจว่าครบทั้งคลัง)
const BALANCE_READ_CAP = 100000;
async function readWarehouseBalances(warehouseId, columns) {
  const rows = [];
  for (let f = 0; f < BALANCE_READ_CAP; f += 1000) {
    const { data, error: err } = await supabase.from('stock_balances').select(columns).eq('warehouse_id', warehouseId).order('part_id').order('warehouse_id').order('location_id').range(f, f + 999);
    if (err) throw err;
    const page = data ?? [];
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
  throw new Error(`คลังนี้มียอดคงเหลือเกิน ${BALANCE_READ_CAP.toLocaleString('en-US')} แถว อ่านไม่ครบ จึงหยุดทำงานเพื่อความปลอดภัย`);
}
// เทียบจำนวนทศนิยมโดยเผื่อค่าคลาดเคลื่อนจากการปัดเศษ
const sameQty = (a, b) => Math.abs(a - b) < 1e-6;
const BALANCE_EXPORT_CAP = 50000;
const MOVEMENT_EXPORT_CAP = 100000;
const PREVIEW_ROWS = 200;
const HEAD_PARTS = ['รหัส', 'ชื่อสินค้า', 'ประเภทหลัก', 'หน่วย', 'จุดขั้นต่ำ'];

export default function ExcelPage({ canReset = false }) {
  const [busy, setBusy] = useState('');
  const partsInputRef = useRef(null);
  const countInputRef = useRef(null);
  const [error, setError] = useState('');
  const [from, setFrom] = useState(() => localYmd(new Date(Date.now() - 29 * 86400000)));
  const [to, setTo] = useState(() => localYmd());
  const [preview, setPreview] = useState(null); // { kind, rows: [...], warehouseId }
  const [warehouses, setWarehouses] = useState(null);
  const [whId, setWhId] = useState('');
  const [resetWh, setResetWh] = useState('');

  useEffect(() => {
    prefetchExcelLib(); // โหลดไลบรารี Excel ล่วงหน้าตอนว่าง ให้กดครั้งแรกไม่ต้องรอ
  }, []);

  useEffect(() => {
    if (!canReset || warehouses) return;
    let active = true;
    (async () => {
      try {
        const { data, error: whErr } = await supabase.from('warehouses').select('id, name').order('name');
        if (whErr) throw whErr;
        if (!active) return;
        setWarehouses(data ?? []);
        if ((data ?? []).length === 1) setResetWh(data[0].id);
      } catch (e) {
        // ปล่อย warehouses เป็น null เพื่อให้ลองโหลดใหม่ตอนเลือกไฟล์ยอดนับ และบอกผู้ใช้ว่าทำไมช่องเลือกคลังว่าง
        if (active) setError(`โหลดรายการคลังไม่สำเร็จ: ${e?.message || e}`);
      }
    })();
    return () => { active = false; };
  }, [canReset, warehouses]);

  const run = async (label, fn) => { setBusy(label); setError(''); try { await fn(); } catch (e) { setError(`${label}ไม่สำเร็จ: ${e?.message || e}`); } finally { setBusy(''); } };

  const exportParts = () => run('ส่งออกสินค้า', async () => {
    const parts = await loadAllActiveParts();
    await exportRowsToXlsx('parts', 'สินค้า', [HEAD_PARTS, ...parts.map((p) => [p.part_code, p.part_name, getCategoryCode(p), p.unit || '', num(p.min_stock)])]);
  });

  const exportBalances = () => run('ส่งออกยอดคงเหลือ', async () => {
    const [parts, wh] = await Promise.all([loadAllActiveParts(), supabase.from('warehouses').select('id, name')]);
    const wName = new Map((wh.data ?? []).map((w) => [w.id, w.name]));
    const pMap = new Map(parts.map((p) => [p.id, p]));
    const out = [['รหัส', 'ชื่อสินค้า', 'คลัง', 'หน่วย', 'คงเหลือ', 'จอง', 'พร้อมเบิก']];
    let truncated = true;
    for (let f = 0; f < BALANCE_EXPORT_CAP; f += 1000) {
      const { data, error: err } = await supabase.from('stock_balances').select('part_id, warehouse_id, quantity_on_hand, quantity_reserved').order('part_id').order('warehouse_id').order('location_id').range(f, f + 999);
      if (err) throw err;
      for (const b of data ?? []) { const p = pMap.get(b.part_id); if (p) out.push([p.part_code, p.part_name, wName.get(b.warehouse_id) || '', p.unit || '', num(b.quantity_on_hand), num(b.quantity_reserved), num(b.quantity_on_hand) - num(b.quantity_reserved)]); }
      if ((data ?? []).length < 1000) { truncated = false; break; }
    }
    await exportRowsToXlsx('balances', 'ยอดคงเหลือ', out);
    if (truncated) setError(`ส่งออกแล้ว แต่ข้อมูลอาจไม่ครบ: ระบบส่งออกยอดคงเหลือได้สูงสุด ${BALANCE_EXPORT_CAP.toLocaleString('en-US')} แถวต่อครั้ง`);
  });

  const exportMovements = () => run('ส่งออกความเคลื่อนไหว', async () => {
    if (!from || !to) throw new Error('กรุณาเลือกช่วงวันที่');
    if (from > to) throw new Error('วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด');
    const parts = await loadAllActiveParts();
    const pMap = new Map(parts.map((p) => [p.id, p]));
    const out = [['วันที่', 'รหัส', 'ชื่อสินค้า', 'ประเภทรายการ', 'จำนวน(+/-)', 'อ้างอิง']];
    const startIso = `${from}T00:00:00+07:00`; const endIso = `${to}T23:59:59+07:00`;
    let truncated = true;
    for (let f = 0; f < MOVEMENT_EXPORT_CAP; f += 1000) {
      const { data, error: err } = await supabase.from('stock_transactions').select('*').gte('created_at', startIso).lte('created_at', endIso).order('created_at').order('id').range(f, f + 999);
      if (err) throw err;
      for (const r of await applyRequestRefs(data ?? [])) { const p = pMap.get(r.part_id); out.push([new Date(r.created_at).toLocaleString('th-TH'), p?.part_code || '', p?.part_name || '', r.transaction_type || '', num(r.quantity_delta), r.reference_no || r.reference_id || '']); }
      if ((data ?? []).length < 1000) { truncated = false; break; }
    }
    await exportRowsToXlsx(`movements-${from}_${to}`, 'ความเคลื่อนไหว', out);
    if (truncated) setError(`ส่งออกแล้ว แต่ข้อมูลอาจไม่ครบ: ระบบส่งออกความเคลื่อนไหวได้สูงสุด ${MOVEMENT_EXPORT_CAP.toLocaleString('en-US')} แถวต่อครั้ง กรุณาแบ่งช่วงวันที่ให้สั้นลง`);
  });

  const downloadTemplate = (kind) => run('ดาวน์โหลดแม่แบบ', () => exportRowsToXlsx(kind === 'parts' ? 'template-parts' : 'template-count', 'แม่แบบ',
    kind === 'parts' ? [HEAD_PARTS, ['A-001', 'ตัวอย่างสินค้า', 'A', 'ชิ้น', 10]] : [['รหัส', 'จำนวนที่นับได้'], ['A-001', 25]]));

  async function pickFile(kind, file) {
    if (!file) return;
    await run('อ่านไฟล์', async () => {
      const raw = await readXlsxRows(file);
      const parts = await loadAllActiveParts();
      const byCode = new Map(parts.map((p) => [String(p.part_code).trim().toLowerCase(), p]));
      const body = raw.slice(1).filter((r) => String(r[0] ?? '').trim());
      if (kind === 'parts') {
        const rows = body.map((r) => {
          const p = byCode.get(String(r[0]).trim().toLowerCase());
          const min = isBlank(r[4]) ? null : Number(r[4]);
          const problem = !p ? 'ไม่พบรหัสสินค้านี้ (นำเข้าได้เฉพาะสินค้าที่มีอยู่)' : min != null && (!Number.isFinite(min) || min < 0) ? 'จุดขั้นต่ำไม่ถูกต้อง' : '';
          return { code: String(r[0]).trim(), part: p, name: String(r[1] ?? '').trim(), unit: String(r[3] ?? '').trim(), min, problem };
        });
        setPreview({ kind, rows: markDuplicates(rows) });
      } else {
        let whList = warehouses;
        if (!whList) { const { data, error: whErr } = await supabase.from('warehouses').select('id, name').order('name'); if (whErr) throw whErr; whList = data ?? []; setWarehouses(whList); }
        if (whList.length === 1 && !whId) setWhId(whList[0].id);
        const rows = body.map((r) => {
          const p = byCode.get(String(r[0]).trim().toLowerCase());
          const blank = isBlank(r[1]); const qty = blank ? NaN : Number(r[1]);
          return { code: String(r[0]).trim(), part: p, qty, key: uid(), problem: !p ? 'ไม่พบรหัสสินค้า' : blank ? 'ไม่ได้ระบุจำนวน' : !Number.isFinite(qty) || qty < 0 ? 'จำนวนไม่ถูกต้อง' : '' };
        });
        setPreview({ kind, rows: markDuplicates(rows) });
      }
    });
  }

  async function commit() {
    if (!preview) return;
    const good = preview.rows.filter((r) => !r.problem);
    if (!good.length) { setError('ไม่มีแถวที่นำเข้าได้'); return; }
    if (preview.kind === 'count' && !whId) { setError('กรุณาเลือกคลัง'); return; }
    if (!window.confirm(`ยืนยันนำเข้า ${good.length} แถว?`)) return;
    await run('นำเข้า', async () => {
      let ok = 0; let skipped = 0; const fails = [];
      // ยอดคงเหลือปัจจุบันของคลังที่เลือก (รวมทุกตำแหน่งจัดเก็บ) — ใช้ข้ามแถวที่ยอดนับตรงกับระบบอยู่แล้ว
      const onHand = new Map();
      if (preview.kind === 'count') {
        for (const b of await readWarehouseBalances(whId, 'part_id, quantity_on_hand')) onHand.set(b.part_id, (onHand.get(b.part_id) || 0) + num(b.quantity_on_hand));
      }
      const SAME_MSG = 'เท่ากับยอดในระบบอยู่แล้ว';
      for (const r of good) {
        let err;
        if (preview.kind === 'count' && sameQty(onHand.get(r.part.id) || 0, r.qty)) { skipped += 1; continue; }
        if (preview.kind === 'parts') {
          const patch = {}; if (r.name) patch.part_name = r.name; if (r.unit) patch.unit = r.unit; if (r.min != null) patch.min_stock = r.min;
          if (!Object.keys(patch).length) continue;
          ({ error: err } = await supabase.from('parts').update(patch).eq('id', r.part.id));
        } else {
          ({ error: err } = await supabase.rpc('adjust_stock', { p_part_id: r.part.id, p_warehouse_id: whId, p_mode: 'adjust', p_quantity: r.qty, p_reference_no: 'นำเข้า Excel', p_note: 'ปรับยอดจากไฟล์ Excel', p_idempotency_key: r.key }));
        }
        if (err && String(err.message || '').includes(SAME_MSG)) skipped += 1; // กันกรณีอ่านยอดไม่ทัน/ต่างกันเล็กน้อย
        else if (err) fails.push(`${r.code}: ${err.message}`); else ok += 1;
      }
      notify.success(`นำเข้าสำเร็จ ${ok} แถว${skipped ? ` (ข้าม ${skipped} แถวที่ยอดตรงกับระบบอยู่แล้ว)` : ''}`);
      if (fails.length) setError(`ไม่สำเร็จ ${fails.length} แถว: ${fails.slice(0, 5).join(' | ')}`); else setPreview(null);
    });
  }

  // รีเซ็ตยอดคงเหลือทุกสินค้าในคลังที่เลือกเป็น 0 (admin เท่านั้น)
  // ใช้ adjust_stock โหมด adjust จึงมีประวัติความเคลื่อนไหวครบ และสำรองยอดเดิมเป็นไฟล์ Excel ก่อนเริ่ม
  const resetAllToZero = () => run('รีเซ็ตยอด', async () => {
    if (!canReset) throw new Error('เฉพาะ Admin เท่านั้น');
    if (!resetWh) throw new Error('กรุณาเลือกคลัง');
    const whName = (warehouses ?? []).find((w) => w.id === resetWh)?.name || '';
    const parts = await loadAllActiveParts();
    const pMap = new Map(parts.map((p) => [p.id, p]));
    const onHand = new Map();
    for (const b of await readWarehouseBalances(resetWh, 'part_id, quantity_on_hand')) onHand.set(b.part_id, (onHand.get(b.part_id) || 0) + num(b.quantity_on_hand));
    const targets = [...onHand.entries()].filter(([id, q]) => q !== 0 && pMap.has(id)).map(([id, q]) => ({ part: pMap.get(id), qty: q }));
    if (!targets.length) { setError('ไม่มีสินค้าที่มียอดคงเหลือในคลังนี้'); return; }
    if (!window.confirm(`รีเซ็ตยอดสินค้า ${targets.length} รายการ ในคลัง "${whName}" ให้เป็น 0?\n\nระบบจะดาวน์โหลดไฟล์สำรองยอดเดิมก่อน และบันทึกเป็นรายการปรับยอดในสต็อคการ์ด (ย้อนกลับไม่ได้)`)) return;
    if (window.prompt('พิมพ์คำว่า รีเซ็ต เพื่อยืนยัน') !== 'รีเซ็ต') { setError('ยกเลิกการรีเซ็ต (ไม่ได้พิมพ์คำยืนยัน)'); return; }
    const day = localYmd();
    await exportRowsToXlsx(`backup-balances-${day}`, 'ยอดก่อนรีเซ็ต', [['รหัส', 'ชื่อสินค้า', 'คลัง', 'หน่วย', 'คงเหลือ'], ...targets.map((t) => [t.part.part_code, t.part.part_name, whName, t.part.unit || '', t.qty])]);
    let ok = 0; const fails = [];
    for (const t of targets) {
      const { error: err } = await supabase.rpc('adjust_stock', { p_part_id: t.part.id, p_warehouse_id: resetWh, p_mode: 'adjust', p_quantity: 0, p_reference_no: 'รีเซ็ตยอด', p_note: 'รีเซ็ตยอดเป็น 0 เพื่อกรอกข้อมูลใหม่', p_idempotency_key: uid() });
      if (err) fails.push(`${t.part.part_code}: ${err.message}`); else ok += 1;
    }
    // ตรวจซ้ำจากตารางยอดจริง: ยังมีแถวไหนไม่เป็น 0 (รวมทุกตำแหน่งจัดเก็บ และสินค้าที่ไม่ active)
    const left = [];
    for (const b of await readWarehouseBalances(resetWh, '*')) if (num(b.quantity_on_hand) !== 0) left.push(b);
    notify.success(`รีเซ็ตยอดเป็น 0 สำเร็จ ${ok} รายการ`);
    const msgs = [];
    if (fails.length) msgs.push(`ไม่สำเร็จ ${fails.length} รายการ: ${fails.slice(0, 5).join(' | ')}`);
    if (left.length) {
      const sample = left.slice(0, 5).map((b) => `${pMap.get(b.part_id)?.part_code || `(ไม่ active) ${b.part_id}`}${b.location_id ? ` @${b.location_id}` : ''} = ${num(b.quantity_on_hand)}`).join(' | ');
      msgs.push(`ตรวจซ้ำพบยังไม่เป็น 0 อีก ${left.length} แถว: ${sample}`);
    }
    if (msgs.length) setError(msgs.join(' // '));
    else notify.success('ตรวจซ้ำแล้ว ยอดทุกรายการในคลังนี้เป็น 0');
  });

  const btn = (label, fn, key) => <button type="button" className="refresh-button" disabled={Boolean(busy)} onClick={fn} key={key || label}>{busy === label ? 'กำลังทำงาน...' : label}</button>;

  return (
    <section className="parts-panel">
      <div className="parts-heading"><div><h3>นำเข้า / ส่งออก Excel</h3><p className="description">ส่งออกสินค้า ยอดคงเหลือ และความเคลื่อนไหว หรือนำเข้าจุดขั้นต่ำและยอดนับจากไฟล์ .xlsx</p></div></div>
      {error && <p className="error-message" role="alert">{error}</p>}
      <h4>ส่งออก</h4>
      <DateRangeChips from={from} to={to} onPick={(f, t) => { setFrom(f); setTo(t); }} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {btn('ส่งออกสินค้า', exportParts)}{btn('ส่งออกยอดคงเหลือ', exportBalances)}
        <input type="date" className="search-input" style={{ width: 'auto', minHeight: 40, margin: 0, padding: '0 12px' }} value={from} onChange={(e) => setFrom(e.target.value)} aria-label="ตั้งแต่วันที่" /> ถึง <input type="date" className="search-input" style={{ width: 'auto', minHeight: 40, margin: 0, padding: '0 12px' }} value={to} onChange={(e) => setTo(e.target.value)} aria-label="ถึงวันที่" />
        {btn('ส่งออกความเคลื่อนไหว', exportMovements)}
      </div>
      <h4 style={{ marginTop: 22 }}>นำเข้า</h4>
      <div style={{ display: 'grid', gap: 16, maxWidth: 640 }}>
        {[
          { kind: 'parts', ref: partsInputRef, title: 'แก้ไขสินค้าที่มีอยู่ (ชื่อ / หน่วย / จุดขั้นต่ำ)' },
          { kind: 'count', ref: countInputRef, title: 'ยอดนับสต็อก (ปรับยอดให้ตรงไฟล์)' },
        ].map(({ kind, ref, title }) => (
          <div key={kind} style={{ display: 'grid', gap: 8 }}>
            <span>{title}</span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input ref={ref} type="file" accept=".xlsx" hidden onChange={(e) => { pickFile(kind, e.target.files?.[0]); e.target.value = ''; }} />
              <button type="button" className="refresh-button" disabled={Boolean(busy)} onClick={() => ref.current?.click()}>เลือกไฟล์ .xlsx</button>
              <button type="button" className="refresh-button" disabled={Boolean(busy)} onClick={() => downloadTemplate(kind)}>ดาวน์โหลดแม่แบบ</button>
            </div>
          </div>
        ))}
      </div>
      {canReset && (
        <div style={{ marginTop: 26, padding: 14, border: '1.5px solid #fca5a5', borderRadius: 12, background: '#fef2f2' }}>
          <h4 style={{ margin: '0 0 6px', color: '#b91c1c' }}>รีเซ็ตยอดสต็อกเป็น 0 (Admin)</h4>
          <p className="description" style={{ margin: '0 0 10px' }}>ตั้งยอดคงเหลือทุกสินค้าในคลังที่เลือกเป็น 0 เพื่อกรอกใหม่ ระบบดาวน์โหลดไฟล์สำรองยอดเดิมให้ก่อน และบันทึกเป็นรายการปรับยอดในสต็อคการ์ด สินค้าที่มียอดถูกจองไว้อาจรีเซ็ตไม่ได้ (จะแสดงในรายการไม่สำเร็จ)</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <select value={resetWh} onChange={(e) => setResetWh(e.target.value)} disabled={Boolean(busy)}><option value="">-- เลือกคลัง --</option>{(warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
            <button type="button" className="refresh-button" style={{ color: '#b91c1c' }} disabled={Boolean(busy) || !resetWh} onClick={resetAllToZero}>{busy === 'รีเซ็ตยอด' ? 'กำลังทำงาน...' : 'รีเซ็ตยอดเป็น 0'}</button>
          </div>
        </div>
      )}
      {preview && (
        <div style={{ marginTop: 18 }}>
          <h4>ตัวอย่างก่อนนำเข้า ({preview.rows.filter((r) => !r.problem).length} ใช้ได้ / {preview.rows.filter((r) => r.problem).length} มีปัญหา)</h4>
          {preview.kind === 'count' && <label>คลัง <select value={whId} onChange={(e) => setWhId(e.target.value)}><option value="">-- เลือกคลัง --</option>{(warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>}
          <div className="table-wrap"><table className="parts-table"><thead><tr><th>รหัส</th><th>{preview.kind === 'parts' ? 'ชื่อ/หน่วย/ขั้นต่ำ ใหม่' : 'จำนวนที่นับ'}</th><th>สถานะ</th></tr></thead>
            <tbody>{preview.rows.slice(0, PREVIEW_ROWS).map((r, i) => <tr key={i}><td>{r.code}</td><td>{preview.kind === 'parts' ? `${r.name || '-'} / ${r.unit || '-'} / ${Number.isNaN(r.min) ? '-' : (r.min ?? '-')}` : (Number.isNaN(r.qty) ? '-' : r.qty)}</td><td style={{ color: r.problem ? '#b91c1c' : '#047857' }}>{r.problem || 'พร้อมนำเข้า'}</td></tr>)}</tbody></table></div>
          {preview.rows.length > PREVIEW_ROWS && <p className="description">แสดง {PREVIEW_ROWS} แถวแรกจากทั้งหมด {preview.rows.length.toLocaleString('en-US')} แถว (เมื่อกดนำเข้า ระบบจะนำเข้าทุกแถวที่ใช้ได้ ไม่ใช่เฉพาะที่แสดง)</p>}
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>{btn('นำเข้า', commit)}<button type="button" className="btn btn-neutral" onClick={() => setPreview(null)}>ยกเลิก</button></div>
        </div>
      )}
    </section>
  );
}
