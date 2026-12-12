import { describe, expect, it, vi } from 'vitest';
import { askAi, buildToolSet, plainText, SYSTEM_PROMPT } from '../../../supabase/functions/line-webhook/ai.ts';

const impl = () => ({
  searchStock: vi.fn(async (kw) => `STOCK:${kw}`),
  myRequests: vi.fn(async (no) => `REQ:${no ?? 'latest'}`),
  lowStock: vi.fn(async () => 'LOW'),
  unusualIssues: vi.fn(async () => 'ANOM'),
  pendingApprovals: vi.fn(async () => 'PENDING'),
});
const names = (ts) => ts.defs.map((d) => d.name).sort();

// จำลอง fetch ของ Anthropic: คืนคำตอบตามลำดับที่กำหนด และเก็บ request ไว้ตรวจ
function fakeFetch(responses) {
  const calls = [];
  let i = 0;
  const fn = vi.fn(async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const r = responses[Math.min(i++, responses.length - 1)];
    if (r.status && r.status >= 400) return { ok: false, status: r.status, text: async () => r.text ?? 'err' };
    return { ok: true, status: 200, json: async () => r };
  });
  fn.calls = calls;
  return fn;
}
const text = (t) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: t }] });
const toolUse = (...uses) => ({
  stop_reason: 'tool_use',
  content: uses.map((u, n) => ({ type: 'tool_use', id: `tu_${n}`, name: u[0], input: u[1] })),
});

describe('buildToolSet (สิทธิ์)', () => {
  it('ผู้ใช้ทั่วไป: ค้นหาสต็อก + ใบเบิกของตัวเอง เท่านั้น', () => {
    const ts = buildToolSet({ isStaff: false, isApprover: false, inGroup: false, impl: impl() });
    expect(names(ts)).toEqual(['my_requests', 'search_stock']);
  });
  it('หัวหน้าคลัง: เพิ่มใกล้หมด/เบิกผิดปกติ', () => {
    const ts = buildToolSet({ isStaff: true, isApprover: false, inGroup: false, impl: impl() });
    expect(names(ts)).toEqual(['low_stock', 'my_requests', 'search_stock', 'unusual_issues']);
  });
  it('ผู้อนุมัติ: เพิ่มใบรออนุมัติ', () => {
    const ts = buildToolSet({ isStaff: false, isApprover: true, inGroup: false, impl: impl() });
    expect(names(ts)).toEqual(['my_requests', 'pending_approvals', 'search_stock']);
  });
  it('ในกลุ่ม: ค้นหาสต็อกอย่างเดียว แม้เป็น admin', () => {
    const ts = buildToolSet({ isStaff: true, isApprover: true, inGroup: true, impl: impl() });
    expect(names(ts)).toEqual(['search_stock']);
  });
  it('AI เรียกเครื่องมือที่ไม่มีสิทธิ์: ถูกปฏิเสธและไม่แตะข้อมูล', async () => {
    const i = impl();
    const ts = buildToolSet({ isStaff: false, isApprover: false, inGroup: false, impl: i });
    expect(await ts.run('low_stock', {})).toBe('ไม่มีสิทธิ์ใช้เครื่องมือนี้');
    expect(await ts.run('pending_approvals', {})).toBe('ไม่มีสิทธิ์ใช้เครื่องมือนี้');
    expect(await ts.run('approve_request', { id: 'x' })).toBe('ไม่มีสิทธิ์ใช้เครื่องมือนี้');
    expect(i.lowStock).not.toHaveBeenCalled();
    expect(i.pendingApprovals).not.toHaveBeenCalled();
  });
  it('ตรวจอินพุต: คำค้นว่าง/ยาวเกิน/ไม่ใช่อ็อบเจกต์', async () => {
    const i = impl();
    const ts = buildToolSet({ isStaff: false, isApprover: false, inGroup: false, impl: i });
    expect(await ts.run('search_stock', { keyword: '   ' })).toContain('ต้องระบุ');
    expect(await ts.run('search_stock', null)).toContain('ต้องระบุ');
    await ts.run('search_stock', { keyword: 'x'.repeat(200) });
    expect(i.searchStock.mock.calls[0][0]).toHaveLength(60);
    await ts.run('my_requests', {});
    expect(i.myRequests).toHaveBeenLastCalledWith(null);
  });
});

describe('askAi', () => {
  const tools = () => buildToolSet({ isStaff: true, isApprover: false, inGroup: false, impl: impl() });

  it('ตอบตรง ๆ: ส่งคำขอถูกรูปแบบ และตัด Markdown ออก', async () => {
    const f = fakeFetch([text('**สวัสดี**\n\n\n\n# หัวข้อ\n`โค้ด`')]);
    const out = await askAi({ apiKey: 'k', model: 'm', question: 'ถามอะไรสักอย่าง', tools: tools(), fetchFn: f });
    expect(out).toBe('สวัสดี\n\nหัวข้อ\nโค้ด');
    const { url, init, body } = f.calls[0];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init.headers['x-api-key']).toBe('k');
    expect(init.headers['anthropic-version']).toBe('2023-06-01');
    expect(body.model).toBe('m');
    expect(body.system).toBe(SYSTEM_PROMPT);
    expect(body.tools.length).toBe(4);
    expect(body.max_tokens).toBeLessThanOrEqual(1000);
  });

  it('วนเรียกเครื่องมือ แล้วส่งผลกลับให้ AI สรุป', async () => {
    const i = impl();
    const ts = buildToolSet({ isStaff: false, isApprover: false, inGroup: false, impl: i });
    const f = fakeFetch([toolUse(['search_stock', { keyword: 'ปะเก็น' }]), text('เหลือ 5 ชิ้น')]);
    const out = await askAi({ apiKey: 'k', model: 'm', question: 'ปะเก็นเหลือกี่ชิ้น', tools: ts, fetchFn: f });
    expect(out).toBe('เหลือ 5 ชิ้น');
    expect(i.searchStock).toHaveBeenCalledWith('ปะเก็น');
    const second = f.calls[1].body.messages;
    expect(second[1].role).toBe('assistant');
    expect(second[2].role).toBe('user');
    expect(second[2].content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'tu_0', content: 'STOCK:ปะเก็น' });
  });

  it('เครื่องมือพัง: ส่ง is_error กลับ แล้วยังตอบผู้ใช้ได้', async () => {
    const i = impl();
    i.searchStock.mockRejectedValue(new Error('db down'));
    const ts = buildToolSet({ isStaff: false, isApprover: false, inGroup: false, impl: i });
    const f = fakeFetch([toolUse(['search_stock', { keyword: 'a' }]), text('ขออภัย ดึงข้อมูลไม่ได้')]);
    const out = await askAi({ apiKey: 'k', model: 'm', question: 'q', tools: ts, fetchFn: f });
    expect(out).toBe('ขออภัย ดึงข้อมูลไม่ได้');
    expect(f.calls[1].body.messages[2].content[0].is_error).toBe(true);
  });

  it('เรียกเครื่องมือเกิน 4 ครั้งต่อรอบ: ส่วนเกินได้ error แต่ทุก tool_use มีผลลัพธ์ครบ', async () => {
    const i = impl();
    const ts = buildToolSet({ isStaff: false, isApprover: false, inGroup: false, impl: i });
    const six = Array.from({ length: 6 }, (_, n) => ['search_stock', { keyword: `k${n}` }]);
    const f = fakeFetch([toolUse(...six), text('จบ')]);
    await askAi({ apiKey: 'k', model: 'm', question: 'q', tools: ts, fetchFn: f });
    const results = f.calls[1].body.messages[2].content;
    expect(results).toHaveLength(6);
    expect(i.searchStock).toHaveBeenCalledTimes(4);
    expect(results.slice(4).every((r) => r.is_error)).toBe(true);
  });

  it('คำถามยาวเกิน: ตัดที่ 500 ตัวอักษร', async () => {
    const f = fakeFetch([text('ok')]);
    await askAi({ apiKey: 'k', model: 'm', question: 'ก'.repeat(2000), tools: tools(), fetchFn: f });
    expect(f.calls[0].body.messages[0].content).toHaveLength(500);
  });

  it('API ตอบ error: โยน error (ให้ผู้เรียกตอบข้อความสำรอง)', async () => {
    const f = fakeFetch([{ status: 529, text: 'overloaded' }]);
    await expect(askAi({ apiKey: 'k', model: 'm', question: 'q', tools: tools(), fetchFn: f })).rejects.toThrow('ai http 529');
  });

  it('วนเครื่องมือไม่จบ: หยุดที่ maxTurns แล้วตอบข้อความสำรอง', async () => {
    const f = fakeFetch([toolUse(['search_stock', { keyword: 'a' }])]);
    const out = await askAi({ apiKey: 'k', model: 'm', question: 'q', tools: tools(), fetchFn: f, maxTurns: 3 });
    expect(f.calls).toHaveLength(3);
    expect(out).toContain('ช่วยเหลือ');
  });

  it('หมดเวลา: โยน error', async () => {
    const f = fakeFetch([text('ok')]);
    await expect(askAi({ apiKey: 'k', model: 'm', question: 'q', tools: tools(), fetchFn: f, timeoutMs: 500 })).rejects.toThrow('timeout');
    expect(f).not.toHaveBeenCalled();
  });

  it('คำตอบว่างเปล่า: ใช้ข้อความสำรอง', async () => {
    const f = fakeFetch([{ stop_reason: 'end_turn', content: [] }]);
    const out = await askAi({ apiKey: 'k', model: 'm', question: 'q', tools: tools(), fetchFn: f });
    expect(out.length).toBeGreaterThan(0);
  });
});

describe('plainText', () => {
  it('จำกัดความยาวไม่เกิน 4500 (ข้อจำกัดข้อความ LINE 5000)', () => {
    expect(plainText('ก'.repeat(9000))).toHaveLength(4500);
  });
});
