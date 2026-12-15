import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// กันไม่ให้โค้ดดึงฟอนต์/สคริปต์จากโดเมนภายนอกกลับมา: CSP (public/_headers) อนุญาตเฉพาะ 'self' + Supabase
// และฟอนต์ฝังในเว็บเองแล้ว (public/fonts) ถ้าเพิ่มโดเมนใหม่ ต้องอัปเดต _headers และแก้เทสต์นี้พร้อมกัน
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SRC = join(ROOT, 'src');

function listFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return listFiles(full);
    return /\.(jsx?|css|html)$/.test(name) && !/\.test\.js$/.test(name) ? [full] : [];
  });
}

describe('ไม่โหลดทรัพยากรจากโดเมนภายนอกที่ CSP ไม่อนุญาต', () => {
  it('src/ ไม่อ้าง Google Fonts', () => {
    const offenders = listFiles(SRC).filter((f) => /fonts\.(googleapis|gstatic)\.com/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('index.html ไม่อ้าง Google Fonts', () => {
    expect(readFileSync(join(ROOT, 'index.html'), 'utf8')).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
  });

  it('public/_headers บังคับใช้ชุด CSP ที่ปิด object/base/frame-ancestors', () => {
    const headers = readFileSync(join(ROOT, 'public/_headers'), 'utf8');
    const enforced = headers.split('\n').find((l) => /^\s*Content-Security-Policy:/.test(l)) || '';
    expect(enforced).toContain("object-src 'none'");
    expect(enforced).toContain("frame-ancestors 'none'");
    expect(enforced).toContain("base-uri 'self'");
  });
});
