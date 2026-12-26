import { useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { exportRowsToXlsx } from '../../lib/export/excel.js';
import { planLogins, createLogin, canCreateLogin } from '../../lib/admin/loginBulk.js';
import { personKey } from '../../lib/admin/peopleBulk.js';

// results เก็บที่หน้าแม่ เพื่อไม่ให้รหัสผ่านหายเมื่อหน้าโหลดข้อมูลใหม่
export default function BulkLoginPanel({ rows, people, selected, setSelected, results, setResults, onFinished }) {
  const [plan, setPlan] = useState(null);
  const [progress, setProgress] = useState('');
  const [downloaded, setDownloaded] = useState(false);
  const [error, setError] = useState('');

  const targets = rows.filter((p) => selected.has(personKey(p)) && canCreateLogin(p));
  const ready = plan ? plan.filter((item) => !item.problem) : [];
  const created = results.filter((r) => r.password);

  async function handleCreate() {
    const done = [];
    for (const [index, item] of ready.entries()) {
      setProgress(`กำลังสร้าง ${index + 1}/${ready.length} ห้ามปิดหน้านี้`);
      try {
        done.push({ name: item.name, ...(await createLogin(supabase, item)) });
      } catch (err) {
        done.push({ name: item.name, username: item.username, error: err.message || String(err) });
      }
      setResults([...done]);
    }
    setProgress('');
    setPlan(null);
    setDownloaded(false);
    setSelected(new Set());
    onFinished();
  }

  async function handleDownload() {
    setError('');
    try {
      await exportRowsToXlsx('บัญชี Login ใหม่', 'บัญชีใหม่', [
        ['ชื่อ-นามสกุล', 'Username', 'รหัสผ่านชั่วคราว', 'ผลการสร้าง'],
        ...results.map((r) => [r.name, r.username, r.password || '', r.error || 'สำเร็จ']),
      ]);
      setDownloaded(true);
    } catch (err) {
      setError(`ดาวน์โหลดไม่สำเร็จ: ${err.message || err}`);
    }
  }

  if (results.length && !progress) {
    return (
      <div className="admin-user-form-panel">
        <p>สร้างบัญชีสำเร็จ {created.length} คน ไม่สำเร็จ {results.length - created.length} คน</p>
        <p className="description">รหัสผ่านแสดงครั้งเดียว ดาวน์โหลดก่อนปิด ส่งให้เจ้าของบัญชีโดยตรง แล้วลบไฟล์</p>
        {results.filter((r) => r.error).map((r) => <p key={r.username} className="error-message">{r.name}: {r.error}</p>)}
        {error && <p className="error-message">{error}</p>}
        <button type="button" className="refresh-button" onClick={handleDownload}>ดาวน์โหลดรหัสผ่าน (Excel)</button>{' '}
        <button type="button" className="refresh-button" disabled={created.length > 0 && !downloaded} onClick={() => setResults([])}>ปิด</button>
      </div>
    );
  }
  if (progress) return <p className="message">{progress}</p>;
  if (!targets.length) return null;

  return (
    <div>
      {!plan ? (
        <button type="button" className="refresh-button" onClick={() => setPlan(planLogins(targets, people))}>
          สร้างบัญชี Login ให้ {targets.length} คนที่เลือก
        </button>
      ) : (
        <div className="admin-user-form-panel">
          <p>จะสร้าง {ready.length} บัญชี ข้าม {plan.length - ready.length} คน รหัสผ่านจะสุ่มให้แต่ละคน</p>
          <ul>
            {plan.map((item) => (
              <li key={item.person.directory_id}>
                {item.name}: {item.problem ? <span className="error-message">ตั้ง Username อัตโนมัติไม่ได้ ให้สร้างทีละคน</span> : item.username}
              </li>
            ))}
          </ul>
          <button type="button" className="refresh-button" disabled={!ready.length} onClick={handleCreate}>ยืนยันสร้าง {ready.length} บัญชี</button>{' '}
          <button type="button" className="refresh-button" onClick={() => setPlan(null)}>ยกเลิก</button>
        </div>
      )}
    </div>
  );
}
