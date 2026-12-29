import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import ReasonSheet from '../../components/common/ReasonSheet.jsx';
import { isPhone } from '../../lib/core/isPhone.js';
import { RequestListStyle, RequestDetailStyle } from '../../components/request/RequestListStyle.jsx';
import { rememberReturnNo } from '../../lib/core/activityLog.js';
import { loadPendingBlankReturnReceives } from '../../lib/stock/blankReturn.js';
import { PhotoGallery } from '../../components/request/PhotoAttach.jsx';
import { PHOTO_ATTACH_ENABLED } from '../../lib/core/features.js';
import QtyStep from '../../components/stock/QtyStep.jsx';

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('th-TH');
}

function errorText(error) {
  return error?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่';
}

function numberText(value) {
  return new Intl.NumberFormat('th-TH', { maximumFractionDigits: 3 }).format(Number(value || 0));
}

function returnNoOf(header) {
  return (
    header.return_request_no ||
    header.return_no ||
    header.document_no ||
    header.request_no ||
    `ใบคืน ${String(header.id).slice(0, 8)}`
  );
}

function requesterLabel(request) {
  const person = request?.requester;
  const name = person?.full_name?.trim();
  return name || (request?.requester_id ? `ผู้ใช้ ${String(request.requester_id).slice(0, 8)}…` : '—');
}

// ผู้ขอคืน: ใบคืนของปกติมาจากใบเบิก, ใบคืนของเปล่าเก็บชื่อผู้สร้างไว้ที่ requesterName
function requesterOf(header) {
  return header._blank ? header.requesterName || '—' : requesterLabel(header.request);
}

export default function ReturnMaterialPage({ focusId = '', refreshKey = 0 }) {
  const [returns, setReturns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [loadFailed, setLoadFailed] = useState(false); // โหลดรายการพลาด: ห้ามขึ้นข้อความ "ไม่มีใบคืนของ" (คลังจะเข้าใจผิดว่าไม่มีของให้รับ)
  const [pageMessage, setPageMessage] = useState('');
  const [expandedId, setExpandedId] = useState('');
  const [details, setDetails] = useState({});
  const [detailLoadingId, setDetailLoadingId] = useState('');
  const [quantities, setQuantities] = useState({}); // key: return_request_id:request_item_id
  const [notes, setNotes] = useState({});
  const [submittingId, setSubmittingId] = useState('');
  const submittingRef = useRef(false);
  const loadSeq = useRef(0); // เลขคำขอโหลดรายการล่าสุด: คำตอบของคำขอเก่าที่มาช้าจะถูกทิ้ง
  const stockReceivedIds = useRef(new Set()); // ใบที่เข้าสต็อกไปแล้วแต่ปิดใบไม่สำเร็จ: กันกดรับซ้ำ (สต็อกจะเพิ่มซ้ำ)
  const [search, setSearch] = useState('');
  const [warehouses, setWarehouses] = useState([]); // ใช้เลือกคลังเฉพาะใบคืนของเปล่า
  const [warehouseId, setWarehouseId] = useState('');
  const [asking, setAsking] = useState(null); // มือถือ: ใบที่กำลังกรอกเหตุผลไม่รับคืน

  // โหลดใบคืนของที่ผู้ขอเบิกส่งมา และรอคลังตรวจรับ
  const loadReturns = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoading(true);
    setPageError('');
    setLoadFailed(false);
    try {
      const { data, error } = await supabase
        .from('stock_return_requests')
        .select('*')
        .eq('status', 'pending')
        .order('created_at', { ascending: true });
      if (error) throw error;

      const headers = data ?? [];
      const requestIds = [...new Set(headers.map((h) => h.request_id).filter(Boolean))];

      let requestMap = {};
      if (requestIds.length) {
        const requestResult = await supabase
          .from('stock_requests')
          .select(`
            id, request_no, requester_id, purpose, job_name, job_no, customer_name, warehouse_id, status,
            requester:profiles!stock_requests_requester_id_fkey(user_id, full_name, position)
          `)
          .in('id', requestIds);
        if (requestResult.error) throw requestResult.error;
        requestMap = Object.fromEntries((requestResult.data ?? []).map((row) => [row.id, row]));
      }

      // ใบเบิกที่คืนเสร็จสิ้นแล้ว (หรือถูกยกเลิก) ไม่ต้องรอตรวจรับใบคืนของที่ค้างอยู่อีก
      const CLOSED_REQUEST_STATUSES = ['returned', 'cancelled', 'rejected'];
      const regularRows = headers
        .map((h) => ({ ...h, request: requestMap[h.request_id] || null }))
        .filter((h) => !CLOSED_REQUEST_STATUSES.includes(h.request?.status));

      // ใบคืนของเปล่า (ไม่อ้างอิงใบเบิก) ที่ผู้อนุมัติอนุมัติแล้ว: แสดงรวมในรายการเดียวกัน เรียงเก่าสุดขึ้นก่อน
      const blankRows = await loadPendingBlankReturnReceives();
      let warehouseError = null;
      let whData = [];
      if (blankRows.length) {
        const whResult = await supabase.from('warehouses').select('id, name').order('name');
        warehouseError = whResult.error;
        whData = whResult.data ?? [];
      }
      if (seq !== loadSeq.current) return; // มีคำขอโหลดที่ใหม่กว่าแล้ว
      if (blankRows.length) {
        setWarehouses(whData);
        setWarehouseId((current) => current || whData[0]?.id || '');
        if (warehouseError) setPageError(`โหลดรายชื่อคลังไม่สำเร็จ (รับคืนใบคืนของเปล่าไม่ได้จนกว่าจะโหลดคลังได้): ${errorText(warehouseError)}`);
      }
      setReturns(
        [...regularRows, ...blankRows].sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
      );
    } catch (error) {
      if (seq !== loadSeq.current) return;
      console.error('Load pending stock return requests error:', error);
      setLoadFailed(true);
      setPageError(`โหลดใบคืนของไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReturns();
  }, [loadReturns]);

  const toggleDetails = async (header, retry = false) => {
    if (expandedId === header.id && !retry) {
      setExpandedId('');
      return;
    }
    setExpandedId(header.id);
    if (header._blank || details[header.id]) return; // ใบคืนของเปล่ามีรายการติดมากับแถวแล้ว

    setDetailLoadingId(header.id);
    setPageError('');
    try {
      const lineResult = await supabase
        .from('stock_return_request_items')
        .select('return_request_id, request_item_id, quantity')
        .eq('return_request_id', header.id);
      if (lineResult.error) throw lineResult.error;
      const lines = lineResult.data ?? [];
      const itemIds = lines.map((line) => line.request_item_id);

      let items = [];
      const receivedByItem = {};
      if (itemIds.length) {
        const itemResult = await supabase
          .from('stock_request_items')
          .select('id, part_id, quantity_issued, part:parts!stock_request_items_part_id_fkey(part_code, part_name, unit)')
          .in('id', itemIds);
        if (itemResult.error) throw itemResult.error;
        items = itemResult.data ?? [];

        const receivedResult = await supabase
          .from('stock_return_items')
          .select('request_item_id, quantity_returned')
          .in('request_item_id', itemIds);
        if (receivedResult.error) throw receivedResult.error;
        for (const row of receivedResult.data ?? []) {
          receivedByItem[row.request_item_id] =
            (receivedByItem[row.request_item_id] || 0) + Number(row.quantity_returned || 0);
        }
      }

      const itemById = Object.fromEntries(items.map((item) => [item.id, item]));
      const rows = lines.map((line) => {
        const item = itemById[line.request_item_id] || null;
        const requested = Number(line.quantity || 0);
        const received = Number(receivedByItem[line.request_item_id] || 0);
        const outstanding = Math.max(0, Number(item?.quantity_issued || 0) - received);
        return { line, item, requested, received, outstanding };
      });

      setDetails((current) => ({ ...current, [header.id]: { rows } }));
      setQuantities((current) => {
        const next = { ...current };
        for (const row of rows) {
          const key = `${header.id}:${row.line.request_item_id}`;
          if (next[key] === undefined) next[key] = String(Math.min(row.requested, row.outstanding));
        }
        return next;
      });
    } catch (error) {
      console.error('Load return request lines error:', error);
      setPageError(`โหลดรายการในใบคืนของไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      setDetailLoadingId('');
    }
  };

  // อัปเดตสถานะใบคืนของ (รับคืนแล้ว / ไม่รับคืน)
  const markHeader = async (header, status, note) => {
    // บอกระบบแจ้งเตือนว่าใบคืนนี้เลขที่อะไร (กันแสดงเป็นรหัส id)
    rememberReturnNo(header.id, header.return_request_no);

    const { data, error } = await supabase
      .from('stock_return_requests')
      .update({
        status,
        responded_at: new Date().toISOString(),
        response_note: note || null,
      })
      .eq('id', header.id)
      .select('id');
    if (error) throw error;
    if (!data || data.length === 0) {
      throw new Error('อัปเดตสถานะใบคืนของไม่สำเร็จ (ไม่มีสิทธิ์แก้ไข กรุณาตรวจสอบสิทธิ์ RLS ของตาราง stock_return_requests)');
    }
  };

  const clearAfterDone = () => {
    setExpandedId('');
  };

  // ใบคืนของเปล่า: คลังรับคืนตามจำนวนที่แจ้งทั้งใบ (สต็อกเพิ่มเมื่อกดยืนยัน)
  const receiveBlankReturn = async (header) => {
    if (submittingRef.current) return;
    if (!warehouseId) {
      setPageError('กรุณาเลือกคลังที่รับคืน');
      return;
    }
    const returnNo = returnNoOf(header);
    const note = (notes[header.id] || '').trim();
    const summary = (header.items ?? [])
      .map((it) => `• ${it.part?.part_code || ''} ${it.part?.part_name || ''}: รับคืน ${numberText(it.quantity)} ${it.part?.unit || ''}`)
      .join('\n');
    if (
      !window.confirm(
        `ยืนยันรับคืนวัสดุตามใบคืนของ ${returnNo} (ใบคืนของเปล่า ไม่อ้างอิงใบเบิก)?\n\n${summary}\n\nระบบจะเพิ่มยอดสต็อกเมื่อกดยืนยันนี้เท่านั้น โปรดยืนยันว่าคลังได้รับวัสดุจริงแล้ว`
      )
    ) {
      return;
    }

    submittingRef.current = true;
    setSubmittingId(header.id);
    setPageError('');
    setPageMessage('');
    try {
      const { error } = await supabase.rpc('receive_blank_return', {
        p_slip_id: header.id,
        p_warehouse_id: warehouseId,
        p_note: note || null,
      });
      if (error) throw error;
      setPageMessage(`รับคืนวัสดุตามใบคืนของ ${returnNo} สำเร็จ (สถานะ: สมบูรณ์)`);
      setReturns((current) => current.filter((item) => item.id !== header.id));
      clearAfterDone();
      await loadReturns();
    } catch (error) {
      console.error('Receive blank return error:', error);
      setPageError(errorText(error));
    } finally {
      submittingRef.current = false;
      setSubmittingId('');
    }
  };

  const rejectBlankReturn = async (header, sheetReason) => {
    if (submittingRef.current) return;
    const note = (sheetReason ?? notes[header.id] ?? '').trim();
    if (sheetReason === undefined && isPhone()) { setAsking(header); return; }
    if (!note) {
      setPageError('กรุณาระบุเหตุผลที่ไม่อนุมัติรับคืนในช่องหมายเหตุจากคลัง');
      return;
    }
    const returnNo = returnNoOf(header);
    // แผงมือถือเป็นการยืนยันแล้ว ไม่ต้องถามซ้ำ
    if (sheetReason === undefined && !window.confirm(`ยืนยันไม่อนุมัติรับคืนตามใบคืนของ ${returnNo} หรือไม่?\nสต็อกจะไม่เปลี่ยนแปลง`)) return;

    submittingRef.current = true;
    setSubmittingId(header.id);
    setPageError('');
    setPageMessage('');
    try {
      const { error } = await supabase.rpc('reject_blank_return', { p_slip_id: header.id, p_note: note });
      if (error) throw error;
      setPageMessage(`บันทึกไม่รับคืนตามใบคืนของ ${returnNo} แล้ว`);
      setReturns((current) => current.filter((item) => item.id !== header.id));
      clearAfterDone();
      await loadReturns();
    } catch (error) {
      console.error('Reject blank return error:', error);
      setPageError(errorText(error));
    } finally {
      submittingRef.current = false;
      setSubmittingId('');
    }
  };

  const receiveReturn = async (header) => {
    if (header._blank) return receiveBlankReturn(header);
    if (submittingRef.current) return;
    const detail = details[header.id];
    if (!detail) return;
    if (stockReceivedIds.current.has(header.id)) {
      setPageError(`ใบคืนของ ${returnNoOf(header)} บันทึกเข้าสต็อกไปแล้ว ห้ามรับคืนซ้ำ กรุณาแจ้งผู้ดูแลระบบให้ปิดใบคืนของ`);
      return;
    }

    const items = [];
    for (const row of detail.rows) {
      const quantity = Number(quantities[`${header.id}:${row.line.request_item_id}`] || 0);
      const code = row.item?.part?.part_code || 'สินค้า';
      if (!Number.isFinite(quantity) || quantity < 0) {
        setPageError(`จำนวนรับคืนของ ${code} ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป`);
        return;
      }
      if (quantity === 0) continue;
      if (quantity > row.requested) {
        setPageError(`จำนวนรับคืนของ ${code} เกินจำนวนที่ระบุในใบคืนของ (${numberText(row.requested)})`);
        return;
      }
      if (quantity > row.outstanding) {
        setPageError(`จำนวนรับคืนของ ${code} เกินจำนวนที่จ่ายจริงและยังไม่คืน (${numberText(row.outstanding)})`);
        return;
      }
      items.push({ request_item_id: row.line.request_item_id, quantity_to_return: quantity });
    }

    const note = (notes[header.id] || '').trim();
    const returnNo = returnNoOf(header);
    const requestNo = header.request?.request_no || '';

    // ไม่มีจำนวนที่ต้องรับเข้าสต็อก (เช่น คืนครบแล้ว หรือกรอก 0) -> ปิดใบคืนของเป็นสมบูรณ์โดยไม่เพิ่มสต็อก
    if (!items.length) {
      if (
        !window.confirm(
          `ใบคืนของ ${returnNo} ไม่มีจำนวนที่ต้องรับเข้าสต็อก\nต้องการปิดใบคืนของนี้เป็น "สมบูรณ์" โดยไม่เพิ่มสต็อกหรือไม่?`
        )
      ) {
        return;
      }
      submittingRef.current = true;
      setSubmittingId(header.id);
      setPageError('');
      setPageMessage('');
      try {
        await markHeader(header, 'received', note);
        setPageMessage(`ปิดใบคืนของ ${returnNo} เป็นสมบูรณ์แล้ว (ไม่มีการเพิ่มสต็อก)`);
        setReturns((current) => current.filter((item) => item.id !== header.id));
        clearAfterDone();
        await loadReturns();
      } catch (error) {
        console.error('Close stock return error:', error);
        setPageError(errorText(error));
      } finally {
        submittingRef.current = false;
        setSubmittingId('');
      }
      return;
    }

    const summary = items
      .map((entry) => {
        const row = detail.rows.find((r) => r.line.request_item_id === entry.request_item_id);
        return `• ${row?.item?.part?.part_code || ''} ${row?.item?.part?.part_name || ''}: รับคืน ${numberText(entry.quantity_to_return)} ${row?.item?.part?.unit || ''}`;
      })
      .join('\n');

    if (
      !window.confirm(
        `ยืนยันรับคืนวัสดุตามใบคืนของ ${returnNo} (ใบเบิก ${requestNo})?\n\n${summary}\n\nระบบจะเพิ่มยอดสต็อกเมื่อกดยืนยันนี้เท่านั้น โปรดยืนยันว่าคลังได้รับวัสดุจริงแล้ว`
      )
    ) {
      return;
    }

    submittingRef.current = true;
    setSubmittingId(header.id);
    setPageError('');
    setPageMessage('');

    let stockReceived = false;
    try {
      rememberReturnNo(header.id, header.return_request_no);
      const reason = `ตามใบคืนของ ${returnNo}${header.reason ? `: ${header.reason}` : ''}`;

      // รับสต็อกและปิดใบคืนของใน transaction เดียว (ต้องรัน supabase/migrations/20261026_*.sql)
      let { data, error } = await supabase.rpc('receive_stock_return_and_close', {
        p_return_id: header.id,
        p_request_id: header.request_id,
        p_items: items,
        p_reason: reason,
        p_note: note || null,
      });

      if (error && (error.code === 'PGRST202' || error.code === '42883')) {
        // ยังไม่ได้ติดตั้งฟังก์ชันใหม่ในฐานข้อมูล -> ใช้วิธีเดิมชั่วคราว
        console.warn('receive_stock_return_and_close not found, falling back to legacy flow');
        ({ data, error } = await supabase.rpc('receive_stock_return', {
          p_request_id: header.request_id,
          p_items: items,
          p_reason: reason,
        }));
        if (error) throw error;
        stockReceived = true;
        stockReceivedIds.current.add(header.id);
        try {
          await markHeader(header, 'received', note);
        } catch (firstError) {
          console.warn('markHeader failed, retrying once:', firstError);
          await markHeader(header, 'received', note);
        }
      } else if (error) {
        throw error;
      }

      const result = Array.isArray(data) ? data[0] : data;
      setPageMessage(`รับคืนวัสดุตามใบคืนของ ${returnNo} สำเร็จ (สถานะ: สมบูรณ์) เลขที่รับคืน ${result?.return_no || '—'}`);
      setReturns((current) => current.filter((item) => item.id !== header.id));
      setDetails((current) => {
        const copy = { ...current };
        delete copy[header.id];
        return copy;
      });
      clearAfterDone();
      await loadReturns();
    } catch (error) {
      console.error('Receive stock return error:', error);
      if (stockReceived) {
        setPageError(
          `บันทึกรับคืนวัสดุเข้าสต็อกแล้ว แต่เปลี่ยนสถานะใบคืนของ ${returnNo} ไม่สำเร็จ: ${errorText(error)} — กรุณาอย่ากดรับคืนซ้ำ และแจ้งผู้ดูแลระบบ`
        );
      } else {
        setPageError(errorText(error));
      }
    } finally {
      submittingRef.current = false;
      setSubmittingId('');
    }
  };

  const rejectReturn = async (header, sheetReason) => {
    if (header._blank) return rejectBlankReturn(header, sheetReason);
    if (submittingRef.current) return;
    const note = (sheetReason ?? notes[header.id] ?? '').trim();
    if (sheetReason === undefined && isPhone()) { setAsking(header); return; }
    if (!note) {
      setPageError('กรุณาระบุเหตุผลที่ไม่อนุมัติรับคืนในช่องหมายเหตุจากคลัง');
      return;
    }
    const returnNo = returnNoOf(header);
    // แผงมือถือเป็นการยืนยันแล้ว ไม่ต้องถามซ้ำ
    if (sheetReason === undefined && !window.confirm(`ยืนยันไม่อนุมัติรับคืนตามใบคืนของ ${returnNo} หรือไม่?\nสต็อกจะไม่เปลี่ยนแปลง`)) return;

    submittingRef.current = true;
    setSubmittingId(header.id);
    setPageError('');
    setPageMessage('');
    try {
      await markHeader(header, 'rejected', note);
      setPageMessage(`บันทึกไม่รับคืนตามใบคืนของ ${returnNo} แล้ว`);
      setReturns((current) => current.filter((item) => item.id !== header.id));
      clearAfterDone();
      await loadReturns();
    } catch (error) {
      console.error('Reject stock return error:', error);
      setPageError(errorText(error));
    } finally {
      submittingRef.current = false;
      setSubmittingId('');
    }
  };

  const keyword = search.trim().toLowerCase();
  const filteredReturns = returns.filter((header) => {
    if (!keyword) return true;
    return [
      returnNoOf(header),
      header.request?.request_no,
      header.request?.job_name,
      header.request?.requester?.full_name,
      header.requesterName,
      header.job_name,
      header.job_no,
      header.reason,
    ]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(keyword));
  });

  const messages = (
    <>
      {pageMessage && <p className="message" role="status">{pageMessage}</p>}
      {pageError && <p className="error-message" role="alert">{pageError}</p>}
    </>
  );

  const PENDING_CHIP = ['#fef3c7', '#92400e'];

  /* ---------- หน้ารายละเอียด (เหมือนหน้าใบเบิกทั้งหมด) ---------- */
  // รีโหลดรายการเมื่อมีแจ้งเตือนใหม่เข้ามา (refreshKey เปลี่ยน)
  const firstRefreshRef = useRef(true);
  useEffect(() => {
    if (firstRefreshRef.current) {
      firstRefreshRef.current = false;
      return;
    }
    loadReturns();
  }, [refreshKey, loadReturns]);

  // เปิดใบที่ระบุใน URL (เช่น /approvals/<id>) อัตโนมัติเมื่อโหลดรายการเสร็จ
  const focusedRef = useRef('');
  useEffect(() => {
    if (!focusId || loading || focusedRef.current === focusId) return;
    focusedRef.current = focusId;
    const target = returns.find((row) => row.id === focusId);
    if (target) {
      if (expandedId !== target.id) toggleDetails(target);
    } else if (!pageError) {
      setPageMessage('ไม่พบใบคืนของที่ระบุในรายการที่รอดำเนินการ (อาจถูกดำเนินการไปแล้ว)');
    }
    // focusedRef กันไม่ให้เปิดซ้ำ จึงตั้งใจไม่ใส่ expandedId/toggleDetails ใน deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, loading, returns]);

  const selected = returns.find((header) => header.id === expandedId);
  if (expandedId && selected) {
    const header = selected;
    const detail = details[header.id];
    const busy = submittingId === header.id;
    const returnNo = returnNoOf(header);

    return (
      <section
        className="parts-panel stock-request-history"
        style={{ display: 'grid', gap: 16, minWidth: 0, width: '100%', boxSizing: 'border-box' }}
      >
        <RequestDetailStyle />
        <style>{`
          .return-detail-row {
            padding: 14px;
            border: 1px solid #dbe3ee;
            border-radius: 10px;
            display: grid;
            grid-template-columns: minmax(0, 1fr) minmax(220px, 320px);
            gap: 14px 24px;
            align-items: start;
          }
          .return-detail-split {
            display: grid;
            grid-template-columns: minmax(0, 1fr) minmax(220px, 420px);
            gap: 14px 24px;
            align-items: start;
          }
          @media (max-width: 720px) {
            .return-detail-row,
            .return-detail-split { grid-template-columns: 1fr; }
          }
        `}</style>

        <div className="history-detail-header">
          <div style={{ display: 'grid', gap: 8 }}>
            <button
              type="button"
              className="history-back-button"
              onClick={() => setExpandedId('')}
              disabled={Boolean(submittingId)}
            >
              ← กลับไปรายการใบคืนของ
            </button>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 9 }}>
                <h2 className="history-detail-title" style={{ margin: 0 }}>ใบคืนของ {returnNo}</h2>
                <span
                  style={{
                    display: 'inline-block',
                    borderRadius: 999,
                    padding: '5px 10px',
                    fontSize: 12,
                    fontWeight: 700,
                    color: PENDING_CHIP[1],
                    background: PENDING_CHIP[0],
                  }}
                >
                  รอคลังตรวจรับ
                </span>
              </div>
              <p style={{ color: '#667487', margin: '6px 0 0', fontSize: 13 }}>
                ผู้ขอคืน {requesterOf(header)} · วันที่ส่ง {formatDate(header.created_at)}
              </p>
              {header.reason && (
                <p style={{ color: '#667487', margin: '4px 0 0', fontSize: 13 }}>เหตุผล: {header.reason}</p>
              )}
              {header._blank && (
                <p style={{ color: '#667487', margin: '4px 0 0', fontSize: 13 }}>
                  ใบคืนของเปล่า (ไม่อ้างอิงใบเบิก)
                  {header.job_name ? ` · งาน ${header.job_name}` : ''}{header.job_no ? ` (${header.job_no})` : ''}{header.customer_name ? ` · ลูกค้า ${header.customer_name}` : ''}
                </p>
              )}
            </div>
          </div>
        </div>

        {messages}

        {PHOTO_ATTACH_ENABLED && (
          <div style={{ margin: '8px 0' }}><PhotoGallery refType={header._blank ? 'blank_return' : 'return_request'} refId={header.id} /></div>
        )}

        <div style={{ minWidth: 0 }}>
          {!header._blank && !detail && detailLoadingId !== header.id ? (
            <div style={{ display: 'grid', gap: 10, justifyItems: 'start' }}>
              <p className="description">โหลดรายละเอียดใบคืนของไม่สำเร็จ</p>
              <button type="button" className="btn-action btn-cancel" onClick={() => toggleDetails({ ...header }, true)}>
                ลองโหลดอีกครั้ง
              </button>
            </div>
          ) : !header._blank && !detail ? (
            <p className="description">กำลังโหลดรายละเอียด...</p>
          ) : (
                    <>
                      {header._blank ? (
                        (header.items ?? []).length === 0 ? (
                          <p className="description">ไม่พบรายการในใบคืนของนี้</p>
                        ) : (
                          <div style={{ display: 'grid', gap: 12 }}>
                            {header.items.map((it, index) => {
                              const unit = it.part?.unit || '';
                              return (
                                <div key={index} className="return-detail-row">
                                  <div>
                                    <strong>{it.part?.part_code || '—'} — {it.part?.part_name || 'ไม่พบชื่อวัสดุ'}</strong>
                                    <div style={{ marginTop: 5, color: '#667487', fontSize: 13 }}>
                                      ผู้ขอแจ้งคืน {numberText(it.quantity)} {unit}{it.note ? ` · ${it.note}` : ''}
                                    </div>
                                  </div>
                                  <label style={{ display: 'grid', gap: 6, fontSize: 13, color: '#334155' }}>
                                    จำนวนที่คลังรับคืนจริง {unit ? `(${unit})` : ''}
                                    <input
                                      type="number"
                                      value={String(it.quantity ?? '')}
                                      readOnly
                                      disabled
                                      title="ใบคืนของเปล่ารับคืนตามจำนวนที่แจ้งทั้งใบ"
                                      style={{ width: '100%', padding: '9px 10px', border: '1px solid #cbd5e1', borderRadius: 8 }}
                                    />
                                  </label>
                                </div>
                              );
                            })}
                          </div>
                        )
                      ) : detail.rows.length === 0 ? (
                        <p className="description">ไม่พบรายการในใบคืนของนี้</p>
                      ) : (
                        <div style={{ display: 'grid', gap: 12 }}>
                          {detail.rows.map((row) => {
                            const key = `${header.id}:${row.line.request_item_id}`;
                            const unit = row.item?.part?.unit || '';
                            return (
                              <div key={key} className="return-detail-row">
                                <div>
                                  <strong>{row.item?.part?.part_code || '—'} — {row.item?.part?.part_name || 'ไม่พบชื่อวัสดุ'}</strong>
                                  <div style={{ marginTop: 5, color: '#667487', fontSize: 13 }}>
                                    ผู้ขอแจ้งคืน {numberText(row.requested)} {unit} · จ่ายจริง {numberText(row.item?.quantity_issued)} · คลังรับคืนแล้ว {numberText(row.received)} · คืนได้อีก {numberText(row.outstanding)}
                                  </div>
                                </div>
                                <div>
                                <label style={{ display: 'grid', gap: 6, fontSize: 13, color: '#334155' }}>
                                  จำนวนที่คลังรับคืนจริง {unit ? `(${unit})` : ''}
                                  <input
                                    type="number"
                                    inputMode="decimal"
                                    min="0"
                                    max={Math.min(row.requested, row.outstanding)}
                                    step="any"
                                    value={quantities[key] ?? '0'}
                                    onChange={(event) => setQuantities((current) => ({ ...current, [key]: event.target.value }))}
                                    disabled={row.outstanding <= 0 || busy}
                                    style={{ width: '100%', padding: '9px 10px', border: '1px solid #cbd5e1', borderRadius: 8 }}
                                  />
                                </label>
                                <QtyStep
                                  value={quantities[key] ?? '0'}
                                  max={Math.min(row.requested, row.outstanding)}
                                  onChange={(next) => setQuantities((current) => ({ ...current, [key]: next || '0' }))}
                                  disabled={row.outstanding <= 0 || busy}
                                />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div style={{ display: 'grid', gap: 12, marginTop: 18 }}>
                        {header._blank && (
                          <label style={{ display: 'grid', gap: 6, fontSize: 13, color: '#334155', maxWidth: 320 }}>
                            คลังที่รับคืนเข้า
                            <select
                              value={warehouseId}
                              onChange={(event) => setWarehouseId(event.target.value)}
                              disabled={busy}
                              style={{ width: '100%', padding: '9px 10px', border: '1px solid #cbd5e1', borderRadius: 8 }}
                            >
                              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                            </select>
                          </label>
                        )}
                        <div className="return-detail-split">
                          <div style={{ fontSize: 13, color: '#334155' }}>
                            <strong>หมายเหตุจากผู้ขอคืน</strong>
                            <p style={{ margin: '6px 0 0', color: '#667487' }}>
                              {header.reason || '—'}
                            </p>
                          </div>
                        <label style={{ display: 'grid', gap: 6, fontSize: 13, color: '#334155' }}>
                          หมายเหตุจากคลัง (จำเป็นเมื่อไม่รับคืน)
                          <textarea
                            rows={3}
                            value={notes[header.id] || ''}
                            onChange={(event) => setNotes((current) => ({ ...current, [header.id]: event.target.value }))}
                            placeholder="เช่น รับคืนไม่ครบตามที่แจ้ง, วัสดุชำรุด"
                            disabled={busy}
                            style={{ width: '100%', padding: 10, border: '1px solid #cbd5e1', borderRadius: 8, resize: 'vertical', boxSizing: 'border-box' }}
                          />
                        </label>
                        </div>
                        <div style={{ color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: 10, fontSize: 13 }}>
                          กดยืนยันเฉพาะเมื่อเจ้าหน้าที่คลังได้รับและตรวจนับวัสดุจริงแล้ว ระบบจะเพิ่มยอดสต็อกทันทีหลังฐานข้อมูลยืนยันสำเร็จ
                        </div>
                        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn-action btn-approve"
                            onClick={() => receiveReturn(header)}
                            disabled={Boolean(submittingId)}
                          >
                            {busy ? 'กำลังบันทึก...' : 'ยืนยันรับคืนวัสดุ'}
                          </button>
                          <button
                            type="button"
                            className="btn-action btn-reject"
                            onClick={() => rejectReturn(header)}
                            disabled={Boolean(submittingId)}
                          >
                            ไม่อนุมัติ
                          </button>
                          <button
                            type="button"
                            className="btn-action btn-cancel"
                            onClick={() => setExpandedId('')}
                            disabled={Boolean(submittingId)}
                          >
                            ยกเลิก
                          </button>
                        </div>
                      </div>
                    </>
          )}
        </div>
        {asking && (
          <ReasonSheet
            title={`ไม่รับคืน ${returnNoOf(asking)}`}
            message="สต็อกจะไม่เปลี่ยนแปลง"
            suggestions={['ยังไม่ได้รับวัสดุ', 'จำนวนไม่ตรง', 'วัสดุชำรุด']}
            initialReason={notes[asking.id] || ''}
            required
            confirmLabel="ยืนยันไม่รับคืน"
            onConfirm={(reason) => {
              setAsking(null);
              setNotes((current) => ({ ...current, [asking.id]: reason }));
              rejectReturn(asking, reason);
            }}
            onClose={() => setAsking(null)}
          />
        )}
      </section>
    );
  }

  /* ---------- หน้ารายการ (เหมือนหน้าใบเบิกทั้งหมด) ---------- */
  return (
    <section className="parts-panel stock-request-history request-list-page">
      <RequestListStyle />

      <header className="request-list-header">
        <div>
          <h2 className="request-list-title">ใบเบิกที่รอรับคืนของ</h2>
        </div>
        <button
          type="button"
          className="request-list-refresh"
          onClick={loadReturns}
          disabled={loading || Boolean(submittingId)}
        >
          <span aria-hidden="true">↻</span>
          {loading ? 'กำลังโหลด...' : 'รีเฟรช'}
        </button>
      </header>

      <div className="request-list-toolbar">
        <label className="request-list-label">
          ค้นหาใบคืนของ
          <input
            type="search"
            className="request-list-input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="เลขที่ใบคืน เลขที่ใบเบิก หรือชื่อผู้ขอคืน"
          />
        </label>
      </div>

      {messages}

      <div className="request-list-count">
        <span>พบ <strong>{filteredReturns.length.toLocaleString('th-TH')}</strong> ใบคืนของ</span>
        <span>รอตรวจรับทั้งหมด {returns.length.toLocaleString('th-TH')} ใบ</span>
      </div>

      {loading ? (
        <div className="request-list-empty">กำลังโหลดใบคืนของ...</div>
      ) : filteredReturns.length === 0 && loadFailed ? (
        <div className="request-list-empty">
          <span className="request-list-empty-title">โหลดรายการไม่สำเร็จ</span>
          กดปุ่มรีเฟรชเพื่อลองใหม่
        </div>
      ) : filteredReturns.length === 0 ? (
        <div className="request-list-empty">
          <span className="request-list-empty-title">ไม่พบใบคืนของ</span>
          {returns.length === 0 ? 'ไม่มีใบคืนของที่รอตรวจรับ' : 'ลองเปลี่ยนคำค้นหา'}
        </div>
      ) : (
        <div className="request-list-cards">
          {filteredReturns.map((header) => {
            const returnNo = returnNoOf(header);
            return (
              <article
                key={header.id}
                className="request-list-card"
                role="button"
                tabIndex={0}
                aria-label={`เปิดใบคืนของ ${returnNo}`}
                onClick={() => {
                  if (detailLoadingId !== header.id) toggleDetails(header);
                }}
                onKeyDown={(event) => {
                  if ((event.key === 'Enter' || event.key === ' ') && detailLoadingId !== header.id) {
                    event.preventDefault();
                    toggleDetails(header);
                  }
                }}
              >
                <div className="request-list-card-main request-list-card-main-inline">
                  <div className="request-list-card-content">
                    <div className="request-list-number-row">
                      <span className="request-list-number-button">
                        {detailLoadingId === header.id ? 'กำลังโหลด...' : returnNo}
                      </span>
                      <span
                        className="request-list-status"
                        style={{ color: PENDING_CHIP[1], background: PENDING_CHIP[0] }}
                      >
                        <span className="request-list-status-dot" />
                        รอคลังตรวจรับ
                      </span>
                      {header._blank && (
                        <span className="request-list-status" style={{ color: '#475569', background: '#f1f5f9' }}>
                          ใบคืนของเปล่า
                        </span>
                      )}
                      <span className="request-list-inline-meta">
                        <span className="request-list-inline-meta-item">
                          <strong>ใบเบิก:</strong>
                          {header._blank ? '— (ไม่อ้างอิง)' : header.request?.request_no || '—'}
                        </span>
                        <span className="request-list-inline-meta-separator">·</span>
                        <span className="request-list-inline-meta-item">
                          <strong>ผู้ขอคืน:</strong>
                          {requesterOf(header)}
                        </span>
                        <span className="request-list-inline-meta-separator">·</span>
                        <span className="request-list-inline-meta-item">
                          <strong>วันที่ส่ง:</strong>
                          {formatDate(header.created_at)}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
