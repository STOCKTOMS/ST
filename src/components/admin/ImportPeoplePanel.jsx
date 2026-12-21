import { useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { exportRowsToXlsx, readXlsxRows } from '../../lib/export/excel.js';
import { IMPORT_HEADER, planImport, insertEmployees } from '../../lib/admin/peopleImport.js';

export default function ImportPeoplePanel({ people, departments, onDone }) {
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(task) {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  function handleFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPlan(null);
    run(async () => setPlan(planImport(await readXlsxRows(file), { people, departments })));
  }

  const handleConfirm = () => run(async () => {
    const warning = await insertEmployees(supabase, plan.ready);
    // หน้าแม่เก็บข้อความไว้ เพราะการโหลดใหม่จะถอดแผงนี้ออกชั่วคราว
    onDone(warning || `เพิ่มพนักงาน ${plan.ready.length} คนเข้าทะเบียนแล้ว`);
  });

  return (
    <details>
      <summary>นำเข้าพนักงานใหม่จาก Excel</summary>
      <p className="description">
        เพิ่มเฉพาะรหัสพนักงานที่ยังไม่มีในระบบ ยังไม่สร้างบัญชี Login และควรจัดช่องรหัสพนักงานเป็นข้อความเพื่อไม่ให้เลข 0 หาย
      </p>
      <button type="button" className="refresh-button" disabled={busy}
        onClick={() => run(() => exportRowsToXlsx('แบบฟอร์มนำเข้าพนักงาน', 'นำเข้า', [IMPORT_HEADER]))}>
        ดาวน์โหลดแบบฟอร์ม
      </button>{' '}
      <input type="file" accept=".xlsx" aria-label="เลือกไฟล์ Excel" disabled={busy} onChange={handleFile} />
      {error && <p className="error-message">{error}</p>}
      {plan && (
        <>
          <p>พร้อมเพิ่ม {plan.ready.length} คน ข้าม {plan.skipped.length} แถว</p>
          <ul>
            {plan.ready.slice(0, 10).map((e) => <li key={e.employee_code}>{e.employee_code} {e.full_name}</li>)}
            {plan.ready.length > 10 && <li>และอีก {plan.ready.length - 10} คน</li>}
            {plan.skipped.slice(0, 10).map((s) => <li key={s.line} className="error-message">แถว {s.line}: {s.reason}</li>)}
          </ul>
          <button type="button" className="refresh-button" disabled={busy || !plan.ready.length} onClick={handleConfirm}>
            {busy ? 'กำลังบันทึก...' : `ยืนยันเพิ่ม ${plan.ready.length} คน`}
          </button>
        </>
      )}
    </details>
  );
}
