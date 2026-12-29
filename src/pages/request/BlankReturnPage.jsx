import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { loadAllActiveParts } from '../../lib/stock/parts.js';
import PartSearchBox from '../../components/stock/PartSearchBox.jsx';
import { ScanButton } from '../../components/stock/BarcodeScanner.jsx';
import Icon from '../../components/common/Icon.jsx';
import PhotoAttach, { savePhotoLinks } from '../../components/request/PhotoAttach.jsx';
import { PHOTO_ATTACH_ENABLED } from '../../lib/core/features.js';
import { PHOTO_ATTACH_FAILED_NOTE } from '../../lib/stock/photoLinks.js';
import { useIsMobile } from '../../components/layout/MobileMenu.jsx';
import './createStockRequest.css';
import QtyStep from '../../components/stock/QtyStep.jsx';
import RestoredNotice from '../../components/request/RestoredNotice.jsx';
import { readRequestAutosave, writeRequestAutosave } from '../../lib/stock/requestAutosave.js';

// ใบคืนของเปล่า: คืนของโดยไม่อ้างอิงใบเบิก (เลือกสินค้าเอง เหมือนหน้าสร้างใบเบิก)
// ขั้นตอน: ส่งให้ผู้อนุมัติของแผนก -> อนุมัติแล้วจึงส่งต่อให้คลังตรวจรับ -> สต็อกเพิ่มเมื่อคลังกดรับคืนเท่านั้น
// (ดู supabase/migrations/20261209_blank_return_slips.sql และ 20261210_blank_return_approval.sql)

// ประเภทหลักใช้คอลัมน์เดียวกับหน้าสร้างใบเบิกวัสดุ
const CATEGORY_COLUMN = 'ประเภทหลัก';
const NO_CATEGORY = 'ไม่ระบุประเภท';
const categoryOf = (part) => String(part?.[CATEGORY_COLUMN] ?? '').trim() || NO_CATEGORY;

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
const box = { padding: 16, border: '1px solid #dbe3ee', borderRadius: 10, background: '#fff' };
const required = <span style={{ color: '#b91c1c' }}>*</span>;

function errorText(error) {
  return error?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง';
}

function sanitizeQuantity(raw) {
  let value = String(raw).replace(/,/g, '.').replace(/[^0-9.]/g, '');
  const dot = value.indexOf('.');
  if (dot !== -1) value = value.slice(0, dot + 1) + value.slice(dot + 1).replace(/\./g, '').slice(0, 2);
  return value;
}

function parseQuantity(text) {
  if (!/^\d+(\.\d{1,2})?$/.test(String(text).trim())) return null;
  const number = Math.round(Number(text) * 100) / 100;
  return number > 0 ? number : null;
}

const numberText = (v) => Number(v || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });

export default function BlankReturnPage() {
  const [parts, setParts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [partSearch, setPartSearch] = useState('');
  const [selectedPart, setSelectedPart] = useState(null);
  const [category, setCategory] = useState('');
  const [quantityText, setQuantityText] = useState('');
  const [items, setItems] = useState([]); // { part, quantity, note }
  const [reason, setReason] = useState('');
  const [jobName, setJobName] = useState('');
  const [jobNo, setJobNo] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [departments, setDepartments] = useState([]);
  const [departmentId, setDepartmentId] = useState('');
  const [departmentsReady, setDepartmentsReady] = useState(false); // โหลดแผนกเสร็จแล้ว (สำเร็จหรือไม่ก็ตาม) ก่อนถึงจะส่งใบได้
  const [submitting, setSubmitting] = useState(false);
  const [pageError, setPageError] = useState('');
  const [pageMessage, setPageMessage] = useState('');
  const [scanMiss, setScanMiss] = useState(''); // รหัสที่สแกนแล้วไม่พบในรายการสินค้า
  const [openRows, setOpenRows] = useState({}); // มือถือ: แถวที่กางช่องหมายเหตุ
  const [photos, setPhotos] = useState([]); // [{ path }] รูปที่อัปโหลดแล้ว รอผูกกับใบคืนของเปล่า
  const submittingRef = useRef(false);
  const mobile = useIsMobile(); // มือถือ: แบ่ง 3 ขั้นเหมือนหน้าสร้างใบเบิก
  const [step, setStep] = useState(1);
  const qtyRef = useRef(null);
  // มือถือ: เก็บแบบฟอร์มที่ยังไม่ส่งไว้ในเครื่อง (autosaveUser ว่าง = ไม่เก็บ)
  const [autosaveUser, setAutosaveUser] = useState('');
  const [restored, setRestored] = useState(false);
  const mobileRef = useRef(mobile);
  useEffect(() => { mobileRef.current = mobile; }, [mobile]);
  const savedDepartmentRef = useRef('');

  useEffect(() => {
    let active = true;
    async function restoreAutosave(loadedParts) {
      try {
        const { data: auth } = await supabase.auth.getUser();
        const uid = auth?.user?.id;
        if (!uid || !active) return;
        const saved = readRequestAutosave(uid, Date.now(), 'blank');
        if (saved) {
          const byId = new Map(loadedParts.map((part) => [part.id, part]));
          setReason(saved.reason || '');
          setJobName(saved.jobName || '');
          setJobNo(saved.jobNo || '');
          setCustomerName(saved.customerName || '');
          setItems(saved.items.filter((row) => byId.has(row.partId)).map(({ partId, ...row }) => ({ ...row, part: byId.get(partId) })));
          savedDepartmentRef.current = saved.departmentId;
          setRestored(true);
        }
        setAutosaveUser(uid);
      } catch (error) {
        console.warn('Restore blank return form failed:', error);
      }
    }
    (async () => {
      try {
        const list = await loadAllActiveParts();
        if (active) setParts(list);
        // กู้ก่อนแสดงฟอร์ม จะได้ไม่เขียนทับสิ่งที่ผู้ใช้เพิ่งพิมพ์
        if (mobileRef.current) await restoreAutosave(list);
      } catch (error) {
        if (active) setPageError(`โหลดรายการสินค้าไม่สำเร็จ: ${errorText(error)}`);
      } finally {
        if (active) setLoading(false);
      }
      // แผนกที่ใบคืนของจะถูกส่งไปให้ผู้อนุมัติ (ผู้ใช้หลายแผนกเลือกได้) โหลดไม่ได้ก็ไม่เป็นไร ฐานข้อมูลจะใช้แผนกหลักให้
      try {
        const { data: auth } = await supabase.auth.getUser();
        const uid = auth?.user?.id;
        if (!uid) return;
        const [access, profile] = await Promise.all([
          supabase.from('employee_department_access').select('department_id, departments(id, name, is_active)').eq('user_id', uid),
          supabase.from('profiles').select('department_id').eq('user_id', uid).maybeSingle(),
        ]);
        let list = (access.data || []).map((row) => row.departments).filter((d) => d && d.is_active);
        if (!list.length && profile.data?.department_id) {
          const { data: dept } = await supabase.from('departments').select('id, name, is_active').eq('id', profile.data.department_id).eq('is_active', true).maybeSingle();
          if (dept) list = [dept];
        }
        if (active && list.length) {
          setDepartments(list);
          const saved = list.find((d) => d.id === savedDepartmentRef.current);
          setDepartmentId(saved?.id || (profile.data?.department_id && list.find((d) => d.id === profile.data.department_id)?.id) || list[0].id);
        }
      } catch (error) {
        console.warn('Load departments for blank return failed:', error);
      } finally {
        if (active) setDepartmentsReady(true);
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!autosaveUser) return;
    writeRequestAutosave(autosaveUser, {
      departmentId, reason, jobName, jobNo, customerName,
      items: items.map(({ part, ...row }) => ({ ...row, partId: part.id })),
    }, Date.now(), 'blank');
  }, [autosaveUser, departmentId, reason, jobName, jobNo, customerName, items]);

  const quantity = parseQuantity(quantityText);
  const canAdd = Boolean(selectedPart) && quantity != null && !submitting;

  const categories = useMemo(() => {
    const set = new Set(parts.map(categoryOf));
    return [...set].sort((a, b) => a.localeCompare(b, 'th', { numeric: true }));
  }, [parts]);

  const partsInCategory = useMemo(
    () => (category ? parts.filter((part) => categoryOf(part) === category) : []),
    [parts, category]
  );

  // เลือกจากช่องค้นหา/สแกนบาร์โค้ด: ตั้งประเภทหลักให้ตรงกับสินค้าด้วย
  function pickPart(part) {
    setScanMiss('');
    setSelectedPart(part);
    setCategory(categoryOf(part));
    setPartSearch(`${part.part_code} — ${part.part_name}`);
    if (mobile) qtyRef.current?.focus();
  }

  // เลือกจาก drop down
  function pickCategory(name) {
    setCategory(name);
    setSelectedPart(null);
    setPartSearch('');
  }

  function pickFromDropdown(partId) {
    const part = partsInCategory.find((row) => row.id === partId) || null;
    setSelectedPart(part);
    setPartSearch(part ? `${part.part_code} — ${part.part_name}` : '');
  }

  function addItem() {
    if (!canAdd) return;
    setItems((current) => {
      const found = current.find((row) => row.part.id === selectedPart.id);
      if (found) {
        return current.map((row) =>
          row.part.id === selectedPart.id
            ? { ...row, quantity: String(Math.round(((Number(row.quantity) || 0) + quantity) * 100) / 100) }
            : row
        );
      }
      return [...current, { part: selectedPart, quantity: String(quantity), note: '' }];
    });
    setSelectedPart(null);
    setPartSearch('');
    setQuantityText('');
  }

  const updateItem = (partId, patch) =>
    setItems((current) => current.map((row) => (row.part.id === partId ? { ...row, ...patch } : row)));
  const removeItem = (partId) => setItems((current) => current.filter((row) => row.part.id !== partId));

  function resetForm() {
    setItems([]);
    setReason('');
    setJobName('');
    setJobNo('');
    setCustomerName('');
    setCategory('');
    setSelectedPart(null);
    setPartSearch('');
    setQuantityText('');
    setScanMiss('');
    setPhotos([]);
    setStep(1);
    setRestored(false);
  }

  function discardRestored() {
    if (window.confirm('ล้างข้อมูลที่กรอกค้างไว้ทั้งหมดหรือไม่?')) resetForm();
  }

  // ผูกรูปกับใบคืนของเปล่าที่สร้างแล้ว ถ้าผูกไม่สำเร็จไม่ทำให้การส่งใบคืนล้มเหลว แต่แจ้งผู้ใช้
  async function attachPhotos(slipId) {
    if (!PHOTO_ATTACH_ENABLED || photos.length === 0) return '';
    try {
      if (!slipId) throw new Error('ไม่พบรหัสใบคืนของเปล่าสำหรับผูกรูป');
      await savePhotoLinks('blank_return', slipId, photos);
      return '';
    } catch (error) {
      console.error('Save blank return photos error:', error);
      return PHOTO_ATTACH_FAILED_NOTE;
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (submittingRef.current) return;
    setPageError('');
    setPageMessage('');

    if (!departmentsReady) return setPageError('กำลังโหลดแผนกของคุณ กรุณารอสักครู่แล้วกดส่งอีกครั้ง');
    if (items.length === 0) return setPageError('กรุณาเพิ่มรายการสินค้าที่ต้องการคืนอย่างน้อย 1 รายการ');
    if (!reason.trim()) return setPageError('กรุณาระบุเหตุผลในการคืนของ');
    if (!jobName.trim()) return setPageError('กรุณาระบุชื่องาน');
    if (!jobNo.trim()) return setPageError('กรุณาระบุเลขที่งาน');
    if (!customerName.trim()) return setPageError('กรุณาระบุชื่อลูกค้า');

    const payload = [];
    for (const row of items) {
      const qty = parseQuantity(row.quantity);
      if (qty == null) return setPageError(`จำนวนคืนของ ${row.part.part_code} ไม่ถูกต้อง (ตัวเลขมากกว่า 0 ทศนิยมไม่เกิน 2 ตำแหน่ง)`);
      payload.push({ part_id: row.part.id, quantity: qty, note: row.note.trim() || null });
    }

    const departmentName = departments.find((d) => d.id === departmentId)?.name;
    const summary = items.map((row) => `• ${row.part.part_code} ${row.part.part_name}: ${numberText(row.quantity)} ${row.part.unit || ''}`).join('\n');
    if (!window.confirm(`ยืนยันสร้างใบคืนของเปล่า?\n\n${summary}\n\nเหตุผล: ${reason.trim()}\n\nใบคืนของจะถูกส่งให้ผู้อนุมัติ${departmentName ? `ของแผนก ${departmentName}` : ''}พิจารณาก่อน เมื่ออนุมัติแล้วจึงส่งต่อให้คลังตรวจรับ สต็อกจะเพิ่มเมื่อคลังรับคืนแล้วเท่านั้น`)) return;

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const { data, error } = await supabase.rpc('create_blank_return', {
        p_reason: reason.trim(),
        p_items: payload,
        p_job_name: jobName.trim() || null,
        p_job_no: jobNo.trim() || null,
        p_customer_name: customerName.trim() || null,
        p_department_id: departmentId || null,
      });
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;
      const photoNote = await attachPhotos(result?.out_slip_id);
      setPageMessage(`ส่งใบคืนของเปล่า เลขที่ ${result?.out_slip_no || '—'} ให้ผู้อนุมัติพิจารณาแล้ว — เมื่ออนุมัติจะส่งต่อให้คลังตรวจรับ และสต็อกจะเพิ่มเมื่อคลังรับคืน${photoNote}`);
      resetForm();
    } catch (error) {
      console.error('Create blank return error:', error);
      setPageError(errorText(error));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const missing = [
    !reason.trim() && 'เหตุผลในการคืนของ',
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
  // ปุ่ม Enter บนคีย์บอร์ดมือถือต้องไม่ส่งใบคืนก่อนถึงขั้นตรวจสอบ
  function handleFormSubmit(event) {
    if (!mobile || step === 3) return submit(event);
    event.preventDefault();
    if (!stepMissing.length) goStep(step + 1);
  }

  // สแกนหลายรายการ (มือถือ): เหมือนหน้าสร้างใบเบิก ใส่จำนวน 1 โดยกล้องไม่ปิด
  // รายการที่มีอยู่แล้วไม่บวกเพิ่ม เพราะกล้องที่ค้างอยู่บนป้ายเดิมจะอ่านซ้ำ
  const [batchNote, setBatchNote] = useState('');
  const addScanned = (code) => {
    const key = String(code).trim().toLowerCase();
    const part = parts.find((row) => String(row.part_code).trim().toLowerCase() === key);
    if (!part) return setBatchNote(`ไม่พบสินค้ารหัส ${code}`);
    if (items.some((row) => row.part.id === part.id)) {
      return setBatchNote(`${part.part_code} อยู่ในใบคืนแล้ว — แก้จำนวนได้ในรายการ`);
    }
    setItems((current) => [...current, { part, quantity: '1', note: '' }]);
    setBatchNote(`เพิ่ม ${part.part_code} ${part.part_name} จำนวน 1 ${part.unit || ''} (รวม ${items.length + 1} รายการ)`);
  };

  const scanButton = (
    <ScanButton
      label={mobile ? 'สแกนรหัสสินค้า' : undefined}
      onDetected={(code) => {
        const found = parts.find((p) => String(p.part_code).toLowerCase() === String(code).trim().toLowerCase());
        if (found) {
          pickPart(found);
        } else {
          // ไม่พบ: ต้องล้างสินค้าที่เลือกไว้ก่อนหน้า ไม่งั้นช่องค้นหาแสดงรหัสที่สแกนแต่ปุ่มเพิ่มจะเพิ่มสินค้าเดิม
          setSelectedPart(null);
          setPartSearch(String(code));
          setScanMiss(String(code).trim());
        }
      }}
    />
  );
  const categoryFields = (
    <>
      <label className="form-row" style={label}>
        <span>{mobile ? '' : '1) '}ประเภทหลัก</span>
        <select style={input} value={category} onChange={(e) => pickCategory(e.target.value)} disabled={submitting}>
          <option value="">— เลือกประเภทหลัก —</option>
          {categories.map((name) => (
            <option key={name} value={name}>{name}</option>
          ))}
        </select>
      </label>
      <label className="form-row" style={label}>
        <span>{mobile ? '' : '2) '}รายการสินค้า</span>
        <select
          style={input}
          value={selectedPart?.id || ''}
          onChange={(e) => pickFromDropdown(e.target.value)}
          disabled={submitting || !category}
        >
          <option value="">{category ? '— เลือกรายการสินค้า —' : 'เลือกประเภทหลักก่อน'}</option>
          {partsInCategory.map((part) => (
            <option key={part.id} value={part.id}>{part.part_code} — {part.part_name}</option>
          ))}
        </select>
      </label>
    </>
  );
  const quantityField = (
    <>
    <label className="form-row" style={label}>
      <span>{mobile ? '' : '3) '}จำนวนที่คืน {selectedPart?.unit ? `(${selectedPart.unit})` : ''}</span>
      <input
        ref={qtyRef}
        type="text"
        inputMode="decimal"
        style={input}
        value={quantityText}
        onChange={(e) => setQuantityText(sanitizeQuantity(e.target.value))}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addItem(); } }}
        placeholder="เช่น 2 หรือ 1.25"
        disabled={submitting}
      />
    </label>
      <QtyStep value={quantityText} onChange={setQuantityText} disabled={submitting} />
    </>
  );
  const addButton = (
    <button type="button" className={mobile ? 'btn btn-primary' : 'refresh-button'} onClick={addItem} disabled={!canAdd}>
      <Icon name="plus" size={16} /> เพิ่มลงใบคืนของ
    </button>
  );

  return (
    <section className={mobile ? 'parts-panel create-request' : 'parts-panel'} style={{ padding: 20 }}>
      <div className="parts-heading">
        <div>
          <h3>สร้างใบคืนของเปล่า</h3>
          <p className="description">
            ใช้เมื่อต้องการคืนของที่ไม่มีใบเบิกอ้างอิง ใบคืนของจะถูกส่งให้ผู้อนุมัติพิจารณาก่อน เมื่ออนุมัติแล้วจึงส่งต่อให้คลังตรวจรับ สต็อกจะเพิ่มเมื่อคลังรับคืนจริงเท่านั้น
          </p>
        </div>
      </div>

      {pageError && <p className="error-message" role="alert">{pageError}</p>}
      {pageMessage && <p className="message" role="status">{pageMessage}</p>}
      {restored && <RestoredNotice onDiscard={discardRestored} disabled={submitting} />}

      {loading ? (
        <p className="empty-state">กำลังโหลดรายการสินค้า...</p>
      ) : (
        <form onSubmit={handleFormSubmit} data-step={mobile ? step : undefined} style={{ display: 'grid', gap: 16 }}>
          {mobile && (
            <ol className="cr-stepper" aria-label="ขั้นตอนการคืนของ">
              {['ข้อมูลงาน', 'เลือกวัสดุ', 'ตรวจและส่ง'].map((name, i) => (
                <li key={name} className={step > i + 1 ? 'done' : ''} aria-current={step === i + 1 ? 'step' : undefined}>
                  <b>{i + 1}</b>{name}
                </li>
              ))}
            </ol>
          )}
          <div className="form-rows cr-s1" style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            {departments.length > 1 && (
              <label className="form-row" style={{ ...label, gridColumn: '1 / -1' }}>
                <span>แผนกที่ส่งให้ผู้อนุมัติ {required}</span>
                <select style={input} value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} disabled={submitting}>
                  {departments.map((department) => (
                    <option key={department.id} value={department.id}>{department.name}</option>
                  ))}
                </select>
              </label>
            )}
            <label className="form-row" style={{ ...label, gridColumn: '1 / -1' }}>
              <span>เหตุผลในการคืนของ {required}</span>
              <input type="text" style={input} value={reason} onChange={(e) => setReason(e.target.value)} disabled={submitting} placeholder="เช่น ใช้ไม่หมด / สั่งเกิน / เบิกผิดรุ่น" />
            </label>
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
          </div>

          <div className="form-box cr-s2" style={{ ...box, display: 'grid', gap: 12 }}>
            <strong>เพิ่มรายการที่คืน</strong>
            <div className="form-row" style={label}>
              <span>ค้นหาสินค้า (พิมพ์รหัสหรือชื่อสินค้า)</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <PartSearchBox
                    parts={parts}
                    value={partSearch}
                    onChange={(text) => { setPartSearch(text); setSelectedPart(null); setScanMiss(''); }}
                    onPick={pickPart}
                    disabled={submitting}
                  />
                </div>
                {!mobile && scanButton}
              </div>
              {scanMiss && (
                <span role="note" style={{ color: '#b45309', fontWeight: 400 }}>
                  ไม่พบสินค้ารหัส {scanMiss} ในรายการสินค้า — ตรวจรหัสอีกครั้ง หรือค้นหาด้วยชื่อสินค้า
                </span>
              )}
            </div>
            {mobile ? (
              <>
                {!submitting && scanButton}
                {!submitting && (
                  <ScanButton label="สแกนหลายรายการ" continuous note={batchNote} onOpen={() => setBatchNote('')} onDetected={addScanned} />
                )}
                <div className="cr-browse">
                  <div className="form-rows" style={{ display: 'grid', gap: 12 }}>{categoryFields}</div>
                </div>
                <div className="cr-add">
                  <div className="cr-selected" aria-live="polite">
                    {selectedPart ? <><b>{selectedPart.part_code}</b> {selectedPart.part_name}</> : <span>ค้นหาแล้วกด Enter เพื่อเลือกสินค้า</span>}
                  </div>
                  {quantityField}
                  {addButton}
                </div>
              </>
            ) : (
              <>
                <div className="form-rows" style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
                  {categoryFields}
                  {quantityField}
                </div>
                <div>{addButton}</div>
              </>
            )}
          </div>

          <div className="cr-s3">
            <h4 style={{ margin: '0 0 8px' }}>รายการในใบคืนของ ({items.length})</h4>
            {items.length === 0 ? (
              <p className="empty-state">ยังไม่มีรายการ เลือกประเภทหลัก สินค้า (หรือค้นหาด้วยรหัส/ชื่อ) และจำนวน แล้วกด “เพิ่มลงใบคืนของ”</p>
            ) : (
              <div className="table-wrap">
                <table className="parts-table stack-table cr-list">
                  <thead>
                    <tr>
                      <th>ลำดับ</th><th>รหัสวัสดุ</th><th>รายละเอียดวัสดุ</th><th>จำนวนคืน</th><th>หน่วย</th><th>หมายเหตุ</th><th />
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((row, index) => (
                      <tr key={row.part.id} className={openRows[row.part.id] || row.extra || row.note ? 'cr-open' : undefined}>
                        <td data-label="ลำดับ">{index + 1}</td>
                        <td data-label="รหัสวัสดุ">{row.part.part_code}</td>
                        <td data-label="รายละเอียดวัสดุ" style={{ minWidth: 180 }}>{row.part.part_name}</td>
                        <td data-label="จำนวนคืน">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.quantity}
                            onChange={(e) => updateItem(row.part.id, { quantity: sanitizeQuantity(e.target.value) })}
                            disabled={submitting}
                            style={{ ...input, width: 90, minHeight: 36, padding: 8 }}
                            aria-label={`จำนวนคืน ${row.part.part_code}`}
                          />
                        </td>
                        <td data-label="หน่วย">{row.part.unit || '—'}</td>
                        <td data-label="หมายเหตุ" className="cr-opt">
                          <input
                            type="text"
                            value={row.note}
                            onChange={(e) => updateItem(row.part.id, { note: e.target.value })}
                            disabled={submitting}
                            style={{ ...input, minWidth: 130, minHeight: 36, padding: 8 }}
                            aria-label={`หมายเหตุ ${row.part.part_code}`}
                            placeholder="หมายเหตุ"
                          />
                        </td>
                        <td className="cr-act">
                          <button type="button" className="cr-more" aria-expanded={Boolean(openRows[row.part.id] || row.extra || row.note)} onClick={() => setOpenRows((c) => ({ ...c, [row.part.id]: !c[row.part.id] }))}>
                            ＋ หมายเหตุ
                          </button>
                          <button type="button" className="text-action" onClick={() => removeItem(row.part.id)} disabled={submitting}>ลบ</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {PHOTO_ATTACH_ENABLED && (
            <div className="cr-s3" style={{ display: 'grid', gap: 6 }}>
              <strong>แนบรูปวัสดุที่คืน (ไม่บังคับ)</strong>
              <PhotoAttach value={photos} onChange={setPhotos} disabled={submitting} />
            </div>
          )}

          <div className={mobile ? 'cr-actions' : undefined} style={mobile ? undefined : { display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {mobile && step < 3 && (
              <>
                <p className="cr-status">{stepMissing.length ? `ยังต้องกรอก: ${stepMissing.join(', ')}` : step === 2 ? `เลือกแล้ว ${items.length} รายการ` : 'กรอกครบแล้ว'}</p>
                <button key="next" type="button" className="btn btn-primary" disabled={stepMissing.length > 0} onClick={() => goStep(step + 1)}>ถัดไป</button>
              </>
            )}
            {mobile && step > 1 && (
              <button key="prev" type="button" className="refresh-button cr-prev" disabled={submitting} onClick={() => goStep(step - 1)}>ขั้นก่อนหน้า</button>
            )}
            {mobile && step === 3 && (
              <p className={pageError ? 'cr-status cr-warn' : 'cr-status'}>
                {pageError || (missing.length ? `ยังต้องกรอก: ${missing.join(', ')}` : `พร้อมส่ง ${items.length} รายการ`)}
              </p>
            )}
            <button className="btn btn-primary" type="submit" disabled={submitting || !departmentsReady || items.length === 0}>
              {submitting ? 'กำลังส่งใบคืนของ...' : !departmentsReady ? 'กำลังโหลดแผนก...' : 'ส่งใบคืนของให้ผู้อนุมัติ'}
            </button>
            <button
              type="button"
              className="refresh-button"
              onClick={resetForm}
              disabled={submitting || (items.length === 0 && !reason && !jobName && !jobNo && !customerName && photos.length === 0)}
            >
              ล้างแบบฟอร์ม
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
