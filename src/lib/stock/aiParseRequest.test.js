import { describe, expect, it, vi } from 'vitest';
import { parseRequestText, sanitizeParsed, TOOL, MAX_ITEMS } from '../../../supabase/functions/ai-parse-request/parse.ts';

const toolResponse = (input) => ({ content: [{ type: 'tool_use', name: 'extract_request', id: 't1', input }] });
const okFetch = (payload) => vi.fn(async () => ({ ok: true, status: 200, json: async () => payload }));

describe('sanitizeParsed', () => {
  it('ทำความสะอาดข้อความและจำนวน', () => {
    const r = sanitizeParsed({
      job_name: '  งาน   โรงงาน A ',
      items: [
        { query: ' สกรู   4x20 ', quantity: 50, unit: 'ตัว' },
        { query: 'สายไฟ VCT', quantity: 10.456, unit: ' เมตร ' },
      ],
    });
    expect(r).toEqual({
      job_name: 'งาน โรงงาน A',
      items: [
        { query: 'สกรู 4x20', quantity: 50, unit: 'ตัว' },
        { query: 'สายไฟ VCT', quantity: 10.46, unit: 'เมตร' },
      ],
    });
  });

  it('จำนวนที่ไม่สมเหตุสมผลเป็น null และตัดรายการที่ไม่มีชื่อ', () => {
    const r = sanitizeParsed({
      items: [
        { query: 'a', quantity: -5 },
        { query: 'b', quantity: 'หลายอัน' },
        { query: 'c', quantity: null },
        { query: 'd', quantity: 1e9 },
        { query: '   ', quantity: 3 },
      ],
    });
    expect(r.items.map((i) => [i.query, i.quantity])).toEqual([['a', null], ['b', null], ['c', null], ['d', null]]);
  });

  it('ไม่เชื่อรูปแบบที่ผิด และจำกัดจำนวนรายการ', () => {
    expect(sanitizeParsed(null)).toEqual({ job_name: '', items: [] });
    expect(sanitizeParsed({ items: 'x' })).toEqual({ job_name: '', items: [] });
    const many = { items: Array.from({ length: 100 }, (_, i) => ({ query: `p${i}`, quantity: 1 })) };
    expect(sanitizeParsed(many).items).toHaveLength(MAX_ITEMS);
  });
});

describe('parseRequestText', () => {
  it('บังคับให้ใช้เครื่องมือเดียวและส่งข้อความผู้ใช้ไปตรง ๆ', async () => {
    const fetchFn = okFetch(toolResponse({ job_name: 'งาน A', items: [{ query: 'สกรู', quantity: 5, unit: 'ตัว' }] }));
    const r = await parseRequestText({ apiKey: 'k', model: 'm', text: 'เบิกสกรู 5 ตัว', fetchFn });
    expect(r.items).toEqual([{ query: 'สกรู', quantity: 5, unit: 'ตัว' }]);

    const body = JSON.parse(fetchFn.mock.calls[0][1].body);
    expect(body.tool_choice).toEqual({ type: 'tool', name: TOOL.name });
    expect(body.tools).toHaveLength(1);
    expect(body.messages).toEqual([{ role: 'user', content: 'เบิกสกรู 5 ตัว' }]);
    expect(fetchFn.mock.calls[0][1].headers['x-api-key']).toBe('k');
  });

  it('ตัดข้อความยาวเกินกำหนดก่อนส่ง', async () => {
    const fetchFn = okFetch(toolResponse({ items: [] }));
    await parseRequestText({ apiKey: 'k', model: 'm', text: 'ก'.repeat(5000), fetchFn });
    expect(JSON.parse(fetchFn.mock.calls[0][1].body).messages[0].content).toHaveLength(1500);
  });

  it('error เมื่อ API ล้มเหลว หรือไม่เรียกเครื่องมือ', async () => {
    const bad = vi.fn(async () => ({ ok: false, status: 429, text: async () => 'rate' }));
    await expect(parseRequestText({ apiKey: 'k', model: 'm', text: 'abc', fetchFn: bad })).rejects.toThrow('429');
    const noTool = okFetch({ content: [{ type: 'text', text: 'สวัสดี' }] });
    await expect(parseRequestText({ apiKey: 'k', model: 'm', text: 'abc', fetchFn: noTool })).rejects.toThrow('no tool_use');
  });
});
