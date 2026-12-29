import { useIsMobile } from '../../components/layout/MobileMenu.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import Icon from '../../components/common/Icon.jsx';
import { notify } from '../../lib/core/toast.js';
import { loadAllActiveParts, getCategoryCode, createPart, categoryFromCode, CATEGORY_LENGTH } from '../../lib/stock/parts.js';
import { ScanButton } from '../../components/stock/BarcodeScanner.jsx';
import PartSearchBox from '../../components/stock/PartSearchBox.jsx';

/**
 * รับสินค้าเข้า / ปรับยอดสต็อก (admin และหัวหน้าคลัง)
 * - รับเข้า: เพิ่มจำนวนที่รับเข้า
 * - ปรับยอด: กรอกยอดที่นับได้จริง ระบบคำนวณส่วนต่างให้ และต้องระบุเหตุผล
 * บันทึกผ่านฟังก์ชันฐานข้อมูล adjust_stock (ดู supabase/migrations/20261028_stock_receive_adjust.sql)
 * เพื่อให้ยอดคงเหลือและประวัติสต็อคการ์ดถูกบันทึกพร้อมกันในครั้งเดียว
 * รับเข้า: ระบุ เลขที่ PO / เลขที่ใบส่งของ / ชื่อ Vendor ได้ (เก็บใน reference_no + note และใน
 *   po_no / delivery_note_no / vendor_name ถ้ารัน migration 20261109 แล้ว)
 * รับเข้าสินค้าใหม่: สร้างสินค้าใหม่พร้อมประเภทหลักใหม่ที่ยังไม่เคยมีในระบบได้ในหน้านี้
 */
const num = (v) => Number(v || 0);
const fmt = (v) => num(v).toLocaleString('th-TH', { maximumFractionDigits: 3 });
const newKey = () =>
  globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `adj-${Date.now()}-${Math.random().toString(16).slice(2)}`;

// มือถือ: จำข้อมูลใบส่งของไว้ในแท็บ (รับหลายรายการ / หน้าโหลดใหม่) — ไม่เก็บสินค้าและจำนวน กันบันทึกซ้ำ
const HEADER_KEY = 'toms-receive-header';
const isPhone = () => Boolean(window.matchMedia?.('(max-width: 768px)').matches);
function readHeader() {
  if (!isPhone()) return {};
  try { return JSON.parse(window.sessionStorage.getItem(HEADER_KEY) || 'null') || {}; } catch { return {}; }
}

export default function StockAdjustPage({ openPage }) {
  const mobile = useIsMobile();
  const [savedHeader] = useState(readHeader);
  // true = ช่อง PO/ใบส่งของ/Vendor เป็นค่าที่ยกมาจากรายการก่อน → แสดงแถบบอกและปุ่มเริ่มใบใหม่
  const [carried, setCarried] = useState(() => Boolean(savedHeader.poNo || savedHeader.deliveryNo || savedHeader.vendor));
  const [allParts, setAllParts] = useState([]);
  const [partsLoading, setPartsLoading] = useState(true);
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [partId, setPartId] = useState('');
  const [warehouses, setWarehouses] = useState([]);
  const [warehouseId, setWarehouseId] = useState('');
  const [onHand, setOnHand] = useState(null);
  const [reserved, setReserved] = useState(0);
  const [balanceLoading, setBalanceLoading] = useState(false);

  const [mode, setMode] = useState('receive'); // receive | adjust
  const [quantity, setQuantity] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [poNo, setPoNo] = useState(savedHeader.poNo || '');
  const [deliveryNo, setDeliveryNo] = useState(savedHeader.deliveryNo || '');
  const [vendor, setVendor] = useState(savedHeader.vendor || '');
  const [vendorList, setVendorList] = useState([]);
  // สินค้าใหม่ที่ยังไม่มีในระบบ
  const [newMode, setNewMode] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newUnit, setNewUnit] = useState('');
  const [newMin, setNewMin] = useState('');
  const [newMax, setNewMax] = useState('');
  const [note, setNote] = useState('');
  const [idemKey, setIdemKey] = useState(newKey);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  useEffect(() => {
    let active = true;
    Promise.all([loadAllActiveParts(), supabase.from('warehouses').select('id, name').order('name')])
      .then(([parts, wh]) => {
        if (!active) return;
        setAllParts(parts);
        const list = wh.error ? [] : wh.data ?? [];
        setWarehouses(list);
        if (list.length === 1) setWarehouseId(list[0].id);
      })
      .catch((err) => active && setError(`โหลดข้อมูลไม่สำเร็จ: ${err?.message || err}`))
      .finally(() => active && setPartsLoading(false));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    // รายชื่อ Vendor ที่เคยใช้ (ถ้ายังไม่ได้รัน migration จะไม่มีคอลัมน์ ก็แค่ไม่มีรายการแนะนำ)
    let active = true;
    supabase
      .from('stock_transactions')
      .select('vendor_name')
      .not('vendor_name', 'is', null)
      .order('created_at', { ascending: false })
      .limit(500)
      .then(({ data, error: err }) => {
        if (!active || err) return;
        setVendorList([...new Set((data ?? []).map((r) => String(r.vendor_name || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th')));
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!mobile) return;
    try {
      if (poNo || deliveryNo || vendor) window.sessionStorage.setItem(HEADER_KEY, JSON.stringify({ poNo, deliveryNo, vendor }));
      else window.sessionStorage.removeItem(HEADER_KEY);
    } catch { /* ข้ามได้ */ }
  }, [mobile, poNo, deliveryNo, vendor]);

  function clearHeader() {
    setPoNo(''); setDeliveryNo(''); setVendor('');
    setCarried(false);
  }

  function onScan(code) {
    const hit = allParts.find((p) => String(p.part_code).trim().toLowerCase() === String(code).trim().toLowerCase());
    if (!hit) { setSearch(code); return; }
    handlePartPick(hit);
    if (mobile) setTimeout(() => document.getElementById('sa-qty')?.focus(), 80);
  }

  const categories = useMemo(
    () => [...new Set(allParts.map((p) => getCategoryCode(p)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th', { numeric: true })),
    [allParts]
  );
  // รายการในช่อง "สินค้า" กรองตามประเภทหลักอย่างเดียว ส่วนการค้นหาใช้ PartSearchBox (วิธีเดียวกับเมนูสร้างใบเบิก)
  const options = useMemo(() => {
    return allParts
      .filter((p) => !category || getCategoryCode(p) === category)
      .slice(0, 300);
  }, [allParts, category]);

  // เลือกสินค้าจากช่องค้นหา: ตั้งประเภทหลักและสินค้าให้ตรง แล้วล้างคำค้น
  function handlePartPick(picked) {
    setCategory(getCategoryCode(picked));
    setPartId(picked.id);
    setSearch('');
    setDone(null);
    setError('');
  }
  const part = useMemo(() => allParts.find((p) => p.id === partId) || null, [allParts, partId]);

  const balanceSeq = useRef(0); // เลขคำขอล่าสุด: คำตอบของคำขอเก่า (เปลี่ยนสินค้า/คลังเร็ว ๆ) ต้องไม่เขียนทับ
  const loadBalance = useCallback(async () => {
    const seq = ++balanceSeq.current;
    if (!partId || !warehouseId) {
      setOnHand(null);
      setBalanceLoading(false);
      return;
    }
    setBalanceLoading(true);
    const { data, error: err } = await supabase
      .from('stock_balances')
      .select('quantity_on_hand, quantity_reserved, location_id')
      .eq('part_id', partId)
      .eq('warehouse_id', warehouseId);
    if (seq !== balanceSeq.current) return;
    if (err) {
      setOnHand(null);
      setError(`โหลดยอดคงเหลือไม่สำเร็จ: ${err.message}`);
    } else {
      const rows = data ?? [];
      setOnHand(rows.reduce((s, r) => s + num(r.quantity_on_hand), 0));
      setReserved(rows.reduce((s, r) => s + num(r.quantity_reserved), 0));
    }
    setBalanceLoading(false);
  }, [partId, warehouseId]);

  useEffect(() => {
     
    loadBalance();
  }, [loadBalance]);

  const qty = quantity === '' ? null : Number(quantity);
  const startBalance = newMode ? 0 : onHand;
  const delta = qty == null || startBalance == null ? null : mode === 'receive' ? qty : qty - startBalance;
  const newBalance = delta == null || startBalance == null ? null : startBalance + delta;
  const newCategoryName = categoryFromCode(newCode);

  function validate() {
    if (newMode) {
      if (!newCode.trim()) return 'กรุณากรอกรหัสสินค้าใหม่';
      if (!newName.trim()) return 'กรุณากรอกชื่อสินค้าใหม่';
      if (newCode.trim().length < CATEGORY_LENGTH) return `รหัสสินค้าต้องยาวอย่างน้อย ${CATEGORY_LENGTH} ตัวอักษร (ประเภทหลักใช้ ${CATEGORY_LENGTH} ตัวแรกของรหัส)`;
    } else if (!part) return 'กรุณาเลือกสินค้า';
    if (!warehouseId) return 'กรุณาเลือกคลัง';
    // ระหว่างโหลด onHand ยังเป็นยอดของสินค้าตัวก่อนหน้า และถ้าโหลดพลาด onHand เป็น null → ส่วนต่าง/หน้าต่างยืนยันจะผิด
    if (!newMode && balanceLoading) return 'กำลังโหลดยอดคงเหลือ กรุณารอสักครู่แล้วกดบันทึกอีกครั้ง';
    if (!newMode && mode === 'adjust' && onHand == null) return 'ยังไม่ทราบยอดคงเหลือในระบบ จึงปรับยอดไม่ได้ กรุณาเลือกสินค้า/คลังใหม่อีกครั้งเพื่อโหลดยอด';
    if (qty == null || Number.isNaN(qty)) return 'กรุณากรอกจำนวน';
    if (mode === 'receive' && qty <= 0) return 'จำนวนรับเข้าต้องมากกว่า 0';
    if (mode === 'adjust' && qty < 0) return 'ยอดที่นับได้ต้องไม่ติดลบ';
    if (mode === 'adjust' && delta === 0) return 'ยอดที่นับได้เท่ากับยอดในระบบอยู่แล้ว';
    if (mode === 'adjust' && !note.trim()) return 'การปรับยอดต้องระบุเหตุผล';
    if (!newMode && newBalance != null && newBalance < reserved) return `ยอดใหม่ (${fmt(newBalance)}) ต่ำกว่ายอดที่ถูกจองไว้ (${fmt(reserved)})`;
    return '';
  }

  async function submit(event) {
    event.preventDefault();
    setDone(null);
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    const isReceive = mode === 'receive';
    const label = newMode ? `${newCode.trim()} ${newName.trim()} (สินค้าใหม่ · ประเภท ${newCategoryName})` : `${part.part_code} ${part.part_name}`;
    const unitText = newMode ? newUnit.trim() : part.unit || '';
    const extra = isReceive
      ? [poNo.trim() && `\nPO: ${poNo.trim()}`, deliveryNo.trim() && `\nใบส่งของ: ${deliveryNo.trim()}`, vendor.trim() && `\nVendor: ${vendor.trim()}`].filter(Boolean).join('')
      : '';
    const summary = isReceive
      ? `รับเข้า ${fmt(qty)} ${unitText}\n${label}\nยอดใหม่ ${fmt(newBalance)}${extra}`
      : `ปรับยอด ${fmt(onHand)} → ${fmt(qty)} (${delta > 0 ? '+' : ''}${fmt(delta)})\n${label}`;
    if (!window.confirm(`ยืนยันการบันทึก?\n\n${summary}`)) return;

    setSaving(true);
    setError('');
    let target = part;
    try {
      if (newMode) {
        // 1) เพิ่มสินค้าใหม่ (รวมประเภทหลักใหม่) ก่อน แล้วค่อยรับเข้า
        const created = await createPart({ code: newCode, name: newName, unit: newUnit, min: newMin, max: newMax });
        target = created;
        setAllParts((prev) => [...prev, created].sort((a, b) => String(a.part_code).localeCompare(String(b.part_code), 'th', { numeric: true })));
        setPartId(created.id);
        setNewMode(false);
        setCategory('');
      }
      const refText = isReceive
        ? [poNo.trim() && `PO ${poNo.trim()}`, deliveryNo.trim() && `ใบส่งของ ${deliveryNo.trim()}`].filter(Boolean).join(' / ')
        : referenceNo.trim();
      const noteText = isReceive ? [vendor.trim() && `Vendor: ${vendor.trim()}`, note.trim()].filter(Boolean).join(' · ') : note.trim();
      const { data, error: err } = await supabase.rpc('adjust_stock', {
        p_part_id: target.id,
        p_warehouse_id: warehouseId,
        p_mode: mode,
        p_quantity: qty,
        p_reference_no: refText || null,
        p_note: noteText || null,
        p_idempotency_key: idemKey,
      });
      if (err) throw err;
      if (isReceive && (poNo.trim() || deliveryNo.trim() || vendor.trim())) {
        // เก็บแยกคอลัมน์ (ต้องรัน migration 20261109) — ถ้ายังไม่มีก็ไม่เป็นไร เพราะข้อมูลเดียวกันอยู่ในเลขที่ PO/หมายเหตุแล้ว
        const { error: detailErr } = await supabase.rpc('record_receive_details', {
          p_idempotency_key: idemKey,
          p_po_no: poNo.trim() || null,
          p_delivery_note_no: deliveryNo.trim() || null,
          p_vendor_name: vendor.trim() || null,
        });
        if (detailErr) console.warn('record_receive_details:', detailErr.message);
        else if (vendor.trim()) setVendorList((prev) => (prev.includes(vendor.trim()) ? prev : [...prev, vendor.trim()].sort((a, b) => a.localeCompare(b, 'th'))));
      }
      notify.success(isReceive ? 'บันทึกรับเข้าสำเร็จ' : 'บันทึกการปรับยอดสำเร็จ');
      setDone({ part: target, delta: data?.delta ?? delta, balance: data?.balance ?? newBalance, mode });
      setQuantity('');
      setReferenceNo('');
      if (mobile && isReceive) setCarried(Boolean(poNo.trim() || deliveryNo.trim() || vendor.trim()));
      else if (!mobile) clearHeader();
      setNewCode(''); setNewName(''); setNewUnit(''); setNewMin(''); setNewMax('');
      setNote('');
      setIdemKey(newKey());
      await loadBalance();
    } catch (err) {
      if (target && target !== part) {
        setError(`สร้างสินค้าใหม่แล้ว (${target.part_code}) แต่บันทึกรับเข้าไม่สำเร็จ: ${err?.message || 'กรุณาลองใหม่'} — กดบันทึกอีกครั้งเพื่อรับเข้าสินค้าที่สร้างไว้`);
        setSaving(false);
        return;
      }
      console.error('Adjust stock error:', err);
      setError(`บันทึกไม่สำเร็จ: ${err?.message || 'กรุณาลองใหม่'}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="parts-panel">
      <style>{`
        .sa-grid { display: grid; gap: 14px; max-width: 760px; }
        .sa-field { display: grid; gap: 6px; font-size: 13px; font-weight: 700; color: #3b5273; }
        .sa-field input, .sa-field select, .sa-field textarea { min-height: 40px; padding: 9px 14px; font: inherit; font-size: 14px; font-weight: 500;
          border: 1.5px solid #c9d7e8; border-radius: 10px; background: #fff; }
        .sa-field input:focus, .sa-field select:focus, .sa-field textarea:focus { outline: none; border-color: #1f4e8c; box-shadow: 0 0 0 4px rgba(31, 78, 140, .15); }
        .sa-modes { display: flex; gap: 10px; flex-wrap: wrap; }
        .sa-mode { flex: 1 1 200px; padding: 12px 14px; border: 1.5px solid #c9d7e8; border-radius: 14px; background: #fff; cursor: pointer; font: inherit; text-align: left; }
        .sa-mode b { display: block; } .sa-mode span { font-size: 12px; color: #667487; }
        .sa-mode.on { border-color: #1d4ed8; background: #eff6ff; }
        .sa-balance { display: flex; flex-wrap: wrap; gap: 14px; padding: 12px 16px; border: 1px solid #dbe6f3; border-radius: 14px; background: #f6f9fd; }
        .sa-balance div { display: grid; } .sa-balance small { color: #667487; } .sa-balance strong { font-size: 20px; }
        .sa-preview { padding: 10px 14px; border-radius: 12px; background: #fffbeb; border: 1px solid #fde68a; font-size: 14px; }
        .sa-ok { padding: 12px 16px; border-radius: 12px; background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; }
        .sa-check { display: flex; gap: 10px; align-items: flex-start; padding: 12px 14px; border: 1.5px dashed #c9d7e8; border-radius: 14px; background: #fafcff; cursor: pointer; }
        .sa-check input { width: 20px; height: 20px; margin-top: 2px; }
        .sa-check small { color: #667487; font-weight: 400; }
        .sa-new { display: grid; gap: 12px; padding: 14px 16px; border: 1.5px solid #bfdbfe; border-radius: 14px; background: #f5faff; }
        .sa-new-title { font-weight: 800; color: #1e40af; }
        .sa-row2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
        .sa-link { all: unset; cursor: pointer; color: #1d4ed8; font-weight: 700; text-decoration: underline; }
      `}</style>

      <div className="parts-heading">
        <div>
          <h3>รับเข้า / ปรับยอดสต็อก</h3>
          <p className="description">บันทึกสินค้ารับเข้าคลัง หรือปรับยอดให้ตรงกับที่นับได้จริง — ทุกรายการจะแสดงในสต็อคการ์ดพร้อมชื่อผู้บันทึก</p>
        </div>
      </div>

      {error && <p className="error-message" role="alert">{error}</p>}
      {done && (
        <div className="sa-ok" role="status">
          บันทึก{done.mode === 'receive' ? 'รับเข้า' : 'ปรับยอด'}สำเร็จ: <span style={{ whiteSpace: 'nowrap' }}>{done.part.part_code}</span> ({done.delta > 0 ? '+' : ''}{fmt(done.delta)}) คงเหลือใหม่ <span style={{ whiteSpace: 'nowrap' }}>{fmt(done.balance)} {done.part.unit || ''}</span>{' '}
          <button type="button" className="sa-link" onClick={() => openPage?.('stock-card', done.part.id)}>ดูสต็อคการ์ด</button>
          {mobile && done.mode === 'receive' && <div style={{ marginTop: 10 }}><ScanButton onDetected={onScan} label="สแกนรายการถัดไป" style={{ width: '100%' }} /></div>}
        </div>
      )}

      <form className="sa-grid" onSubmit={submit} style={{ marginTop: done ? 14 : 0 }}>
        <div className="sa-modes" role="radiogroup" aria-label="ประเภทรายการ">
          <button type="button" role="radio" aria-checked={mode === 'receive'} className={`sa-mode ${mode === 'receive' ? 'on' : ''}`} onClick={() => setMode('receive')}>
            <b><Icon name="plus" size={14} /> รับเข้า</b><span>เพิ่มจำนวนที่รับเข้าคลัง</span>
          </button>
          <button type="button" role="radio" aria-checked={mode === 'adjust'} className={`sa-mode ${mode === 'adjust' ? 'on' : ''}`} onClick={() => { setMode('adjust'); setNewMode(false); }}>
            <b><Icon name="edit" size={14} /> ปรับยอด</b><span>ตั้งยอดให้เท่ากับที่นับได้จริง</span>
          </button>
        </div>

        {mode === 'receive' && (
          <label className="sa-check">
            <input type="checkbox" checked={newMode} onChange={(e) => { setNewMode(e.target.checked); setError(''); setDone(null); }} />
            <span><b>สินค้าใหม่ที่ยังไม่เคยมีในระบบ</b><br /><small>สร้างสินค้า (และประเภทหลักใหม่ได้) พร้อมรับเข้าในครั้งเดียว</small></span>
          </label>
        )}

        {!newMode && (<>
        <label className="sa-field">
          ประเภทหลัก
          <select value={category} disabled={partsLoading} onChange={(e) => { setCategory(e.target.value); setPartId(''); }}>
            <option value="">{partsLoading ? 'กำลังโหลด...' : '-- ทุกประเภท --'}</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <div className="sa-field">
          <label htmlFor="sa-search">ค้นหารหัสหรือชื่อสินค้า</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <PartSearchBox
                id="sa-search"
                parts={allParts}
                value={search}
                onChange={setSearch}
                onPick={handlePartPick}
                disabled={partsLoading}
                placeholder="พิมพ์รหัสหรือชื่อสินค้า หรือกดสแกน"
              />
            </div>
            <ScanButton onDetected={onScan} />
          </div>
        </div>
        <label className="sa-field">
          สินค้า
          <select value={partId} disabled={partsLoading} onChange={(e) => { setPartId(e.target.value); setDone(null); setError(''); }}>
            <option value="">-- เลือกสินค้า --</option>
            {part && !options.some((p) => p.id === part.id) && <option value={part.id}>{part.part_code} - {part.part_name}</option>}
            {options.map((p) => <option key={p.id} value={p.id}>{p.part_code} - {p.part_name}</option>)}
          </select>
        </label>
        </>)}

        {newMode && (
          <div className="sa-new">
            <div className="sa-new-title">ข้อมูลสินค้าใหม่</div>
            <label className="sa-field">
              ประเภทหลัก (อัตโนมัติ จาก {CATEGORY_LENGTH} ตัวแรกของรหัสสินค้า)
              <input type="text" value={newCategoryName || '-'} readOnly aria-readonly="true" />
            </label>
            <div className="sa-row2">
              <label className="sa-field">
                รหัสสินค้า
                <input type="text" value={newCode} onChange={(e) => setNewCode(e.target.value)} maxLength={60} />
              </label>
              <label className="sa-field">
                หน่วยนับ
                <input type="text" value={newUnit} onChange={(e) => setNewUnit(e.target.value)} placeholder="เช่น ชิ้น, กล่อง, ลิตร" maxLength={20} />
              </label>
            </div>
            <label className="sa-field">
              ชื่อสินค้า
              <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={200} />
            </label>
            <div className="sa-row2">
              <label className="sa-field">
                Min Level (ไม่บังคับ)
                <input type="number" inputMode="decimal" min="0" step="any" value={newMin} onChange={(e) => setNewMin(e.target.value)} />
              </label>
              <label className="sa-field">
                Max Level (ไม่บังคับ)
                <input type="number" inputMode="decimal" min="0" step="any" value={newMax} onChange={(e) => setNewMax(e.target.value)} />
              </label>
            </div>
          </div>
        )}

        <label className="sa-field">
          คลัง
          <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
            <option value="">-- เลือกคลัง --</option>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </label>

        {!newMode && part && warehouseId && (
          <div className="sa-balance">
            <div><small>คงเหลือในระบบ</small><strong>{balanceLoading || onHand == null ? '...' : `${fmt(onHand)} ${part.unit || ''}`}</strong></div>
            <div><small>จองไว้</small><strong>{fmt(reserved)}</strong></div>
          </div>
        )}


        <label className="sa-field">
          {mode === 'receive' ? 'จำนวนที่รับเข้า' : 'ยอดที่นับได้จริง'}
          <input id="sa-qty" type="number" inputMode="decimal" min="0" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </label>

        {delta != null && !Number.isNaN(delta) && (
          <div className="sa-preview">
            ส่วนต่าง <b>{delta > 0 ? '+' : ''}{fmt(delta)}</b> → ยอดคงเหลือใหม่ <b>{fmt(newBalance)}</b> {newMode ? newUnit : part?.unit || ''}
          </div>
        )}

        {mode === 'receive' ? (
          <>
            {mobile && carried && (
              <div className="sa-preview" role="note">
                ใช้ PO / ใบส่งของ / Vendor จากรายการก่อน{' '}
                <button type="button" className="sa-link" style={{ display: 'inline-block', paddingBlock: 12 }} onClick={clearHeader}>เริ่มใบใหม่</button>
              </div>
            )}
            <div className="sa-row2">
              <label className="sa-field">
                เลขที่ PO
                <input type="text" value={poNo} onChange={(e) => setPoNo(e.target.value)} maxLength={60} />
              </label>
              <label className="sa-field">
                เลขที่ใบส่งของ
                <input type="text" value={deliveryNo} onChange={(e) => setDeliveryNo(e.target.value)} maxLength={60} />
              </label>
            </div>
            <label className="sa-field">
              ชื่อ Vendor
              <input type="text" list="sa-vendors" value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="พิมพ์ชื่อผู้ขาย / ซัพพลายเออร์" maxLength={120} />
              <datalist id="sa-vendors">{vendorList.map((v) => <option key={v} value={v} />)}</datalist>
            </label>
          </>
        ) : (
          <label className="sa-field">
            เลขที่ PO (ไม่บังคับ)
            <input type="text" value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} />
          </label>
        )}
        <label className="sa-field">
          {mode === 'adjust' ? 'เหตุผลการปรับยอด (บังคับ)' : 'หมายเหตุ (ไม่บังคับ)'}
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>

        <div>
          <button type="submit" className="btn btn-primary" disabled={saving || partsLoading}>
            {saving ? 'กำลังบันทึก...' : mode === 'receive' ? 'บันทึกรับเข้า' : 'บันทึกการปรับยอด'}
          </button>
        </div>
      </form>
    </section>
  );
}
