import { useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';

const FIELDS = { employee_code: 'รหัสพนักงาน', full_name: 'ชื่อ', username: 'Username', department_id: 'แผนก',
  position: 'ตำแหน่ง', role: 'บทบาท', is_active: 'สถานะใช้งาน' };
const ACTIONS = { INSERT: 'เพิ่ม', UPDATE: 'แก้ไข', DELETE: 'ลบ' };

export default function UserHistoryPanel({ people, getDepartmentName }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  async function load() {
    setError('');
    const { data, error: loadError } = await supabase.from('user_change_log')
      .select('*').order('changed_at', { ascending: false }).limit(100);
    if (loadError) setError(`โหลดประวัติไม่สำเร็จ (ต้องรันไฟล์ SQL 20261221_user_change_log ใน Supabase ก่อน): ${loadError.message}`);
    else setRows(data || []);
  }

  const show = (key, v) => {
    if (v === null || v === undefined || v === '') return '-';
    if (key === 'department_id') return getDepartmentName(v);
    if (key === 'is_active') return v ? 'เปิด' : 'ปิด';
    return String(v);
  };
  const actor = (id) => {
    if (!id) return 'ระบบ';
    return people.find((p) => p.user_id === id)?.full_name || 'ไม่ทราบชื่อ';
  };

  return (
    <details onToggle={(event) => { if (event.currentTarget.open) load(); }}>
      <summary>ประวัติการแก้ไขผู้ใช้ (100 รายการล่าสุด)</summary>
      {error && <p className="error-message">{error}</p>}
      {rows?.length === 0 && <p className="description">ยังไม่มีประวัติ</p>}
      <ul>
        {(rows || []).map((row) => (
          <li key={row.id}>
            {new Date(row.changed_at).toLocaleString('th-TH')} · {actor(row.actor_id)} {ACTIONS[row.action] || row.action}{' '}
            {row.target_name || '-'}:{' '}
            {Object.entries(row.changes || {}).map(([key, [from, to]]) => `${FIELDS[key] || key} ${show(key, from)} → ${show(key, to)}`).join(', ')}
          </li>
        ))}
      </ul>
    </details>
  );
}
