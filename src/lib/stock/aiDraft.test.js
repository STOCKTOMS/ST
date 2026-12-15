import { describe, expect, it, vi } from 'vitest';

vi.mock('../core/supabase.js', () => ({ supabase: {} }));

const { candidatesFor, mergeDraftItems } = await import('./aiDraft.js');

const P = (id, code, name, unit = 'ชิ้น') => ({ id, part_code: code, part_name: name, unit });
const parts = [
  P(1, 'A-0001', 'สกรู 4x20 ชุบซิงค์'),
  P(2, 'A-0002', 'สกรู 5x30'),
  P(3, 'B-0001', 'สายไฟ VCT 2x1.5', 'เมตร'),
];

describe('candidatesFor', () => {
  it('เจอตรงทั้งวลี', () => {
    expect(candidatesFor(parts, 'สกรู 4x20').map((p) => p.id)).toEqual([1]);
  });

  it('ไม่เจอทั้งวลี → ตัดคำท้ายจนเจอ', () => {
    expect(candidatesFor(parts, 'สกรู 6x40 ดำ').map((p) => p.id)).toEqual([1, 2]);
  });

  it('ไม่เจอเลยคืนอาร์เรย์ว่าง และคำค้นว่างไม่ error', () => {
    expect(candidatesFor(parts, 'ค้อนยาง')).toEqual([]);
    expect(candidatesFor(parts, '   ')).toEqual([]);
    expect(candidatesFor(parts, null)).toEqual([]);
  });

  it('จำกัดจำนวนผลลัพธ์', () => {
    expect(candidatesFor(parts, 'สกรู', 1)).toHaveLength(1);
  });
});

describe('mergeDraftItems', () => {
  it('เพิ่มแถวใหม่ตามรูปแบบเดียวกับที่ฟอร์มใช้', () => {
    const r = mergeDraftItems([], [{ part: parts[0], quantity: 50 }]);
    expect(r).toMatchObject({ added: 1, merged: 0 });
    expect(r.items).toEqual([{ part: parts[0], description: 'สกรู 4x20 ชุบซิงค์', extra: '', quantity: '50', note: '' }]);
  });

  it('สินค้าซ้ำบวกจำนวนเข้าแถวเดิม (ปัดทศนิยม 2 ตำแหน่ง) และไม่แก้ข้อมูลเดิมที่ส่งเข้ามา', () => {
    const current = [{ part: parts[2], description: 'x', extra: '', quantity: '1.1', note: 'เดิม' }];
    const r = mergeDraftItems(current, [{ part: parts[2], quantity: 2.2 }]);
    expect(r).toMatchObject({ added: 0, merged: 1 });
    expect(r.items[0]).toMatchObject({ quantity: '3.3', note: 'เดิม' });
    expect(current[0].quantity).toBe('1.1');
  });

  it('ข้ามรายการที่ไม่มีสินค้าหรือจำนวนไม่ถูกต้อง', () => {
    const r = mergeDraftItems([], [{ part: null, quantity: 3 }, { part: parts[0], quantity: 0 }, { part: parts[1], quantity: 'abc' }]);
    expect(r).toEqual({ items: [], added: 0, merged: 0 });
  });
});
