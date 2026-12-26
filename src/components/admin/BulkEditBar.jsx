import { useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { ROLE_OPTIONS } from '../../lib/admin/userHelpers.js';
import { BULK_ACTIONS, skipReason, applyBulk, personKey } from '../../lib/admin/peopleBulk.js';

export default function BulkEditBar({ rows, selected, setSelected, departments, currentUserId, getUserRoles, onDone }) {
  const [action, setAction] = useState('addDept');
  const [value, setValue] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  // ทำเฉพาะคนที่เลือกและยังแสดงอยู่บนจอ
  const chosen = rows.filter((p) => selected.has(personKey(p)));
  const targets = chosen.filter((p) => !skipReason(p, action, value, { currentUserId, getUserRoles }));
  const options = action === 'role'
    ? ROLE_OPTIONS.filter((o) => o.value !== 'admin')
    : departments.filter((d) => d.is_active !== false).map((d) => ({ value: String(d.id), label: d.name }));

  async function handleApply() {
    setBusy(true);
    const { done, failed } = await applyBulk(supabase, targets, action, value, getUserRoles);
    setBusy(false);
    setSelected(new Set());
    onDone(`แก้ไขสำเร็จ ${done} คน${failed.length ? ` ไม่สำเร็จ ${failed.length} คน: ${failed.join(' | ')}` : ''}`);
  }

  return (
    <div className="admin-users-quick admin-users-bulk">
      <label className="row-check">
        <input type="checkbox" disabled={busy || !rows.length}
          checked={rows.length > 0 && chosen.length === rows.length}
          onChange={(e) => { setConfirming(false); setSelected(new Set(e.target.checked ? rows.map(personKey) : [])); }} />
        เลือกทั้งหมด (เลือกแล้ว {chosen.length} คน)
      </label>
      {chosen.length > 0 && (
        <>
          <select className="search-input" aria-label="สิ่งที่ต้องการแก้" value={action} disabled={busy}
            onChange={(e) => { setAction(e.target.value); setValue(''); setConfirming(false); }}>
            {BULK_ACTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select className="search-input" aria-label="ค่าใหม่" value={value} disabled={busy}
            onChange={(e) => { setValue(e.target.value); setConfirming(false); }}>
            <option value="">-- เลือก --</option>
            {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          {!confirming ? (
            <button type="button" disabled={!value || !targets.length} onClick={() => setConfirming(true)}>ดำเนินการ</button>
          ) : (
            <>
              <span>จะแก้ {targets.length} คน ข้าม {chosen.length - targets.length} คน</span>
              <button type="button" disabled={busy || !targets.length} onClick={handleApply}>{busy ? 'กำลังบันทึก...' : 'ยืนยัน'}</button>
              <button type="button" disabled={busy} onClick={() => setConfirming(false)}>ยกเลิก</button>
            </>
          )}
        </>
      )}
    </div>
  );
}
