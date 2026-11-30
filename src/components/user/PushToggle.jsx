import { useEffect, useState } from 'react';
import { disablePush, enablePush, getPushState } from '../../lib/notify/push.js';

/** สวิตช์เปิด/ปิด Push แจ้งเตือนบนเครื่องนี้ — วางในหน้า "ตั้งค่าแจ้งเตือน LINE" ได้ */
export default function PushToggle() {
  const [state, setState] = useState('loading');
  const [error, setError] = useState('');
  useEffect(() => { getPushState().then(setState).catch(() => setState('unsupported')); }, []);

  async function toggle() {
    setError('');
    try {
      if (state === 'on') await disablePush(); else await enablePush();
      setState(await getPushState());
    } catch (e) { setError(e?.message || String(e)); }
  }

  if (state === 'unsupported') return <p style={{ fontSize: 13, color: '#667487' }}>อุปกรณ์นี้ยังไม่รองรับ Push (บน iPhone ต้อง “เพิ่มไปยังหน้าจอโฮม” ก่อน แล้วเปิดจากไอคอน)</p>;
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <b>แจ้งเตือนบนอุปกรณ์นี้ (Push)</b>
      <span style={{ fontSize: 13, color: '#667487' }}>รับแจ้งเตือนใบเบิก/อนุมัติ/จ่ายของ แม้ปิดหน้าเว็บอยู่ ไม่ต้องพึ่ง LINE อย่างเดียว</span>
      <button type="button" className="refresh-button" disabled={state === 'loading' || state === 'denied'} onClick={toggle}>
        {state === 'on' ? 'ปิดการแจ้งเตือนบนเครื่องนี้' : state === 'denied' ? 'ถูกบล็อกในเบราว์เซอร์ (ไปเปิดในการตั้งค่าเว็บไซต์)' : 'เปิดการแจ้งเตือนบนเครื่องนี้'}
      </button>
      {error && <p className="error-message" role="alert">{error}</p>}
    </div>
  );
}
