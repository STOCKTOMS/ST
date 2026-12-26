// ปุ่ม "ติดตั้งแอปบนมือถือ" ในเมนู "ของฉัน" (Android ติดตั้งได้ทันที ; iPhone แสดงวิธีทำ)
import { useState } from 'react';
import Icon from '../common/Icon.jsx';

// เบราว์เซอร์ส่งเหตุการณ์นี้ครั้งเดียวตอนเปิดเว็บ จึงต้องเก็บไว้ก่อนผู้ใช้เปิดเมนู
let deferred = null;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferred = event;
});
window.addEventListener('appinstalled', () => { deferred = null; });

export default function InstallApp() {
  const [help, setHelp] = useState(false);
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const ios = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  if (installed || (!deferred && !ios)) return null;

  const install = async () => {
    if (!deferred) { setHelp(true); return; }
    const event = deferred;
    deferred = null; // ใช้ได้ครั้งเดียว
    await event.prompt();
  };

  return (
    <div className="mobile-list" style={{ marginTop: 12 }}>
      <button type="button" onClick={install}>
        <Icon name="download" size={22} />
        <span>ติดตั้งแอปบนมือถือ</span>
      </button>
      {help && <p role="status" style={{ padding: '10px 16px', fontSize: 14 }}>เปิดเว็บนี้ใน Safari กดปุ่มแชร์ แล้วเลือก “เพิ่มไปยังหน้าจอโฮม”</p>}
    </div>
  );
}
