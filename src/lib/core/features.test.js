import { describe, expect, it } from 'vitest';
import { isAiDraftEnabled } from './features.js';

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
