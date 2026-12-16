import { describe, expect, it, vi } from 'vitest';
import {
  ROLE_OPTIONS, RETIRED_ROLES, ROLE_LABELS, transliterateThaiName, makeDefaultUsername,
  getErrorMessage, readFunctionError, generateTempPassword,
} from './userHelpers.js';

describe('makeDefaultUsername', () => {
  it('ชื่อไทยเต็ม + อักษรแรกของนามสกุล (รูปแบบ ชื่อ.ตัวแรกนามสกุล)', () => {
    const u = makeDefaultUsername('สมชาย ใจดี');
    expect(u).toMatch(/^[a-z0-9]+\.[a-z0-9]$/);
    expect(u.length).toBeGreaterThanOrEqual(3);
  });
  it('ชื่ออังกฤษใช้ได้เลย เป็นตัวพิมพ์เล็ก', () => {
    expect(makeDefaultUsername('John Smith')).toBe('john.s');
  });
  it('ไม่มีชื่อ → ใช้รหัสพนักงานสำรอง หรือ "user"', () => {
    expect(makeDefaultUsername('', 'EMP-0042')).toMatch(/^emp0042/);
    expect(makeDefaultUsername('')).toMatch(/^user/);
  });
  it('ยาวไม่เกิน 40 และมีเฉพาะอักขระที่อนุญาต', () => {
    const u = makeDefaultUsername('Abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz Zed');
    expect(u.length).toBeLessThanOrEqual(40);
    expect(u).toMatch(/^[a-z0-9._]+$/);
  });
  it('ชื่อสั้นกว่า 3 ตัวอักษรเติมรหัสสำรองให้ครบ', () => {
    expect(makeDefaultUsername('Al', 'x9').length).toBeGreaterThanOrEqual(3);
  });
});

describe('transliterateThaiName', () => {
  it('ว่าง/ไม่ใช่ข้อความ → สตริงว่าง', () => {
    expect(transliterateThaiName('')).toBe('');
    expect(transliterateThaiName(null)).toBe('');
  });
  it('ผลลัพธ์ปลอดภัยใช้เป็น username (a-z 0-9 . _ -) ไม่ยาวเกิน 32', () => {
    const out = transliterateThaiName('กิตติศักดิ์ วงศ์ประเสริฐสกุล');
    expect(out).toMatch(/^[a-z0-9._-]*$/);
    expect(out.length).toBeLessThanOrEqual(32);
  });
});

describe('generateTempPassword', () => {
  it('ยาว 16 ตัว ไม่มีตัวที่อ่านสับสน (0 O 1 l I) และสุ่มไม่ซ้ำกันทุกครั้ง', () => {
    const seen = new Set();
    for (let i = 0; i < 50; i += 1) {
      const p = generateTempPassword();
      expect(p).toHaveLength(16);
      expect(p).not.toMatch(/[0O1lI]/);
      seen.add(p);
    }
    expect(seen.size).toBe(50);
  });
});

describe('error helpers', () => {
  it('getErrorMessage ใช้ข้อความของ error ไม่มีก็ใช้ข้อความสำรอง', () => {
    expect(getErrorMessage({ message: 'x' }, 'f')).toBe('x');
    expect(getErrorMessage(null, 'f')).toBe('f');
  });
  it('readFunctionError อ่าน error จริงจาก body ของ Edge Function', async () => {
    expect(await readFunctionError({ context: { json: async () => ({ error: 'ชื่อซ้ำ' }) } })).toBe('ชื่อซ้ำ');
    expect(await readFunctionError({ context: { json: async () => ({ message: 'm' }) } })).toBe('m');
    expect(await readFunctionError({ context: { json: vi.fn().mockRejectedValue(new Error('bad json')) } })).toBeNull();
    expect(await readFunctionError(undefined)).toBeNull();
  });
});

describe('ตารางบทบาท', () => {
  it('ทุกตัวเลือกมีป้ายตรงกับ ROLE_LABELS และไม่มีบทบาทที่เลิกใช้', () => {
    for (const o of ROLE_OPTIONS) {
      expect(ROLE_LABELS[o.value]).toBe(o.label);
      expect(RETIRED_ROLES).not.toContain(o.value);
    }
  });
});
