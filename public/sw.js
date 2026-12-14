/* TOMS STOCK service worker
 * หน้าที่ 1: รับ Web Push แล้วแสดงการแจ้งเตือน
 * หน้าที่ 2: แคชเฉพาะไฟล์ที่ไม่เปลี่ยนเนื้อหา (/assets/* ที่ชื่อมี hash และ /fonts/*) เพื่อให้เปิดครั้งต่อไปเร็วและใช้เน็ตน้อย
 *            ไม่แคชหน้า HTML และไม่แคชคำขอไป Supabase เพื่อไม่ให้หน้าเว็บค้างเวอร์ชันเก่า
 * รูปแบบ payload ที่คาดหวังจาก Edge Function push-send: { "title": "...", "body": "...", "url": "/approvals" }
 * ถ้า push-send ของคุณส่งรูปแบบอื่น ให้แก้ฟังก์ชัน parsePayload ด้านล่าง
 */
const ASSET_CACHE = 'toms-assets-v1';
const ASSET_CACHE_MAX = 150; // จำนวนไฟล์สูงสุดในแคช (ไฟล์เก่าจากเวอร์ชันก่อน ๆ ถูกลบก่อน)

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      // ลบแคชชื่อเก่า (ถ้าเปลี่ยนเลขเวอร์ชัน ASSET_CACHE ในอนาคต)
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith('toms-assets-') && n !== ASSET_CACHE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })()
  )
);

async function trimCache(cache) {
  const keys = await cache.keys();
  const extra = keys.length - ASSET_CACHE_MAX;
  for (let i = 0; i < extra; i += 1) await cache.delete(keys[i]); // keys() เรียงตามลำดับที่เก็บ = เก่าสุดก่อน
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith('/assets/') && !url.pathname.startsWith('/fonts/')) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(ASSET_CACHE);
      const hit = await cache.match(request);
      if (hit) return hit;
      const response = await fetch(request);
      // เก็บเฉพาะไฟล์ที่ได้จริง (ไม่เก็บหน้า HTML ที่เซิร์ฟเวอร์ส่งกลับแทนไฟล์ที่หาย)
      const type = response.headers.get('content-type') || '';
      if (response.ok && response.status === 200 && !type.includes('text/html')) {
        event.waitUntil(cache.put(request, response.clone()).then(() => trimCache(cache)).catch(() => {}));
      }
      return response;
    })()
  );
});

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
