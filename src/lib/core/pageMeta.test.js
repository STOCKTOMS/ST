import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  KNOWN_PAGES,
  PAGE_ACTIONS,
  PAGE_META,
  PAGE_SUBTITLES,
  PAGE_TITLES,
  ROLE_DISPLAY_LABELS,
  ROLE_DISPLAY_ORDER,
} from './pageMeta.js';

// ชื่อไอคอนที่มีจริงใน Icon.jsx (อ่านจากซอร์ส เพราะ PATHS ไม่ได้ export)
const iconSource = readFileSync(new URL('../../components/common/Icon.jsx', import.meta.url), 'utf8');
const ICON_NAMES = new Set(
  [...iconSource.matchAll(/^\s{2}(?:'([a-z0-9-]+)'|([a-z0-9]+)):/gm)].map((m) => m[1] || m[2])
);

describe('pageMeta', () => {
  it('ทุกหน้าที่เข้าผ่าน URL ได้ มีชื่อหน้าและกลุ่มสี', () => {
    for (const page of KNOWN_PAGES) {
      expect(PAGE_TITLES[page], `PAGE_TITLES.${page}`).toBeTruthy();
      expect(PAGE_META[page], `PAGE_META.${page}`).toBeTruthy();
    }
  });

  it('KNOWN_PAGES ไม่มีชื่อซ้ำ', () => {
    expect(new Set(KNOWN_PAGES).size).toBe(KNOWN_PAGES.length);
  });

  it('ไอคอนทุกตัวใน PAGE_META และ PAGE_ACTIONS มีอยู่ใน Icon.jsx', () => {
    expect(ICON_NAMES.size).toBeGreaterThan(10);
    for (const [page, meta] of Object.entries(PAGE_META)) {
      expect(ICON_NAMES.has(meta.icon), `${page} ใช้ไอคอน ${meta.icon}`).toBe(true);
      expect(meta.group, `${page}.group`).toBeTruthy();
    }
    for (const [page, action] of Object.entries(PAGE_ACTIONS)) {
      expect(ICON_NAMES.has(action.icon), `${page} action ใช้ไอคอน ${action.icon}`).toBe(true);
    }
  });

  it('ปุ่มบนแถบหัวพาไปหน้าที่มีอยู่จริง', () => {
    for (const action of Object.values(PAGE_ACTIONS)) {
      expect(KNOWN_PAGES).toContain(action.to);
    }
  });

  it('คำอธิบายใต้ชื่อหน้าอ้างถึงเฉพาะหน้าที่มีอยู่', () => {
    for (const page of Object.keys(PAGE_SUBTITLES)) {
      expect(PAGE_META[page], `PAGE_SUBTITLES.${page} ไม่มีใน PAGE_META`).toBeTruthy();
    }
  });

  it('ลำดับบทบาทอ้างถึงบทบาทที่มีป้ายชื่อทุกตัว', () => {
    for (const role of ROLE_DISPLAY_ORDER) {
      expect(ROLE_DISPLAY_LABELS[role], role).toBeTruthy();
    }
  });
});
