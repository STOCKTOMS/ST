import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { RequestListStyle, RequestDetailStyle } from '../../components/request/RequestListStyle.jsx';
import { clickable } from '../../lib/core/clickable.js';
import PhotoAttach, { savePhotoLinks } from '../../components/request/PhotoAttach.jsx';
import { PHOTO_ATTACH_ENABLED } from '../../lib/core/features.js';
import { PHOTO_ATTACH_FAILED_NOTE, loadDraftPhotos, moveDraftPhotosToReturn, resolveReturnRefId, syncDraftPhotos } from '../../lib/stock/photoLinks.js';
import { useIsMobile } from '../../components/layout/MobileMenu.jsx';
import RestoredNotice from '../../components/request/RestoredNotice.jsx';
import { readRequestAutosave, writeRequestAutosave } from '../../lib/stock/requestAutosave.js';

// ใบเบิกที่คืนของได้ = จ่ายวัสดุแล้ว (ครบหรือบางส่วน) และยังคืนไม่ครบ
const RETURNABLE_STATUSES = ['partially_issued', 'issued', 'partially_returned'];

const STATUS_LABELS = {
  partially_issued: 'จ่ายวัสดุบางส่วน',
  issued: 'จ่ายวัสดุแล้ว',
  partially_returned: 'รับคืนบางส่วน',
};

const STATUS_COLORS = {
  partially_issued: ['#f5f3ff', '#6d28d9'],
  issued: ['#ecfdf5', '#047857'],
  partially_returned: ['#fefce8', '#854d0e'],
};

const inputStyle = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '10px 12px',
  border: '1px solid #cbd5e1',
  borderRadius: 8,
  font: 'inherit',
  background: '#fff',
};

function PersonName({ person, fallbackId }) {
  const name = person?.full_name?.trim();
  return (
    <span>
      {name || (fallbackId ? `ไม่พบข้อมูลพนักงาน (${String(fallbackId).slice(0, 8)}…)` : 'ไม่ระบุ')}
      {person?.position ? <small className="request-person-sub">{person.position}</small> : null}
    </span>
  );
}

function errorText(error) {
  return error?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง';
}

function numberText(value) {
  return Number(value || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });
}

function formatDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('th-TH');
}

// ตัวเลขไม่ติดลบ ทศนิยมไม่เกิน 2 ตำแหน่ง
function sanitizeQuantity(raw) {
  let value = String(raw).replace(/,/g, '.').replace(/[^0-9.]/g, '');
  const dot = value.indexOf('.');
  if (dot !== -1) {
    value = value.slice(0, dot + 1) + value.slice(dot + 1).replace(/\./g, '').slice(0, 2);
  }
  return value;
}

function parseQuantity(text) {
  const value = String(text ?? '').trim();
  if (!value) return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return NaN;
  return Math.round(Number(value) * 100) / 100;
}

/**
 * ตัดใบเบิกที่ "สร้างใบคืนของไม่ได้แล้ว" ออกจากรายการ
 * คืนได้ = จ่ายจริง - คลังรับคืนเข้าสต็อกแล้ว - อยู่ในใบคืนของอื่นที่ยังรอดำเนินการ (รออนุมัติ/รอคลังรับ) > 0
 * ถ้าทุกรายการเหลือ 0 (คืนครบแล้ว หรือกำลังรอคืนอยู่ในใบอื่นครบแล้ว) จะไม่แสดงใบเบิกนั้น
 * ใบเบิกที่ไม่มีรายการที่จ่ายแล้ว จะคงไว้ตามเดิม
 */
async function dropFullyReturned(list) {
  if (!list.length) return list;

  const requestIds = list.map((request) => request.id);
  const items = [];

  for (let i = 0; i < requestIds.length; i += 40) {
    const { data, error } = await supabase
      .from('stock_request_items')
      .select('id, request_id, quantity_issued')
      .in('request_id', requestIds.slice(i, i + 40))
      .gt('quantity_issued', 0);
    if (error) throw error;
    items.push(...(data ?? []));
  }

  const received = {};
  const itemIds = items.map((item) => item.id);

  for (let i = 0; i < itemIds.length; i += 150) {
    const { data, error } = await supabase
      .from('stock_return_items')
      .select('request_item_id, quantity_returned')
      .in('request_item_id', itemIds.slice(i, i + 150));
    if (error) throw error;
    for (const row of data ?? []) {
      received[row.request_item_id] =
        (received[row.request_item_id] || 0) + Number(row.quantity_returned || 0);
    }
  }

  // จำนวนที่อยู่ในใบคืนของอื่นที่ยังรออนุมัติ / รอคลังตรวจรับ (ถือว่าคืนไปแล้วในขั้นนี้)
  const pending = {};
  const headerIds = [];
  for (let i = 0; i < requestIds.length; i += 40) {
    const { data, error } = await supabase
      .from('stock_return_requests')
      .select('id')
      .in('request_id', requestIds.slice(i, i + 40))
      .in('status', ['pending_approval', 'pending']);
    if (error) throw error;
    headerIds.push(...(data ?? []).map((header) => header.id));
  }
  for (let i = 0; i < headerIds.length; i += 100) {
    const { data, error } = await supabase
      .from('stock_return_request_items')
      .select('request_item_id, quantity')
      .in('return_request_id', headerIds.slice(i, i + 100));
    if (error) throw error;
    for (const row of data ?? []) {
      pending[row.request_item_id] =
        (pending[row.request_item_id] || 0) + Number(row.quantity || 0);
    }
  }

  const hasItems = new Set();
  const stillOpen = new Set();
  for (const item of items) {
    hasItems.add(item.request_id);
    const left =
      Math.round(
        (Number(item.quantity_issued || 0) - (received[item.id] || 0) - (pending[item.id] || 0)) * 100
      ) / 100;
    if (left > 0) stillOpen.add(item.request_id);
  }

  return list.filter((request) => !hasItems.has(request.id) || stillOpen.has(request.id));
}

export default function RequestReturnPage({ canReturnForOthers = false, focus = null, onFocusHandled }) {
  const [userId, setUserId] = useState('');
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedId, setSelectedId] = useState('');
  const [rows, setRows] = useState([]);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [quantities, setQuantities] = useState({});
  const [reason, setReason] = useState('');
  const [photos, setPhotos] = useState([]); // [{ path }] รูปที่อัปโหลดแล้ว รอผูกกับใบคืนของ
  const [submitting, setSubmitting] = useState(false);
  const [pageError, setPageError] = useState('');
  const [pageMessage, setPageMessage] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const submittingRef = useRef(false);
  const [dirty, setDirty] = useState(false); // มีข้อมูลที่กรอกแล้วแต่ยังไม่บันทึก/ส่ง
  // ฉบับร่างใบคืนของ (ไม่ตัด/ไม่เพิ่มสต็อกจนกว่าจะกดส่งจริง)
  const [drafts, setDrafts] = useState([]);
  const [draftId, setDraftId] = useState('');
  const [draftBusy, setDraftBusy] = useState(false);
  // มือถือ: เก็บใบคืนที่กรอกค้างไว้ในเครื่อง แล้วเปิดใบเดิมให้เมื่อกลับมา
  const mobile = useIsMobile();
  const [restored, setRestored] = useState(false);
  const restoreTriedRef = useRef(false);
  const clearAutosave = () => {
    if (mobile && userId) writeRequestAutosave(userId, { items: [] }, Date.now(), 'return');
  };

  // ---------- โหลดผู้ใช้ + ใบเบิกที่คืนของได้ ----------
  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setPageError('');

      try {
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError) throw authError;
        const uid = authData?.user?.id || '';
        if (!active) return;
        setUserId(uid);

        let query = supabase
          .from('stock_requests')
          .select(
            `id, request_no, requester_id, purpose, job_name, job_no, customer_name, status, created_at,
             requester:profiles!stock_requests_requester_id_fkey(user_id, full_name, position),
             department:departments!stock_requests_department_id_fkey(name)`
          )
          .in('status', RETURNABLE_STATUSES)
          .order('created_at', { ascending: false })
          .limit(200);

        if (!canReturnForOthers) query = query.eq('requester_id', uid);

        const { data, error } = await query;
        if (error) throw error;

        let list = data ?? [];
        try {
          // ซ่อนใบเบิกที่สร้างใบคืนของไม่ได้แล้ว (คืนครบ หรือรอคืนอยู่ในใบอื่นครบแล้ว)
          list = await dropFullyReturned(list);
        } catch (filterError) {
          console.warn('Filter fully returned requests failed:', filterError);
        }

        if (active) setRequests(list);
      } catch (error) {
        console.error('Load returnable requests error:', error);
        if (active) {
          setRequests([]);
          setPageError(`โหลดรายการใบเบิกไม่สำเร็จ: ${errorText(error)}`);
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [canReturnForOthers, reloadKey]);

  const selectedRequest = requests.find((request) => request.id === selectedId) || null;

  // ---------- โหลดรายการวัสดุของใบเบิกที่เลือก พร้อมคำนวณจำนวนที่ยังคืนได้ ----------
  const loadItems = useCallback(async (requestId) => {
    setItemsLoading(true);
    setPageError('');
    setRows([]);
    setQuantities({});

    try {
      const itemResult = await supabase
        .from('stock_request_items')
        .select('id, part_id, quantity_issued, part:parts!stock_request_items_part_id_fkey(part_code, part_name, unit)')
        .eq('request_id', requestId)
        .gt('quantity_issued', 0);
      if (itemResult.error) throw itemResult.error;
      const items = itemResult.data ?? [];
      const itemIds = items.map((item) => item.id);

      const received = {};
      const pending = {};

      if (itemIds.length) {
        // จำนวนที่คลังรับคืนเข้าสต็อกไปแล้ว
        const receivedResult = await supabase
          .from('stock_return_items')
          .select('request_item_id, quantity_returned')
          .in('request_item_id', itemIds);
        if (receivedResult.error) throw receivedResult.error;
        for (const row of receivedResult.data ?? []) {
          received[row.request_item_id] =
            (received[row.request_item_id] || 0) + Number(row.quantity_returned || 0);
        }

        // จำนวนที่อยู่ในใบคืนของอื่นที่ยังรอคลังตรวจรับ (กันคืนซ้ำซ้อน)
        const headerResult = await supabase
          .from('stock_return_requests')
          .select('id')
          .eq('request_id', requestId)
          .in('status', ['pending_approval', 'pending']);
        if (headerResult.error) throw headerResult.error;
        const headerIds = (headerResult.data ?? []).map((header) => header.id);

        if (headerIds.length) {
          const lineResult = await supabase
            .from('stock_return_request_items')
            .select('request_item_id, quantity')
            .in('return_request_id', headerIds);
          if (lineResult.error) throw lineResult.error;
          for (const row of lineResult.data ?? []) {
            pending[row.request_item_id] =
              (pending[row.request_item_id] || 0) + Number(row.quantity || 0);
          }
        }
      }

      setRows(
        items.map((item) => {
          const issued = Number(item.quantity_issued || 0);
          const receivedQty = received[item.id] || 0;
          const pendingQty = pending[item.id] || 0;
          return {
            id: item.id,
            part: item.part,
            issued,
            received: receivedQty,
            pending: pendingQty,
            outstanding: Math.max(0, Math.round((issued - receivedQty - pendingQty) * 100) / 100),
          };
        })
      );
    } catch (error) {
      console.error('Load request items for return error:', error);
      setPageError(`โหลดรายการวัสดุไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      setItemsLoading(false);
    }
  }, []);

  const loadDrafts = useCallback(async (requestId) => {
    if (!requestId) {
      setDrafts([]);
      return;
    }
    const { data, error } = await supabase
      .from('stock_return_drafts')
      .select('id, draft_no, reason, updated_at, items:stock_return_draft_items(request_item_id, quantity)')
      .eq('request_id', requestId)
      .order('updated_at', { ascending: false });
    if (error) {
      // ยังไม่ได้รัน 3_drafts.sql หรือไม่มีสิทธิ์อ่าน: ไม่ให้กระทบการคืนของปกติ
      console.warn('Load return drafts failed:', error);
      setDrafts([]);
      return;
    }
    setDrafts(data ?? []);
  }, []);

  function selectRequest(requestId) {
    setRestored(false);
    if (!requestId) clearAutosave(); // กดกลับ (ยืนยันทิ้งข้อมูลแล้ว)
    setSelectedId(requestId);
    setReason('');
    setPageMessage('');
    setDraftId('');
    setDrafts([]);
    setPhotos([]);
    setDirty(false);
    if (requestId) {
      loadItems(requestId);
      loadDrafts(requestId);
    } else {
      setRows([]);
      setQuantities({});
    }
  }

  // ---------- เก็บ / กู้ข้อมูลที่กรอกค้าง (มือถือ) ----------
  useEffect(() => {
    if (!mobile || !userId || loading || restoreTriedRef.current) return;
    restoreTriedRef.current = true;
    if (focus || selectedId) return; // เปิดฉบับร่างหรือเลือกใบอยู่แล้ว
    const saved = readRequestAutosave(userId, Date.now(), 'return');
    if (!saved || !requests.some((request) => request.id === saved.requestId)) return;
    selectRequest(saved.requestId);
    setReason(saved.reason || '');
    setQuantities(Object.fromEntries(saved.items.map((row) => [row.rowId, row.quantity])));
    setDirty(true);
    setRestored(true);
    // เรียกครั้งเดียวหลังโหลดรายการเสร็จ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mobile, userId, loading, requests]);

  useEffect(() => {
    if (!mobile || !userId || !selectedId || draftId || !dirty) return;
    writeRequestAutosave(userId, {
      requestId: selectedId,
      reason,
      items: Object.entries(quantities).filter(([, quantity]) => quantity).map(([rowId, quantity]) => ({ rowId, quantity })),
    }, Date.now(), 'return');
  }, [mobile, userId, selectedId, draftId, dirty, reason, quantities]);

  function discardRestored() {
    if (!window.confirm('ล้างข้อมูลที่กรอกค้างไว้ทั้งหมดหรือไม่?')) return;
    setReason('');
    setQuantities({});
    setPhotos([]);
    setDirty(false);
    setRestored(false);
    clearAutosave();
  }

  // ---------- ฉบับร่างใบคืนของ ----------
  function collectItems({ requireAny = true } = {}) {
    const items = [];
    for (const row of returnableRows) {
      const quantity = parseQuantity(quantities[row.id]);
      const label = row.part?.part_code || 'วัสดุ';
      if (Number.isNaN(quantity)) {
        return { error: `จำนวนคืนของ ${label} ไม่ถูกต้อง (ตัวเลขทศนิยมไม่เกิน 2 ตำแหน่ง)` };
      }
      if (quantity <= 0) continue;
      if (quantity > row.outstanding) {
        return { error: `จำนวนคืนของ ${label} เกินจำนวนที่คืนได้ (${numberText(row.outstanding)} ${row.part?.unit || ''})` };
      }
      items.push({ request_item_id: row.id, quantity });
    }
    if (requireAny && items.length === 0) return { error: 'กรุณาระบุจำนวนคืนอย่างน้อย 1 รายการ' };
    return { items };
  }

  async function saveDraft() {
    if (submittingRef.current || draftBusy || !selectedRequest) return;
    setPageError('');
    setPageMessage('');
    const { items, error: problem } = collectItems();
    if (problem) return setPageError(problem);

    setDraftBusy(true);
    try {
      const { data, error } = await supabase.rpc('save_return_draft', {
        p_draft_id: draftId || null,
        p_request_id: selectedRequest.id,
        p_reason: reason.trim() || null,
        p_items: items,
      });
      if (error) throw error;
      const savedId = typeof data === 'string' ? data : '';
      setDraftId(savedId);
      setDirty(false);
      setRestored(false);
      clearAutosave();
      let photoNote = '';
      if (PHOTO_ATTACH_ENABLED && savedId && (photos.length > 0 || draftId)) {
        try {
          await syncDraftPhotos(supabase, savedId, photos);
        } catch (photoError) {
          console.error('Sync draft photos error:', photoError);
          photoNote = PHOTO_ATTACH_FAILED_NOTE;
        }
      }
      setPageMessage(`บันทึกฉบับร่างใบคืนของแล้ว (ยังไม่เพิ่มสต็อก — กด "ส่งคืนของ" ในรายการฉบับร่างเมื่อพร้อม)${photoNote}`);
      await loadDrafts(selectedRequest.id);
    } catch (error) {
      console.error('Save return draft error:', error);
      setPageError(errorText(error));
    } finally {
      setDraftBusy(false);
    }
  }

  function editDraft(draft) {
    setRestored(false);
    clearAutosave(); // ฉบับร่างอยู่บนเซิร์ฟเวอร์แล้ว ไม่เก็บซ้ำในเครื่อง
    setPageError('');
    setPageMessage('');
    setDraftId(draft.id);
    setDirty(false);
    setReason(draft.reason || '');
    setQuantities(
      Object.fromEntries((draft.items ?? []).map((item) => [item.request_item_id, String(Number(item.quantity))]))
    );
    setPhotos([]);
    if (PHOTO_ATTACH_ENABLED) {
      loadDraftPhotos(supabase, draft.id)
        .then(setPhotos)
        .catch((photoError) => console.warn('Load draft photos failed:', photoError));
    }
  }

  async function removeDraft(draft) {
    if (draftBusy || submittingRef.current) return;
    if (!window.confirm(`ลบฉบับร่างใบคืนของ ${draft.draft_no} ใช่หรือไม่?`)) return;
    setDraftBusy(true);
    setPageError('');
    try {
      const { error } = await supabase.rpc('delete_return_draft', { p_draft_id: draft.id });
      if (error) throw error;
      if (PHOTO_ATTACH_ENABLED) {
        // เก็บกวาดรูปของฉบับร่างที่ลบ (ไม่บังคับสำเร็จ: ถ้าพลาดจะเหลือรูปค้างโดยไม่กระทบการใช้งาน)
        await syncDraftPhotos(supabase, draft.id, []).catch((photoError) => console.warn('Cleanup draft photos failed:', photoError));
      }
      if (draftId === draft.id) {
        setDraftId('');
        setReason('');
        setQuantities({});
        setPhotos([]);
      }
      setPageMessage(`ลบฉบับร่าง ${draft.draft_no} แล้ว`);
      await loadDrafts(selectedRequest.id);
    } catch (error) {
      console.error('Delete return draft error:', error);
      setPageError(errorText(error));
    } finally {
      setDraftBusy(false);
    }
  }

  // เปิดจากหน้า "ฉบับร่างของฉัน": เลือกใบเบิกแล้วโหลดฉบับร่างนั้นเข้าฟอร์ม
  const [pendingDraftFocus, setPendingDraftFocus] = useState('');
  const focusHandledRef = useRef(false);

  useEffect(() => {
    if (!focus?.requestId || loading || focusHandledRef.current) return;
    focusHandledRef.current = true;
    if (requests.some((request) => request.id === focus.requestId)) {
      selectRequest(focus.requestId);
      setPendingDraftFocus(focus.draftId || '');
    } else {
      setPageError('ใบเบิกที่อ้างอิงของฉบับร่างนี้คืนของไม่ได้แล้ว (คืนครบหรือสถานะเปลี่ยน) — ลบฉบับร่างนี้ได้ที่หน้า "ฉบับร่างของฉัน"');
    }
    onFocusHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, loading, requests]);

  useEffect(() => {
    if (!pendingDraftFocus) return;
    const draft = drafts.find((item) => item.id === pendingDraftFocus);
    if (draft) {
      editDraft(draft);
      setPendingDraftFocus('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drafts, pendingDraftFocus]);

  async function submitDraft(draft) {
    if (draftBusy || submittingRef.current || !selectedRequest) return;
    if (
      !window.confirm(
        `ยืนยันส่งฉบับร่าง ${draft.draft_no} เป็นใบคืนของจริงหรือไม่?\n\nใบคืนของจะถูกส่งให้ผู้อนุมัติ แล้วรอผู้รับคืน (คลัง) ตรวจรับ จึงจะเพิ่มสต็อก`
      )
    ) {
      return;
    }
    submittingRef.current = true;
    setDraftBusy(true);
    setPageError('');
    setPageMessage('');
    try {
      const { data, error } = await supabase.rpc('submit_return_draft', { p_draft_id: draft.id });
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;
      let photoNote = '';
      if (PHOTO_ATTACH_ENABLED) {
        try {
          // ถ้าฉบับร่างเปิดอยู่ในฟอร์ม ให้ซิงก์รูปล่าสุดก่อนย้าย (รูปที่เพิ่งแนบแต่ยังไม่ได้กดบันทึกฉบับร่าง)
          if (draftId === draft.id) await syncDraftPhotos(supabase, draft.id, photos);
          const refId = await resolveReturnRefId(supabase, result);
          await moveDraftPhotosToReturn(supabase, draft.id, refId);
        } catch (photoError) {
          console.error('Move draft photos error:', photoError);
          photoNote = PHOTO_ATTACH_FAILED_NOTE;
        }
      }
      setPageMessage(
        `ส่งใบคืนของ เลขที่ ${result?.return_request_no || '—'} เพื่อขออนุมัติแล้ว — สต็อกจะเพิ่มเมื่อผู้อนุมัติอนุมัติและคลังตรวจรับ${photoNote}`
      );
      if (draftId === draft.id) {
        setDraftId('');
        setReason('');
        setQuantities({});
        setPhotos([]);
      }
      await Promise.all([loadItems(selectedRequest.id), loadDrafts(selectedRequest.id)]);
    } catch (error) {
      console.error('Submit return draft error:', error);
      setPageError(errorText(error));
    } finally {
      submittingRef.current = false;
      setDraftBusy(false);
    }
  }

  const keyword = search.trim().toLowerCase();
  const visibleRequests = useMemo(
    () =>
      requests.filter((request) => {
        if (statusFilter !== 'all' && request.status !== statusFilter) return false;
        if (!keyword) return true;
        return [
          request.request_no,
          request.job_name,
          request.job_no,
          request.customer_name,
          request.purpose,
          request.requester?.full_name,
          request.department?.name,
        ].some((value) => String(value || '').toLowerCase().includes(keyword));
      }),
    [requests, keyword, statusFilter]
  );

  const returnableRows = rows.filter((row) => row.outstanding > 0);

  const chosenCount = returnableRows.filter((row) => parseQuantity(quantities[row.id]) > 0).length;

  function fillAll() {
    setDirty(true);
    setQuantities(Object.fromEntries(returnableRows.map((row) => [row.id, String(row.outstanding)])));
  }

  // ผูกรูปกับใบคืนของที่สร้างแล้ว ถ้าผูกไม่สำเร็จไม่ทำให้การส่งใบคืนล้มเหลว แต่แจ้งผู้ใช้
  async function attachReturnPhotos(result) {
    if (!PHOTO_ATTACH_ENABLED || photos.length === 0) return '';
    try {
      const refId = await resolveReturnRefId(supabase, result);
      await savePhotoLinks('return_request', refId, photos);
      return '';
    } catch (error) {
      console.error('Save return photos error:', error);
      return PHOTO_ATTACH_FAILED_NOTE;
    }
  }

  // ---------- ส่งใบคืนของ ----------
  async function handleSubmit(event) {
    event.preventDefault();
    if (submittingRef.current || !selectedRequest) return;

    setPageError('');
    setPageMessage('');

    const items = [];
    for (const row of returnableRows) {
      const quantity = parseQuantity(quantities[row.id]);
      const label = row.part?.part_code || 'วัสดุ';
      if (Number.isNaN(quantity)) {
        return setPageError(`จำนวนคืนของ ${label} ไม่ถูกต้อง (ตัวเลขทศนิยมไม่เกิน 2 ตำแหน่ง)`);
      }
      if (quantity <= 0) continue;
      if (quantity > row.outstanding) {
        return setPageError(`จำนวนคืนของ ${label} เกินจำนวนที่คืนได้ (${numberText(row.outstanding)} ${row.part?.unit || ''})`);
      }
      items.push({ request_item_id: row.id, quantity });
    }

    if (items.length === 0) return setPageError('กรุณาระบุจำนวนคืนอย่างน้อย 1 รายการ');
    if (!reason.trim()) return setPageError('กรุณาระบุเหตุผลในการคืนของ');

    const summary = items
      .map((entry) => {
        const row = rows.find((r) => r.id === entry.request_item_id);
        return `• ${row?.part?.part_code || ''} ${row?.part?.part_name || ''}: ${numberText(entry.quantity)} ${row?.part?.unit || ''}`;
      })
      .join('\n');

    if (
      !window.confirm(
        `ยืนยันสร้างใบคืนของอ้างอิงใบเบิก ${selectedRequest.request_no} ?\n\n${summary}\n\nเหตุผล: ${reason.trim()}\n\nใบคืนของจะถูกส่งให้ผู้อนุมัติของแผนก แล้วรอผู้รับคืน (คลัง) ตรวจรับ จึงจะเพิ่มสต็อก`
      )
    ) {
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);

    try {
      const { data, error } = await supabase.rpc('create_return_for_approval', {
        p_request_id: selectedRequest.id,
        p_reason: reason.trim(),
        p_items: items,
      });
      if (error) throw error;

      const result = Array.isArray(data) ? data[0] : data;
      const photoNote = await attachReturnPhotos(result);
      setPageMessage(
        `ส่งใบคืนของ เลขที่ ${result?.result_return_request_no || '—'} เพื่อขออนุมัติแล้ว — สต็อกจะเพิ่มเมื่อผู้อนุมัติอนุมัติและคลังตรวจรับ${photoNote}`
      );
      setReason('');
      setPhotos([]);
      setQuantities({});
      setDirty(false);
      setRestored(false);
      clearAutosave();
      if (draftId) {
        // ส่งจริงจากฟอร์มที่โหลดมาจากฉบับร่าง: ลบฉบับร่างนั้นทิ้ง
        await supabase.rpc('delete_return_draft', { p_draft_id: draftId });
        setDraftId('');
      }
      await Promise.all([loadItems(selectedRequest.id), loadDrafts(selectedRequest.id)]);
    } catch (error) {
      console.error('Create return request error:', error);
      setPageError(errorText(error));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  /* ---------- หน้าที่ 2: สร้างใบคืนของจากใบเบิกที่เลือก (หน้าตาเหมือนรายละเอียดใบเบิก) ---------- */
  if (selectedRequest) {
    const colors = STATUS_COLORS[selectedRequest.status] || ['#f1f5f9', '#475569'];

    return (
      <section
        className="parts-panel stock-request-history"
        style={{ display: 'grid', gap: 16, minWidth: 0, width: '100%', boxSizing: 'border-box' }}
      >
        <RequestListStyle />
        <RequestDetailStyle />

        <div className="history-detail-header">
          <div style={{ display: 'grid', gap: 8 }}>
            <button
              type="button"
              className="history-back-button"
              onClick={() => {
                if (dirty && !window.confirm('ข้อมูลที่กรอกยังไม่ได้บันทึก ต้องการออกจากหน้านี้หรือไม่?')) return;
                selectRequest('');
                setPageError('');
                // กลับหน้ารายการแล้วโหลดใหม่ เผื่อใบเบิกนี้คืนครบแล้ว จะได้หายจากรายการ
                setReloadKey((value) => value + 1);
              }}
              disabled={submitting}
            >
              ← กลับไปรายการใบเบิก
            </button>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 9 }}>
                <h2 className="history-detail-title" style={{ margin: 0 }}>
                  สร้างใบคืนของ · {selectedRequest.request_no || `ใบเบิก ${String(selectedRequest.id).slice(0, 8)}`}
                </h2>
                <span
                  style={{
                    display: 'inline-block',
                    borderRadius: 999,
                    padding: '5px 10px',
                    fontSize: 12,
                    fontWeight: 700,
                    color: colors[1],
                    background: colors[0],
                  }}
                >
                  {STATUS_LABELS[selectedRequest.status] || selectedRequest.status}
                </span>
              </div>
              <p style={{ color: '#667487', margin: '6px 0 0', fontSize: 13 }}>
                ระบุจำนวนวัสดุที่ต้องการคืน ใบคืนของต้องได้รับอนุมัติจากผู้อนุมัติและผ่านการตรวจรับของคลัง สต็อกจึงจะเพิ่ม
              </p>
            </div>
          </div>
        </div>

        <section className="history-requester-meta" aria-label="รายละเอียดผู้ขอเบิก">
          <div className="history-requester-meta-item">
            <div className="history-field-label">ผู้ขอเบิก</div>
            <PersonName person={selectedRequest.requester} fallbackId={selectedRequest.requester_id} />
          </div>
          <div className="history-requester-meta-item">
            <div className="history-field-label">แผนก</div>
            <strong>{selectedRequest.department?.name || '—'}</strong>
          </div>
          <div className="history-requester-meta-item">
            <div className="history-field-label">งาน</div>
            <span>
              {[selectedRequest.job_name, selectedRequest.job_no, selectedRequest.customer_name]
                .filter(Boolean)
                .join(' · ') ||
                selectedRequest.purpose ||
                '—'}
            </span>
          </div>
          <div className="history-requester-meta-item">
            <div className="history-field-label">วันที่สร้าง</div>
            <span>{formatDate(selectedRequest.created_at)}</span>
          </div>
        </section>

        {pageMessage && <p className="success-message" role="status">{pageMessage}</p>}
        {restored && <RestoredNotice onDiscard={discardRestored} disabled={submitting} />}
        {pageError && (itemsLoading || returnableRows.length === 0) && <p className="error-message" role="alert">{pageError}</p>}

        {drafts.length > 0 && (
          <section className="history-detail-shell" style={{ display: 'grid', gap: 10 }}>
            <div className="history-section-heading">
              <h3>ฉบับร่างใบคืนของ</h3>
              <span>{drafts.length.toLocaleString('th-TH')} ฉบับ (ยังไม่เพิ่มสต็อก)</span>
            </div>
            {drafts.map((draft) => (
              <div
                key={draft.id}
                {...clickable(() => editDraft(draft), { disabled: draftBusy || submitting, label: `แก้ไขฉบับร่าง ${draft.draft_no || ''}` })}
                style={{
                  display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between',
                  padding: '10px 12px', border: `1px solid ${draftId === draft.id ? '#2f5d8f' : '#e2e8f0'}`, borderRadius: 10,
                }}
              >
                <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
                  <strong>{draft.draft_no}{draftId === draft.id ? ' (กำลังแก้ไข)' : ''}</strong>
                  <small style={{ color: '#667487' }}>
                    {(draft.items ?? []).length} รายการ · {draft.reason || 'ยังไม่ระบุเหตุผล'} · แก้ล่าสุด {formatDate(draft.updated_at)}
                  </small>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="refresh-button" onClick={() => editDraft(draft)} disabled={draftBusy || submitting}>
                    แก้ไขต่อ
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => submitDraft(draft)} disabled={draftBusy || submitting}>
                    ส่งคืนของ
                  </button>
                  <button type="button" className="btn btn-danger" onClick={() => removeDraft(draft)} disabled={draftBusy || submitting}>
                    ลบ
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        {itemsLoading ? <p className="empty-state">กำลังโหลดรายการวัสดุ...</p> : null}

        {!itemsLoading && (
          <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 16 }}>
            <section className="history-detail-shell history-items-section">
              <div className="history-section-heading">
                <h3>รายการวัสดุที่จ่ายแล้ว</h3>
                <span>{rows.length.toLocaleString('th-TH')} รายการ</span>
              </div>

              {rows.length === 0 ? (
                <div className="history-empty">ใบเบิกนี้ยังไม่มีวัสดุที่จ่ายแล้ว</div>
              ) : (
                <div className="history-items-list">
                  {rows.map((row, index) => (
                    <article key={row.id} className="history-item-line return-item-line" style={{ opacity: row.outstanding > 0 ? 1 : 0.55 }}>
                      <div className="history-item-description">
                        <span className="history-item-index">{index + 1}</span>
                        <div className="history-item-name-wrap">
                          <div className="history-item-name">
                            {row.part?.part_name || 'ไม่พบชื่อวัสดุ'}
                            <span className="history-item-unit">{row.part?.unit || 'ไม่ระบุหน่วย'}</span>
                          </div>
                          <div className="history-item-code">{row.part?.part_code || '—'}</div>
                        </div>
                      </div>

                      <div className="history-item-quantities">
                        <span className="history-quantity">จ่ายแล้ว <strong>{numberText(row.issued)}</strong></span>
                        <span className="history-quantity">คืนแล้ว <strong>{numberText(row.received)}</strong></span>
                        <span className="history-quantity history-quantity-reserved">
                          รออนุมัติ/ตรวจรับ <strong>{numberText(row.pending)}</strong>
                        </span>
                        <span className="history-quantity">คืนได้อีก <strong>{numberText(row.outstanding)}</strong></span>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                          จำนวนที่คืน
                          <input
                            type="text"
                            inputMode="decimal"
                            style={{ ...inputStyle, width: 100, padding: '7px 10px' }}
                            value={quantities[row.id] ?? ''}
                            placeholder="0"
                            onChange={(event) => {
                              let value = sanitizeQuantity(event.target.value);
                              // ตัดยอดอัตโนมัติ: กรอกเกินยอดคงเหลือของใบเบิก ให้ปรับเหลือเท่ายอดคงเหลือ
                              const parsed = parseQuantity(value);
                              if (!Number.isNaN(parsed) && parsed > row.outstanding) {
                                value = String(row.outstanding);
                              }
                              setDirty(true);
                              setQuantities((current) => ({ ...current, [row.id]: value }));
                            }}
                            disabled={submitting || row.outstanding <= 0}
                            aria-label={`จำนวนคืน ${row.part?.part_name || ''}`}
                          />
                        </label>
                        {row.outstanding > 0 && (
                          <button
                            type="button"
                            className="text-action"
                            onClick={() => { setDirty(true); setQuantities((current) => ({ ...current, [row.id]: String(row.outstanding) })); }}
                            disabled={submitting}
                            aria-label={`คืนครบ ${row.part?.part_name || ''}`}
                          >
                            คืนครบ
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            {returnableRows.length === 0 ? (
              rows.length > 0 && (
                <p className="description">วัสดุทุกรายการในใบเบิกนี้คืนครบแล้ว (เหลือ 0) จึงสร้างใบคืนของเพิ่มไม่ได้</p>
              )
            ) : (
              <section className="history-detail-shell" style={{ display: 'grid', gap: 12 }}>
                <label style={{ display: 'grid', gap: 6, fontWeight: 700 }}>
                  <span>เหตุผลในการคืนของ</span>
                  <input
                    type="text"
                    style={inputStyle}
                    value={reason}
                    onChange={(event) => { setDirty(true); setReason(event.target.value); }}
                    placeholder="เช่น งานเสร็จแล้วมีวัสดุเหลือ / เบิกเกินความจำเป็น"
                    disabled={submitting}
                  />
                </label>

                {PHOTO_ATTACH_ENABLED && (
                  <div style={{ display: 'grid', gap: 6 }}>
                    <strong>แนบรูปวัสดุที่คืน (ไม่บังคับ)</strong>
                    <PhotoAttach value={photos} onChange={setPhotos} disabled={submitting} />
                  </div>
                )}

                {pageError && <p className="error-message" role="alert">{pageError}</p>}
                <p style={{ margin: 0, fontWeight: 600 }}>
                  {chosenCount ? `เลือกคืน ${chosenCount} รายการ${reason.trim() ? '' : ' · ยังไม่ได้ระบุเหตุผล'}` : 'ยังไม่ได้ระบุจำนวนคืน'}
                </p>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button type="button" className="refresh-button" onClick={fillAll} disabled={submitting}>
                    คืนทั้งหมดที่คืนได้
                  </button>
                  <button type="button" className="refresh-button" onClick={() => { setDirty(true); setQuantities({}); }} disabled={submitting || chosenCount === 0}>
                    ล้างจำนวน
                  </button>
                  <button type="button" className="refresh-button" onClick={saveDraft} disabled={submitting || draftBusy}>
                    {draftBusy ? 'กำลังบันทึก...' : draftId ? 'บันทึกการแก้ไขฉบับร่าง' : 'บันทึกฉบับร่าง'}
                  </button>
                  <button className="btn btn-primary"
          type="submit"
          disabled={submitting} >
                    {submitting ? 'กำลังส่งใบคืนของ...' : 'ส่งใบคืนของเพื่อขออนุมัติ'}
                  </button>
                </div>
              </section>
            )}
          </form>
        )}
      </section>
    );
  }

  /* ---------- หน้าที่ 1: รายการใบเบิกที่คืนของได้ (หน้าตาเหมือน "ประวัติใบเบิก") ---------- */
  return (
    <section className="parts-panel stock-request-history request-list-page">
      <RequestListStyle />

      <header className="request-list-header">
        <div>
          <h2 className="request-list-title">สร้างใบคืนของ</h2>
          <p style={{ color: '#667487', margin: '6px 0 0', fontSize: 13 }}>
            เลือกใบเบิกที่จ่ายวัสดุแล้ว เพื่อระบุวัสดุที่ต้องการคืน
            {canReturnForOthers ? ' (แสดงใบเบิกของทุกคน)' : ' (แสดงเฉพาะใบเบิกของคุณ)'}
          </p>
        </div>

        <button
          type="button"
          className="request-list-refresh"
          onClick={() => setReloadKey((value) => value + 1)}
          disabled={loading}
        >
          <span aria-hidden="true">↻</span>
          {loading ? 'กำลังโหลด...' : 'รีเฟรชรายการ'}
        </button>
      </header>

      <div className="request-list-toolbar">
        <label className="request-list-label">
          ค้นหาใบเบิก
          <input
            type="search"
            className="request-list-input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="เลขที่ใบเบิก ชื่องาน เลขที่งาน ลูกค้า ผู้เบิก หรือแผนก"
          />
        </label>

        <label className="request-list-label">
          กรองตามสถานะ
          <select
            className="request-list-input"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="all">ทุกสถานะ</option>
            {RETURNABLE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {pageMessage && <p className="success-message" role="status">{pageMessage}</p>}
      {pageError && <p className="error-message" role="alert">{pageError}</p>}

      <div className="request-list-count">
        <span>
          พบ <strong>{visibleRequests.length.toLocaleString('th-TH')}</strong> ใบเบิก
        </span>
        <span>ทั้งหมด {requests.length.toLocaleString('th-TH')} ใบ</span>
      </div>

      {loading ? (
        <div className="request-list-empty">กำลังโหลดใบเบิก...</div>
      ) : visibleRequests.length === 0 ? (
        <div className="request-list-empty">
          <span className="request-list-empty-title">
            {requests.length === 0 ? 'ยังไม่มีใบเบิกที่คืนของได้' : 'ไม่พบใบเบิก'}
          </span>
          {requests.length === 0
            ? 'ต้องเป็นใบเบิกที่คลังจ่ายวัสดุแล้ว และยังคืนไม่ครบ'
            : 'ลองเปลี่ยนคำค้นหา หรือเลือกสถานะเป็น “ทุกสถานะ”'}
        </div>
      ) : (
        <div className="request-list-cards">
          {visibleRequests.map((request) => {
            const colors = STATUS_COLORS[request.status] || ['#f1f5f9', '#475569'];
            return (
              <article
                key={request.id}
                className="request-list-card"
                role="button"
                tabIndex={0}
                aria-label={`สร้างใบคืนของจากใบเบิก ${request.request_no || String(request.id).slice(0, 8)}`}
                onClick={() => selectRequest(request.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    selectRequest(request.id);
                  }
                }}
              >
                <div className="request-list-card-main request-list-card-main-inline">
                  <div className="request-list-card-content">
                    <div className="request-list-number-row">
                      <span className="request-list-number-button">
                        {request.request_no || `ใบเบิก ${String(request.id).slice(0, 8)}`}
                      </span>

                      <span className="request-list-status" style={{ color: colors[1], background: colors[0] }}>
                        <span className="request-list-status-dot" />
                        {STATUS_LABELS[request.status] || request.status || 'ไม่ระบุสถานะ'}
                      </span>

                      <span className="request-list-inline-meta">
                        <span className="request-list-inline-meta-item">
                          <strong>ผู้ขอเบิก:</strong>
                          <PersonName person={request.requester} fallbackId={request.requester_id} />
                        </span>
                        <span className="request-list-inline-meta-separator">·</span>
                        <span className="request-list-inline-meta-item">
                          <strong>แผนก:</strong>
                          {request.department?.name || '—'}
                        </span>
                        <span className="request-list-inline-meta-separator">·</span>
                        <span className="request-list-inline-meta-item">
                          <strong>วันที่สร้าง:</strong>
                          {formatDate(request.created_at)}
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
