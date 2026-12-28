import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { clickable } from '../../lib/core/clickable.js';
import Icon from '../../components/common/Icon.jsx';
import { TYPE_LABELS } from '../../components/stock/PartStockInfo.jsx';
import { prefetchPdfExport, exportStockCardPdf, exportStockRequestPdf, exportAllProductsPdf } from '../../lib/export/exportPdfLazy.js';
import { exportStockCardXlsx, exportAllProductsXlsx } from '../../lib/export/exportForms.js';
import { progressText, updateTransactionLabel, updateTransactionNote, deleteTransactionRow, isCardRow, markCountRow, applyOpening, loadOpening, saveOpening, loadExtraRows, computeExtraBalances, parseQty, addExtraRow, updateExtraRow, deleteExtraRow, updateCountRow, loadCountRecords, hideCountRecord } from '../../lib/stock/stockCards.js';
import { loadAllActiveParts, getCategoryCode, loadStockByPart, updatePartLevels } from '../../lib/stock/parts.js';
import PartSearchBox from '../../components/stock/PartSearchBox.jsx';
import { useIsMobile } from '../../components/layout/MobileMenu.jsx';
import { STATUS_LABELS, STATUS_COLORS } from '../../lib/core/constants.js';
import { applyRequestRefs } from '../../lib/stock/requestRefs.js';

/**
 * สต็อคการ์ด (Stock Card)
 * - เลือกสินค้า (ค้นหาด้วยรหัส/ชื่อ) + ช่วงวันที่ + คลัง (ถ้ามีหลายคลัง)
 * - แสดงยอดยกมา / รับเข้า / จ่ายออก / คงเหลือ ทุกรายการเคลื่อนไหวจาก stock_transactions
 * - ยอดคงเหลือหลังแต่ละรายการคำนวณย้อนจากยอดจริงใน stock_balances
 *   (ถ้า stock_transactions มีคอลัมน์ balance_after / quantity_after จะใช้ค่านั้นก่อน)
 * - ประวัติ: ใบเบิกที่ค้างอยู่ + ความเคลื่อนไหว (เรียงวันที่จากเก่าไปใหม่)
 * - ดาวน์โหลด PDF และ CSV (เปิดใน Excel ได้)
 */

const OPEN_STATUSES = [
  'pending_department', 'pending_final', 'pending_approval', 'approved',
  'pending_issue', 'waiting_stock', 'reserved', 'partially_issued',
];
const BATCH = 1000;
const MAX_ROWS = 10000;

const num = (value) => Number(value || 0);
const fmtQty = (value) =>
  num(value).toLocaleString('th-TH', { maximumFractionDigits: 3 });

function fmtDate(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' });
}

function fmtDateTime(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const rowTime = (row) =>
  new Date(row.created_at || row.performed_at || row.transaction_at || 0).getTime();

/** คำนวณยอดคงเหลือหลังทุกรายการ (rows เรียงเก่า → ใหม่) */
export function buildLedger(rows, currentOnHand) {
  const sorted = [...rows].sort((a, b) => rowTime(a) - rowTime(b));
  const hasStored = sorted.length > 0 && sorted.every((r) => r.balance_after != null || r.quantity_after != null);

  let after;
  if (hasStored) {
    after = sorted.map((r) => num(r.balance_after ?? r.quantity_after));
  } else if (currentOnHand != null) {
    // ย้อนจากยอดจริงปัจจุบัน
    after = new Array(sorted.length);
    let running = currentOnHand;
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
      after[i] = running;
      running -= num(sorted[i].quantity_delta);
    }
  } else {
    let running = 0;
    after = sorted.map((r) => {
      running += num(r.quantity_delta);
      return running;
    });
  }

  return sorted.map((row, i) => {
    const delta = num(row.quantity_delta);
    return {
      ...row,
      delta,
      qtyIn: delta > 0 ? delta : 0,
      qtyOut: delta < 0 ? -delta : 0,
      balanceAfter: after[i],
      balanceBefore: after[i] - delta,
    };
  });
}

// เลขที่อ้างอิง: เลขที่ใบเบิก / เลขที่ใบคืนของ / เลขที่ใบคืนเปล่า เท่านั้น (ไม่ใช้ PO / ใบส่งของ)
const refText = (r) => r.reference_no || 'N/A';
const noteText_ = (r) =>
  [r.vendor_name && !String(r.note || '').includes(r.vendor_name) && `Vendor: ${r.vendor_name}`, r.note].filter(Boolean).join(' · ') || 'N/A';

// แถวรับเข้า (transaction_type = receive) แสดงเป็นสีแดงทั้งแถว
// ช่องรับเข้า "มียอด" = ไม่ว่าง ไม่ใช่ N/A และไม่ใช่ 0
const hasQtyIn = (v) => {
  if (v === null || v === undefined) return false;
  const t = String(v).trim();
  if (!t || /^n\/?a$/i.test(t) || t === '-') return false;
  const n = Number(t.replace(/,/g, ''));
  return Number.isNaN(n) ? true : n !== 0;
};
const isReceiveRow = (r) =>
  String(r?.transaction_type || '').toLowerCase() === 'receive' || hasQtyIn(r?.count_row ? r?.count_in : r?.qtyIn);

export default function StockCardPage({ openPage, focusId = '' }) {
  useEffect(() => {
    prefetchPdfExport(); // โหลดตัวส่งออก PDF ล่วงหน้าตอนว่าง ให้กดครั้งแรกไม่ต้องรอ
  }, []);
  // เลือกแบบเดียวกับหน้า "รายการสินค้า": 1) ประเภทหลัก 2) รายการสินค้า 3) ค้นหารหัส/ชื่อ
  const [allParts, setAllParts] = useState([]);
  const [partsLoading, setPartsLoading] = useState(true);
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [partId, setPartId] = useState(focusId || '');

  // ช่วงวันที่: ปัจจุบันยังไม่มีช่องกรองบนหน้าจอ คงเป็นค่าว่าง (ไม่กรอง) ไว้ให้ส่วนคำนวณ/ส่งออกใช้
  const [dateFrom] = useState('');
  const [dateTo] = useState('');
  const [warehouseId, setWarehouseId] = useState('all');

  const [rawRows, setRawRows] = useState([]);
  const [balances, setBalances] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [names, setNames] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [requestPdfId, setRequestPdfId] = useState(null);
  const [pending, setPending] = useState([]);
  const [allBusy, setAllBusy] = useState('');
  const [allProgress, setAllProgress] = useState(null);
  const [editId, setEditId] = useState(null);
  const [editText, setEditText] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [noteEditId, setNoteEditId] = useState(null);
  const [noteText, setNoteText] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const [minInput, setMinInput] = useState('');
  const [maxInput, setMaxInput] = useState('');
  const [levelSaving, setLevelSaving] = useState(false);
  const [levelMsg, setLevelMsg] = useState('');
  const minInputRef = useRef(null);
  const loadSeq = useRef(0); // เลขคำขอโหลดล่าสุด: คำตอบของคำขอเก่าที่มาช้าจะถูกทิ้ง (เหมือน ForecastPage / ReturnMaterialPage)
  const loadedPartRef = useRef(''); // สินค้าที่ข้อมูลบนจอเป็นของมันอยู่ตอนนี้
  const [extraRows, setExtraRows] = useState([]);
  const [extraForm, setExtraForm] = useState(null); // { id?, row_date, list_label, reference_no, qty_in, qty_out, balance, performer_name, note }
  const [extraSaving, setExtraSaving] = useState(false);
  const [countForm, setCountForm] = useState(null); // แก้แถวนับสต็อก: { id, row_date, list_label, reference_no, qty_in, qty_out, balance, note, autoBal }
  const [countSaving, setCountSaving] = useState(false);
  const [rowDeleting, setRowDeleting] = useState(false);
  const [openingOverride, setOpeningOverride] = useState(null); // ยอดยกมาที่แก้เอง (null = ใช้ค่าอัตโนมัติ)
  const [openingEdit, setOpeningEdit] = useState(false);
  const [openingText, setOpeningText] = useState('');
  const [openingSaving, setOpeningSaving] = useState(false);

  /* ---------- โหลดสินค้าทั้งหมด (ใช้ตัวโหลดเดียวกับหน้ารายการสินค้า) ---------- */
  useEffect(() => {
    let active = true;
    loadAllActiveParts()
      .then((data) => {
        if (active) setAllParts(data);
      })
      .catch((err) => {
        if (active) setError(`โหลดรายการสินค้าไม่สำเร็จ: ${err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS'}`);
      })
      .finally(() => {
        if (active) setPartsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const categories = useMemo(
    () =>
      [...new Set(allParts.map((p) => getCategoryCode(p)).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, 'th', { numeric: true })
      ),
    [allParts]
  );

  // รายการสินค้าในประเภทที่เลือก (ถ้ายังไม่เลือกประเภท = ทุกประเภท)
  // ช่องค้นหาด้านล่างใช้ PartSearchBox (ค้นจากสินค้าทั้งหมด มีรายการแนะนำ) แบบเดียวกับเมนูสร้างใบเบิก
  const productOptions = useMemo(
    () => allParts.filter((p) => !category || getCategoryCode(p) === category),
    [allParts, category]
  );

  const part = useMemo(() => allParts.find((p) => p.id === partId) || null, [allParts, partId]);

  const levelBase = useMemo(() => ({
    min: part?.min_stock != null && Number(part.min_stock) > 0 ? String(part.min_stock) : '',
    max: part?.max_stock != null && part.max_stock !== '' ? String(part.max_stock) : '',
  }), [part]);
  const levelDirty = minInput !== levelBase.min || maxInput !== levelBase.max;
  function resetLevels() {
    setMinInput(levelBase.min);
    setMaxInput(levelBase.max);
    setLevelMsg('');
  }
  function levelKeyDown(e) {
    if (e.key === 'Enter') { e.preventDefault(); if (levelDirty) saveLevels(); }
    else if (e.key === 'Escape') { e.preventDefault(); resetLevels(); }
  }

  useEffect(() => {
    setMinInput(part?.min_stock != null && Number(part.min_stock) > 0 ? String(part.min_stock) : '');
    setMaxInput(part?.max_stock != null && part.max_stock !== '' ? String(part.max_stock) : '');
  }, [part]);
  // มือถือ: เลือกสินค้าแล้วเลื่อนไปที่การ์ดเลย (การ์ดอยู่ใต้ตัวกรองและปุ่มส่งออก มองไม่เห็นในจอแรก)
  const mobile = useIsMobile();
  const cardRef = useRef(null);
  useEffect(() => {
    if (mobile && part?.id) cardRef.current?.scrollIntoView?.({ block: 'start' });
  }, [mobile, part?.id]);
  // ล้างข้อความผลบันทึกเฉพาะตอนเปลี่ยนสินค้า (ถ้าล้างทุกครั้งที่ part เปลี่ยน ข้อความ "บันทึกแล้ว" จะหายทันที)
  useEffect(() => {
    setLevelMsg('');
  }, [part?.id]);

  /* ---------- โหลดความเคลื่อนไหวของสินค้า ---------- */
  const loadCard = useCallback(async (target) => {
    if (!target) return;
    const seq = (loadSeq.current += 1);
    const isCurrent = () => seq === loadSeq.current;
    const clearCardData = () => {
      setRawRows([]);
      setBalances([]);
      setPending([]);
      setNames({});
      setExtraRows([]);
      setOpeningOverride(null);
      setOpeningEdit(false);
      setExtraForm(null);
      setCountForm(null);
      setEditId(null);
      setNoteEditId(null);
    };
    // เปลี่ยนสินค้า: ล้างข้อมูลของสินค้าตัวเดิมก่อน ไม่ให้การ์ดสรุปแสดงตัวเลขผิดตัวระหว่างโหลด (รีเฟรชสินค้าเดิมไม่ล้าง)
    if (loadedPartRef.current !== target.id) {
      loadedPartRef.current = target.id;
      clearCardData();
    }
    setLoading(true);
    setError('');
    try {
      const rows = [];
      for (let from = 0; from < MAX_ROWS; from += BATCH) {
        const { data, error: err } = await supabase
          .from('stock_transactions')
          .select('*')
          .eq('part_id', target.id)
          .order('created_at', { ascending: true })
          .order('id')
          .range(from, from + BATCH - 1);
        if (err) throw err;
        rows.push(...(data ?? []));
        if ((data ?? []).length < BATCH) break;
      }

      try {
        rows.push(...((await loadCountRecords([target.id])).get(target.id) ?? [])); // ผลนับที่ยอดตรง
      } catch (err) {
        console.error('Load count records error:', err);
      }

      const [balanceResult, warehouseResult] = await Promise.all([
        supabase.from('stock_balances').select('*').eq('part_id', target.id),
        supabase.from('warehouses').select('id, name'),
      ]);

      const userIds = [...new Set(rows.map((r) => r.performed_by).filter(Boolean))];
      const nameMap = {};
      for (let i = 0; i < userIds.length; i += 150) {
        const { data } = await supabase
          .from('profiles')
          .select('user_id, full_name')
          .in('user_id', userIds.slice(i, i + 150));
        (data ?? []).forEach((p) => {
          nameMap[p.user_id] = p.full_name || '';
        });
      }

      // ใบเบิกที่ยังค้างอยู่ที่มีสินค้านี้
      let pendingList = [];
      try {
        const itemRes = await supabase
          .from('stock_request_items')
          .select('request_id, quantity_requested')
          .eq('part_id', target.id)
          .limit(500);
        const qtyByRequest = {};
        (itemRes.error ? [] : itemRes.data ?? []).forEach((r) => {
          qtyByRequest[r.request_id] = (qtyByRequest[r.request_id] || 0) + num(r.quantity_requested);
        });
        const ids = Object.keys(qtyByRequest);
        for (let i = 0; i < ids.length; i += 150) {
          const { data } = await supabase
            .from('stock_requests')
            .select('id, request_no, status, created_at')
            .in('id', ids.slice(i, i + 150))
            .in('status', OPEN_STATUSES);
          pendingList = pendingList.concat(data ?? []);
        }
        pendingList = pendingList
          .map((r) => ({ ...r, qty: qtyByRequest[r.id] }))
          .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      } catch (err) {
        console.error('Load pending requests error:', err);
        pendingList = [];
      }

      let openingValue = null;
      try {
        openingValue = await loadOpening(target.id);
      } catch (err) {
        console.error('Load opening error:', err);
      }

      let extra = [];
      try {
        extra = await loadExtraRows(target.id);
      } catch (err) {
        console.error('Load extra rows error:', err);
      }
      const refRows = await applyRequestRefs(rows, { stockCard: true });

      // ตั้งค่าทุกอย่างพร้อมกันตอนท้ายเท่านั้น และทิ้งทั้งหมดถ้ามีคำขอที่ใหม่กว่าแล้ว
      if (!isCurrent()) return;
      setOpeningOverride(openingValue);
      setOpeningEdit(false);
      setExtraRows(extra);
      setPending(pendingList);
      setRawRows(refRows);
      setBalances(balanceResult.error ? [] : balanceResult.data ?? []);
      setWarehouses(warehouseResult.error ? [] : warehouseResult.data ?? []);
      setNames(nameMap);
    } catch (err) {
      if (!isCurrent()) return;
      console.error('Load stock card error:', err);
      setError(`โหลดสต็อคการ์ดไม่สำเร็จ: ${err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS ของ stock_transactions'}`);
      clearCardData(); // ไม่ปล่อยยอด/บรรทัดเพิ่มของรอบก่อนค้างอยู่ในการ์ดสรุป
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []);

  // โหลดใหม่เฉพาะเมื่อ "เปลี่ยนสินค้า" (ผูกกับ id ไม่ใช่ตัว object: บันทึก Min/Max แล้ว allParts ถูกแทนที่ ไม่ต้องโหลดการ์ดซ้ำ)
  const activePartId = part?.id ?? '';
  useEffect(() => {
    if (activePartId) {
      loadCard({ id: activePartId });
    } else {
      loadSeq.current += 1; // เลิกรอคำตอบของสินค้าที่เลือกไว้ก่อนหน้า
      loadedPartRef.current = '';
      setLoading(false);
    }
  }, [activePartId, loadCard]);

  /* ---------- คำนวณสมุดบัญชีสต็อก ---------- */
  const hasWarehouseColumn = rawRows.some((r) => r.warehouse_id);
  const warehouseOptions = useMemo(() => {
    const ids = new Set([
      ...rawRows.map((r) => r.warehouse_id).filter(Boolean),
      ...balances.map((b) => b.warehouse_id).filter(Boolean),
    ]);
    return warehouses.filter((w) => ids.has(w.id));
  }, [rawRows, balances, warehouses]);
  const showWarehouseFilter = hasWarehouseColumn && warehouseOptions.length > 1;
  const warehouseName =
    warehouseId === 'all'
      ? showWarehouseFilter
        ? 'ทุกคลัง'
        : ''
      : warehouseOptions.find((w) => w.id === warehouseId)?.name || '';

  const scoped = useMemo(() => {
    const byWh = (row) => warehouseId === 'all' || !row.warehouse_id || row.warehouse_id === warehouseId;
    const rows = rawRows.filter(byWh);
    const bal = balances.filter(byWh);
    const onHand = balances.length ? bal.reduce((s, b) => s + num(b.quantity_on_hand), 0) : null;
    const reserved = bal.reduce((s, b) => s + num(b.quantity_reserved), 0);
    return { rows, onHand, reserved };
  }, [rawRows, balances, warehouseId]);

  const fullLedger = useMemo(() => buildLedger(scoped.rows, scoped.onHand), [scoped]);
  // แสดงเฉพาะแถวที่มาจากการเบิก/รับคืน (ยอดคำนวณจากทุกรายการแล้ว จึงไม่เพี้ยน)
  const cardLedger = useMemo(() => {
    // markCountRow เปลี่ยนวันที่ของแถวนับสต็อกเป็นวันที่ที่ตั้งไว้ จึงต้องเรียงใหม่ตามวันที่ที่แสดง (เก่า → ใหม่)
    // ใช้ index เป็นตัวตัดสินเมื่อวันที่เท่ากัน เพื่อให้ลำดับเดิมคงที่
    const rows = fullLedger
      .filter(isCardRow)
      .map(markCountRow)
      .map((r, i) => ({ r, i }))
      .sort((a, b) => rowTime(a.r) - rowTime(b.r) || a.i - b.i)
      .map(({ r }) => r);
    // ถ้าตั้งยอดยกมาเอง ให้คำนวณยอดคงเหลือต่อจากค่านั้น (แสดงผลเท่านั้น ไม่กระทบยอดจริง)
    return openingOverride != null ? applyOpening(rows, openingOverride) : rows;
  }, [fullLedger, openingOverride]);
  // ยอดยกมาตั้งต้น (ก่อนแถวแรก) — ใช้เป็นค่าเริ่มต้นตอนแก้ไข
  const baseOpening = openingOverride ?? (cardLedger.length ? cardLedger[0].balanceBefore : scoped.onHand ?? 0);

  const view = useMemo(() => {
    const fromMs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : -Infinity;
    const toMs = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : Infinity;
    const inRange = cardLedger.filter((r) => {
      const t = rowTime(r);
      return t >= fromMs && t <= toMs;
    });
    const opening = inRange.length
      ? inRange[0].balanceBefore
      : cardLedger.length || openingOverride != null
        ? cardLedger.filter((r) => rowTime(r) < fromMs).slice(-1)[0]?.balanceAfter ?? baseOpening
        : fullLedger.length
          ? fullLedger.filter((r) => rowTime(r) < fromMs).slice(-1)[0]?.balanceAfter ?? 0
          : scoped.onHand ?? 0;
    const totalIn = inRange.reduce((s, r) => s + r.qtyIn, 0);
    const totalOut = inRange.reduce((s, r) => s + r.qtyOut, 0);
    const closing = inRange.length ? inRange[inRange.length - 1].balanceAfter : opening;
    // แสดง/ส่งออกโดยเรียงวันที่จากเก่าไปใหม่
    return { rows: inRange, opening, totalIn, totalOut, closing };
  }, [fullLedger, cardLedger, baseOpening, openingOverride, dateFrom, dateTo, scoped.onHand]);


  function handleCategoryChange(event) {
    setCategory(event.target.value);
    setPartId('');
    setWarehouseId('all');
  }

  function handlePartChange(event) {
    setPartId(event.target.value);
    setWarehouseId('all');
  }

  // เลือกสินค้าจากช่องค้นหา: ตั้งประเภทหลักและสินค้าให้ตรง แล้วล้างคำค้น
  function handlePartPick(picked) {
    setCategory(getCategoryCode(picked));
    setPartId(picked.id);
    setWarehouseId('all');
    setSearch('');
  }

  

  async function printRequestPdf(requestId) {
    if (requestPdfId) return;
    setRequestPdfId(requestId);
    try {
      await exportStockRequestPdf({ id: requestId });
    } catch (err) {
      setError(err?.message || 'ดาวน์โหลด PDF ไม่สำเร็จ');
    } finally {
      setRequestPdfId(null);
    }
  }

  // ช่องวันที่ของบรรทัดเพิ่มเติมใช้ type="date" (YYYY-MM-DD) — เดิมใช้ datetime-local ซึ่งถ้าเลือกแค่วันที่ไม่ใส่เวลา ค่าจะว่างแล้ววันที่ไม่ถูกบันทึก
  const toLocalInput = (value) => {
    const d = value ? new Date(value) : new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  function openExtraForm(row) {
    setError('');
    setCountForm(null);
    setExtraForm(
      row
        ? { id: row.id, row_date: row.row_date ? toLocalInput(row.row_date) : '', list_label: row.list_label || '', reference_no: row.reference_no || '', qty_in: row.qty_in ?? '', qty_out: row.qty_out ?? '', balance: row.balance ?? '', performer_name: row.performer_name || '', note: row.note || '' }
        : { row_date: '', list_label: '', reference_no: '', qty_in: '', qty_out: '', balance: '', performer_name: '', note: '' }
    );
  }

  async function saveExtra() {
    if (!extraForm || extraSaving || !part) return;
    setExtraSaving(true);
    setError('');
    try {
      if (extraForm.id) {
        const saved = await updateExtraRow(extraForm.id, extraForm);
        setExtraRows((prev) => prev.map((r) => (r.id === saved.id ? saved : r)));
      } else {
        const saved = await addExtraRow(part.id, extraForm);
        setExtraRows((prev) => [...prev, saved]);
      }
      setExtraForm(null);
    } catch (err) {
      setError(`บันทึกบรรทัดเพิ่มไม่สำเร็จ: ${err?.message || 'กรุณาลองใหม่'}`);
    } finally {
      setExtraSaving(false);
    }
  }

  async function removeExtra(row) {
    if (extraSaving) return;
    if (!window.confirm('ลบบรรทัดนี้ออกจากสต็อคการ์ด?')) return;
    setExtraSaving(true);
    setError('');
    try {
      await deleteExtraRow(row.id);
      setExtraRows((prev) => prev.filter((r) => r.id !== row.id));
    } catch (err) {
      setError(`ลบบรรทัดไม่สำเร็จ: ${err?.message || 'กรุณาลองใหม่'}`);
    } finally {
      setExtraSaving(false);
    }
  }

  // บรรทัดเพิ่มเติม: ใส่ท้ายตารางเสมอ ไม่มีจำนวน ยอดคงเหลือคงเดิม (ใช้ร่วมกับ PDF / Excel)
  const extraBalances = computeExtraBalances(extraRows, view.closing);
  // สรุปบนการ์ด/PDF/Excel: รวมตัวเลขจากบรรทัดเพิ่มเติมด้วย (ข้อความที่ไม่ใช่ตัวเลขข้ามไป) — แสดงอย่างเดียว ไม่กระทบยอดจริง
  const extraSum = (key) => extraRows.reduce((t, r) => t + (parseQty(r[key]) ?? 0), 0);
  const lastExtraBal = [...extraBalances].reverse().map(parseQty).find((n) => n != null);
  const shown = {
    totalIn: Math.round((view.totalIn + extraSum('qty_in')) * 1000) / 1000,
    totalOut: Math.round((view.totalOut + extraSum('qty_out')) * 1000) / 1000,
    closing: lastExtraBal ?? view.closing,
  };
  const extraAsRows = extraRows.map((r, i) => ({
    id: `extra-${r.id}`,
    extra: true,
    created_at: r.row_date,
    list_label: r.list_label || '',
    // ช่องที่กรอกเอง (แสดง/พิมพ์อย่างเดียว ไม่กระทบยอดจริง)
    extra_ref: r.reference_no || '',
    extra_qin: r.qty_in ?? null,
    extra_qout: r.qty_out ?? null,
    extra_bal: extraBalances[i] || null,
    extra_by: r.performer_name || '',
    extra_note: r.note || '',
    delta: 0,
    qtyIn: 0,
    qtyOut: 0,
    balanceAfter: view.closing,
    balanceBefore: view.closing,
  }));

  const rowLabel = (row) =>
    row.list_label || TYPE_LABELS[row.transaction_type] || (row.delta < 0 ? 'ตัดสต็อก' : 'เพิ่มสต็อก');

  function openCountForm(row) {
    setError('');
    setExtraForm(null);
    setCountForm({
      id: row.id,
      isRecord: !!row.count_record,
      row_date: row.count_date || toLocalInput(row.created_at),
      list_label: row.list_label || row.count_default_label || '',
      reference_no: row.reference_no || '',
      qty_in: row.count_in ?? '',
      qty_out: row.count_out ?? '',
      balance: row.count_bal ?? '',
      note: row.count_note ?? '',
      autoBal: fmtQty(row.count_qty ?? row.balanceAfter),
    });
    setTimeout(() => document.getElementById('sc-count-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  }

  async function saveCountForm() {
    if (!countForm || countSaving) return;
    setCountSaving(true);
    setError('');
    try {
      await updateCountRow(countForm.id, countForm, countForm.isRecord);
      setCountForm(null);
      await loadCard(part);
    } catch (err) {
      setError(`แก้ไขแถวนับสต็อกไม่สำเร็จ: ${err?.message || 'กรุณาลองใหม่'}`);
    } finally {
      setCountSaving(false);
    }
  }

  function startEdit(row) {
    setEditId(row.id);
    setEditText(rowLabel(row));
    setError('');
  }

  function startNoteEdit(row) {
    const current = noteText_(row);
    setNoteEditId(row.id);
    setNoteText(current === 'N/A' ? '' : current);
    setError('');
  }

  function cancelNoteEdit() {
    setNoteEditId(null);
    setNoteText('');
  }

  async function saveNote(row) {
    if (noteSaving || !row.id) return;
    setNoteSaving(true);
    setError('');
    try {
      const text = noteText.trim();
      await updateTransactionNote(row.id, text);
      if (text) {
        setRawRows((prev) =>
          prev.map((r) => (r.id === row.id ? { ...r, card_note: text, note: text, vendor_name: null, from_request: true } : r))
        );
      } else {
        await loadCard(part); // ล้างข้อความ → กลับไปใช้ค่าอัตโนมัติ
      }
      cancelNoteEdit();
    } catch (err) {
      setError(`แก้ไขช่องหมายเหตุไม่สำเร็จ: ${err?.message || 'กรุณาลองใหม่'}`);
    } finally {
      setNoteSaving(false);
    }
  }

  function startOpeningEdit() {
    setOpeningText(String(baseOpening));
    setOpeningEdit(true);
    setError('');
  }

  async function saveOpeningEdit(clear = false) {
    if (!part || openingSaving) return;
    setOpeningSaving(true);
    setError('');
    try {
      const saved = await saveOpening(part.id, clear ? null : openingText === '' ? null : openingText);
      setOpeningOverride(saved);
      setOpeningEdit(false);
    } catch (err) {
      setError(`แก้ไขยอดยกมาไม่สำเร็จ: ${err?.message || 'กรุณาลองใหม่'}`);
    } finally {
      setOpeningSaving(false);
    }
  }

  async function removeRow(row) {
    if (!row.id || rowDeleting) return;
    if (!window.confirm('ลบแถวนี้ออกจากสต็อคการ์ด?\n\n(ซ่อนออกจากการ์ดถาวร ไม่กระทบยอดคงเหลือจริง และข้อมูลยังเก็บในฐานข้อมูล)')) return;
    setRowDeleting(true);
    setError('');
    try {
      if (row.count_record) await hideCountRecord(row.id);
      else await deleteTransactionRow(row.id);
      setRawRows((prev) => prev.filter((r) => r.id !== row.id));
    } catch (err) {
      setError(`ลบแถวไม่สำเร็จ: ${err?.message || 'กรุณาลองใหม่'}`);
    } finally {
      setRowDeleting(false);
    }
  }

  function cancelEdit() {
    setEditId(null);
    setEditText('');
  }

  async function saveEdit(row) {
    if (editSaving || !row.id) return;
    setEditSaving(true);
    setError('');
    try {
      const text = editText.trim();
      await updateTransactionLabel(row.id, text);
      // ถ้าล้างข้อความ ให้โหลดใหม่เพื่อกลับไปใช้ค่าอัตโนมัติ
      if (text) {
        setRawRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, list_label: text } : r)));
      } else {
        await loadCard(part);
      }
      cancelEdit();
    } catch (err) {
      setError(`แก้ไขช่องรายการไม่สำเร็จ: ${err?.message || 'กรุณาลองใหม่'}`);
    } finally {
      setEditSaving(false);
    }
  }

  async function saveLevels() {
    if (!part || levelSaving) return;
    setLevelSaving(true);
    setLevelMsg('');
    try {
      const saved = await updatePartLevels(part.id, minInput, maxInput);
      setAllParts((prev) => prev.map((p) => (p.id === part.id ? { ...p, ...saved } : p)));
      setLevelMsg('บันทึก Min / Max Level แล้ว');
    } catch (err) {
      setLevelMsg(`บันทึกไม่สำเร็จ: ${err?.message || 'กรุณาลองใหม่'}`);
    } finally {
      setLevelSaving(false);
    }
  }

  // ส่งออกรายการสินค้าทั้งหมด (ตามประเภทหลักที่เลือก ถ้าไม่เลือก = ทุกประเภท) พร้อมยอดคงเหลือ, Min Level, Max Level
  async function exportAll(kind) {
    if (allBusy) return;
    setAllBusy(kind);
    setError('');
    try {
      const list = category ? allParts.filter((p) => getCategoryCode(p) === category) : allParts;
      if (list.length === 0) throw new Error('ไม่มีสินค้าให้ส่งออก');
      const stockMap = await loadStockByPart();
      const args = { parts: list, stockMap, categoryLabel: category, onProgress: setAllProgress };
      if (kind === 'pdf') await exportAllProductsPdf(args);
      else await exportAllProductsXlsx(args);
    } catch (err) {
      setError(err?.message || 'ส่งออกรายการสินค้าไม่สำเร็จ');
    } finally {
      setAllBusy('');
      setAllProgress(null);
    }
  }

  const cardArgs = () => ({
    part,
    rows: [...view.rows, ...extraAsRows],
    names,
    summary: { opening: view.opening, totalIn: shown.totalIn, totalOut: shown.totalOut, closing: shown.closing, reserved: scoped.reserved, onHand: scoped.onHand },
    pending,
    range: { from: dateFrom, to: dateTo },
    warehouseName,
    typeLabels: TYPE_LABELS,
  });

  async function downloadXlsx() {
    setPdfBusy(true);
    try {
      await exportStockCardXlsx(cardArgs());
    } catch (err) {
      setError(err?.message || 'ดาวน์โหลด Excel ไม่สำเร็จ');
    } finally {
      setPdfBusy(false);
    }
  }

  async function printPdf() {
    setPdfBusy(true);
    try {
      await exportStockCardPdf({
        part,
        rows: [...view.rows, ...extraAsRows],
        names,
        summary: { opening: view.opening, totalIn: shown.totalIn, totalOut: shown.totalOut, closing: shown.closing, reserved: scoped.reserved, onHand: scoped.onHand },
        pending,
        range: { from: dateFrom, to: dateTo },
        warehouseName,
        typeLabels: TYPE_LABELS,
      });
    } catch (err) {
      setError(err?.message || 'ดาวน์โหลด PDF ไม่สำเร็จ');
    } finally {
      setPdfBusy(false);
    }
  }

  return (
    <section className="parts-panel stock-card-page">
      <style>{`
        .sc-filters { display: flex; flex-wrap: wrap; gap: 14px; align-items: flex-end; margin: 14px 0; }
        .sc-filters input[type="date"], .sc-filters input[type="number"], .sc-filters select { min-width: 170px; }
        #root .sc-filters.sc-form { gap: 14px 16px; padding: 18px 20px; }
        #root .sc-filters.sc-form label { flex: 1 1 150px; min-width: 0; font-size: 13px; gap: 7px; }
        #root .sc-filters.sc-form label.sc-f-date { flex: 0 1 200px; }
        #root .sc-filters.sc-form label.sc-f-wide { flex: 2 1 260px; }
        #root .sc-filters.sc-form label input { width: 100%; min-height: 48px; padding: 10px 14px; font-size: 16px; }
        #root .sc-filters.sc-form .btn { min-height: 48px; padding: 0 22px; font-size: 15px; }
        #root .sc-filters.sc-compact { padding: 6px 10px; gap: 8px; margin: 8px 0; border-radius: 10px; }
        #root .sc-filters.sc-compact label { gap: 2px; font-size: 11px; }
        #root .sc-filters.sc-compact :is(input[type="number"], select) { min-width: 0; width: 90px; min-height: 30px; padding: 3px 8px; font-size: 13px; border-radius: 8px; }
        #root .sc-filters.sc-compact select { width: auto; min-width: 130px; padding-right: 30px; }
        #root .sc-filters.sc-compact .sc-clear { min-height: 30px; padding: 3px 10px; font-size: 12px; }
        .sc-part { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; align-items: center;
          background: linear-gradient(135deg, #0b5f58, #0f766e); color: #fff; border-radius: 12px; padding: 14px 18px; margin-top: 16px; }
        #root .sc-part h4, #root .sc-part small { color: #fff; -webkit-text-fill-color: #fff; }
        .sc-part h4 { margin: 0; font-size: 17px; }
        .sc-part small { opacity: .92; }
        .sc-history { margin-top: 6px; }
        .sc-history h4 { margin: 18px 0 8px; font-size: 16px; }
        .sc-pending { display: grid; gap: 8px; margin-bottom: 14px; }
        .sc-pending-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 10px 14px;
          border: 1px solid #e1e8f1; border-radius: 12px; background: #fff; }
        .sc-pending-row button.sc-link { all: unset; cursor: pointer; color: #1d4ed8; font-weight: 700; text-decoration: underline; }
        .sc-pill { display: inline-block; padding: 2px 10px; border-radius: 99px; font-size: 12px; font-weight: 600; }
        .sc-actions { display: flex; gap: 8px; flex-wrap: wrap; }
        .sc-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 14px 0; }
        .sc-card { border: 1px solid #e1e8f1; border-radius: 12px; padding: 12px 14px; background: #fff; }
        .sc-card span { display: block; font-size: 12px; color: #667487; }
        .sc-card strong { font-size: 22px; }
        #root .sc-level-row { display: flex; align-items: center; gap: 4px; }
        #root .sc-level-row b { font-size: 22px; font-weight: 700; color: #1f2a37; }
        #root .sc-level-row input { width: 0; flex: 1 1 0; min-width: 0; min-height: 0; font-size: 22px; font-weight: 700; color: #1f2a37; border: 1px solid transparent; border-radius: 8px; background: transparent; padding: 0 4px; margin: 0; box-shadow: none; -moz-appearance: textfield; }
        #root .sc-level-row input::-webkit-outer-spin-button, #root .sc-level-row input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
        #root .sc-level-row input:hover { border-color: #cbd5e1; background: #f8fafc; }
        #root .sc-level-row input:focus { outline: none; border-color: #14b8a6; background: #fff; }
        #root .sc-level-row input::placeholder { color: #94a3b8; font-weight: 600; }
        #root .sc-level-head { display: flex !important; align-items: center; justify-content: space-between; gap: 6px; }
        #root .sc-level-pencil { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; border: 1px solid #e1e8f1; border-radius: 7px; background: #fff; color: #0f766e; cursor: pointer; }
        #root .sc-level-pencil:hover { background: #f0fdfa; border-color: #14b8a6; }
        #root .sc-level-pencil:disabled { opacity: .5; cursor: default; }
        #root .sc-level-actions { display: flex; gap: 6px; margin-top: 6px; }
        #root .sc-level-actions button { font-size: 12px; padding: 3px 10px; border-radius: 6px; cursor: pointer; border: 1px solid #cbd5e1; background: #fff; color: #334155; }
        #root .sc-level-actions .sc-level-save { background: #0f766e; border-color: #0f766e; color: #fff; }
        #root .sc-level-actions button:disabled { opacity: .6; cursor: default; }
        .sc-card.in strong { color: #15803d; }
        .sc-card.out strong { color: #b91c1c; }
        .sc-card.low { border-color: #fca5a5; background: #fef2f2; }
        .sc-table td.num, .sc-table th.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
        .sc-table th, .sc-table td, .sc-table td.num, .sc-table th.num { text-align: center; }
        .sc-table th:nth-child(2), .sc-table tbody tr:not(.sc-open) td:nth-child(2) { text-align: left; }
        .sc-table tr.sc-open td { background: #f4f7fb; font-weight: 600; }
        .sc-in { color: #15803d; font-weight: 600; }
        .sc-out { color: #b91c1c; font-weight: 600; }
        .sc-bal { font-weight: 700; }
        .sc-table tr.sc-extra td { background: #fffdf2; }
        .sc-table tr.sc-recv td, .sc-table tr.sc-recv td.sc-in, .sc-table tr.sc-recv td.sc-out, .sc-table tr.sc-recv td.sc-bal, .sc-table tr.sc-recv .sc-edit-btn { background: #fef2f2; color: #b91c1c; }
        .sc-label { display: inline-flex; align-items: center; gap: 6px; }
        .sc-edit-btn { all: unset; cursor: pointer; color: var(--primary-dark, #2f5d8f); padding: 2px 4px; border-radius: 6px; line-height: 0; }
        .sc-edit-btn:hover, .sc-edit-btn:focus-visible { background: var(--primary-soft, #edf3f9); }
        .sc-edit { display: inline-flex; flex-wrap: wrap; gap: 6px; align-items: center; }
        .sc-edit input { min-width: 220px; padding: 6px 10px; font: inherit; border: 1.5px solid #c9d7e8; border-radius: 8px; }
      `}</style>

      <div className="parts-heading">
        <div>
          <h3>สต็อคการ์ด</h3>
          <p className="description">ดูความเคลื่อนไหว รับเข้า–จ่ายออก และยอดคงเหลือของสินค้าแต่ละรายการ</p>
        </div>
        {part && (
          <button type="button" className="refresh-button" onClick={() => loadCard(part)} disabled={loading}>
            <Icon name="refresh-cw" size={15} /> รีเฟรช
          </button>
        )}
      </div>

      <div className="parts-filters">
        <label htmlFor="sc-category">1. เลือกประเภทหลัก</label>
        <select
          id="sc-category"
          className="search-input"
          value={category}
          disabled={partsLoading}
          onChange={handleCategoryChange}
        >
          <option value="">
            {partsLoading ? 'กำลังโหลดประเภทหลัก...' : '-- ทุกประเภท --'}
          </option>
          {categories.map((code) => (
            <option key={code} value={code}>{code}</option>
          ))}
        </select>

        <label htmlFor="sc-part">2. เลือกรายการสินค้า</label>
        <select
          id="sc-part"
          className="search-input"
          value={partId}
          disabled={partsLoading}
          onChange={handlePartChange}
        >
          <option value="">
            {partsLoading ? 'กำลังโหลดรายการสินค้า...' : '-- เลือกสินค้าเพื่อดูสต็อคการ์ด --'}
          </option>
          {productOptions.map((item) => (
            <option key={item.id} value={item.id}>
              {item.part_code} - {item.part_name}
            </option>
          ))}
        </select>

        <label htmlFor="sc-search">3. ค้นหารหัสหรือชื่อสินค้า</label>
        <PartSearchBox
          id="sc-search"
          parts={allParts}
          value={search}
          onChange={setSearch}
          onPick={handlePartPick}
          disabled={partsLoading}
        />

        {!partsLoading && (
          <p className="description">
            {category && (
              <>
                ประเภทหลัก: <strong>{category}</strong>
                {' · '}
              </>
            )}
            พบสินค้า {productOptions.length.toLocaleString('th-TH')} รายการ
          </p>
        )}

        <div className="sc-actions" style={{ marginTop: 10 }}>
          <button type="button" className="refresh-button" onClick={() => exportAll('pdf')} disabled={partsLoading || Boolean(allBusy)}>
            <Icon name="file-text" size={15} /> {allBusy === 'pdf' ? progressText(allProgress, 'pdf') : 'ส่งออกรายการสินค้าทั้งหมด PDF'}
          </button>
          <button type="button" className="refresh-button" onClick={() => exportAll('xlsx')} disabled={partsLoading || Boolean(allBusy)}>
            <Icon name="download" size={15} /> {allBusy === 'xlsx' ? progressText(allProgress, 'xlsx') : 'ส่งออกรายการสินค้าทั้งหมด Excel'}
          </button>
        </div>
        <p className="description" style={{ marginTop: 6 }}>
          ไฟล์ที่ส่งออกคือสต็อคการ์ดของแต่ละสินค้าเรียงต่อกัน (1 สินค้า = 1 สต็อคการ์ด) {category ? `(เฉพาะประเภท ${category})` : '(ทุกประเภท — เลือกประเภทหลักด้านบนเพื่อส่งออกเฉพาะประเภท)'}
        </p>
      </div>

      {error && <p className="error-message">{error}</p>}

      {!part && !error && !partsLoading && <p className="empty-state">เลือกสินค้าเพื่อดูสต็อคการ์ด</p>}

      {part && (
        <>
          <div className="sc-part" ref={cardRef}>
            <div>
              <h4>{part.part_code} · {part.part_name}</h4>
              <small>
                หน่วย: {part.unit || '-'}
                {warehouseName && ` · ${warehouseName}`}
              </small>
            </div>
            <div className="sc-actions">
              <button type="button" className="refresh-button" onClick={printPdf} disabled={loading || pdfBusy}>
                <Icon name="file-text" size={15} /> {pdfBusy ? 'กำลังสร้าง...' : 'ดาวน์โหลด PDF'}
              </button>
              <button type="button" className="refresh-button" onClick={downloadXlsx} disabled={loading || pdfBusy}>
                <Icon name="download" size={15} /> ดาวน์โหลด Excel
              </button>
            </div>
          </div>

          {showWarehouseFilter && (
          <div className="sc-filters sc-compact">
              <label>
                คลัง
                <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                  <option value="all">ทุกคลัง</option>
                  {warehouseOptions.map((w) => (
                    <option key={w.id} value={w.id}>{w.name}</option>
                  ))}
                </select>
              </label>
          </div>
          )}

          <div className="sc-cards">
            <div className="sc-card"><span>ยอดยกมา</span><strong>{fmtQty(view.opening)}</strong></div>
            <div className="sc-card in"><span>รับเข้ารวม</span><strong>+{fmtQty(shown.totalIn)}</strong></div>
            <div className="sc-card out"><span>จ่ายออกรวม</span><strong>-{fmtQty(shown.totalOut)}</strong></div>
            <div className="sc-card"><span>คงเหลือ</span><strong>{fmtQty(shown.closing)}</strong></div>
            <div className="sc-card sc-level">
              <span className="sc-level-head">
                Min / Max Level
                <button
                  type="button" className="sc-level-pencil" title="แก้ไข Min / Max" aria-label="แก้ไข Min / Max"
                  onClick={() => { const el = minInputRef.current; if (el) { el.focus(); el.select(); } }}
                  disabled={levelSaving}
                >
                  <Icon name="edit" size={14} />
                </button>
              </span>
              <div className="sc-level-row">
                <input
                  ref={minInputRef}
                  type="number" min="0" step="any" inputMode="decimal"
                  value={minInput} placeholder="N/A" aria-label="Min Level"
                  onChange={(e) => { setMinInput(e.target.value); setLevelMsg(''); }}
                  onKeyDown={levelKeyDown}
                  disabled={levelSaving}
                />
                <b>/</b>
                <input
                  type="number" min="0" step="any" inputMode="decimal"
                  value={maxInput} placeholder="N/A" aria-label="Max Level"
                  onChange={(e) => { setMaxInput(e.target.value); setLevelMsg(''); }}
                  onKeyDown={levelKeyDown}
                  disabled={levelSaving}
                />
              </div>
              {levelDirty && (
                <div className="sc-level-actions">
                  <button type="button" className="sc-level-save" onClick={saveLevels} disabled={levelSaving}>
                    {levelSaving ? 'กำลังบันทึก...' : 'บันทึก'}
                  </button>
                  <button type="button" className="sc-level-cancel" onClick={resetLevels} disabled={levelSaving}>ยกเลิก</button>
                </div>
              )}
              {levelMsg && (
                <small style={{ display: 'block', marginTop: 4, fontSize: 11, color: levelMsg.startsWith('บันทึกไม่สำเร็จ') ? '#b91c1c' : '#15803d' }}>{levelMsg}</small>
              )}
            </div>
          </div>

          <div className="sc-history">
          <h4>ประวัติ</h4>
          <h4 style={{ fontSize: 14, margin: '10px 0 8px' }}>ความเคลื่อนไหวสต็อก (เก่าสุด → ใหม่สุด)</h4>
          <div className="table-wrap table-wrap-sticky">
            <table className="parts-table sc-table stack-table">
              <thead>
                <tr>
                  <th>วันที่เวลา</th>
                  <th>รายการ</th>
                  <th>เลขที่อ้างอิง</th>
                  <th className="num">รับเข้า</th>
                  <th className="num">จ่ายออก</th>
                  <th className="num">คงเหลือ</th>
                  <th>หมายเหตุ</th>
                </tr>
              </thead>
              <tbody>
                {loading && (
                  <tr><td colSpan="7" className="empty-state">กำลังโหลดสต็อคการ์ด...</td></tr>
                )}
                {!loading && (
                  <tr className="sc-open">
                    <td></td> <td data-label="รายการ" style={{ textAlign: 'left' }}>ยอดยกมา</td> <td></td> <td className="num"></td> <td className="num"></td> <td className="num" data-label="คงเหลือ"> {openingEdit ? (
                        <span className="sc-edit">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            inputMode="decimal"
                            autoFocus
                            style={{ minWidth: 90, width: 110 }}
                            value={openingText}
                            disabled={openingSaving}
                            onChange={(e) => setOpeningText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveOpeningEdit();
                              if (e.key === 'Escape') setOpeningEdit(false);
                            }}
                          />
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => saveOpeningEdit()} disabled={openingSaving}>
                            {openingSaving ? '...' : 'บันทึก'}
                          </button>
                          {openingOverride != null && (
                            <button type="button" className="btn btn-neutral btn-sm" onClick={() => saveOpeningEdit(true)} disabled={openingSaving} title="ล้างค่าที่แก้เอง กลับไปใช้ยอดที่ระบบคำนวณ">
                              ใช้ค่าอัตโนมัติ
                            </button>
                          )}
                          <button type="button" className="btn btn-neutral btn-sm" onClick={() => setOpeningEdit(false)} disabled={openingSaving}>
                            ยกเลิก
                          </button>
                        </span>
                      ) : (
                        <span className="sc-label">
                          {fmtQty(view.opening)}
                          <button type="button" className="sc-edit-btn" title="แก้ไขยอดยกมา" aria-label="แก้ไขยอดยกมา" onClick={startOpeningEdit}>
                            <Icon name="edit" size={13} />
                          </button>
                        </span>
                      )}
                    </td>
                    <td></td>
                  </tr>
                )}
                {!loading &&
                  view.rows.map((row) => (
                    <tr key={row.id || row.idempotency_key || `${row.created_at}-${row.reference_no}`} className={isReceiveRow(row) ? 'sc-recv' : undefined}>
                      <td data-label="วันที่เวลา">{fmtDateTime(row.created_at)}</td>
                      <td data-label="รายการ"> {editId === row.id ? (
                          <span className="sc-edit">
                            <input
                              type="text"
                              autoFocus
                              maxLength={300}
                              value={editText}
                              disabled={editSaving}
                              onChange={(e) => setEditText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') saveEdit(row);
                                if (e.key === 'Escape') cancelEdit();
                              }}
                            />
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => saveEdit(row)} disabled={editSaving}>
                              {editSaving ? '...' : 'บันทึก'}
                            </button>
                            <button type="button" className="btn btn-neutral btn-sm" onClick={cancelEdit} disabled={editSaving}>
                              ยกเลิก
                            </button>
                          </span>
                        ) : (
                          <span className="sc-label">
                            {rowLabel(row)}
                            {row.id && (
                              <button type="button" className="sc-edit-btn" title={row.count_row ? 'แก้ไขแถวนับสต็อก' : 'แก้ไขช่องรายการ'} aria-label={row.count_row ? 'แก้ไขแถวนับสต็อก' : 'แก้ไขช่องรายการ'} onClick={() => (row.count_row ? openCountForm(row) : startEdit(row))}>
                                <Icon name="edit" size={13} />
                              </button>
                            )}
                            {row.id && (
                              <button type="button" className="sc-edit-btn" title="ลบแถวนี้ออกจากสต็อคการ์ด" aria-label="ลบแถวนี้ออกจากสต็อคการ์ด" onClick={() => removeRow(row)} disabled={rowDeleting}>
                                <Icon name="trash" size={13} />
                              </button>
                            )}
                          </span>
                        )}
                      </td>
                      <td data-label="เลขที่อ้างอิง">{refText(row)}</td>
                      <td className="num sc-in" data-label="รับเข้า">{row.count_row ? row.count_in ?? 'N/A' : row.qtyIn ? `+${fmtQty(row.qtyIn)}` : 'N/A'}</td>
                      <td className="num sc-out" data-label="จ่ายออก">{row.count_row ? row.count_out ?? 'N/A' : row.qtyOut ? `-${fmtQty(row.qtyOut)}` : 'N/A'}</td>
                      <td className="num sc-bal" data-label="คงเหลือ">{row.count_row && row.count_bal != null ? row.count_bal : fmtQty(row.balanceAfter)}</td>
                      <td data-label="หมายเหตุ"> {noteEditId === row.id ? (
                          <span className="sc-edit">
                            <input
                              type="text"
                              autoFocus
                              maxLength={500}
                              value={noteText}
                              disabled={noteSaving}
                              onChange={(e) => setNoteText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') saveNote(row);
                                if (e.key === 'Escape') cancelNoteEdit();
                              }}
                            />
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => saveNote(row)} disabled={noteSaving}>
                              {noteSaving ? '...' : 'บันทึก'}
                            </button>
                            <button type="button" className="btn btn-neutral btn-sm" onClick={cancelNoteEdit} disabled={noteSaving}>
                              ยกเลิก
                            </button>
                          </span>
                        ) : (
                          <span className="sc-label">
                            {row.count_row ? row.count_note || 'N/A' : noteText_(row)}
                            {row.id && !row.count_row && (
                              <button type="button" className="sc-edit-btn" title="แก้ไขหมายเหตุ" aria-label="แก้ไขหมายเหตุ" onClick={() => startNoteEdit(row)}>
                                <Icon name="edit" size={13} />
                              </button>
                            )}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                {!loading &&
                  extraRows.map((row, idx) =>
                    extraForm?.id === row.id ? null : (
                      <tr key={row.id} className={hasQtyIn(row.qty_in) ? 'sc-extra sc-recv' : 'sc-extra'}>
                        <td data-label="วันที่เวลา">{row.row_date ? fmtDate(row.row_date) : ''}</td>
                        <td data-label="รายการ"> <span className="sc-label"> {row.list_label}
                            <button type="button" className="sc-edit-btn" title="แก้ไขบรรทัดนี้" aria-label="แก้ไขบรรทัดนี้" onClick={() => openExtraForm(row)}>
                              <Icon name="edit" size={13} />
                            </button>
                            <button type="button" className="sc-edit-btn" title="ลบบรรทัดนี้" aria-label="ลบบรรทัดนี้" onClick={() => removeExtra(row)} disabled={extraSaving}>
                              <Icon name="trash" size={13} />
                            </button>
                          </span>
                        </td>
                        <td data-label="เลขที่อ้างอิง">{row.reference_no || ''}</td>
                        <td className="num sc-in" data-label="รับเข้า">{row.qty_in ?? ''}</td>
                        <td className="num sc-out" data-label="จ่ายออก">{row.qty_out ?? ''}</td>
                        <td className="num sc-bal" data-label="คงเหลือ">{extraBalances[idx]}</td>
                        <td data-label="หมายเหตุ">{row.note || ''}</td>
                      </tr>
                    )
                  )}
              </tbody>
            </table>
          </div>
          {!loading && countForm && (
            <div id="sc-count-form" className="sc-filters sc-form" style={{ marginTop: 10, borderColor: '#14b8a6' }}>
              {(() => {
                const set = (k) => (e) => setCountForm({ ...countForm, [k]: e.target.value });
                const onKey = (e) => { if (e.key === 'Enter') saveCountForm(); if (e.key === 'Escape') setCountForm(null); };
                return (
                  <>
                    <strong style={{ width: '100%', fontSize: 13 }}>แก้ไขแถวนับสต็อก</strong>
                    <label className="sc-f-date">วันที่<input type="date" value={countForm.row_date} onChange={set('row_date')} onKeyDown={onKey} /></label>
                    <label className="sc-f-wide">รายการ<input type="text" autoFocus maxLength={300} value={countForm.list_label} onChange={set('list_label')} onKeyDown={onKey} /></label>
                    <label>เลขที่อ้างอิง<input type="text" maxLength={100} value={countForm.reference_no} onChange={set('reference_no')} onKeyDown={onKey} /></label>
                    <label>รับเข้า<input type="text" maxLength={100} placeholder="N/A" value={countForm.qty_in} onChange={set('qty_in')} onKeyDown={onKey} /></label>
                    <label>จ่ายออก<input type="text" maxLength={100} placeholder="N/A" value={countForm.qty_out} onChange={set('qty_out')} onKeyDown={onKey} /></label>
                    <label>คงเหลือ<input type="text" maxLength={100} placeholder={countForm.autoBal} value={countForm.balance} onChange={set('balance')} onKeyDown={onKey} /></label>
                    <label className="sc-f-wide">หมายเหตุ<input type="text" maxLength={500} placeholder="N/A" value={countForm.note} onChange={set('note')} onKeyDown={onKey} /></label>
                  </>
                );
              })()}
              <button type="button" className="btn btn-primary" onClick={saveCountForm} disabled={countSaving}>
                {countSaving ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
              </button>
              <button type="button" className="btn btn-neutral" onClick={() => setCountForm(null)} disabled={countSaving}>
                ยกเลิก
              </button>
              <p className="description" style={{ width: '100%', margin: 0 }}>ช่องที่เว้นว่าง: รับเข้า/จ่ายออก/หมายเหตุ = N/A, คงเหลือ = ยอดหลังนับ · แก้ไขเพื่อแสดง/พิมพ์เท่านั้น ไม่เปลี่ยนยอดคงเหลือจริง</p>
            </div>
          )}
          {!loading && (
            <div style={{ marginTop: 10 }}>
              {extraForm ? (
                <div className="sc-filters sc-form">
                  {(() => {
                    const set = (k) => (e) => setExtraForm({ ...extraForm, [k]: e.target.value });
                    const onKey = (e) => { if (e.key === 'Enter') saveExtra(); if (e.key === 'Escape') setExtraForm(null); };
                    return (
                      <>
                        <label className="sc-f-date">วันที่ (ไม่บังคับ)<input type="date" value={extraForm.row_date} onChange={set('row_date')} onKeyDown={onKey} /></label>
                        <label className="sc-f-wide">รายการ<input type="text" autoFocus maxLength={300} value={extraForm.list_label} onChange={set('list_label')} onKeyDown={onKey} /></label>
                        <label>อ้างอิง<input type="text" maxLength={100} value={extraForm.reference_no} onChange={set('reference_no')} onKeyDown={onKey} /></label>
                        <label>รับเข้า<input type="text" maxLength={100} value={extraForm.qty_in} onChange={set('qty_in')} onKeyDown={onKey} /></label>
                        <label>จ่ายออก<input type="text" maxLength={100} value={extraForm.qty_out} onChange={set('qty_out')} onKeyDown={onKey} /></label>
                        <label>คงเหลือ (ว่าง = คำนวณเอง)<input type="text" maxLength={100} value={extraForm.balance} onChange={set('balance')} onKeyDown={onKey} /></label>
                        <label className="sc-f-wide">หมายเหตุ<input type="text" maxLength={500} value={extraForm.note} onChange={set('note')} onKeyDown={onKey} /></label>
                      </>
                    );
                  })()}
                  <button type="button" className="btn btn-primary" onClick={saveExtra} disabled={extraSaving}>
                    {extraSaving ? 'กำลังบันทึก...' : extraForm.id ? 'บันทึกการแก้ไข' : 'เพิ่มบรรทัด'}
                  </button>
                  <button type="button" className="btn btn-neutral" onClick={() => setExtraForm(null)} disabled={extraSaving}>
                    ยกเลิก
                  </button>
                </div>
              ) : (
                <button type="button" className="refresh-button" onClick={() => openExtraForm(null)}>
                  <Icon name="plus" size={15} /> เพิ่มบรรทัดล่าง
                </button>
              )}
              <p className="description" style={{ marginTop: 6 }}>บรรทัดที่เพิ่มกรอกได้ทุกช่อง (ช่องที่ไม่กรอกจะเว้นว่าง) ใช้บันทึกประวัติเพื่อแสดง/พิมพ์เท่านั้น ไม่เปลี่ยนยอดคงเหลือจริงของสินค้า</p>
            </div>
          )}
          <h4 style={{ fontSize: 14, margin: '18px 0 8px' }}>ใบเบิกที่ค้างอยู่</h4>
          {pending.length === 0 ? (
            <p className="empty-state" style={{ margin: '0 0 14px' }}>ไม่มีใบเบิกค้าง</p>
          ) : (
            <div className="sc-pending">
              {pending.slice(0, 10).map((r) => {
                const [bg, color] = STATUS_COLORS[r.status] || ['#f1f5f9', '#475569'];
                return (
                  <div key={r.id} {...clickable(() => openPage?.('requests', r.id), { className: 'sc-pending-row', label: `เปิดใบเบิก ${r.request_no || ''}` })}>
                    <button type="button" className="sc-link" onClick={() => openPage?.('requests', r.id)}>
                      {r.request_no}
                    </button>
                    <span className="sc-pill" style={{ background: bg, color }}>{STATUS_LABELS[r.status] || r.status}</span>
                    <span>{fmtQty(r.qty)} {part.unit || ''}</span>
                    <small style={{ color: '#667487' }}>{fmtDateTime(r.created_at)}</small>
                    <button style={{ marginLeft: 'auto' }} className="refresh-button btn-sm"
      type="button"
      onClick={() => printRequestPdf(r.id)}
      disabled={Boolean(requestPdfId)}
     >
                      <Icon name="file-text" size={13} /> {requestPdfId === r.id ? 'กำลังสร้าง...' : 'PDF'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          </div>
        </>
      )}
    </section>
  );
}
