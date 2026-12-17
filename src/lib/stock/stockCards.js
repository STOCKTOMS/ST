import { supabase } from '../core/supabase.js';
import { applyRequestRefs } from './requestRefs.js';
import { TYPE_LABELS } from '../../components/stock/PartStockInfo.jsx';

/**
 * โหลดข้อมูล "สต็อคการ์ด" ของสินค้าหลายรายการพร้อมกัน (ใช้ส่งออกรายการสินค้าทั้งหมดเป็น PDF / Excel)
 * ผลลัพธ์แต่ละตัวมีรูปแบบเดียวกับที่ exportStockCardPdf / exportStockCardXlsx ใช้ คือ
 *   { part, rows, summary, typeLabels, names }
 * ทำให้ 1 สินค้า = 1 สต็อคการ์ด (ถ้ารายการเคลื่อนไหวเกิน 14 แถวจะขึ้นหน้าถัดไปเอง)
 */

const BATCH = 1000; // Supabase ส่งกลับได้ครั้งละไม่เกิน 1,000 แถว
const PART_CHUNK = 80; // จำนวนสินค้าต่อ 1 คำสั่ง .in(...) (กัน URL ยาวเกินไป)

const num = (v) => Number(v || 0);
const rowTime = (row) => new Date(row.created_at || row.performed_at || row.transaction_at || 0).getTime();
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** คำนวณยอดคงเหลือหลังทุกรายการ — ตรรกะเดียวกับ buildLedger ในหน้าสต็อคการ์ด (rows เรียงเก่า → ใหม่) */
function buildLedger(rows, currentOnHand) {
  const sorted = [...rows].sort((a, b) => rowTime(a) - rowTime(b));
  const hasStored = sorted.length > 0 && sorted.every((r) => r.balance_after != null || r.quantity_after != null);

  let after;
  if (hasStored) {
    after = sorted.map((r) => num(r.balance_after ?? r.quantity_after));
  } else if (currentOnHand != null) {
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

/** คำนวณยอดคงเหลือหลังแต่ละแถวใหม่ โดยเริ่มจากยอดยกมาที่กำหนดเอง (แสดงผลเท่านั้น) */
export function applyOpening(rows, opening) {
  let running = num(opening);
  return rows.map((r) => {
    const before = running;
    // แถวนับสต็อก: ยอดคงเหลือ = จำนวนที่นับได้
    running = r.count_row && r.count_qty != null ? r.count_qty : running + num(r.delta);
    return { ...r, balanceBefore: before, balanceAfter: running };
  });
}

/**
 * แถวที่แสดงในสต็อคการ์ด: เฉพาะที่มาจากการเบิก (issue) และรับคืน (return / ใบคืนเปล่า)
 * ไม่แสดงการปรับยอด/แก้ไขยอด/รับเข้าทั่วไป และแถวที่ถูกลบออกจากการ์ด (card_hidden)
 * หมายเหตุ: ใบคืนเปล่าถูกบันทึกเป็น receive พร้อมหมายเหตุ "รับคืนของ (ใบคืนเปล่า)"
 */
export const COUNT_NOTE_PREFIX = 'นับสต็อกประจำงวด: ';

/** หมายเหตุที่หน้านับสต็อกประจำงวดบันทึกไว้: "นับสต็อกประจำงวด: <รายการ> (ระบบ X → นับได้ Y · วันที่นับ YYYY-MM-DD)" */
export function countNote(label, systemText, countedText, countDate) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(countDate || '')) ? ` · วันที่นับ ${countDate}` : '';
  return `${COUNT_NOTE_PREFIX}${label} (ระบบ ${systemText} → นับได้ ${countedText}${date})`;
}

/** วันที่นับที่เลือก + เวลาเดิมของรายการ (ใช้แสดงในช่องวันที่เวลา) */
function withCountDate(createdAt, countDate) {
  if (!countDate) return createdAt;
  const orig = new Date(createdAt || Date.now());
  const d = new Date(`${countDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return createdAt;
  if (!Number.isNaN(orig.getTime())) d.setHours(orig.getHours(), orig.getMinutes(), orig.getSeconds(), 0);
  return d.toISOString();
}

/** แถวที่มาจากหน้านับสต็อกประจำงวด */
const systemNote = (row) => String(row?.orig_note ?? row?.note ?? '');

export function isCountRow(row) {
  const t = String(row?.transaction_type || '').toLowerCase();
  return (t === 'adjust' || t === 'adjustment') && systemNote(row).startsWith(COUNT_NOTE_PREFIX);
}

/**
 * แปลงแถวนับสต็อกให้แสดงในสต็อคการ์ด: รายการ = ข้อความที่ตั้งไว้ตอนนับ, รับเข้า/จ่ายออก = N/A,
 * คงเหลือ = ยอดหลังนับ, หมายเหตุ = N/A (ไม่นับรวมในยอดรับเข้า/จ่ายออกรวม)
 */
export function markCountRow(row) {
  if (!isCountRow(row)) return row;
  const body = systemNote(row).slice(COUNT_NOTE_PREFIX.length);
  const cut = body.lastIndexOf(' (ระบบ ');
  const label = (cut >= 0 ? body.slice(0, cut) : body).trim();
  const m = body.match(/นับได้ ([-\d,.]+)/);
  const noteQty = m ? Number(m[1].replace(/,/g, '')) : NaN;
  const typedBal = parseQty(row.card_balance);
  const qty = typedBal != null ? typedBal : noteQty;
  const dm = body.match(/วันที่นับ (\d{4}-\d{2}-\d{2})/);
  const cardDate = row.card_date ? String(row.card_date).slice(0, 10) : dm?.[1];
  const blank = (v) => (v == null || String(v).trim() === '' ? null : String(v));
  return {
    ...row,
    // แสดงวันที่ตามที่เลือกตอนนับ/แก้ไข (ลำดับแถว/ยอดคงเหลือยังเรียงตามเวลาที่บันทึกจริง)
    created_at: cardDate ? withCountDate(row.created_at, cardDate) : row.created_at,
    count_row: true,
    count_qty: Number.isFinite(qty) ? qty : null,
    count_date: cardDate || null,
    count_default_label: label,
    count_default_ref: row.reference_no || '',
    reference_no: blank(row.card_ref) ?? row.reference_no,
    count_in: blank(row.card_qty_in),   // null = N/A
    count_out: blank(row.card_qty_out), // null = N/A
    count_bal: blank(row.card_balance), // null = ยอดหลังนับ
    count_note: blank(row.card_note),   // null = N/A
    list_label: row.list_label || label,
    qtyIn: 0,
    qtyOut: 0,
  };
}

export function isCardRow(row) {
  if (row?.card_hidden) return false;
  if (isCountRow(row)) return true;
  const t = String(row?.transaction_type || '').toLowerCase();
  if (t === 'issue' || t === 'return') return true;
  if (t === 'receive' && /รับคืนของ|ใบคืนเปล่า/.test(systemNote(row))) return true;
  return false;
}

async function loadTransactions(parts, onProgress) {
  const byPart = new Map();
  const chunks = [];
  for (let i = 0; i < parts.length; i += PART_CHUNK) chunks.push(parts.slice(i, i + PART_CHUNK));

  for (let c = 0; c < chunks.length; c += 1) {
    const ids = chunks[c].map((p) => p.id);
    for (let from = 0; ; from += BATCH) {
      const { data, error } = await supabase
        .from('stock_transactions')
        .select('*')
        .in('part_id', ids)
        .order('part_id', { ascending: true })
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + BATCH - 1);
      if (error) throw error;
      const batch = data ?? [];
      for (const row of batch) {
        const list = byPart.get(row.part_id);
        if (list) list.push(row);
        else byPart.set(row.part_id, [row]);
      }
      if (batch.length < BATCH) break;
    }
    onProgress?.({ stage: 'load', done: Math.min((c + 1) * PART_CHUNK, parts.length), total: parts.length });
  }
  return byPart;
}

/* ---------- ผลนับสต็อกที่ยอดตรง (ตาราง stock_count_records — migration 20261221) ---------- */
const isMissingCountRecords = (err) => err && /stock_count_records/i.test(err.message || '') && /not exist|schema cache|could not find/i.test(err.message || '');

/** แปลงแถวผลนับ (ยอดตรง) ให้อยู่ในรูปเดียวกับ stock_transactions เพื่อแสดงรวมในสต็อคการ์ด */
export function countRecordToRow(rec) {
  return {
    ...rec,
    count_record: true,
    transaction_type: 'adjust',
    quantity_delta: 0,
    balance_after: rec.quantity,
    quantity_after: rec.quantity,
  };
}

/** โหลดผลนับยอดตรงของสินค้าหลายรายการ → Map(part_id → แถว) (ยังไม่ได้รัน migration = ไม่มีข้อมูล) */
export async function loadCountRecords(partIds) {
  const byPart = new Map();
  for (let i = 0; i < partIds.length; i += PART_CHUNK) {
    const ids = partIds.slice(i, i + PART_CHUNK);
    for (let from = 0; ; from += BATCH) {
      const { data, error } = await supabase
        .from('stock_count_records')
        .select('*')
        .in('part_id', ids)
        .order('created_at', { ascending: true })
        .order('id')
        .range(from, from + BATCH - 1);
      if (error) {
        if (isMissingCountRecords(error)) return byPart;
        throw error;
      }
      for (const rec of data ?? []) {
        const row = countRecordToRow(rec);
        if (!byPart.has(row.part_id)) byPart.set(row.part_id, []);
        byPart.get(row.part_id).push(row);
      }
      if ((data ?? []).length < BATCH) break;
    }
  }
  return byPart;
}

/** ซ่อนแถวผลนับ (ยอดตรง) ออกจากสต็อคการ์ด */
export async function hideCountRecord(id) {
  const { error } = await supabase.rpc('hide_stock_count_record', { p_id: id });
  if (error) {
    if (/hide_stock_count_record/i.test(error.message || '') && /not exist|schema cache|could not find/i.test(error.message || '')) {
      throw new Error('ฐานข้อมูลยังไม่ได้รัน migration 20261221_stock_count_records.sql');
    }
    throw error;
  }
}

async function loadNames(byPart) {
  const ids = new Set();
  byPart.forEach((rows) => rows.forEach((r) => r.performed_by && ids.add(r.performed_by)));
  const list = [...ids];
  const names = {};
  for (let i = 0; i < list.length; i += 150) {
    const { data } = await supabase.from('profiles').select('user_id, full_name').in('user_id', list.slice(i, i + 150));
    (data ?? []).forEach((p) => {
      names[p.user_id] = p.full_name || '';
    });
  }
  return names;
}

/**
 * @param parts   สินค้าที่จะออก (เรียงตามที่ต้องการแสดง)
 * @param stockMap  ผลจาก loadStockByPart() — ใช้เป็นยอดคงเหลือปัจจุบัน
 * @param onProgress  ({ stage: 'load' | 'build', done, total }) => void
 */
export async function loadStockCards(parts, stockMap = {}, onProgress) {
  const byPart = await loadTransactions(parts, onProgress);
  const counts = await loadCountRecords(parts.map((p) => p.id));
  counts.forEach((rows, partId) => byPart.set(partId, [...(byPart.get(partId) ?? []), ...rows]));
  const names = await loadNames(byPart);
  const linked = await applyRequestRefs([...byPart.values()].flat(), { stockCard: true });
  byPart.clear();
  linked.forEach((row) => {
    if (!byPart.has(row.part_id)) byPart.set(row.part_id, []);
    byPart.get(row.part_id).push(row);
  });

  const openings = await loadOpenings(parts);
  const cards = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    const onHand = stockMap[part.id] ? num(stockMap[part.id].onHand) : null;
    const reserved = stockMap[part.id] ? num(stockMap[part.id].reserved) : 0;
    // คำนวณยอดจากทุกรายการก่อน แล้วค่อยกรองให้เหลือเฉพาะแถวที่แสดงในการ์ด
    // markCountRow เปลี่ยนวันที่แถวนับสต็อกตามที่ตั้งไว้ → เรียงใหม่ตามวันที่ที่แสดง (เก่า → ใหม่)
    let ledger = buildLedger(byPart.get(part.id) ?? [], onHand)
      .filter(isCardRow)
      .map(markCountRow)
      .map((r, idx) => ({ r, idx }))
      .sort((a, b) => rowTime(a.r) - rowTime(b.r) || a.idx - b.idx)
      .map(({ r }) => r);
    const customOpening = openings.get(part.id);
    if (customOpening != null) ledger = applyOpening(ledger, customOpening);
    const opening = ledger.length ? ledger[0].balanceBefore : customOpening ?? onHand ?? 0;
    const totalIn = ledger.reduce((s, r) => s + r.qtyIn, 0);
    const totalOut = ledger.reduce((s, r) => s + r.qtyOut, 0);
    const closing = ledger.length ? ledger[ledger.length - 1].balanceAfter : opening;
    cards.push({
      part,
      rows: ledger,
      names,
      typeLabels: TYPE_LABELS,
      summary: { opening, totalIn, totalOut, closing, reserved, onHand },
    });
    if (i % 200 === 199) {
      onProgress?.({ stage: 'prepare', done: i + 1, total: parts.length });
      await tick();
    }
  }
  return cards;
}

/** ข้อความแสดงความคืบหน้าบนปุ่ม (ใช้กับ onProgress ของ exportAllProductsPdf / exportAllProductsXlsx) */
export function progressText(p, kind = 'pdf') {
  if (!p) return kind === 'pdf' ? 'กำลังสร้าง PDF...' : 'กำลังสร้าง Excel...';
  const n = (v) => Number(v || 0).toLocaleString('th-TH');
  if (p.stage === 'load' || p.stage === 'prepare') return `กำลังโหลดข้อมูล ${n(p.done)}/${n(p.total)} รายการ...`;
  if (p.stage === 'save') return p.total > 1 ? `กำลังบันทึกไฟล์ที่ ${n(p.done)}/${n(p.total)}...` : 'กำลังบันทึกไฟล์...';
  return `กำลังสร้าง ${kind === 'pdf' ? 'PDF' : 'Excel'} ${n(p.done)}/${n(p.total)} รายการ...`;
}

/** แก้ไขแถวนับสต็อกในสต็อคการ์ดทุกช่อง (แสดงผลเท่านั้น) — ต้องรัน migration 20261219_stock_card_count_row_edit.sql */
export async function updateCountRow(transactionId, v, isRecord = false) {
  const t = (x) => String(x ?? '').trim();
  const fn = isRecord ? 'set_stock_count_record_row' : 'set_stock_card_count_row';
  const { error } = await supabase.rpc(fn, {
    p_id: transactionId,
    p_row_date: /^\d{4}-\d{2}-\d{2}$/.test(t(v.row_date)) ? t(v.row_date) : null,
    p_label: t(v.list_label),
    p_ref: t(v.reference_no),
    p_qty_in: t(v.qty_in),
    p_qty_out: t(v.qty_out),
    p_balance: t(v.balance),
    p_note: t(v.note),
  });
  if (error) {
    if (/set_stock_card_count_row|set_stock_count_record_row|card_ref|card_date|card_qty|card_balance/i.test(error.message || '') && /not exist|schema cache|could not find/i.test(error.message || '')) {
      throw new Error(`ฐานข้อมูลยังไม่ได้รัน migration ${isRecord ? '20261221_stock_count_records.sql' : '20261219_stock_card_count_row_edit.sql'}`);
    }
    throw error;
  }
}

/** แก้ไขข้อความช่อง "รายการ" ของความเคลื่อนไหวสต็อก (admin / หัวหน้าสโตร์) — ส่งค่าว่างเพื่อกลับไปใช้ค่าอัตโนมัติ */
export async function updateTransactionLabel(transactionId, label) {
  const { error } = await supabase.rpc('set_stock_transaction_label', {
    p_id: transactionId,
    p_label: String(label ?? '').trim(),
  });
  if (error) {
    if (/set_stock_transaction_label|list_label/i.test(error.message || '') && /not exist|schema cache|could not find/i.test(error.message || '')) {
      throw new Error('ฐานข้อมูลยังไม่ได้รัน migration 20261115_stock_transaction_list_label.sql');
    }
    throw error;
  }
}

/* ---------- บรรทัดเพิ่มเติมด้านล่างสต็อคการ์ด (ข้อความอย่างเดียว ไม่กระทบยอด) ---------- */
const EXTRA_MISSING = 'ฐานข้อมูลยังไม่ได้รัน migration 20261116_stock_card_extra_rows.sql';
const isMissingExtra = (err) => err && /stock_card_extra_rows/i.test(err.message || '') && /not exist|schema cache|could not find/i.test(err.message || '');
// คอลัมน์ใหม่ (รับเข้า/จ่ายออก/คงเหลือ/ผู้ทำรายการ) ยังไม่มี = ยังไม่ได้รัน migration 20261214
const EXTRA_COLS_MISSING = 'ฐานข้อมูลยังไม่ได้รัน migration 20261214_stock_card_extra_rows_all_columns.sql';
const isMissingExtraCols = (err) => err && /qty_in|qty_out|performer_name|\bbalance\b/i.test(err.message || '') && /not exist|schema cache|could not find/i.test(err.message || '');
// คอลัมน์ยังเป็นตัวเลข = ยังไม่ได้รัน migration 20261218 (ช่องรับเข้า/จ่ายออก/คงเหลือเป็นข้อความ)
const EXTRA_TEXT_MISSING = 'ฐานข้อมูลยังไม่ได้รัน migration 20261218_stock_card_extra_rows_text_qty.sql (ช่องรับเข้า/จ่ายออก/คงเหลือจึงยังรับได้เฉพาะตัวเลข)';
const isNumericErr = (err) => err && /invalid input syntax for type numeric/i.test(err.message || '');
const EXTRA_COLS = 'id, part_id, row_date, list_label, reference_no, note, qty_in, qty_out, balance, performer_name';

export async function loadExtraRows(partId) {
  const { data, error } = await supabase
    .from('stock_card_extra_rows')
    .select(EXTRA_COLS)
    .eq('part_id', partId)
    .order('row_date', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true });
  if (error) {
    if (isMissingExtra(error)) return []; // ยังไม่ได้รัน migration: ไม่แสดงบรรทัดเพิ่ม
    if (isMissingExtraCols(error)) {
      // ยังไม่ได้รัน migration ช่องใหม่: โหลดเฉพาะช่องเดิมต่อไปได้
      const old = await supabase
        .from('stock_card_extra_rows')
        .select('id, part_id, row_date, list_label, reference_no, note')
        .eq('part_id', partId)
        .order('row_date', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: true });
      if (old.error) throw old.error;
      return old.data ?? [];
    }
    throw error;
  }
  return data ?? [];
}

// รับเข้า / จ่ายออก / คงเหลือ ของบรรทัดเพิ่มเติมเป็นข้อความ (ใส่ตัวเลขหรือข้อความก็ได้)
const cleanText = (v) => String(v ?? '').trim() || null;

// รับ 'YYYY-MM-DD' (ช่อง type="date") → เก็บเป็น 12:00 เวลาท้องถิ่น กันวันที่เพี้ยนข้ามเขตเวลา
const toRowDate = (value) => {
  if (!value) return null;
  const s = String(value);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00`) : new Date(s);
  if (Number.isNaN(d.getTime())) throw new Error('รูปแบบวันที่ไม่ถูกต้อง');
  return d.toISOString();
};

const cleanExtra = (v) => {
  const row = {
    row_date: toRowDate(v.row_date), // ไม่บังคับวันที่
    list_label: String(v.list_label || '').trim() || null,
    reference_no: String(v.reference_no || '').trim() || null,
    note: String(v.note || '').trim() || null,
    qty_in: cleanText(v.qty_in),
    qty_out: cleanText(v.qty_out),
    balance: cleanText(v.balance),
    performer_name: String(v.performer_name || '').trim() || null,
  };
  if (!row.list_label && !row.reference_no && !row.note && !row.performer_name && row.qty_in == null && row.qty_out == null && row.balance == null) {
    throw new Error('กรุณากรอกข้อมูลอย่างน้อย 1 ช่อง');
  }
  return row;
};

export const parseQty = (v) => {
  const t = String(v ?? '').replace(/,/g, '').trim();
  return /^[+-]?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
};

/**
 * คงเหลือของบรรทัดเพิ่มเติม: คำนวณต่อจากยอดคงเหลือของรายการจริง (start)
 * คงเหลือใหม่ = คงเหลือก่อนหน้า + รับเข้า − จ่ายออก (นับเฉพาะช่องที่เป็นตัวเลข ข้อความอย่าง N/A ข้ามไป)
 * ถ้ากรอกช่อง "คงเหลือ" เอง จะแสดงตามที่กรอก (และถ้าเป็นตัวเลข จะใช้เป็นฐานคำนวณแถวถัดไป)
 * คืนอาร์เรย์ข้อความคงเหลือของแต่ละแถว (ตามลำดับเดิม) — แสดง/พิมพ์เท่านั้น ไม่กระทบยอดจริง
 */
export function computeExtraBalances(rows, start) {
  let running = Number(start) || 0;
  return rows.map((r) => {
    const typed = String(r.balance ?? '').trim();
    if (typed) {
      const n = parseQty(typed);
      if (n != null) running = n;
      return typed;
    }
    const qin = parseQty(r.qty_in);
    const qout = parseQty(r.qty_out);
    const hasQty = String(r.qty_in ?? '').trim() !== '' || String(r.qty_out ?? '').trim() !== '';
    if (qin != null) running += qin;
    if (qout != null) running -= qout;
    running = Math.round(running * 1000) / 1000;
    return hasQty ? String(running) : '';
  });
}

export async function addExtraRow(partId, values) {
  const row = cleanExtra(values);
  const { data, error } = await supabase.from('stock_card_extra_rows').insert({ part_id: partId, ...row }).select().single();
  if (error) throw isMissingExtra(error) ? new Error(EXTRA_MISSING) : isMissingExtraCols(error) ? new Error(EXTRA_COLS_MISSING) : isNumericErr(error) ? new Error(EXTRA_TEXT_MISSING) : error;
  return data;
}

export async function updateExtraRow(id, values) {
  const row = cleanExtra(values);
  const { data, error } = await supabase.from('stock_card_extra_rows').update(row).eq('id', id).select().single();
  if (error) throw isMissingExtra(error) ? new Error(EXTRA_MISSING) : isMissingExtraCols(error) ? new Error(EXTRA_COLS_MISSING) : isNumericErr(error) ? new Error(EXTRA_TEXT_MISSING) : error;
  return data;
}

export async function deleteExtraRow(id) {
  const { error } = await supabase.from('stock_card_extra_rows').delete().eq('id', id);
  if (error) throw isMissingExtra(error) ? new Error(EXTRA_MISSING) : error;
}

/** แก้ไขข้อความช่อง "หมายเหตุ" ของความเคลื่อนไหวสต็อก (admin / หัวหน้าสโตร์) — ส่งค่าว่างเพื่อกลับไปใช้ค่าอัตโนมัติ */
export async function updateTransactionNote(transactionId, note) {
  const { error } = await supabase.rpc('set_stock_transaction_note', {
    p_id: transactionId,
    p_note: String(note ?? '').trim(),
  });
  if (error) {
    if (/set_stock_transaction_note|card_note/i.test(error.message || '') && /not exist|schema cache|could not find/i.test(error.message || '')) {
      throw new Error('ฐานข้อมูลยังไม่ได้รัน migration 20261117_stock_transaction_card_note.sql');
    }
    throw error;
  }
}

/** ลบแถวออกจากสต็อคการ์ด (ซ่อนถาวร ไม่ลบข้อมูลจริงและไม่เปลี่ยนยอดคงเหลือ) — admin / หัวหน้าสโตร์ */
export async function deleteTransactionRow(transactionId) {
  const { error } = await supabase.rpc('hide_stock_transaction_row', { p_id: transactionId });
  if (error) {
    if (/hide_stock_transaction_row|card_hidden/i.test(error.message || '') && /not exist|schema cache|could not find/i.test(error.message || '')) {
      throw new Error('ฐานข้อมูลยังไม่ได้รัน migration 20261216_stock_card_hide_rows.sql');
    }
    throw error;
  }
}

/* ---------- ยอดยกมาที่แก้ไขได้ (แสดงผลเท่านั้น ไม่กระทบยอดจริง) ---------- */
const OPENING_MISSING = 'ฐานข้อมูลยังไม่ได้รัน migration 20261217_stock_card_openings.sql';
const isMissingOpening = (err) => err && /stock_card_openings/i.test(err.message || '') && /not exist|schema cache|could not find/i.test(err.message || '');

/** ยอดยกมาของสินค้าเดียว (null = ไม่ได้ตั้งไว้ ใช้ค่าที่ระบบคำนวณ) */
export async function loadOpening(partId) {
  const { data, error } = await supabase.from('stock_card_openings').select('opening_qty').eq('part_id', partId).maybeSingle();
  if (error) {
    if (isMissingOpening(error)) return null;
    throw error;
  }
  return data ? num(data.opening_qty) : null;
}

/** ยอดยกมาของหลายสินค้า → Map(part_id → จำนวน) ถ้ายังไม่ได้รัน migration จะคืน Map ว่าง */
async function loadOpenings(parts) {
  const map = new Map();
  for (let i = 0; i < parts.length; i += PART_CHUNK) {
    const ids = parts.slice(i, i + PART_CHUNK).map((p) => p.id);
    const { data, error } = await supabase.from('stock_card_openings').select('part_id, opening_qty').in('part_id', ids);
    if (error) {
      if (isMissingOpening(error)) return new Map();
      throw error;
    }
    (data ?? []).forEach((r) => map.set(r.part_id, num(r.opening_qty)));
  }
  return map;
}

/** บันทึกยอดยกมา (ส่ง null เพื่อล้างและกลับไปใช้ค่าอัตโนมัติ) — admin / หัวหน้าสโตร์ */
export async function saveOpening(partId, qty) {
  if (qty == null) {
    const { error } = await supabase.from('stock_card_openings').delete().eq('part_id', partId);
    if (error) throw isMissingOpening(error) ? new Error(OPENING_MISSING) : error;
    return null;
  }
  const n = Number(qty);
  if (Number.isNaN(n) || n < 0) throw new Error('ยอดยกมาต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป');
  const { error } = await supabase
    .from('stock_card_openings')
    .upsert({ part_id: partId, opening_qty: n, updated_at: new Date().toISOString() }, { onConflict: 'part_id' });
  if (error) throw isMissingOpening(error) ? new Error(OPENING_MISSING) : error;
  return n;
}
