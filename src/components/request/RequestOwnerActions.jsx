import Icon from '../common/Icon.jsx';
import { useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import ReasonSheet from '../common/ReasonSheet.jsx';

// ใบเบิกที่ผู้ขอแก้ไข/ยกเลิกเองได้ = ยังไม่ผ่านการอนุมัติจากใครเลย
// (ฝั่งฐานข้อมูลตรวจซ้ำอีกครั้งใน update_stock_request / cancel_stock_request)
export const OWNER_EDITABLE_REQUEST_STATUSES = ['draft', 'pending_department', 'pending_approval'];

const input = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '9px 11px',
  border: '1px solid #cbd5e1',
  borderRadius: 8,
  font: 'inherit',
  background: '#fff',
};
const box = { display: 'grid', gap: 12, padding: 14, border: '1px solid #bfdbfe', borderRadius: 10, background: '#f8fafc' };
const fieldLabel = { display: 'grid', gap: 5, fontSize: 13, fontWeight: 600, color: '#334155' };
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
  if (!/^\d+(\.\d{1,2})?$/.test(String(text).trim())) return null;
  const number = Math.round(Number(text) * 100) / 100;
  return number > 0 ? number : null;
}

function errorText(error) {
  return error?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่';
}

const JOB_FIELDS = [
  ['job_name', 'ชื่องาน'],
  ['job_no', 'เลขที่งาน'],
  ['customer_name', 'ชื่อลูกค้า'],
  ['other_reason', 'เหตุผลอื่นๆ'],
];

/* =========================
   ใบเบิก: แก้ไข / ยกเลิก
========================= */
export function RequestOwnerActions({ request, items = [], currentUserId, onDone, onError }) {
  const [mode, setMode] = useState(''); // '' | 'edit'
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState(null); // แถวเต็มของใบเบิก (ไว้อ่านข้อมูลงาน)
  const [jobValues, setJobValues] = useState({});
  const [rows, setRows] = useState([]);
  const [localError, setLocalError] = useState('');
  const [askingCancel, setAskingCancel] = useState(false); // มือถือ: แผงกรอกเหตุผลยกเลิก

  const isOwner = currentUserId && request.requester_id === currentUserId;
  const editable = OWNER_EDITABLE_REQUEST_STATUSES.includes(request.status);
  if (!isOwner || !editable) return null;

  async function openEdit() {
    setLocalError('');
    setBusy(true);
    try {
      const { data, error } = await supabase
        .from('stock_requests')
        .select('*')
        .eq('id', request.id)
        .maybeSingle();
      if (error) throw error;

      setJob(data || {});
      setJobValues(
        Object.fromEntries(JOB_FIELDS.map(([key]) => [key, data?.[key] ?? '']))
      );
      setRows(
        items.map((item) => ({
          id: item.id,
          part_id: item.part_id,
          label: `${item.part?.part_code || ''} ${item.part?.part_name || ''}`.trim(),
          unit: item.part?.unit || '',
          quantity: String(item.quantity_requested ?? ''),
          note: item.note || '',
          keep: true,
        }))
      );
      setMode('edit');
    } catch (error) {
      console.error('Open edit request error:', error);
      setLocalError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  const patchRow = (id, patch) =>
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));

  async function save() {
    if (busy) return;
    setLocalError('');

    const kept = rows.filter((row) => row.keep);
    if (kept.length === 0) return setLocalError('ต้องมีรายการวัสดุอย่างน้อย 1 รายการ (หากไม่ต้องการแล้วให้ยกเลิกใบเบิก)');

    const payload = [];
    for (const row of kept) {
      const quantity = parseQuantity(row.quantity);
      if (quantity === null) {
        return setLocalError(`จำนวนของ ${row.label || 'รายการ'} ต้องเป็นตัวเลขมากกว่า 0 (ทศนิยมไม่เกิน 2 ตำแหน่ง)`);
      }
      payload.push({
        id: row.id,
        part_id: row.part_id,
        quantity_requested: quantity,
        note: row.note.trim() || null,
      });
    }

    for (const [key, text] of JOB_FIELDS) {
      if (key !== 'other_reason' && job && key in job && !String(jobValues[key]).trim()) {
        return setLocalError(`กรุณาระบุ${text}`);
      }
    }

    if (!window.confirm(`ยืนยันบันทึกการแก้ไขใบเบิก ${request.request_no} ใช่หรือไม่?`)) return;

    setBusy(true);
    try {
      const { error } = await supabase.rpc('update_stock_request', {
        p_request_id: request.id,
        p_job_name: String(jobValues.job_name ?? '').trim() || null,
        p_job_no: String(jobValues.job_no ?? '').trim() || null,
        p_customer_name: String(jobValues.customer_name ?? '').trim() || null,
        p_other_reason: String(jobValues.other_reason ?? '').trim() || null,
        p_items: payload,
      });
      if (error) throw error;
      setMode('');
      onDone?.(`แก้ไขใบเบิก ${request.request_no} สำเร็จ`);
    } catch (error) {
      console.error('Update stock request error:', error);
      setLocalError(errorText(error));
      onError?.(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (busy) return;
    if (window.matchMedia?.('(max-width: 768px)').matches) { setAskingCancel(true); return; }
    const reason = window.prompt(`ระบุเหตุผลในการยกเลิกใบเบิก ${request.request_no} (ไม่บังคับ):`, '');
    if (reason === null) return;
    if (!window.confirm(`ยืนยันยกเลิกใบเบิก ${request.request_no} ใช่หรือไม่?\n\nระบบจะเก็บประวัติใบเบิกไว้ และไม่ลบข้อมูลถาวร`)) return;

    await cancelWith(reason);
  }

  async function cancelWith(reason) {
    setAskingCancel(false);
    setBusy(true);
    setLocalError('');
    try {
      const { error } = await supabase.rpc('cancel_stock_request', {
        p_request_id: request.id,
        p_reason: reason.trim() || null,
      });
      if (error) throw error;
      onDone?.(`ยกเลิกใบเบิก ${request.request_no} สำเร็จ`);
    } catch (error) {
      console.error('Cancel stock request error:', error);
      setLocalError(errorText(error));
      onError?.(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function submitDraft() {
    if (busy) return;
    if (!window.confirm(`ยืนยันส่งฉบับร่าง ${request.request_no} เพื่อขออนุมัติใช่หรือไม่?\nการส่งใบเบิกจะยังไม่ตัดสต็อก`)) return;

    setBusy(true);
    setLocalError('');
    try {
      const { error } = await supabase.rpc('submit_stock_request_draft', { p_request_id: request.id });
      if (error) throw error;
      onDone?.(`ส่งใบเบิก ${request.request_no} เพื่อขออนุมัติสำเร็จ (รอหัวหน้าแผนกอนุมัติ)`);
    } catch (error) {
      console.error('Submit stock request draft error:', error);
      setLocalError(errorText(error));
      onError?.(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {request.status === 'draft' && mode !== 'edit' && (
          <button className="btn btn-primary"
      type="button"
      onClick={submitDraft}
      disabled={busy} >
            ส่งฉบับร่างเพื่อขออนุมัติ
          </button>
        )}
        {mode !== 'edit' && (
          <button type="button" className="refresh-button" onClick={openEdit} disabled={busy}>
            <Icon name="edit" size={16} /> แก้ไขใบเบิก
          </button>
        )}
        <button className="btn btn-danger" type="button" onClick={cancel} disabled={busy}>
          <Icon name="trash" size={16} /> ยกเลิกใบเบิก
        </button>
      </div>

      {localError && <p className="error-message" role="alert">{localError}</p>}

      {askingCancel && (
        <ReasonSheet
          title={`ยกเลิกใบเบิก ${request.request_no}`}
          message="ระบบจะเก็บประวัติใบเบิกไว้ และไม่ลบข้อมูลถาวร"
          suggestions={['สร้างผิดหรือซ้ำ', 'ไม่ต้องใช้แล้ว']}
          confirmLabel="ยืนยันยกเลิกใบเบิก"
          onConfirm={cancelWith}
          onClose={() => setAskingCancel(false)}
        />
      )}

      {mode === 'edit' && (
        <div style={box}>
          <strong>แก้ไขใบเบิก {request.request_no}</strong>
          <p className="description" style={{ margin: 0 }}>
            {request.status === 'draft'
              ? 'ฉบับร่างจะยังไม่ถูกส่งขออนุมัติ จนกว่าจะกด "ส่งฉบับร่างเพื่อขออนุมัติ" (ต้องระบุชื่องาน เลขที่งาน และชื่อลูกค้าให้ครบก่อนส่ง)'
              : 'แก้ไขได้จนกว่าจะมีผู้อนุมัติ หลังบันทึกใบเบิกจะกลับไปรอหัวหน้าแผนกอนุมัติตามขั้นตอนเดิม'}
          </p>

          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            {JOB_FIELDS.filter(([key]) => job && key in job).map(([key, text]) => (
              <label key={key} style={fieldLabel}>
                <span>{text}</span>
                <input
                  type="text"
                  style={input}
                  value={jobValues[key] ?? ''}
                  onChange={(e) => setJobValues((current) => ({ ...current, [key]: e.target.value }))}
                  disabled={busy}
                />
              </label>
            ))}
          </div>

          <div className="table-wrap">
            <table className="parts-table stack-table"> <thead> <tr> <th>วัสดุ</th>
                  <th>จำนวนเบิก</th>
                  <th>หน่วย</th>
                  <th>หมายเหตุ</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} style={{ opacity: row.keep ? 1 : 0.45 }}>
                    <td data-label="วัสดุ" style={{ minWidth: 180 }}>{row.label || '—'}</td> <td data-label="จำนวนเบิก"> <input type="text" inputMode="decimal"
                        style={{ ...input, width: 90, padding: 8 }}
                        value={row.quantity}
                        onChange={(e) => patchRow(row.id, { quantity: sanitizeQuantity(e.target.value) })}
                        disabled={busy || !row.keep}
                        aria-label={`จำนวนเบิก ${row.label}`}
                      />
                    </td>
                    <td data-label="หน่วย">{row.unit || '—'}</td> <td data-label="หมายเหตุ"> <input type="text" style={{ ...input, minWidth: 130, padding: 8 }}
                        value={row.note}
                        onChange={(e) => patchRow(row.id, { note: e.target.value })}
                        disabled={busy || !row.keep}
                        aria-label={`หมายเหตุ ${row.label}`}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="text-action"
                        onClick={() => patchRow(row.id, { keep: !row.keep })}
                        disabled={busy}
                      >
                        {row.keep ? 'ลบ' : 'กู้คืน'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn btn-primary"
       type="button"
       onClick={save}
       disabled={busy} >
              {busy ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
            </button>
            <button type="button" className="btn btn-neutral" onClick={() => setMode('')} disabled={busy}>
              ยกเลิกการแก้ไข
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
