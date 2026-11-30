// Edge Function: line-push (เวอร์ชันประหยัดโควตา — แพ็กเกจฟรี 300 ข้อความ/เดือน)
// ถูกเรียกโดย Database Webhook เมื่อมีแถวใหม่ในตาราง user_notifications
//
// Deploy:  supabase functions deploy line-push --no-verify-jwt
// Secrets: LINE_CHANNEL_ACCESS_TOKEN, WEBHOOK_SECRET, SITE_URL (จำเป็น)
//   ไม่บังคับ:
//   LINE_MONTHLY_LIMIT=280          เพดานแข็ง (ถึงแล้วหยุดส่งทุกอย่าง)
//   LINE_SOFT_LIMIT=220             เพดานอ่อน (ถึงแล้วส่งเฉพาะเรื่องสำคัญ ปิดเรื่องรอง)
//   LINE_INSTANT_PAGES=approvals    หน้าที่ส่งทันที (คั่นด้วยคอมมา) เช่น approvals,store-issue
//   LINE_REQUESTS_INSTANT_PATTERN=ไม่อนุมัติ   แจ้งเตือนหน้า requests ที่ข้อความตรงนี้เท่านั้นจึงส่งทันที
//   LINE_PUSH_REMINDERS=true        เปิดข้อความเตือนซ้ำ (ปกติปิด)
//
// หลักการ:
//  - ส่งทันทีเฉพาะเรื่องที่ "ต้องลงมือทำ" (ใบรออนุมัติ) และ "ไม่อนุมัติ" ของผู้ขอ
//  - แจ้งเตือนอื่น (รอจ่าย/รอรับคืน/ผลอนุมัติ) ไม่ push → รวมในสรุปรายวัน (line-digest) หรือดูในเว็บ
//  - ไม่ push เข้ากลุ่มคลังแล้ว (LINE นับตามจำนวนสมาชิกในกลุ่ม) ให้ใช้สรุปรายวัน หรือ @บอทถามในกลุ่ม (reply ฟรี)
//  - ตรวจโควตาจริงจาก LINE (GET /v2/bot/message/quota/consumption) แทนตัวนับเอง
//    จึงไม่ต้องใช้ฟังก์ชัน line_push_bump อีกต่อไป

import { createClient } from 'npm:@supabase/supabase-js@2';

const ACCESS_TOKEN = Deno.env.get('LINE_CHANNEL_ACCESS_TOKEN') ?? '';
const WEBHOOK_SECRET = Deno.env.get('WEBHOOK_SECRET') ?? '';
const SITE_URL = (Deno.env.get('SITE_URL') ?? '').replace(/\/$/, '');
const PUSH_REMINDERS = Deno.env.get('LINE_PUSH_REMINDERS') === 'true';
const MONTHLY_LIMIT = Number(Deno.env.get('LINE_MONTHLY_LIMIT') ?? 280);
const SOFT_LIMIT = Number(Deno.env.get('LINE_SOFT_LIMIT') ?? 220);
const INSTANT_PAGES = new Set(
  (Deno.env.get('LINE_INSTANT_PAGES') ?? 'approvals').split(',').map((s) => s.trim()).filter(Boolean),
);
const REQUESTS_INSTANT = new RegExp(Deno.env.get('LINE_REQUESTS_INSTANT_PATTERN') ?? 'ไม่อนุมัติ');
const ALLOWED_PAGES = new Set(['approvals', 'store-issue', 'store-return', 'requests']);

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

const PAGE_LABELS: Record<string, string> = {
  approvals: '📝 รออนุมัติใบเบิก',
  'store-issue': '📦 รอจ่ายวัสดุ',
  'store-return': '↩️ รอตรวจรับคืน',
  requests: '📄 ใบเบิก/ใบคืนของ',
};

type Priority = 'high' | 'low';

// จำนวนข้อความที่ใช้ไปแล้วในเดือนนี้ (ตามที่ LINE นับจริง) — ถ้าเรียกไม่ได้ คืน null
async function monthlyUsage(): Promise<number | null> {
  try {
    const res = await fetch('https://api.line.me/v2/bot/message/quota/consumption', {
      headers: { Authorization: `Bearer ${ACCESS_TOKEN}` },
    });
    if (!res.ok) { console.error('line-push: quota consumption', res.status, await res.text()); return null; }
    const j = await res.json();
    return Number(j.totalUsage ?? 0);
  } catch (e) { console.error('line-push: quota consumption', e); return null; }
}

// เรื่องสำคัญ (high) ส่งได้จนถึงเพดานแข็ง / เรื่องรอง (low) ส่งได้จนถึงเพดานอ่อน
// ถ้าเช็กโควตาไม่ได้ จะส่งต่อ (ไม่ทำให้แจ้งเตือนสำคัญหาย)
async function canPush(priority: Priority): Promise<boolean> {
  const used = await monthlyUsage();
  if (used === null) return true;
  if (used + 1 > MONTHLY_LIMIT) { console.error(`line-push: ครบเพดานแข็ง ${used}/${MONTHLY_LIMIT} ข้ามการส่ง`); return false; }
  if (priority === 'low' && used + 1 > SOFT_LIMIT) { console.error(`line-push: เกินเพดานอ่อน ${used}/${SOFT_LIMIT} ข้ามเรื่องรอง`); return false; }
  return true;
}

// ส่งข้อความ (ข้อความธรรมดา หรือ Flex ถ้าส่ง message มาเอง) — 1 ข้อความต่อ 1 ผู้รับ
async function push(to: string, text: string, priority: Priority, message?: Record<string, unknown>) {
  if (!(await canPush(priority))) return false;
  const res = await fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ACCESS_TOKEN}` },
    body: JSON.stringify({ to, messages: [message ?? { type: 'text', text }] }),
  });
  if (!res.ok) console.error('LINE push failed', res.status, await res.text());
  return res.ok;
}

// การ์ดใบเบิกรออนุมัติ พร้อมปุ่ม อนุมัติ / ไม่อนุมัติ / เปิดในเว็บ
// คืน null ถ้าไม่ใช่ใบที่รออนุมัติ (ให้ใช้ข้อความธรรมดาแทน)
async function approvalCard(refId: string, text: string, link: string): Promise<Record<string, unknown> | null> {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(refId)) return null;
    const { data: r } = await admin.from('stock_requests')
      .select('id, request_no, status, job_name, requester_id').eq('id', refId).maybeSingle();
    if (!r || !['pending_department', 'pending_final'].includes(r.status)) return null;
    const { data: prof } = await admin.from('profiles').select('full_name').eq('user_id', r.requester_id).maybeSingle();
    const step = r.status === 'pending_final' ? 'อนุมัติขั้นสุดท้าย' : 'อนุมัติโดยแผนก';
    const footer: Record<string, unknown>[] = [
      { type: 'button', style: 'primary', color: '#047857', height: 'sm', action: { type: 'postback', label: 'อนุมัติ', data: `a=ap&id=${r.id}` } },
      { type: 'button', style: 'secondary', height: 'sm', action: { type: 'postback', label: 'ไม่อนุมัติ', data: `a=rj&id=${r.id}` } },
    ];
    if (link.startsWith('https://')) footer.push({ type: 'button', style: 'link', height: 'sm', action: { type: 'uri', label: 'เปิดดูรายละเอียดในเว็บ', uri: link } });
    return {
      type: 'flex', altText: text.slice(0, 380),
      contents: {
        type: 'bubble',
        body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
          { type: 'text', text: '📝 รออนุมัติใบเบิก', weight: 'bold', size: 'sm', color: '#566579' },
          { type: 'text', text: String(r.request_no ?? '—'), weight: 'bold', size: 'xl', color: '#2f5d8f' },
          { type: 'text', text: `งาน: ${r.job_name || '—'}\nผู้ขอ: ${prof?.full_name || '—'}\nขั้นตอน: ${step}`, wrap: true, size: 'sm', color: '#334155' },
        ] },
        footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: footer },
      },
    };
  } catch (e) { console.error('line-push: approvalCard', e); return null; }
}

// ส่งทันทีหรือไม่: หน้าที่อยู่ใน LINE_INSTANT_PAGES หรือเป็น "ไม่อนุมัติ" ในหน้า requests
function isInstant(rec: Record<string, any>): boolean {
  if (INSTANT_PAGES.has(rec.target_page)) return true;
  return rec.target_page === 'requests' && REQUESTS_INSTANT.test(String(rec.message ?? ''));
}

Deno.serve(async (req) => {
  if (!WEBHOOK_SECRET || req.headers.get('x-webhook-secret') !== WEBHOOK_SECRET) {
    console.error('line-push: unauthorized (x-webhook-secret ไม่ตรงกับ WEBHOOK_SECRET)');
    return new Response('unauthorized', { status: 401 });
  }

  const payload = await req.json();
  const rec = payload?.record;
  if (payload?.type !== 'INSERT' || !rec) {
    console.log('line-push: ignored (ไม่ใช่ INSERT หรือไม่มี record)');
    return new Response('ignored');
  }

  // ไม่ส่ง: หน้าอื่น, login, admin_watch, เตือนซ้ำ (ถ้าไม่เปิด)
  if (
    !ALLOWED_PAGES.has(rec.target_page) ||
    ['login', 'admin_watch'].includes(rec.category) ||
    (rec.category === 'reminder' && !PUSH_REMINDERS)
  ) {
    console.log('line-push: skipped (ไม่ใช่เรื่องใบเบิก)', rec.id, rec.target_page, rec.category);
    return new Response('skipped');
  }

  // ไม่เร่งด่วน → ไม่ push (ไปอยู่ในสรุปรายวัน / ดูในเว็บ)
  if (!isInstant(rec)) {
    console.log('line-push: deferred → สรุปรายวัน', rec.id, rec.target_page);
    return new Response('deferred');
  }

  const title = PAGE_LABELS[rec.target_page] ?? '🔔 TOMS STOCK';
  console.log('line-push: notification', rec.id, 'user', rec.user_id, 'page', rec.target_page);

  const link = SITE_URL
    ? `\n${SITE_URL}/${rec.target_page}${rec.ref_id ? `/${rec.ref_id}` : ''}`
    : '';
  const text = `${title}\n${rec.message}${link}`;

  const { data: line } = await admin
    .from('line_links')
    .select('line_user_id, enabled')
    .eq('user_id', rec.user_id)
    .maybeSingle();

  if (!line) { console.log('line-push: ผู้รับยังไม่ได้เชื่อม LINE', rec.user_id); return new Response('no-link'); }
  if (!line.enabled) { console.log('line-push: ผู้รับปิดแจ้งเตือน', rec.user_id); return new Response('disabled'); }

  // ใบรออนุมัติ: แนบปุ่มอนุมัติ/ไม่อนุมัติในแชต (หาไม่เจอ → ข้อความธรรมดา)
  const card = rec.target_page === 'approvals' && rec.ref_id
    ? await approvalCard(String(rec.ref_id), text, link.trim())
    : null;

  // อนุมัติ/ไม่อนุมัติของผู้ขอ = สำคัญ; รอจ่าย/รอรับคืน (ถ้าตั้งให้ส่งทันที) = รอง
  const priority: Priority = ['approvals', 'requests'].includes(rec.target_page) ? 'high' : 'low';
  const sent = await push(line.line_user_id, text, priority, card ?? undefined);

  return new Response(sent ? 'sent' : 'not-sent');
});
