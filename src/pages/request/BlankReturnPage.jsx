import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { loadAllActiveParts } from '../../lib/stock/parts.js';
import { BLANK_RETURN_STATUS } from '../../lib/stock/blankReturn.js';
import PartSearchBox from '../../components/stock/PartSearchBox.jsx';
import { ScanButton } from '../../components/stock/BarcodeScanner.jsx';
import Icon from '../../components/common/Icon.jsx';
import { exportBlankReturnPdf } from '../../lib/export/exportPdfLazy.js';
import { exportBlankReturnXlsx } from '../../lib/export/exportForms.js';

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
const dateText = (v) => (v ? new Date(v).toLocaleString('th-TH') : '—');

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
  const [submitting, setSubmitting] = useState(false);
  const [pageError, setPageError] = useState('');
  const [pageMessage, setPageMessage] = useState('');
  const [mine, setMine] = useState([]);
  const [busyId, setBusyId] = useState('');
  const [exportingId, setExportingId] = useState('');
  const submittingRef = useRef(false);

  const loadMine = useCallback(async () => {
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth?.user?.id;
    if (!uid) return;
    const { data, error } = await supabase
      .from('blank_return_slips')
      .select('id, slip_no, reason, status, created_at, decision_note, approval_note, items:blank_return_slip_items(quantity, note, part:parts(part_code, part_name, unit))')
      .eq('created_by', uid)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) {
      console.warn('Load blank return slips failed:', error);
      setPageError(`โหลดรายการใบคืนของเปล่าไม่สำเร็จ: ${errorText(error)} (ถ้ายังไม่ได้รัน migration 20261209_blank_return_slips.sql ให้รันก่อน)`);
      return;
    }
    setMine(data ?? []);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const list = await loadAllActiveParts();
        if (active) setParts(list);
      } catch (error) {
        if (active) setPageError(`โหลดรายการสินค้าไม่สำเร็จ: ${errorText(error)}`);
      } finally {
        if (active) setLoading(false);
      }
      if (active) loadMine();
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
          setDepartmentId((profile.data?.department_id && list.find((d) => d.id === profile.data.department_id)?.id) || list[0].id);
        }
      } catch (error) {
        console.warn('Load departments for blank return failed:', error);
      }
    })();
    return () => { active = false; };
  }, [loadMine]);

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
    setSelectedPart(part);
    setCategory(categoryOf(part));
    setPartSearch(`${part.part_code} — ${part.part_name}`);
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
            ? { ...row, quantity: String(Math.round((Number(row.quantity) + quantity) * 100) / 100) }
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
  }

  async function submit(event) {
    event.preventDefault();
    if (submittingRef.current) return;
    setPageError('');
    setPageMessage('');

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
      setPageMessage(`ส่งใบคืนของเปล่า เลขที่ ${result?.out_slip_no || '—'} ให้ผู้อนุมัติพิจารณาแล้ว — เมื่ออนุมัติจะส่งต่อให้คลังตรวจรับ และสต็อกจะเพิ่มเมื่อคลังรับคืน`);
      resetForm();
      await loadMine();
    } catch (error) {
      console.error('Create blank return error:', error);
      setPageError(errorText(error));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function exportSlip(slip, kind) {
    if (exportingId) return;
    setExportingId(slip.id);
    setPageError('');
    try {
      if (kind === 'pdf') await exportBlankReturnPdf({ slipId: slip.id });
      else await exportBlankReturnXlsx({ slipId: slip.id });
    } catch (error) {
      console.error('Export blank return error:', error);
      setPageError(`ดาวน์โหลด${kind === 'pdf' ? ' PDF' : ' Excel'} ไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      setExportingId('');
    }
  }

  async function cancelSlip(slip) {
    if (busyId) return;
    if (!window.confirm(`ยกเลิกใบคืนของเปล่า ${slip.slip_no} ใช่หรือไม่?`)) return;
    setBusyId(slip.id);
    setPageError('');
    setPageMessage('');
    try {
      const { error } = await supabase.rpc('cancel_blank_return', { p_slip_id: slip.id });
      if (error) throw error;
      setPageMessage(`ยกเลิกใบ ${slip.slip_no} แล้ว`);
      await loadMine();
    } catch (error) {
      setPageError(errorText(error));
    } finally {
      setBusyId('');
    }
  }

  return (
    <section className="parts-panel" style={{ padding: 20 }}>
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

      {loading ? (
        <p className="empty-state">กำลังโหลดรายการสินค้า...</p>
      ) : (
        <form onSubmit={submit} style={{ display: 'grid', gap: 16 }}>
          <div className="form-rows" style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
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

          <div className="form-box" style={{ ...box, display: 'grid', gap: 12 }}>
            <strong>เพิ่มรายการที่คืน</strong>
            <div className="form-row" style={label}>
              <span>ค้นหาสินค้า (พิมพ์รหัสหรือชื่อสินค้า)</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <PartSearchBox
                    parts={parts}
                    value={partSearch}
                    onChange={(text) => { setPartSearch(text); setSelectedPart(null); }}
                    onPick={pickPart}
                    disabled={submitting}
                  />
                </div>
                <ScanButton
                  onDetected={(code) => {
                    const found = parts.find((p) => String(p.part_code).toLowerCase() === String(code).trim().toLowerCase());
                    if (found) pickPart(found);
                    else setPartSearch(String(code));
                  }}
                />
              </div>
            </div>
            <div className="form-rows" style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
              <label className="form-row" style={label}>
                <span>1) ประเภทหลัก</span>
                <select style={input} value={category} onChange={(e) => pickCategory(e.target.value)} disabled={submitting}>
                  <option value="">— เลือกประเภทหลัก —</option>
                  {categories.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              </label>
              <label className="form-row" style={label}>
                <span>2) รายการสินค้า</span>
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
              <label className="form-row" style={label}>
                <span>3) จำนวนที่คืน {selectedPart?.unit ? `(${selectedPart.unit})` : ''}</span>
                <input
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
            </div>
            <div>
              <button type="button" className="refresh-button" onClick={addItem} disabled={!canAdd}>
                <Icon name="plus" size={16} /> เพิ่มลงใบคืนของ
              </button>
            </div>
          </div>

          <div>
            <h4 style={{ margin: '0 0 8px' }}>รายการในใบคืนของ ({items.length})</h4>
            {items.length === 0 ? (
              <p className="empty-state">ยังไม่มีรายการ เลือกประเภทหลัก สินค้า (หรือค้นหาด้วยรหัส/ชื่อ) และจำนวน แล้วกด “เพิ่มลงใบคืนของ”</p>
            ) : (
              <div className="table-wrap">
                <table className="parts-table">
                  <thead>
                    <tr>
                      <th>ลำดับ</th><th>รหัสวัสดุ</th><th>รายละเอียดวัสดุ</th><th>จำนวนคืน</th><th>หน่วย</th><th>หมายเหตุ</th><th />
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((row, index) => (
                      <tr key={row.part.id}>
                        <td>{index + 1}</td>
                        <td>{row.part.part_code}</td>
                        <td style={{ minWidth: 180 }}>{row.part.part_name}</td>
                        <td>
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
                        <td>{row.part.unit || '—'}</td>
                        <td>
                          <input
                            type="text"
                            value={row.note}
                            onChange={(e) => updateItem(row.part.id, { note: e.target.value })}
                            disabled={submitting}
                            style={{ ...input, minWidth: 130, minHeight: 36, padding: 8 }}
                            aria-label={`หมายเหตุ ${row.part.part_code}`}
                          />
                        </td>
                        <td>
                          <button type="button" className="text-action" onClick={() => removeItem(row.part.id)} disabled={submitting}>ลบ</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn btn-primary" type="submit" disabled={submitting || items.length === 0}>
              {submitting ? 'กำลังส่งใบคืนของ...' : 'ส่งใบคืนของให้ผู้อนุมัติ'}
            </button>
            <button
              type="button"
              className="refresh-button"
              onClick={resetForm}
              disabled={submitting || (items.length === 0 && !reason && !jobName && !jobNo && !customerName)}
            >
              ล้างแบบฟอร์ม
            </button>
          </div>
        </form>
      )}

      <div style={{ marginTop: 28 }}>
        <div className="history-section-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
          <h4 style={{ margin: 0 }}>ใบคืนของเปล่าของฉัน</h4>
          <button type="button" className="refresh-button btn-sm" onClick={loadMine} disabled={Boolean(busyId)}>รีเฟรช</button>
        </div>
        {mine.length === 0 ? (
          <p className="empty-state">ยังไม่มีใบคืนของเปล่า</p>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {mine.map((slip) => {
              const st = BLANK_RETURN_STATUS[slip.status] || { label: slip.status, colors: ['#f1f5f9', '#475569'] };
              return (
                <div key={slip.id} style={{ ...box, display: 'grid', gap: 6 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
                    <strong>{slip.slip_no}</strong>
                    <span className="request-status-pill" style={{ background: st.colors[0], color: st.colors[1] }}>{st.label}</span>
                  </div>
                  <small style={{ color: '#667487' }}>{dateText(slip.created_at)} · เหตุผล: {slip.reason}</small>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                    {(slip.items ?? []).map((it, i) => (
                      <li key={i}>{it.part?.part_code} {it.part?.part_name}: {numberText(it.quantity)} {it.part?.unit || ''}{it.note ? ` (${it.note})` : ''}</li>
                    ))}
                  </ul>
                  {slip.approval_note && <small style={{ color: '#667487' }}>ความเห็นผู้อนุมัติ: {slip.approval_note}</small>}
                  {slip.decision_note && <small style={{ color: '#667487' }}>หมายเหตุจากคลัง: {slip.decision_note}</small>}
                  {['pending_approval', 'pending', 'received'].includes(slip.status) && (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" className="refresh-button btn-sm" onClick={() => exportSlip(slip, 'pdf')} disabled={Boolean(exportingId)}>
                        {exportingId === slip.id ? 'กำลังสร้างไฟล์...' : <><Icon name="download" size={14} /> ดาวน์โหลด PDF</>}
                      </button>
                      <button type="button" className="refresh-button btn-sm" onClick={() => exportSlip(slip, 'xlsx')} disabled={Boolean(exportingId)}>
                        <Icon name="download" size={14} /> ดาวน์โหลด Excel
                      </button>
                    </div>
                  )}
                  {(slip.status === 'pending_approval' || slip.status === 'pending') && (
                    <div>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => cancelSlip(slip)} disabled={Boolean(busyId)}>
                        ยกเลิกใบนี้
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
