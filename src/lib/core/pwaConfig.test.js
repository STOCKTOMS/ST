import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KNOWN_PAGES } from './pageMeta.js';

const root = new URL('../../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const manifest = JSON.parse(read('public/manifest.webmanifest'));

describe('PWA manifest', () => {
  it('ไฟล์ไอคอนทุกตัวมีอยู่จริงใน public/', () => {
    const files = [...manifest.icons, ...manifest.shortcuts.flatMap((s) => s.icons || [])].map((i) => i.src);
    for (const src of files) {
      expect(existsSync(new URL(`public${src}`, root)), src).toBe(true);
    }
  });

  it('มีไอคอน maskable และ any อย่างน้อยอย่างละหนึ่ง', () => {
    const purposes = manifest.icons.map((i) => i.purpose);
    expect(purposes).toContain('any');
    expect(purposes).toContain('maskable');
  });

  it('ทางลัดชี้ไปหน้าที่แอปรู้จัก', () => {
    for (const shortcut of manifest.shortcuts) {
      const page = shortcut.url.replace(/^\//, '');
      expect(KNOWN_PAGES, shortcut.url).toContain(page);
    }
  });
});

describe('security headers (public/_headers)', () => {
  const headers = read('public/_headers');
  it.each([
    'X-Content-Type-Options: nosniff',
    'X-Frame-Options: DENY',
    'Strict-Transport-Security:',
    'Referrer-Policy:',
    "frame-ancestors 'none'",
  ])('มี %s', (needle) => {
    expect(headers).toContain(needle);
  });

  it('ใช้ skip link ชี้ไปที่ main ที่มีอยู่จริงใน App.jsx', () => {
    const app = read('src/App.jsx');
    expect(app).toContain('href="#main-content"');
    expect(app).toContain('id="main-content"');
  });
});
