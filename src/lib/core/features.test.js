import { describe, expect, it } from 'vitest';
import { isAiDraftEnabled, isPhotoAttachEnabled, isPushConfigured } from './features.js';

describe('isAiDraftEnabled', () => {
  it('เปิดเฉพาะเมื่อ VITE_AI_DRAFT เป็น 1', () => {
    expect(isAiDraftEnabled({ VITE_AI_DRAFT: '1' })).toBe(true);
    expect(isAiDraftEnabled({ VITE_AI_DRAFT: ' 1 ' })).toBe(true);
  });
  it('ไม่ตั้ง / ค่าอื่น = ปิด', () => {
    expect(isAiDraftEnabled({})).toBe(false);
    expect(isAiDraftEnabled(undefined)).toBe(false);
    for (const v of ['', '0', 'true', 'yes']) expect(isAiDraftEnabled({ VITE_AI_DRAFT: v })).toBe(false);
  });
});

describe('isPhotoAttachEnabled', () => {
  it('เปิดเฉพาะเมื่อ VITE_PHOTO_ATTACH เป็น 1', () => {
    expect(isPhotoAttachEnabled({ VITE_PHOTO_ATTACH: '1' })).toBe(true);
    for (const v of [undefined, '', '0', 'true']) expect(isPhotoAttachEnabled({ VITE_PHOTO_ATTACH: v })).toBe(false);
    expect(isPhotoAttachEnabled(undefined)).toBe(false);
  });
});

describe('isPushConfigured', () => {
  it('เปิดเมื่อมี VAPID public key', () => {
    expect(isPushConfigured({ VITE_VAPID_PUBLIC_KEY: 'BKabc' })).toBe(true);
  });
  it('ว่าง/ไม่ตั้ง = ปิด', () => {
    expect(isPushConfigured({})).toBe(false);
    expect(isPushConfigured({ VITE_VAPID_PUBLIC_KEY: '  ' })).toBe(false);
    expect(isPushConfigured(undefined)).toBe(false);
  });
});
