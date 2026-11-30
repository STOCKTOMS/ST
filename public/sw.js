/* TOMS STOCK service worker
 * ทำหน้าที่เดียว: รับ Web Push แล้วแสดงการแจ้งเตือน (ไม่ cache ไฟล์ใด ๆ เพื่อไม่ให้หน้าเว็บค้างเวอร์ชันเก่า)
 * รูปแบบ payload ที่คาดหวังจาก Edge Function push-send: { "title": "...", "body": "...", "url": "/approvals" }
 * ถ้า push-send ของคุณส่งรูปแบบอื่น ให้แก้ฟังก์ชัน parsePayload ด้านล่าง
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

function parsePayload(event) {
  try {
    return event.data ? event.data.json() : {};
  } catch {
    return { body: event.data ? event.data.text() : '' };
  }
}

self.addEventListener('push', (event) => {
  const data = parsePayload(event);
  event.waitUntil(
    self.registration.showNotification(data.title || 'TOMS STOCK', {
      body: data.body || '',
      icon: '/pwa-192.png',
      badge: '/pwa-192.png',
      data: { url: data.url || '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if (client.url === target && 'focus' in client) return client.focus();
      }
      return self.clients.openWindow(target);
    })
  );
});
