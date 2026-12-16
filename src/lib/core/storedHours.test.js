import { describe, expect, it } from 'vitest';
import { loadStoredHours, parseHours, saveStoredHours } from './storedHours.js';

const fakeStorage = (init = {}) => {
  const data = { ...init };
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); } };
};

describe('parseHours', () => {
  it('รับเฉพาะจำนวนเต็ม 1–720', () => {
    expect(parseHours('48')).toBe(48);
    expect(parseHours(' 72 ')).toBe(72);
    expect(parseHours('1')).toBe(1);
    expect(parseHours('720')).toBe(720);
  });

  it('ปฏิเสธค่าว่าง ศูนย์ ติดลบ ทศนิยม ตัวอักษร และนอกช่วง', () => {
    for (const bad of ['', '  ', '0', '-5', '2.5', '1e2', 'abc', '721', '0048x', null, undefined]) {
      expect(parseHours(bad)).toBe(null);
    }
  });
});

describe('loadStoredHours / saveStoredHours', () => {
  it('อ่านค่าที่จำไว้ ถ้าไม่มีหรือเสียใช้ fallback', () => {
    expect(loadStoredHours(fakeStorage({ k: '24' }), 'k', 48)).toBe(24);
    expect(loadStoredHours(fakeStorage(), 'k', 48)).toBe(48);
    expect(loadStoredHours(fakeStorage({ k: 'xx' }), 'k', 48)).toBe(48);
    expect(loadStoredHours(fakeStorage({ k: '9999' }), 'k', 48)).toBe(48);
    expect(loadStoredHours(null, 'k', 48)).toBe(48);
  });

  it('storage ที่ throw ไม่ทำให้พัง', () => {
    const boom = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('quota'); } };
    expect(loadStoredHours(boom, 'k', 72)).toBe(72);
    expect(saveStoredHours(boom, 'k', 10)).toBe(false);
  });

  it('บันทึกเฉพาะค่าที่ถูกต้อง', () => {
    const s = fakeStorage();
    expect(saveStoredHours(s, 'k', 36)).toBe(true);
    expect(s.data.k).toBe('36');
    expect(saveStoredHours(s, 'k', 0)).toBe(false);
    expect(saveStoredHours(s, 'k', 'abc')).toBe(false);
    expect(s.data.k).toBe('36');
  });
});
