import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { localYmd } from './localDate.js';

describe('localYmd', () => {
  beforeAll(() => vi.stubEnv('TZ', 'Asia/Bangkok'));
  afterAll(() => vi.unstubAllEnvs());

  it('ตี 3 ที่ไทย (ยังเป็นเมื่อวานใน UTC) ต้องได้วันนี้', () => {
    const d = new Date('2026-12-16T20:00:00Z');
    expect(localYmd(d)).toBe('2026-12-17');
  });

  it('เติมศูนย์หน้าเดือนและวัน', () => {
    expect(localYmd(new Date(2027, 0, 5, 12))).toBe('2027-01-05');
  });
});
