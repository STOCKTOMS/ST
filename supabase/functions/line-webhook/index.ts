// Edge Function: line-webhook
// 1) ผูกบัญชี LINE ด้วยรหัส 6 หลัก (เหมือนเดิม)
// 2) ผู้ที่ผูกบัญชีแล้วพิมพ์คำสั่งสั้นๆ เพื่อเช็กสต็อก/สถานะใบเบิกได้ (ฟรี ไม่ใช้ AI)
// 3) กดปุ่ม อนุมัติ / ไม่อนุมัติ ในการ์ดใบเบิก (ต้องรัน 20261109_line_approve.sql และใช้ line-push ฉบับใหม่)
// 4) (ไม่บังคับ) ผู้ช่วย AI: ข้อความที่ไม่ตรงคำสั่งสำเร็จรูปจะส่งให้ AI ตอบเป็นประโยค — ตอบผ่าน Reply API (ฟรี ไม่นับโควตา Push)
//    เปิดเมื่อตั้ง ANTHROPIC_API_KEY (ต้องรัน 20261226_line_ai_usage.sql ด้วย) ปิดได้ด้วย LINE_AI_ENABLED=false
//    AI อ่านข้อมูลอย่างเดียว ไม่อนุมัติ/ปรับยอด/แก้ข้อมูลใดๆ — ดู ai.ts และ docs/setup/line-ai.md
// Secrets ที่ใช้: LINE_CHANNEL_SECRET, LINE_CHANNEL_ACCESS_TOKEN
//   ไม่บังคับ (AI): ANTHROPIC_API_KEY, LINE_AI_MODEL (ค่าเริ่มต้น claude-haiku-5-5), LINE_AI_DAILY_LIMIT (ค่าเริ่มต้น 20 ครั้ง/คน/วัน)
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { askAi, buildToolSet } from './ai.ts';

// Supabase Edge Runtime: ให้งานเบื้องหลังทำต่อหลังตอบ 200 ให้ LINE แล้ว
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

const CHANNEL_SECRET = Deno.env.get('LINE_CHANNEL_SECRET') ?? '';
const ACCESS_TOKEN = Deno.env.get('LINE_CHANNEL_ACCESS_TOKEN') ?? '';
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const AI_KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? '';
const AI_MODEL = Deno.env.get('LINE_AI_MODEL') ?? 'claude-haiku-5-5';
const AI_DAILY_LIMIT = Number(Deno.env.get('LINE_AI_DAILY_LIMIT') ?? 20);
const AI_ENABLED = !!AI_KEY && Deno.env.get('LINE_AI_ENABLED') !== 'false';

const STAFF = ['admin', 'store_head'];
const APPROVER = ['admin', 'approver', 'department_approver'];
const n = (v: unknown) => Number(v ?? 0);
const fmt = (v: number) => v.toLocaleString('th-TH', { maximumFractionDigits: 2 });
const clean = (s: unknown, max = 60) => String(s ?? '').replace(/[%_,()*\\]/g, ' ').trim().slice(0, max);
const STATUS_TH: Record<string, string> = {
  draft: 'ฉบับร่าง', pending_department: 'รออนุมัติจากแผนก', pending_final: 'รออนุมัติขั้นสุดท้าย', pending_approval: 'รออนุมัติ',
  approved: 'อนุมัติแล้ว', pending_issue: 'อนุมัติแล้ว / รอคลังจ่าย', waiting_stock: 'รอสินค้า', reserved: 'จองสินค้าแล้ว',
  partially_issued: 'จ่ายบางส่วน', issued: 'จ่ายแล้ว', partially_returned: 'รับคืนบางส่วน', returned: 'รับคืนครบแล้ว',
  rejected: 'ไม่อนุมัติ', cancelled: 'ยกเลิกแล้ว',
};
const thDate = (v?: string | null) => (v ? new Date(v).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : '—');

const HELP = `📖 คำสั่งที่ใช้ได้ (พิมพ์ตามตัวอย่างได้เลย)

📦 เช็กสต็อก
• สต็อก A-001
• สกรู 4x20 เหลือเท่าไหร่

📄 ดูสถานะใบเบิก
• ใบเบิกของฉัน  (5 ใบล่าสุด)
• สถานะ REQ-202611-0015  (ระบุเลขใบ)

✅ ผู้อนุมัติ
• รออนุมัติ  (ดูใบที่รอคุณอนุมัติ พร้อมปุ่มอนุมัติ/ไม่อนุมัติ)

⚙️ admin / หัวหน้าคลัง
• ใกล้หมด  (สินค้าต่ำกว่าจุดขั้นต่ำ)
• เบิกผิดปกติ  (เบิกสูงผิดปกติ 7 วันล่าสุด)

💡 กดปุ่มลัดใต้ข้อความนี้ได้เลย ไม่ต้องพิมพ์เอง${AI_ENABLED ? '\n\n💬 หรือพิมพ์ถามเป็นประโยคได้ เช่น “ปะเก็นปั๊มเหลือกี่ชิ้น”' : ''}`;

// ---------- คำสั่ง ----------
async function stockAnswer(key: string): Promise<string> {
  const words = clean(key).split(/\s+/).filter(Boolean).slice(0, 4);
  if (!words.length) return HELP;
  let q = admin.from('parts').select('id, part_code, part_name, unit, min_stock').eq('is_active', true).limit(6);
  for (const w of words) q = q.or(`part_name.ilike.%${w}%,part_code.ilike.%${w}%`);
  const { data: parts } = await q;
  if (!parts?.length) return `ไม่พบสินค้า "${key}"`;
  const { data: bal } = await admin.from('stock_balances').select('part_id, quantity_on_hand, quantity_reserved').in('part_id', parts.map((p) => p.id));
  const lines = parts.map((p) => {
    const rows = (bal ?? []).filter((b) => b.part_id === p.id);
    const onHand = rows.reduce((s, b) => s + n(b.quantity_on_hand), 0);
    const reserved = rows.reduce((s, b) => s + n(b.quantity_reserved), 0);
    const warn = n(p.min_stock) > 0 && onHand <= n(p.min_stock) ? ' ⚠️ ต่ำกว่าจุดขั้นต่ำ' : '';
    return `${p.part_code} ${p.part_name}\nคงเหลือ ${fmt(onHand)} ${p.unit ?? ''} (จอง ${fmt(reserved)} / พร้อมเบิก ${fmt(onHand - reserved)})${warn}`;
  });
  return lines.join('\n\n') + (parts.length >= 6 ? '\n\n(แสดง 6 รายการแรก — พิมพ์ให้เจาะจงขึ้นเพื่อลดผลลัพธ์)' : '');
}

// ดึงข้อมูลทีละหน้า (PostgREST จำกัดผลลัพธ์ต่อคำสั่งประมาณ 1000 แถว)
const PAGE = 1000;
const MAX_PAGES = 50;
async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await build(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw error;
    if (!data?.length) break;
    out.push(...data);
    if (data.length < PAGE) break;
  }
  return out;
}

async function lowStock(): Promise<string> {
  const parts = await fetchAll<{ id: string; part_code: string; part_name: string; unit: string | null; min_stock: number }>((from, to) =>
    admin.from('parts').select('id, part_code, part_name, unit, min_stock').eq('is_active', true).gt('min_stock', 0).order('id').range(from, to));
  if (!parts.length) return '✅ ไม่มีสินค้าที่ตั้งจุดขั้นต่ำไว้';
  const bal = await fetchAll<{ part_id: string; quantity_on_hand: number }>((from, to) =>
    admin.from('stock_balances').select('part_id, quantity_on_hand').order('part_id').range(from, to));
  const sum = new Map<string, number>();
  for (const b of bal) sum.set(b.part_id, (sum.get(b.part_id) ?? 0) + n(b.quantity_on_hand));
  const low = parts.map((p) => ({ ...p, onHand: sum.get(p.id) ?? 0 })).filter((p) => p.onHand <= n(p.min_stock))
    .sort((x, y) => x.onHand / n(x.min_stock) - y.onHand / n(y.min_stock));
  if (!low.length) return '✅ ไม่มีสินค้าต่ำกว่าจุดขั้นต่ำ';
  return `⚠️ ต่ำกว่าจุดขั้นต่ำ ${low.length} รายการ (แสดง 15 แรก)\n` +
    low.slice(0, 15).map((p) => `• ${p.part_code} ${p.part_name}: ${fmt(p.onHand)}/${fmt(n(p.min_stock))} ${p.unit ?? ''}`).join('\n');
}

async function requestStatus(userId: string, seeAll: boolean, no: string | null): Promise<string> {
  let q = admin.from('stock_requests').select('request_no, status, job_name, submitted_at, requester_id').order('created_at', { ascending: false }).limit(5);
  if (!seeAll) q = q.eq('requester_id', userId);
  if (no) q = q.ilike('request_no', clean(no, 30));
  const { data, error } = await q;
  if (error) return 'ค้นหาไม่สำเร็จ ลองใหม่อีกครั้ง';
  if (!data?.length) return no ? `ไม่พบใบ ${no}${seeAll ? '' : ' (หรือไม่ใช่ใบของคุณ)'}` : 'ยังไม่มีใบเบิกของคุณ';
  return data.map((r) => `${r.request_no}\nสถานะ: ${STATUS_TH[r.status] ?? r.status}\nงาน: ${r.job_name || '—'}\nส่งเมื่อ: ${thDate(r.submitted_at)}`).join('\n\n');
}

async function pendingApprovals(): Promise<string> {
  const { data } = await admin.from('stock_requests').select('request_no, status, job_name, submitted_at')
    .in('status', ['pending_department', 'pending_final', 'pending_approval']).order('submitted_at', { ascending: true }).limit(15);
  if (!data?.length) return '✅ ไม่มีใบรออนุมัติ';
  return `ใบรออนุมัติ ${data.length} ใบ (เก่าสุดก่อน)\n` + data.map((r) => `• ${r.request_no} ${STATUS_TH[r.status] ?? r.status} (${thDate(r.submitted_at)}) ${r.job_name ?? ''}`).join('\n') + '\n\nอนุมัติได้ในเว็บแอป';
}

async function anomalies(): Promise<string> {
  const { data, error } = await admin.rpc('detect_issue_anomalies');
  if (error) return 'ตรวจไม่สำเร็จ (ยังไม่ได้ติดตั้งฟังก์ชันตรวจความผิดปกติ)';
  if (!data?.length) return '✅ 7 วันล่าสุดไม่พบการเบิกผิดปกติ';
  return 'เบิกสูงผิดปกติ 7 วันล่าสุด\n' + (data as { part_code: string; part_name: string; recent_qty: number; ratio: number | null }[]).slice(0, 10)
    .map((r) => `• ${r.part_code} ${r.part_name}: ${fmt(n(r.recent_qty))}${r.ratio ? ` (${r.ratio} เท่าของปกติ)` : ' (ไม่เคยเบิกมาก่อน)'}`).join('\n');
}

// คืน null เมื่อไม่ตรงคำสั่งสำเร็จรูป (ให้ผู้เรียกเลือกส่งต่อ AI หรือบอกว่าไม่เข้าใจ)
async function command(userId: string, roles: string[], text: string): Promise<string | null> {
  const isStaff = roles.some((r) => STAFF.includes(r));
  const isApprover = roles.some((r) => APPROVER.includes(r));
  const t = text.replace(/\s+/g, ' ').trim();

  if (/^(ช่วยเหลือ|เมนู|help|\?|วิธีใช้)$/i.test(t)) return HELP;
  if (/^(เช็กสต็อก|เช็คสต็อก|ค้นหาสต็อก)$/.test(t)) return 'พิมพ์ “สต็อก” ตามด้วยชื่อหรือรหัสวัสดุ เช่น\n• สต็อก A-001\n• สกรู 4x20 เหลือเท่าไหร่';
  if (/^(ใกล้หมด|ของใกล้หมด|สินค้าใกล้หมด)/.test(t)) return isStaff ? await lowStock() : 'คำสั่งนี้ใช้ได้เฉพาะ admin / หัวหน้าคลัง';
  if (/^(เบิกผิดปกติ|ผิดปกติ)/.test(t)) return isStaff ? await anomalies() : 'คำสั่งนี้ใช้ได้เฉพาะ admin / หัวหน้าคลัง';
  if (/^(รออนุมัติ|ใบรออนุมัติ)/.test(t)) return isApprover ? await pendingApprovals() : 'คำสั่งนี้ใช้ได้เฉพาะผู้อนุมัติ';

  const reqNo = t.match(/\bREQ-[A-Za-z0-9-]+/i)?.[0];
  if (reqNo) return await requestStatus(userId, isStaff || isApprover, reqNo);
  if (/^(ใบเบิกของฉัน|ใบเบิก|สถานะใบเบิก|สถานะ)$/.test(t)) return await requestStatus(userId, false, null);

  const m1 = t.match(/^(?:สต็อก|สต๊อก|stock)\s+(.+)$/i);
  if (m1) return await stockAnswer(m1[1]);
  const m2 = t.match(/^(.+?)\s*(?:เหลือเท่าไหร่|เหลือเท่าไร|เหลือกี่|คงเหลือเท่าไหร่|คงเหลือ|เหลือ)\s*(?:ครับ|ค่ะ|คะ|นะ|หน่อย)?\s*\??$/);
  if (m2) return await stockAnswer(m2[1]);

  return null;
}

// ---------- LINE ----------
async function verifySignature(body: string, signature: string | null) {
  if (!signature || !CHANNEL_SECRET) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(CHANNEL_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return safeEqual(btoa(String.fromCharCode(...new Uint8Array(mac))), signature);
}


// เทียบข้อความแบบ constant-time กัน timing attack (ใช้กับ secret / ลายเซ็น)
function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

// จำกัดการเดารหัสผูกบัญชี: ผิดเกิน 5 ครั้งใน 15 นาที → ล็อกชั่วคราว
// ตัวนับหลักเก็บในตาราง line_link_failures (ใช้ร่วมกันทุก instance ของ function)
// ต้องรัน migration 20261114_line_link_failures.sql ก่อน ถ้ายังไม่รันหรือ DB ขัดข้อง
// จะถอยไปใช้ตัวนับในหน่วยความจำ (best-effort) เพื่อไม่ให้การผูกบัญชีใช้ไม่ได้ทั้งระบบ
const CODE_WINDOW_MS = 15 * 60000;
const CODE_MAX_FAILS = 5;
const codeFails = new Map<string, { count: number; first: number }>();

function memBlocked(lineUserId: string): boolean {
  const f = codeFails.get(lineUserId);
  if (!f) return false;
  if (Date.now() - f.first > CODE_WINDOW_MS) { codeFails.delete(lineUserId); return false; }
  return f.count >= CODE_MAX_FAILS;
}
function memFailed(lineUserId: string) {
  const f = codeFails.get(lineUserId);
  if (!f || Date.now() - f.first > CODE_WINDOW_MS) codeFails.set(lineUserId, { count: 1, first: Date.now() });
  else f.count += 1;
  if (codeFails.size > 5000) for (const [k, v] of codeFails) if (Date.now() - v.first > CODE_WINDOW_MS) codeFails.delete(k);
}

async function codeBlocked(lineUserId: string): Promise<boolean> {
  try {
    const since = new Date(Date.now() - CODE_WINDOW_MS).toISOString();
    const { count, error } = await admin.from('line_link_failures')
      .select('id', { count: 'exact', head: true })
      .eq('line_user_id', lineUserId).gte('attempted_at', since);
    if (error) { console.error('link throttle: query failed', error.message); return memBlocked(lineUserId); }
    return (count ?? 0) >= CODE_MAX_FAILS || memBlocked(lineUserId);
  } catch (e) {
    console.error('link throttle: error', e);
    return memBlocked(lineUserId);
  }
}

async function codeFailed(lineUserId: string) {
  memFailed(lineUserId);
  try {
    const { error } = await admin.from('line_link_failures').insert({ line_user_id: lineUserId });
    if (error) console.error('link throttle: insert failed', error.message);
    // ล้างข้อมูลเก่ากว่า 1 วันเป็นครั้งคราว ไม่ให้ตารางโตไม่หยุด
    if (Math.random() < 0.02) {
      await admin.from('line_link_failures').delete().lt('attempted_at', new Date(Date.now() - 24 * 3600000).toISOString());
    }
  } catch (e) { console.error('link throttle: record error', e); }
}

// ข้อความหลังผูกบัญชีสำเร็จ: แนะนำคำสั่งที่พิมพ์ได้ตามสิทธิ์ของผู้ใช้
function linkedMessage(roles: string[] = []): string {
  const isStaff = roles.some((r) => STAFF.includes(r));
  const isApprover = roles.some((r) => [...APPROVER, 'final_approver'].includes(r));
  const lines = [
    '✅ เชื่อมต่อ LINE สำเร็จ',
    'ระบบจะแจ้งเตือนมาที่แชตนี้เมื่อมีใบรอคุณอนุมัติ หรือเมื่อใบเบิกของคุณไม่ได้รับอนุมัติ',
    '',
    '🔹 ลองพิมพ์ได้เลย',
    '• ใบเบิกของฉัน',
    '• สต็อก A-001',
    '• สกรู 4x20 เหลือเท่าไหร่',
  ];
  if (isApprover) lines.push('• รออนุมัติ');
  if (isStaff) lines.push('• ใกล้หมด', '• เบิกผิดปกติ');
  lines.push('', 'พิมพ์ “ช่วยเหลือ” เพื่อดูคำสั่งทั้งหมด หรือกดปุ่มลัดด้านล่างได้เลย');
  return lines.join('\n');
}

type QuickItem = { label: string; text: string };

// ปุ่มลัด (Quick Reply) ใต้ข้อความของบอท: กดแล้วส่งข้อความนั้นเป็นคำสั่ง
function menuFor(roles: string[] = []): QuickItem[] {
  const isStaff = roles.some((r) => STAFF.includes(r));
  const isApprover = roles.some((r) => [...APPROVER, 'final_approver'].includes(r));
  const items: QuickItem[] = [{ label: 'ใบเบิกของฉัน', text: 'ใบเบิกของฉัน' }];
  if (isApprover) items.push({ label: 'รออนุมัติ', text: 'รออนุมัติ' });
  items.push({ label: 'เช็กสต็อก', text: 'เช็กสต็อก' });
  if (isStaff) items.push({ label: 'ใกล้หมด', text: 'ใกล้หมด' }, { label: 'เบิกผิดปกติ', text: 'เบิกผิดปกติ' });
  items.push({ label: 'ช่วยเหลือ', text: 'ช่วยเหลือ' });
  return items;
}

async function reply(replyToken: string, text: string, message?: Record<string, unknown>, quick?: QuickItem[]) {
  const chunks = text.match(/[\s\S]{1,4500}/g) ?? [''];
  const messages: Record<string, unknown>[] = message ? [message] : chunks.slice(0, 5).map((t) => ({ type: 'text', text: t }));
  if (quick?.length && messages.length) {
    const last = messages.length - 1;
    messages[last] = {
      ...messages[last],
      quickReply: { items: quick.slice(0, 13).map((i) => ({ type: 'action', action: { type: 'message', label: i.label.slice(0, 20), text: i.text } })) },
    };
  }
  const res = await fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ACCESS_TOKEN}` },
    body: JSON.stringify({ replyToken, messages }),
  });
  if (!res.ok) console.error('line reply', res.status, await res.text());
}

async function profileName(lineUserId: string) {
  try {
    const res = await fetch(`https://api.line.me/v2/bot/profile/${lineUserId}`, { headers: { Authorization: `Bearer ${ACCESS_TOKEN}` } });
    if (res.ok) return (await res.json()).displayName as string;
  } catch { /* ignore */ }
  return null;
}

// บัญชี LINE ที่ผูกไว้และผู้ใช้ยังเปิดใช้งานอยู่เท่านั้น (ปิดใช้งานในเว็บแล้วต้องใช้ผ่าน LINE ไม่ได้ด้วย)
// ตรวจโปรไฟล์ไม่สำเร็จ = ไม่ให้ใช้งาน
async function activeLink(lineUserId: string): Promise<{ user_id: string } | null> {
  const { data: link } = await admin.from('line_links').select('user_id').eq('line_user_id', lineUserId).eq('enabled', true).maybeSingle();
  if (!link) return null;
  const { data: profile, error } = await admin.from('profiles').select('is_active').eq('user_id', link.user_id).maybeSingle();
  if (error) console.error('activeLink: ตรวจสถานะผู้ใช้ไม่สำเร็จ', error.message);
  return !error && profile && profile.is_active !== false ? link : null;
}

// ---------- อนุมัติ/ไม่อนุมัติผ่าน LINE ----------
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function decide(userId: string, requestId: string, action: 'approved' | 'rejected', comment: string | null): Promise<string> {
  const { data, error } = await admin.rpc('line_decide_request', { p_user_id: userId, p_request_id: requestId, p_action: action, p_comment: comment });
  if (error) { console.error('decide error', error); return `ทำรายการไม่สำเร็จ: ${error.message}`; }
  const r = (Array.isArray(data) ? data[0] : data) as { request_no?: string; status?: string } | null;
  const label = STATUS_TH[r?.status ?? ''] ?? r?.status ?? '';

  // บันทึกลงประวัติแจ้งเตือนในเว็บ (หน้าเว็บบันทึกเองไม่ได้ เพราะกดอนุมัติใน LINE)
  // ไม่ใส่ target_page เพื่อให้ line-push ข้ามแถวนี้ ไม่ส่งข้อความกลับ LINE
  try {
    const verb = action === 'approved' ? 'อนุมัติ' : 'ไม่อนุมัติ';
    const note = comment ? ` (ความเห็น: ${comment.slice(0, 60)})` : '';
    const { error: logError } = await admin.from('user_notifications').insert({
      user_id: userId,
      message: `${verb}ใบเบิก${r?.request_no ? ` เลขที่ ${r.request_no}` : ''}${note} ผ่าน LINE สำเร็จ`,
      category: 'update',
      is_read: true,
    });
    if (logError) console.error('decide: บันทึกประวัติแจ้งเตือนไม่สำเร็จ', logError);
  } catch (e) { console.error('decide: บันทึกประวัติแจ้งเตือนไม่สำเร็จ', e); }

  return action === 'approved'
    ? `✅ อนุมัติใบ ${r?.request_no ?? ''} แล้ว\nสถานะ: ${label}`
    : `❌ ไม่อนุมัติใบ ${r?.request_no ?? ''} แล้ว\nเหตุผลถูกบันทึกในระบบ`;
}

// การ์ดใบเบิก (1 ใบ = 1 การ์ด) พร้อมปุ่ม อนุมัติ / ไม่อนุมัติ
function approvalBubble(r: { id: string; request_no: string; status: string; job_name: string | null }, requester: string) {
  const step = r.status === 'pending_final' ? 'อนุมัติขั้นสุดท้าย' : 'อนุมัติโดยแผนก';
  return {
    type: 'bubble', size: 'kilo',
    body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
      { type: 'text', text: String(r.request_no ?? '—'), weight: 'bold', size: 'lg', color: '#2f5d8f' },
      { type: 'text', text: `งาน: ${r.job_name || '—'}\nผู้ขอ: ${requester || '—'}\nขั้นตอน: ${step}`, wrap: true, size: 'sm', color: '#334155' },
    ] },
    footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
      { type: 'button', style: 'primary', color: '#047857', height: 'sm', action: { type: 'postback', label: 'อนุมัติ', data: `a=ap&id=${r.id}` } },
      { type: 'button', style: 'secondary', height: 'sm', action: { type: 'postback', label: 'ไม่อนุมัติ', data: `a=rj&id=${r.id}` } },
    ] },
  };
}

// คำสั่ง "รออนุมัติ": แสดงใบที่ผู้ใช้คนนี้อนุมัติได้ เป็นการ์ดเลื่อนดูพร้อมปุ่ม (สูงสุด 10 ใบ)
async function pendingCarousel(userId: string, roles: string[]): Promise<{ text: string; message?: Record<string, unknown> }> {
  const isAdmin = roles.includes('admin');
  const isDept = roles.some((r) => ['approver', 'department_approver'].includes(r));
  const isFinal = roles.includes('final_approver');
  const { data: me } = await admin.from('profiles').select('department_id').eq('user_id', userId).maybeSingle();
  const deptId = me?.department_id != null && /^[\w-]+$/.test(String(me.department_id)) ? String(me.department_id) : null;
  let q = admin.from('stock_requests')
    .select('id, request_no, status, job_name, department_id, requester_id')
    .in('status', ['pending_department', 'pending_final']).order('submitted_at', { ascending: true }).limit(10);
  if (!isAdmin) {
    // กรองตามสิทธิ์ใน query เลย เพื่อไม่ให้ใบของผู้ใช้ตกหล่นเพราะถูกตัดที่ limit
    const conds: string[] = [];
    if (isDept && deptId) conds.push(`and(status.eq.pending_department,department_id.eq.${deptId})`);
    if (isFinal) conds.push('status.eq.pending_final');
    if (!conds.length) return { text: '✅ ไม่มีใบที่รอคุณอนุมัติ' };
    q = q.or(conds.join(','));
  }
  const { data } = await q;
  const mine = (data ?? []).slice(0, 10);
  if (!mine.length) return { text: '✅ ไม่มีใบที่รอคุณอนุมัติ' };
  const { data: profs } = await admin.from('profiles').select('user_id, full_name').in('user_id', mine.map((r) => r.requester_id));
  const name = new Map((profs ?? []).map((p) => [p.user_id, p.full_name as string]));
  return {
    text: `มี ${mine.length} ใบรอคุณอนุมัติ`,
    message: { type: 'flex', altText: `มี ${mine.length} ใบรอคุณอนุมัติ`, contents: { type: 'carousel', contents: mine.map((r) => approvalBubble(r, name.get(r.requester_id) ?? '')) } },
  };
}

async function pendingRequest(id: string) {
  const { data } = await admin.from('stock_requests').select('id, request_no, status, job_name').eq('id', id).maybeSingle();
  return data as { id: string; request_no: string; status: string; job_name: string | null } | null;
}

async function handlePostback(event: Record<string, any>, lineUserId: string) {
  if (event.source?.type !== 'user') { // อนุมัติได้เฉพาะแชตส่วนตัว
    await reply(event.replyToken as string, 'อนุมัติ/ไม่อนุมัติได้เฉพาะในแชตส่วนตัวกับบอทเท่านั้น');
    return;
  }
  const params = new URLSearchParams(String(event.postback?.data ?? ''));
  const act = params.get('a');
  const id = params.get('id') ?? '';
  const token = event.replyToken as string;

  const link = await activeLink(lineUserId);
  if (!link) { await reply(token, 'ยังไม่ได้เชื่อมต่อบัญชี กรุณาส่งรหัสเชื่อมต่อ 6 หลักก่อน'); return; }

  if (act === 'no') { await admin.from('line_pending_decision').delete().eq('user_id', link.user_id); await reply(token, 'ยกเลิกแล้ว'); return; }
  if (!UUID.test(id) || !['ap', 'apc', 'rj'].includes(act ?? '')) return;

  const r = await pendingRequest(id);
  if (!r) { await reply(token, 'ไม่พบใบเบิกนี้'); return; }
  if (!['pending_department', 'pending_final'].includes(r.status)) {
    await reply(token, `ใบ ${r.request_no} ถูกดำเนินการไปแล้ว\nสถานะ: ${STATUS_TH[r.status] ?? r.status}`); return;
  }

  if (act === 'apc') { await reply(token, await decide(link.user_id, id, 'approved', null)); return; }

  if (act === 'ap') {
    await reply(token, '', {
      type: 'template', altText: `ยืนยันอนุมัติใบ ${r.request_no}`,
      template: { type: 'confirm', text: `ยืนยันอนุมัติใบ ${r.request_no}?\nลายเซ็นของคุณจะถูกใส่อัตโนมัติ`.slice(0, 240),
        actions: [{ type: 'postback', label: 'ยืนยัน', data: `a=apc&id=${id}` }, { type: 'postback', label: 'ยกเลิก', data: 'a=no' }] },
    });
    return;
  }

  // act === 'rj': ต้องมีเหตุผล → รอข้อความถัดไปของผู้ใช้
  await admin.from('line_pending_decision').upsert({ user_id: link.user_id, request_id: id, expires_at: new Date(Date.now() + 10 * 60000).toISOString() });
  await reply(token, `ไม่อนุมัติใบ ${r.request_no}\nพิมพ์เหตุผลที่ไม่อนุมัติส่งมาในแชตนี้ภายใน 10 นาที\n(หรือพิมพ์ “ยกเลิก” เพื่อยกเลิก)`);
}

// ---------- ผู้ช่วย AI (ตอบด้วย Reply API) ----------
// จำกัดจำนวนครั้งต่อคนต่อวัน (ตาราง line_ai_usage) ถ้ายังไม่รัน migration จะนับในหน่วยความจำแทน
const AI_WINDOW_MS = 24 * 3600000;
const aiMem = new Map<string, number[]>();

async function aiTryConsume(userId: string): Promise<boolean> {
  const since = new Date(Date.now() - AI_WINDOW_MS).toISOString();
  try {
    const { count, error } = await admin.from('line_ai_usage')
      .select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', since);
    if (!error) {
      if ((count ?? 0) >= AI_DAILY_LIMIT) return false;
      const ins = await admin.from('line_ai_usage').insert({ user_id: userId });
      if (ins.error) console.error('ai usage insert', ins.error.message);
      if (Math.random() < 0.02) await admin.from('line_ai_usage').delete().lt('created_at', since);
      return true;
    }
    console.error('ai usage query', error.message);
  } catch (e) { console.error('ai usage', e); }
  // ถอยไปใช้ตัวนับในหน่วยความจำ (best-effort)
  const now = Date.now();
  const hits = (aiMem.get(userId) ?? []).filter((t) => now - t < AI_WINDOW_MS);
  if (hits.length >= AI_DAILY_LIMIT) { aiMem.set(userId, hits); return false; }
  hits.push(now);
  aiMem.set(userId, hits);
  return true;
}

// แสดงจุดไข่ปลา "กำลังพิมพ์" ในแชตส่วนตัวระหว่างรอ AI (ไม่นับโควตาข้อความ; ล้มเหลวก็ข้ามได้)
async function showLoading(lineUserId: string) {
  try {
    await fetch('https://api.line.me/v2/bot/chat/loading/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ACCESS_TOKEN}` },
      body: JSON.stringify({ chatId: lineUserId, loadingSeconds: 30 }),
    });
  } catch { /* ignore */ }
}

async function answerWithAi(replyToken: string, lineUserId: string, userId: string, roles: string[], text: string, isGroup: boolean) {
  try {
    if (!(await aiTryConsume(userId))) {
      await reply(replyToken, `วันนี้ถามบอทแบบประโยคครบ ${AI_DAILY_LIMIT} ครั้งแล้ว ยังใช้คำสั่งสำเร็จรูปได้ตามปกติ\n\n` + HELP, undefined, menuFor(roles));
      return;
    }
    if (!isGroup) void showLoading(lineUserId);
    const isStaff = roles.some((r) => STAFF.includes(r));
    const isApprover = roles.some((r) => [...APPROVER, 'final_approver'].includes(r));
    const tools = buildToolSet({
      isStaff, isApprover, inGroup: isGroup,
      impl: {
        searchStock: (kw) => stockAnswer(kw),
        myRequests: (no) => requestStatus(userId, isStaff || isApprover, no),
        lowStock: () => lowStock(),
        unusualIssues: () => anomalies(),
        pendingApprovals: () => pendingApprovals(),
      },
    });
    const answer = await askAi({ apiKey: AI_KEY, model: AI_MODEL, question: text, tools });
    await reply(replyToken, answer, undefined, menuFor(roles));
  } catch (e) {
    console.error('ai error', e);
    await reply(replyToken, 'ตอนนี้ผู้ช่วย AI ตอบไม่ได้ ลองใช้คำสั่งสำเร็จรูปแทนนะครับ\n\n' + HELP, undefined, menuFor(roles));
  }
}

Deno.serve(async (req) => {
  const raw = await req.text();
  if (!(await verifySignature(raw, req.headers.get('x-line-signature')))) return new Response('invalid signature', { status: 401 });
  const { events = [] } = JSON.parse(raw);

  for (const event of events) {
    const lineUserId: string | undefined = event.source?.userId;
    if (!lineUserId) continue;

    if (event.type === 'unfollow') {
      await admin.from('line_links').update({ enabled: false }).eq('line_user_id', lineUserId);
      continue;
    }
    if (event.type === 'follow') {
      await reply(event.replyToken, 'ยินดีต้อนรับสู่ TOMS STOCK 👋\n\nเชื่อมต่อบัญชีก่อนใช้งาน\n1) เปิดเว็บ TOMS STOCK ไปที่เมนู “ตั้งค่าแจ้งเตือน LINE”\n2) กด “สร้างรหัส” แล้วส่งรหัส 6 หลักมาที่แชตนี้\n\nเชื่อมต่อแล้วจะเช็กสต็อก ดูสถานะใบเบิก และอนุมัติใบเบิกผ่านแชตนี้ได้');
      continue;
    }
    if (event.type === 'postback') {
      try { await handlePostback(event, lineUserId); } catch (e) { console.error('postback error', e); await reply(event.replyToken, 'ขออภัย ระบบขัดข้อง ลองใหม่อีกครั้งนะครับ'); }
      continue;
    }

    if (event.type !== 'message' || event.message?.type !== 'text') continue;

    const isGroup = event.source?.type !== 'user';
    let text = String(event.message.text).trim();
    const mentioned = !!event.message?.mention?.mentionees?.some((m: { isSelf?: boolean }) => m.isSelf);
    if (isGroup) {
      if (!mentioned) continue;           // ในกลุ่มตอบเมื่อถูก @แท็ก เท่านั้น
      text = text.replace(/@\S+/g, '').trim();
    }

    // รหัสผูกบัญชี 6 หลัก (แชตส่วนตัวเท่านั้น)
    const match = !isGroup ? text.match(/^\D*(\d{6})\D*$/) : null;
    if (match) {
      if (await codeBlocked(lineUserId)) { await reply(event.replyToken, 'ใส่รหัสผิดหลายครั้ง กรุณารอสักครู่ (ประมาณ 15 นาที) แล้วลองใหม่'); continue; }
      const { data: row } = await admin.from('line_link_codes').select('user_id, expires_at').eq('code', match[1]).maybeSingle();
      if (row && new Date(row.expires_at).getTime() >= Date.now()) {
        const displayName = await profileName(lineUserId);
        await admin.from('line_links').delete().eq('line_user_id', lineUserId);
        const { error } = await admin.from('line_links').upsert({
          user_id: row.user_id, line_user_id: lineUserId, display_name: displayName, enabled: true, linked_at: new Date().toISOString(),
        });
        await admin.from('line_link_codes').delete().eq('code', match[1]);
        let linkedRoles: string[] = [];
        if (!error) {
          const { data: rr } = await admin.from('user_roles').select('role').eq('user_id', row.user_id);
          linkedRoles = (rr ?? []).map((r) => r.role);
        }
        await reply(event.replyToken, error ? 'เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' : linkedMessage(linkedRoles), undefined, error ? undefined : menuFor(linkedRoles));
        continue;
      }
      // ไม่ใช่รหัสที่ใช้ได้ → ถ้ายังไม่ผูกบัญชีให้แจ้งว่ารหัสผิด/หมดอายุ ไม่งั้นปล่อยไปเป็นคำสั่งปกติ
      await codeFailed(lineUserId);
    }

    const link = await activeLink(lineUserId);
    if (!link) {
      if (!isGroup) await reply(event.replyToken, match ? 'รหัสไม่ถูกต้องหรือหมดอายุ กรุณาสร้างรหัสใหม่ในเว็บ' : 'กรุณาส่งรหัสเชื่อมต่อ 6 หลักจากหน้า “ตั้งค่าแจ้งเตือน LINE” ในเว็บ TOMS STOCK');
      continue;
    }

    try {
      // กำลังรอเหตุผล "ไม่อนุมัติ": ข้อความถัดไปคือเหตุผล (พิมพ์ "ยกเลิก" เพื่อยกเลิก)
      const { data: pend } = await admin.from('line_pending_decision').select('request_id, expires_at').eq('user_id', link.user_id).maybeSingle();
      if (pend) {
        await admin.from('line_pending_decision').delete().eq('user_id', link.user_id);
        if (new Date(pend.expires_at).getTime() >= Date.now()) {
          if (/^(ยกเลิก|cancel)$/i.test(text)) { await reply(event.replyToken, 'ยกเลิกแล้ว'); continue; }
          await reply(event.replyToken, await decide(link.user_id, pend.request_id, 'rejected', text.slice(0, 500)));
          continue;
        }
      }
      const { data: roleRows } = await admin.from('user_roles').select('role').eq('user_id', link.user_id);
      const roles = (roleRows ?? []).map((r) => r.role);
      if (/^(รออนุมัติ|ใบรออนุมัติ)/.test(text.replace(/\s+/g, ' ').trim()) && roles.some((r) => [...APPROVER, 'final_approver'].includes(r))) {
        if (isGroup) { await reply(event.replyToken, 'ดูและอนุมัติใบรออนุมัติได้เฉพาะในแชตส่วนตัวกับบอทเท่านั้น'); continue; }
        const m = await pendingCarousel(link.user_id, roles);
        await reply(event.replyToken, m.text, m.message, menuFor(roles));
        continue;
      }
      const answer = await command(link.user_id, roles, text);
      if (answer !== null) {
        await reply(event.replyToken, answer, undefined, menuFor(roles));
        continue;
      }
      if (!AI_ENABLED) {
        await reply(event.replyToken, 'ไม่เข้าใจคำสั่ง\n\n' + HELP, undefined, menuFor(roles));
        continue;
      }
      // ส่งให้ AI ตอบ: ตอบ 200 ให้ LINE ก่อน แล้วให้งานทำต่อเบื้องหลัง (ไม่ให้ webhook ค้างรอ AI)
      const job = answerWithAi(event.replyToken, lineUserId, link.user_id, roles, text, isGroup)
        .catch((e) => console.error('ai job', e));
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(job);
      else await job;
    } catch (e) {
      console.error('command error', e);
      await reply(event.replyToken, 'ขออภัย ระบบขัดข้อง ลองใหม่อีกครั้งนะครับ');
    }
  }
  return new Response('ok');
});
