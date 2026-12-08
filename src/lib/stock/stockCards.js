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
  const names = await loadNames(byPart);
  const linked = await applyRequestRefs([...byPart.values()].flat());
  byPart.clear();
  linked.forEach((row) => {
    if (!byPart.has(row.part_id)) byPart.set(row.part_id, []);
    byPart.get(row.part_id).push(row);
  });

  const cards = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    const onHand = stockMap[part.id] ? num(stockMap[part.id].onHand) : null;
    const reserved = stockMap[part.id] ? num(stockMap[part.id].reserved) : 0;
    const ledger = buildLedger(byPart.get(part.id) ?? [], onHand);
    const opening = ledger.length ? ledger[0].balanceBefore : onHand ?? 0;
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

export async function loadExtraRows(partId) {
  const { data, error } = await supabase
    .from('stock_card_extra_rows')
    .select('id, part_id, row_date, list_label, reference_no, note')
    .eq('part_id', partId)
    .order('row_date', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) {
    if (isMissingExtra(error)) return []; // ยังไม่ได้รัน migration: ไม่แสดงบรรทัดเพิ่ม
    throw error;
  }
  return data ?? [];
}

const cleanExtra = (v) => ({
  row_date: v.row_date ? new Date(v.row_date).toISOString() : new Date().toISOString(),
  list_label: String(v.list_label || '').trim() || null,
  reference_no: String(v.reference_no || '').trim() || null,
  note: String(v.note || '').trim() || null,
});

export async function addExtraRow(partId, values) {
  const row = cleanExtra(values);
  if (!row.list_label) throw new Error('กรุณากรอกช่องรายการ');
  const { data, error } = await supabase.from('stock_card_extra_rows').insert({ part_id: partId, ...row }).select().single();
  if (error) throw isMissingExtra(error) ? new Error(EXTRA_MISSING) : error;
  return data;
}

export async function updateExtraRow(id, values) {
  const row = cleanExtra(values);
  if (!row.list_label && !row.reference_no && !row.note) throw new Error('กรุณากรอกข้อมูลอย่างน้อย 1 ช่อง');
  const { data, error } = await supabase.from('stock_card_extra_rows').update(row).eq('id', id).select().single();
  if (error) throw isMissingExtra(error) ? new Error(EXTRA_MISSING) : error;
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
