import { useSyncExternalStore } from 'react';

const subscribe = (onChange) => {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
};

/** แถบเตือนเมื่อเครื่องไม่มีการเชื่อมต่อ (navigator.onLine = false) หายเองเมื่อต่อได้ */
export default function OfflineBanner() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  if (online) return null;
  return (
    <div role="alert" style={{ position: 'fixed', left: 12, right: 12, bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))', zIndex: 10000, padding: '12px 16px', borderRadius: 10, background: '#b91c1c', color: '#fff', textAlign: 'center' }}>
      ไม่มีการเชื่อมต่ออินเทอร์เน็ต กรุณารอให้เน็ตกลับมาก่อนบันทึกข้อมูล
    </div>
  );
}
