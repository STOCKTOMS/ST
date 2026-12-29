import Icon from '../../components/common/Icon.jsx';
import { ScanButton } from '../../components/stock/BarcodeScanner.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import './createStockRequest.css';
import { useIsMobile } from '../../components/layout/MobileMenu.jsx';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/core/supabase.js';
import { exportStockRequestPdf } from '../../lib/export/exportPdfLazy.js';
import { thaiPartName, matchesPart } from '../../lib/stock/partSearch.js';
import { loadAllActiveParts, loadStockByPart } from '../../lib/stock/parts.js';
import { mergeDraftItems } from '../../lib/stock/aiDraft.js';
import { AI_DRAFT_ENABLED, PHOTO_ATTACH_ENABLED } from '../../lib/core/features.js';
import { PHOTO_ATTACH_FAILED_NOTE } from '../../lib/stock/photoLinks.js';
import PhotoAttach, { savePhotoLinks } from '../../components/request/PhotoAttach.jsx';
import AiDraftBox from '../../components/request/AiDraftBox.jsx';
import RestoredNotice from '../../components/request/RestoredNotice.jsx';
import QtyStep from '../../components/stock/QtyStep.jsx';
import { readRequestAutosave, writeRequestAutosave } from '../../lib/stock/requestAutosave.js';

const CATEGORY_COLUMN = 'ประเภทหลัก';
const NO_CATEGORY = 'ไม่ระบุประเภท';

function errorText(error) {
  return error?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่';
}

function categoryOf(part) {
  return String(part?.[CATEGORY_COLUMN] ?? '').trim() || NO_CATEGORY;
}

// อนุญาตเฉพาะตัวเลข และทศนิยมไม่เกิน 2 ตำแหน่ง
function sanitizeQuantity(raw) {
  let value = String(raw).replace(/,/g, '.').replace(/[^0-9.]/g, '');
  const firstDot = value.indexOf('.');
  if (firstDot !== -1) {
    value =
      value.slice(0, firstDot + 1) +
      value.slice(firstDot + 1).replace(/\./g, '').slice(0, 2);
  }
  return value;
}

function parseQuantity(text) {
  if (!/^\d+(\.\d{1,2})?$/.test(String(text).trim())) return null;
  const number = Math.round(Number(text) * 100) / 100;
  return number > 0 ? number : null;
}

const box = { padding: 16, border: '1px solid #dbe3ee', borderRadius: 10, background: '#fff' };
const input = {
  width: '100%',
  boxSizing: 'border-box',
  minHeight: 40,
  padding: '9px 12px',
  border: '1px solid #d5dde6',
  borderRadius: 10,
  font: 'inherit',
  fontSize: 14,
  background: '#fff',
};
const label = { display: 'grid', gap: 6, fontSize: 13, fontWeight: 600, color: '#334155' };
const required = <span style={{ color: '#b91c1c' }}>*</span>;

/** ข้อความยอดคงเหลือของสินค้า เช่น "คงเหลือ 12 ชิ้น · พร้อมเบิก 10 ชิ้น" (พร้อมเบิก = คงเหลือ − ที่ถูกจอง) */
function stockSummary(part) {
  const onHand = Number(part?.stock?.onHand || 0);
  const available = Math.max(0, onHand - Number(part?.stock?.reserved || 0));
  const unit = part?.unit || 'ชิ้น';
  const fmt = (n) => n.toLocaleString('th-TH');
  return { onHand, available, text: `คงเหลือ ${fmt(onHand)} ${unit} · พร้อมเบิก ${fmt(available)} ${unit}` };
}

export default function CreateStockRequestPage({ onCreated, onViewRequests }) {
  // ข้อมูลที่กำหนดอัตโนมัติ (ไม่แสดงในฟอร์ม)
  const [, setProfile] = useState(null);
  const [departmentId, setDepartmentId] = useState('');
  const [authorizedDepartments, setAuthorizedDepartments] = useState([]);
  const [warehouseId, setWarehouseId] = useState('');
  const [createdRequest, setCreatedRequest] = useState(null); // { id, request_no } ใบเบิกที่เพิ่งส่ง
  const [exporting, setExporting] = useState(false);

  // ข้อมูลงาน
  const [jobName, setJobName] = useState('');
  const [jobNo, setJobNo] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [otherReason, setOtherReason] = useState('');

  // เลือกสินค้า
  const [parts, setParts] = useState([]);
  const [category, setCategory] = useState('');
  const [partId, setPartId] = useState('');
  const [partSearch, setPartSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [quantityText, setQuantityText] = useState('');
  const [items, setItems] = useState([]); // { part, description(auto), extra, quantity, note }
  const [openRows, setOpenRows] = useState({}); // มือถือ: แถวที่กางช่องหมายเหตุ
  const [photos, setPhotos] = useState([]); // [{ path }] รูปที่อัปโหลดแล้ว รอผูกกับใบเบิก

  const [initLoading, setInitLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  // มือถือ: กรอกเป็น 3 ขั้นตอน (ซ่อนด้วย CSS ข้อมูลที่กรอกไว้จึงไม่หาย)
  const mobile = useIsMobile();
  const [step, setStep] = useState(1);
  const [pageError, setPageError] = useState('');
  const [pageMessage, setPageMessage] = useState('');
  // มือถือ: เก็บแบบฟอร์มที่ยังไม่ส่งไว้ในเครื่อง (autosaveUser ว่าง = ไม่เก็บ)
  const [autosaveUser, setAutosaveUser] = useState('');
  const [restored, setRestored] = useState(false);
  const mobileRef = useRef(mobile);
  useEffect(() => { mobileRef.current = mobile; }, [mobile]);

  // เบิกซ้ำ: เปิดจากหน้าประวัติด้วย /request-create?copy=<id ใบเดิม> แล้วเติมงาน+รายการสินค้าจากใบเดิมให้ตรวจแก้ก่อนส่ง
  const navigate = useNavigate();
  const copyId = new URLSearchParams(window.location.search).get('copy');
  const copiedRef = useRef('');
  useEffect(() => {
    if (initLoading || !copyId || !parts.length || copiedRef.current === copyId) return undefined;
    copiedRef.current = copyId;
    let active = true;
    (async () => {
      try {
        const [headerResult, itemsResult] = await Promise.all([
          supabase.from('stock_requests').select('*').eq('id', copyId).maybeSingle(),
          supabase
            .from('stock_request_items')
            .select('part_id, quantity_requested, note')
            .eq('request_id', copyId)
            .order('created_at', { ascending: true }),
        ]);
        if (headerResult.error) throw headerResult.error;
        if (itemsResult.error) throw itemsResult.error;
        if (!active) return;
        const header = headerResult.data;
        const byId = new Map(parts.map((part) => [part.id, part]));
        const merged = new Map(); // สินค้าเดียวกันซ้ำในใบเดิม → รวมจำนวน (ฟอร์มนี้ 1 สินค้าต่อ 1 แถว)
        let skipped = 0;
        for (const row of itemsResult.data ?? []) {
          const part = byId.get(row.part_id);
          if (!part) {
            skipped += 1; // สินค้าที่เลิกใช้/ไม่มีสิทธิ์เห็นแล้ว
            continue;
          }
          const quantity = Number(row.quantity_requested) || 0;
          const current = merged.get(part.id);
          if (current) current.quantity = String(Math.round((Number(current.quantity) + quantity) * 100) / 100);
          else merged.set(part.id, { part, description: part.part_name || '', extra: '', quantity: String(quantity), note: row.note || '' });
        }
        if (!merged.size) {
          setPageError('ไม่พบรายการสินค้าที่คัดลอกได้จากใบเดิม');
          return;
        }
        if (header) {
          setJobName(header.job_name || '');
          setJobNo(header.job_no || '');
          setCustomerName(header.customer_name || '');
          setOtherReason(header.other_reason || '');
        }
        setItems([...merged.values()]);
        setPageMessage(
          `คัดลอก ${merged.size} รายการจากใบเบิก ${header?.request_no || ''} แล้ว กรุณาตรวจชื่องานและจำนวนก่อนส่ง` +
            (skipped ? ` (ข้าม ${skipped} รายการที่ไม่มีในรายการสินค้าที่ใช้งานอยู่)` : '')
        );
      } catch (error) {
        console.error('Copy request error:', error);
        if (active) setPageError(`คัดลอกใบเบิกไม่สำเร็จ: ${errorText(error)}`);
      } finally {
        if (active) navigate('/request-create', { replace: true }); // ล้างพารามิเตอร์ กันคัดลอกซ้ำเมื่อรีเฟรช
      }
    })();
    return () => {
      active = false;
    };
  }, [initLoading, copyId, parts, navigate]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data: auth, error: authError } = await supabase.auth.getUser();
        if (authError || !auth?.user) throw new Error('กรุณาเข้าสู่ระบบใหม่');

        const [profileResult, warehouseResult, allParts, stockMap, accessResult] = await Promise.all([
          supabase
            .from('profiles')
            .select('user_id, full_name, position, department_id')
            .eq('user_id', auth.user.id)
            .maybeSingle(),
          supabase
            .from('warehouses')
            .select('id, name, code')
            .order('name', { ascending: true })
            .limit(1),
          loadAllActiveParts(),
          loadStockByPart(),
          supabase
            .from('employee_department_access')
            .select('department_id, departments(id, name, is_active)')
            .eq('user_id', auth.user.id),
        ]);
        if (profileResult.error) throw profileResult.error;
        if (warehouseResult.error) throw warehouseResult.error;
        if (!active) return;

        const prof = profileResult.data;
        if (!prof) throw new Error('ไม่พบข้อมูลโปรไฟล์ผู้ใช้งาน');
        if (accessResult.error) throw accessResult.error;
        const accessDepartments = (accessResult.data || [])
          .map((row) => row.departments)
          .filter((department) => department && department.is_active);
        // รองรับข้อมูลเดิม: ถ้ายังไม่มีแถวในตารางสิทธิ์ ให้ใช้แผนกหลักจาก profiles
        let availableDepartments = accessDepartments;
        if (!availableDepartments.length && prof.department_id) {
          const { data: primaryDepartment, error: primaryDepartmentError } = await supabase
            .from('departments').select('id, name, is_active').eq('id', prof.department_id).eq('is_active', true).maybeSingle();
          if (primaryDepartmentError) throw primaryDepartmentError;
          if (primaryDepartment) availableDepartments = [primaryDepartment];
        }
        if (!availableDepartments.length) {
          throw new Error('บัญชีของคุณยังไม่ได้รับสิทธิ์แผนก กรุณาติดต่อผู้ดูแลระบบ');
        }
        const wh = warehouseResult.data?.[0];
        if (!wh) throw new Error('ไม่พบข้อมูลคลังสินค้า หรือไม่มีสิทธิ์อ่านตาราง warehouses');

        setProfile(prof);
        setAuthorizedDepartments(availableDepartments);
        setDepartmentId(availableDepartments[0].id);
        setWarehouseId(wh.id);
        const loadedParts = allParts.map((part) => ({ ...part, stock: stockMap[part.id] || { onHand: 0, reserved: 0 } }));
        setParts(loadedParts);

        if (mobileRef.current) {
          // กู้แบบฟอร์มที่ค้างไว้ (ยกเว้นตอนกด "เบิกซ้ำ" ซึ่งจะเติมจากใบเดิมแทน)
          const saved = new URLSearchParams(window.location.search).get('copy') ? null : readRequestAutosave(auth.user.id);
          if (saved) {
            const byId = new Map(loadedParts.map((part) => [part.id, part]));
            setJobName(saved.jobName || '');
            setJobNo(saved.jobNo || '');
            setCustomerName(saved.customerName || '');
            setOtherReason(saved.otherReason || '');
            setItems(saved.items.filter((row) => byId.has(row.partId)).map(({ partId: id, ...row }) => ({ ...row, part: byId.get(id) })));
            if (availableDepartments.some((department) => department.id === saved.departmentId)) setDepartmentId(saved.departmentId);
            setRestored(true);
          }
          setAutosaveUser(auth.user.id);
        }

      } catch (error) {
        console.error('Init create request error:', error);
        if (active) setPageError(errorText(error));
      } finally {
        if (active) setInitLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!autosaveUser) return;
    writeRequestAutosave(autosaveUser, {
      departmentId, jobName, jobNo, customerName, otherReason,
      items: items.map(({ part, ...row }) => ({ ...row, partId: part.id })),
    });
  }, [autosaveUser, departmentId, jobName, jobNo, customerName, otherReason, items]);

  const categories = useMemo(() => {
    const set = new Set(parts.map(categoryOf));
    return [...set].sort((a, b) => a.localeCompare(b, 'th', { numeric: true }));
  }, [parts]);

  const partsInCategory = useMemo(
    () => (category ? parts.filter((part) => categoryOf(part) === category) : []),
    [parts, category]
  );

  // ค้นหาสินค้าด้วยการพิมพ์ (รหัส / ชื่อ / ประเภทหลัก) จากสินค้าทั้งหมด ไม่ต้องเลือกประเภทก่อน
  const searchResults = useMemo(() => {
    if (!partSearch.trim()) return [];
    return parts.filter((part) => matchesPart(part, partSearch)).slice(0, 50);
  }, [parts, partSearch]);

  const searchRef = useRef(null);
  const qtyRef = useRef(null);

  const pickFromSearch = (part) => {
    setCategory(categoryOf(part));
    setPartId(part.id);
    setPartSearch('');
    setSearchOpen(false);
    qtyRef.current?.focus();
  };

  // สแกนได้รหัสตรง → เลือกสินค้าให้เลย ; ไม่ตรง → ใส่ในช่องค้นหาและเปิดรายการแนะนำ
  const pickScanned = (code) => {
    const key = String(code).trim().toLowerCase();
    const hit = parts.find((part) => String(part.part_code).trim().toLowerCase() === key);
    if (hit) return pickFromSearch(hit);
    setPartId('');
    setPartSearch(code);
    setSearchOpen(true);
  };

  // สแกนหลายรายการ (มือถือ): เจอรหัสแล้วใส่ใบเบิกจำนวน 1 ทันที กล้องไม่ปิด
  // รายการที่มีอยู่แล้วจะไม่บวกเพิ่ม เพราะกล้องที่ค้างอยู่บนป้ายเดิมจะอ่านซ้ำทุก 2 วินาที
  const [batchNote, setBatchNote] = useState('');
  const addScanned = (code) => {
    const key = String(code).trim().toLowerCase();
    const part = parts.find((row) => String(row.part_code).trim().toLowerCase() === key);
    if (!part) return setBatchNote(`ไม่พบสินค้ารหัส ${code}`);
    if (items.some((row) => row.part.id === part.id)) {
      return setBatchNote(`${part.part_code} อยู่ในใบเบิกแล้ว — แก้จำนวนได้ในรายการ`);
    }
    setItems((current) => [...current, { part, description: part.part_name || '', extra: '', quantity: '1', note: '' }]);
    setBatchNote(`เพิ่ม ${part.part_code} ${part.part_name} จำนวน 1 · ${stockSummary(part).text} (รวม ${items.length + 1} รายการ)`);
  };

  const selectedPart = useMemo(
    () => parts.find((part) => part.id === partId) || null,
    [parts, partId]
  );

  const addItem = () => {
    setPageError('');
    setPageMessage('');
    if (!category) return setPageError('กรุณาเลือกประเภทหลักก่อน');
    if (!selectedPart) return setPageError('กรุณาเลือกรายการสินค้า');

    const quantity = parseQuantity(quantityText);
    if (quantity === null) {
      return setPageError('กรุณาระบุจำนวนเป็นตัวเลขมากกว่า 0 (ทศนิยมไม่เกิน 2 ตำแหน่ง)');
    }

    setItems((current) => {
      const existing = current.find((row) => row.part.id === selectedPart.id);
      if (existing) {
        return current.map((row) =>
          row.part.id === selectedPart.id
            ? { ...row, quantity: String(Math.round((Number(row.quantity) + quantity) * 100) / 100) }
            : row
        );
      }
      return [
        ...current,
        { part: selectedPart, description: selectedPart.part_name || '', extra: '', quantity: String(quantity), note: '' },
      ];
    });
    setPartId('');
    setQuantityText('');
    searchRef.current?.focus();
  };

  const updateItem = (id, patch) =>
    setItems((current) => current.map((row) => (row.part.id === id ? { ...row, ...patch } : row)));

  const removeItem = (id) => setItems((current) => current.filter((row) => row.part.id !== id));

  // ใช้ผลจากกล่อง "พิมพ์ให้ระบบกรอกให้": รวมเข้ารายการเดิม (สินค้าซ้ำบวกจำนวน) และเติมชื่องานเมื่อช่องยังว่าง ยังต้องกดส่งใบเบิกเอง
  const applyAiDraft = ({ jobName: draftJob, items: drafts }) => {
    const { items: next, added, merged } = mergeDraftItems(items, drafts);
    setItems(next);
    if (draftJob && !jobName.trim()) setJobName(draftJob);
    setPageError('');
    setPageMessage(
      `เพิ่มจากข้อความแล้ว ${added} รายการ${merged ? ` (รวมจำนวนเข้ารายการเดิม ${merged})` : ''} กรุณาตรวจรายการและจำนวนก่อนส่ง`
    );
  };

  const resetForm = () => {
    setItems([]);
    setJobName('');
    setJobNo('');
    setCustomerName('');
    setOtherReason('');
    setCategory('');
    setPartId('');
    setPartSearch('');
    setQuantityText('');
    setPhotos([]);
    setRestored(false);
  };

  const discardRestored = () => {
    if (!window.confirm('ล้างข้อมูลที่กรอกค้างไว้ทั้งหมดหรือไม่?')) return;
    resetForm();
    setStep(1);
  };

  // ผูกรูปกับใบเบิกที่บันทึกแล้ว ถ้าผูกไม่สำเร็จไม่ทำให้การส่งใบเบิกล้มเหลว แต่แจ้งผู้ใช้
  const attachPhotos = async (refId) => {
    if (!PHOTO_ATTACH_ENABLED || !photos.length || !refId) return '';
    try {
      await savePhotoLinks('stock_request', refId, photos);
      return '';
    } catch (error) {
      console.error('Save request photos error:', error);
      return PHOTO_ATTACH_FAILED_NOTE;
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setPageError('');
    setPageMessage('');
    setCreatedRequest(null);

    if (!departmentId || !warehouseId) return setPageError('ไม่พบแผนกหรือคลังของผู้ใช้');
    if (!jobName.trim()) return setPageError('กรุณาระบุชื่องาน');
    if (!jobNo.trim()) return setPageError('กรุณาระบุเลขที่งาน');
    if (!customerName.trim()) return setPageError('กรุณาระบุชื่อลูกค้า');
    if (items.length === 0) return setPageError('กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ');

    const payload = [];
    for (const row of items) {
      const quantity = parseQuantity(row.quantity);
      if (quantity === null) {
        return setPageError(
          `จำนวนเบิกของ ${row.part.part_code} ต้องเป็นตัวเลขมากกว่า 0 (ทศนิยมไม่เกิน 2 ตำแหน่ง)`
        );
      }
      payload.push({
        part_id: row.part.id,
        description:
          [row.description || row.part.part_name, row.extra.trim()]
            .filter(Boolean)
            .join(' — ') || null,
        quantity_requested: quantity,
        note: row.note.trim() || null,
      });
    }

    if (
      !window.confirm(
        `ยืนยันส่งใบเบิก ${payload.length} รายการ เพื่อขออนุมัติหรือไม่?\nการส่งใบเบิกจะยังไม่ตัดสต็อก`
      )
    ) {
      return;
    }

    setSubmitting(true);
    try {
      const { data, error } = await supabase.rpc('create_stock_request', {
        p_department_id: departmentId,
        p_warehouse_id: warehouseId,
        p_job_name: jobName.trim(),
        p_job_no: jobNo.trim(),
        p_customer_name: customerName.trim(),
        p_other_reason: otherReason.trim() || null,
        p_items: payload,
      });
      if (error) throw error;

      const result = Array.isArray(data) ? data[0] : data;
      const photoNote = await attachPhotos(result?.id || result?.request_id);
      setPageMessage(`ส่งใบเบิกสำเร็จ เลขที่ ${result?.request_no || '—'} (รอหัวหน้าแผนกอนุมัติ)${photoNote}`);
      setCreatedRequest({ id: result?.id || result?.request_id || null, request_no: result?.request_no || '' });
      resetForm();
      if (onCreated) onCreated(result);
    } catch (error) {
      console.error('Create stock request error:', error);
      setPageError(errorText(error));
    } finally {
      setSubmitting(false);
    }
  };

  // บันทึกเป็นฉบับร่าง: ยังไม่ส่งอนุมัติ ไม่ตัดสต็อก ชื่องาน/เลขที่งาน/ลูกค้าเว้นว่างได้ (ต้องครบตอนส่งขออนุมัติ)
  const saveDraft = async () => {
    if (submitting) return;
    setPageError('');
    setPageMessage('');
    setCreatedRequest(null);

    if (!departmentId || !warehouseId) return setPageError('ไม่พบแผนกหรือคลังของผู้ใช้');
    if (items.length === 0) return setPageError('กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ');

    const payload = [];
    for (const row of items) {
      const quantity = parseQuantity(row.quantity);
      if (quantity === null) {
        return setPageError(
          `จำนวนเบิกของ ${row.part.part_code} ต้องเป็นตัวเลขมากกว่า 0 (ทศนิยมไม่เกิน 2 ตำแหน่ง)`
        );
      }
      payload.push({
        part_id: row.part.id,
        description:
          [row.description || row.part.part_name, row.extra.trim()]
            .filter(Boolean)
            .join(' — ') || null,
        quantity_requested: quantity,
        note: row.note.trim() || null,
      });
    }

    setSubmitting(true);
    try {
      const { data, error } = await supabase.rpc('create_stock_request_draft', {
        p_department_id: departmentId,
        p_warehouse_id: warehouseId,
        p_job_name: jobName.trim() || null,
        p_job_no: jobNo.trim() || null,
        p_customer_name: customerName.trim() || null,
        p_other_reason: otherReason.trim() || null,
        p_items: payload,
      });
      if (error) throw error;

      const result = Array.isArray(data) ? data[0] : data;
      const photoNote = await attachPhotos(result?.id || result?.request_id);
      setPageMessage(
        `บันทึกฉบับร่างสำเร็จ เลขที่ ${result?.request_no || '—'} (ยังไม่ส่งอนุมัติ — เปิดจากประวัติใบเบิกเพื่อแก้ไขหรือส่งขออนุมัติได้ภายหลัง)${photoNote}`
      );
      resetForm();
    } catch (error) {
      console.error('Save stock request draft error:', error);
      setPageError(errorText(error));
    } finally {
      setSubmitting(false);
    }
  };

  const canAdd = !submitting && category && partId && quantityText;

  const missing = [
    !jobName.trim() && 'ชื่องาน',
    !jobNo.trim() && 'เลขที่งาน',
    !customerName.trim() && 'ชื่อลูกค้า',
    items.length === 0 && 'รายการวัสดุ',
  ].filter(Boolean);
  const stepMissing = step === 1
    ? missing.filter((name) => name !== 'รายการวัสดุ')
    : step === 2 && items.length === 0 ? ['รายการวัสดุ'] : [];
  function goStep(next) {
    setStep(next);
    window.scrollTo?.({ top: 0 });
  }
  // ปุ่ม Enter บนคีย์บอร์ดมือถือต้องไม่ส่งใบเบิกก่อนถึงขั้นตรวจสอบ
  function handleFormSubmit(event) {
    if (!mobile || step === 3) return submit(event);
    event.preventDefault();
    if (!stepMissing.length) goStep(step + 1);
  }
  if (step === 3 && !jobName && items.length === 0) setStep(1); // ส่งแล้วหรือล้างฟอร์ม: เริ่มใหม่
  // เตือนเมื่อ (จำนวนที่อยู่ในใบเบิกแล้ว + จำนวนที่กำลังจะเพิ่ม) เกินยอดที่เบิกได้ ไม่ใช่นับเฉพาะจำนวนที่พิมพ์อยู่
  const pendingQuantity = parseQuantity(quantityText);
  const alreadyInRequest = selectedPart
    ? Number(items.find((row) => row.part.id === selectedPart.id)?.quantity) || 0
    : 0;
  const stockLimit = selectedPart ? stockSummary(selectedPart).available : 0;
  const totalAfterAdd = Math.round((alreadyInRequest + (pendingQuantity ?? 0)) * 100) / 100;
  const overStock = Boolean(selectedPart) && pendingQuantity !== null && totalAfterAdd > stockLimit;

  const exportCreatedPdf = async () => {
    if (!createdRequest || exporting) return;
    setExporting(true);
    setPageError('');
    try {
      await exportStockRequestPdf({ id: createdRequest.id, requestNo: createdRequest.request_no });
    } catch (error) {
      console.error('Export request PDF error:', error);
      setPageError(`ดาวน์โหลด PDF ไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <section className="parts-panel create-request" style={{ padding: 20 }}>
      <div className="parts-heading">
        <div>
          <h3>สร้างใบเบิกวัสดุ</h3>
          <p className="description">
            ใบเบิกจะถูกส่งให้หัวหน้าแผนกอนุมัติ แล้วส่งต่อให้คลังจ่ายวัสดุ สต็อกจะถูกตัดเมื่อคลังจ่ายวัสดุจริงเท่านั้น
          </p>
        </div>
      </div>

      {pageError && <p className="error-message" role="alert">{pageError}</p>}
      {pageMessage && <p className="message" role="status">{pageMessage}</p>}
      {restored && <RestoredNotice onDiscard={discardRestored} disabled={submitting} />}
      {createdRequest && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '4px 0 12px' }}>
          <button type="button" className="refresh-button" onClick={exportCreatedPdf} disabled={exporting}>
            {exporting ? 'กำลังสร้าง PDF...' : <><Icon name="download" size={16} /> ดาวน์โหลด PDF</>}
          </button>
          {onViewRequests && (
            <button type="button" className="refresh-button" onClick={onViewRequests}>
              ดูใบเบิกทั้งหมด
            </button>
          )}
        </div>
      )}

      {initLoading ? (
        <p className="empty-state">กำลังโหลดข้อมูลและรายการสินค้า...</p>
      ) : !departmentId || !warehouseId ? null : (
        <form onSubmit={handleFormSubmit} data-step={mobile ? step : undefined} style={{ display: 'grid', gap: 16 }}>
          {mobile && (
            <ol className="cr-stepper" aria-label="ขั้นตอนการเบิก">
              {['ข้อมูลงาน', 'เลือกวัสดุ', 'ตรวจและส่ง'].map((name, i) => (
                <li key={name} className={step > i + 1 ? 'done' : ''} aria-current={step === i + 1 ? 'step' : undefined}>
                  <b>{i + 1}</b>{name}
                </li>
              ))}
            </ol>
          )}
          {authorizedDepartments.length > 1 && (
            <label className="form-row cr-s1" style={label}>
              <span>แผนกที่ต้องการเบิก {required}</span>
              <select style={input} value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} required disabled={submitting}>
                {authorizedDepartments.map((department) => (
                  <option key={department.id} value={department.id}>{department.name}</option>
                ))}
              </select>
            </label>
          )}
          {/* ข้อมูลงาน */}
          <div className="form-rows cr-s1" style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            <label className="form-row" style={label}>
              <span>ชื่องาน {required}</span>
              <input type="text" style={input} value={jobName} onChange={(e) => setJobName(e.target.value)} disabled={submitting} />
            </label>
            <label className="form-row" style={label}>
              <span>เลขที่งาน {required}</span>
              <input type="text" style={input} value={jobNo} onChange={(e) => setJobNo(e.target.value)} disabled={submitting} />
            </label>
            <label className="form-row" style={label}>
              <span>ชื่อลูกค้า {required}</span>
              <input type="text" style={input} value={customerName} onChange={(e) => setCustomerName(e.target.value)} disabled={submitting} />
            </label>
            <label className="form-row" style={label}>
              <span>เหตุผลอื่นๆ</span>
              <input type="text" style={input} value={otherReason} onChange={(e) => setOtherReason(e.target.value)} disabled={submitting} />
            </label>
          </div>

          {AI_DRAFT_ENABLED && <div className="cr-s1"><AiDraftBox parts={parts} onApply={applyAiDraft} /></div>}

          {PHOTO_ATTACH_ENABLED && (
            <div className="form-box cr-s3" style={{ ...box, display: 'grid', gap: 8 }}>
              <strong>แนบรูปประกอบ (ไม่บังคับ)</strong>
              <PhotoAttach value={photos} onChange={setPhotos} disabled={submitting} />
            </div>
          )}

          {/* เพิ่มรายการสินค้า */}
          <div className="form-box cr-s2" style={{ ...box, display: 'grid', gap: 12 }}>
            <strong>เพิ่มรายการวัสดุ</strong>
            <div className="form-row" style={{ ...label, position: 'relative' }}>
              <span>ค้นหาสินค้า (พิมพ์รหัสหรือชื่อสินค้า)</span>
              <input
                ref={searchRef}
                type="search"
                style={input}
                value={partSearch}
                onChange={(e) => { setPartSearch(e.target.value); setSearchOpen(true); }}
                onFocus={() => setSearchOpen(true)}
                onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (searchResults[0]) pickFromSearch(searchResults[0]);
                  } else if (e.key === 'Escape') setSearchOpen(false);
                }}
                placeholder="เช่น สายไฟ, BRG-001 ..."
                autoComplete="off"
                disabled={submitting}
              />
              {searchOpen && partSearch.trim() && (
                <div
                  role="listbox"
                  style={{
                    position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 20, marginTop: 4,
                    maxHeight: 260, overflowY: 'auto', background: '#fff',
                    border: '1px solid #cbd5e1', borderRadius: 8, boxShadow: '0 8px 24px rgba(15,23,42,.15)',
                  }}
                >
                  {searchResults.length === 0 ? (
                    <div style={{ padding: '10px 12px', fontWeight: 400, color: '#667487' }}>ไม่พบสินค้าที่ตรงกับคำค้น</div>
                  ) : (
                    searchResults.map((part) => (
                      <button
                        key={part.id}
                        type="button"
                        role="option"
                        aria-selected={part.id === partId}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => pickFromSearch(part)}
                        style={{
                          display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px', border: 0,
                          borderBottom: '1px solid #eef2f7', background: part.id === partId ? '#eff6ff' : '#fff',
                          font: 'inherit', fontWeight: 400, cursor: 'pointer',
                        }}
                      >
                        <b>{part.part_code}</b> — {part.part_name}{thaiPartName(part.part_name) && <span style={{ color: '#0f766e' }}> ({thaiPartName(part.part_name)})</span>}
                        <small style={{ display: 'block', color: '#667487' }}>{categoryOf(part)}{part.unit ? ` · หน่วย ${part.unit}` : ''}</small>
                        <small style={{ display: 'block', color: '#166534', fontWeight: 700 }}>{stockSummary(part).text}</small>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
            {!submitting && <ScanButton label="สแกนรหัสสินค้า" onDetected={pickScanned} />}
            {!submitting && mobile && (
              <ScanButton label="สแกนหลายรายการ" continuous note={batchNote} onOpen={() => setBatchNote('')} onDetected={addScanned} />
            )}
            <div className="cr-browse">
            <div className="form-rows" style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
              <label className="form-row" style={label}>
                <span>ประเภทหลัก</span>
                <select
                  style={input}
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value);
                    setPartId('');
                  }}
                  disabled={submitting}
                >
                  <option value="">— เลือกประเภทหลัก —</option>
                  {categories.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              </label>

              <label className="form-row" style={label}>
                <span>รายการสินค้า</span>
                <select style={input} value={partId} onChange={(e) => setPartId(e.target.value)} disabled={submitting || !category}>
                  <option value="">{category ? '— เลือกรายการสินค้า —' : 'เลือกประเภทหลักก่อน'}</option>
                  {partsInCategory.map((part) => (
                    <option key={part.id} value={part.id}>{part.part_code} — {part.part_name} · {stockSummary(part).text}</option>
                  ))}
                </select>
              </label>
            </div>
            </div>

            <div className="cr-add">
              <div className="cr-selected" aria-live="polite">
                {selectedPart ? (
                  <>
                    <b>{selectedPart.part_code}</b> {selectedPart.part_name}
                    <small className={stockSummary(selectedPart).available > 0 ? 'cr-ok' : 'cr-warn'}>{stockSummary(selectedPart).text}</small>
                  </>
                ) : (
                  <span>ค้นหาแล้วกด Enter เพื่อเลือกสินค้า</span>
                )}
              </div>
              <label className="form-row" style={label}>
                <span>จำนวนเบิก {selectedPart?.unit ? `(${selectedPart.unit})` : ''}</span>
                <input
                  ref={qtyRef}
                  type="text"
                  inputMode="decimal"
                  style={input}
                  value={quantityText}
                  onChange={(e) => setQuantityText(sanitizeQuantity(e.target.value))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (canAdd) addItem();
                    }
                  }}
                  placeholder="เช่น 2 หรือ 1.25"
                  disabled={submitting}
                />
              </label>
              <QtyStep value={quantityText} onChange={setQuantityText} disabled={submitting} />
              <button type="button" className="btn btn-primary" onClick={addItem} disabled={!canAdd}>
                <Icon name="plus" size={16} /> เพิ่มลงใบเบิก
              </button>
              {overStock && (
                <small className="cr-warn cr-full">
                  {alreadyInRequest > 0
                    ? `รวมกับที่อยู่ในใบเบิกแล้ว ${alreadyInRequest.toLocaleString('th-TH')} ${selectedPart.unit || 'ชิ้น'} เป็น ${totalAfterAdd.toLocaleString('th-TH')} ${selectedPart.unit || 'ชิ้น'} มากกว่ายอดที่เบิกได้ (${stockLimit.toLocaleString('th-TH')} ${selectedPart.unit || 'ชิ้น'})`
                    : 'จำนวนที่ขอมากกว่ายอดที่เบิกได้ตอนนี้'}
                </small>
              )}
            </div>
          </div>

          {/* ตารางรายการในใบเบิก */}
          <div className="cr-s3">
            <h4 style={{ margin: '0 0 8px' }}>รายการในใบเบิก ({items.length})</h4>
            {items.length === 0 ? (
              <p className="empty-state">ยังไม่มีรายการ ค้นหาสินค้าด้านบน ใส่จำนวน แล้วกด Enter</p>
            ) : (
              <div>
                <div className="table-wrap">
                  <table className="parts-table stack-table cr-list">
                    <thead>
                      <tr>
                        <th>ลำดับ</th>
                        <th>รหัสวัสดุ</th>
                        <th>รายละเอียดวัสดุ</th>
                        <th>รายละเอียดเพิ่มเติม</th>
                        <th>จำนวนเบิก</th>
                        <th>หน่วย</th>
                        <th>หมายเหตุ</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((row, index) => (
                        <tr key={row.part.id} className={openRows[row.part.id] || row.extra || row.note ? 'cr-open' : undefined}>
                          <td data-label="ลำดับ">{index + 1}</td>
                          <td data-label="รหัสวัสดุ">{row.part.part_code}</td>
                          <td data-label="รายละเอียดวัสดุ" style={{ minWidth: 180 }}>{row.description || '—'}</td>
                          <td data-label="รายละเอียดเพิ่มเติม" className="cr-opt">
                            <input
                              type="text"
                              value={row.extra}
                              onChange={(e) => updateItem(row.part.id, { extra: e.target.value })}
                              disabled={submitting}
                              placeholder="รายละเอียดเพิ่มเติม (ถ้ามี)"
                              style={{ ...input, minWidth: 180, padding: 8 }}
                              aria-label={`รายละเอียดเพิ่มเติม ${row.part.part_code}`}
                            />
                          </td>
                          <td data-label="จำนวนเบิก">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={row.quantity}
                              onChange={(e) => updateItem(row.part.id, { quantity: sanitizeQuantity(e.target.value) })}
                              disabled={submitting}
                              style={{ ...input, width: 90, padding: 8 }}
                              aria-label={`จำนวนเบิก ${row.part.part_code}`}
                            />
                          </td>
                          <td data-label="หน่วย">{row.part.unit || '—'}</td>
                          <td data-label="หมายเหตุ" className="cr-opt">
                            <input
                              type="text"
                              value={row.note}
                              onChange={(e) => updateItem(row.part.id, { note: e.target.value })}
                              disabled={submitting}
                              style={{ ...input, minWidth: 130, padding: 8 }}
                              aria-label={`หมายเหตุ ${row.part.part_code}`}
                              placeholder="หมายเหตุ"
                            />
                          </td>
                          <td className="cr-act">
                            <button type="button" className="cr-more" aria-expanded={Boolean(openRows[row.part.id] || row.extra || row.note)} onClick={() => setOpenRows((c) => ({ ...c, [row.part.id]: !c[row.part.id] }))}>
                              ＋ หมายเหตุ
                            </button>
                            <button type="button" className="text-action" onClick={() => removeItem(row.part.id)} disabled={submitting}>
                              ลบ
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <div className="cr-actions">
            {mobile && step < 3 && (
              <>
                <p className="cr-status">{stepMissing.length ? `ยังต้องกรอก: ${stepMissing.join(', ')}` : step === 2 ? `เลือกแล้ว ${items.length} รายการ` : 'กรอกครบแล้ว'}</p>
                <button key="next" type="button" className="btn btn-primary" disabled={stepMissing.length > 0} onClick={() => goStep(step + 1)}>ถัดไป</button>
              </>
            )}
            {mobile && step > 1 && (
              <button key="prev" type="button" className="refresh-button cr-prev" disabled={submitting} onClick={() => goStep(step - 1)}>ขั้นก่อนหน้า</button>
            )}
            <p hidden={mobile && step < 3 && !pageError} className={pageError ? 'cr-status cr-warn' : 'cr-status'}>
              {pageError || (missing.length ? `ยังต้องกรอก: ${missing.join(', ')}` : `พร้อมส่ง ${items.length} รายการ`)}
            </p>
            <button className="btn btn-primary"
       type="submit"
       disabled={submitting || items.length === 0} >
              {submitting ? 'กำลังส่งใบเบิก...' : 'ส่งใบเบิกเพื่อขออนุมัติ'}
            </button>
            <button
              type="button"
              className="refresh-button"
              onClick={saveDraft}
              disabled={submitting || items.length === 0}
            >
              บันทึกฉบับร่าง
            </button>
            <button
              type="button"
              className="refresh-button"
              onClick={resetForm}
              disabled={submitting || (items.length === 0 && !jobName && !jobNo && !customerName && !otherReason)}
            >
              ล้างแบบฟอร์ม
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
