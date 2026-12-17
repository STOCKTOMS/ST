import { describe, expect, it } from 'vitest';
import {
  normalizeUsername,
  validateInitialPassword,
  validateNewPassword,
  validateUsername,
} from './userValidation.js';

describe('normalizeUsername', () => {
  it('ตัดช่องว่างและทำเป็นตัวพิมพ์เล็ก', () => {
    expect(normalizeUsername('  Somchai.J ')).toBe('somchai.j');
  });
  it('รับ null/undefined ได้', () => {
    expect(normalizeUsername(null)).toBe('');
    expect(normalizeUsername(undefined)).toBe('');
  });
});

describe('validateUsername', () => {
  it.each(['abc', 'somchai.j', 'a1_b-c.d', '1abc', 'a'.repeat(40)])('ผ่าน: %s', (u) => {
    expect(validateUsername(u)).toBe('');
  });
  it.each(['', 'ab', 'a'.repeat(41), '.abc', '_abc', '-abc', 'ab c', 'ABC', 'สมชาย', 'a@b.c'])('ไม่ผ่าน: %s', (u) => {
    expect(validateUsername(u)).toMatch(/^Username ต้องมี 3-40 ตัว/);
  });
});

describe('validateInitialPassword', () => {
  it('ขอบเขต 8 และ 72 ผ่าน', () => {
    expect(validateInitialPassword('a'.repeat(8))).toBe('');
    expect(validateInitialPassword('a'.repeat(72))).toBe('');
  });
  it('7 และ 73 ไม่ผ่านด้วยข้อความเดียวกัน', () => {
    expect(validateInitialPassword('a'.repeat(7))).toBe('รหัสผ่านต้องมี 8-72 ตัวอักษร');
    expect(validateInitialPassword('a'.repeat(73))).toBe('รหัสผ่านต้องมี 8-72 ตัวอักษร');
  });
  it('ค่าว่าง/null ไม่ผ่าน', () => {
    expect(validateInitialPassword('')).not.toBe('');
    expect(validateInitialPassword(null)).not.toBe('');
  });
});

describe('validateNewPassword', () => {
  it('ขอบเขต 8 และ 72 ผ่าน', () => {
    expect(validateNewPassword('a'.repeat(8))).toBe('');
    expect(validateNewPassword('a'.repeat(72))).toBe('');
  });
  it('สั้นเกินและยาวเกินได้ข้อความต่างกัน', () => {
    expect(validateNewPassword('a'.repeat(7))).toBe('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
    expect(validateNewPassword('a'.repeat(73))).toBe('รหัสผ่านต้องมีความยาวไม่เกิน 72 ตัวอักษร');
  });
});
