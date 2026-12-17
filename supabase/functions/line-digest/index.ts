// Edge Function: line-digest — สรุปงานค้างรายวัน (1 ข้อความ ต่อ 1 คน ต่อ 1 วัน, ข้ามถ้าไม่มีงาน)
//
// Deploy:  supabase functions deploy line-digest --no-verify-jwt
// ใช้ Secrets ชุดเดียวกับ line-push (LINE_CHANNEL_ACCESS_TOKEN, WEBHOOK_SECRET, SITE_URL)
//   ไม่บังคับ:
//   LINE_MONTHLY_LIMIT=280 / LINE_SOFT_LIMIT=220      (เหมือน line-push; สรุปรายวันนับเป็นเรื่องรอง)
//   LINE_DIGEST_MIN_AGE_HOURS=12   ใบรออนุมัติที่ค้างนานเท่านี้ขึ้นไปจึงขึ้นในสรุป (ใบใหม่ได้ push ทันทีไปแล้ว) ใส่ 0 = ทุกใบ
//   LINE_DIGEST_WINDOW_HOURS=24    ย้อนดูแจ้งเตือนรอจ่าย/รอรับคืนกี่ชั่วโมง
//   LINE_DIGEST_INCLUDE_REQUESTS=true   แนบแจ้งเตือนผลใบเบิก/ใบคืนของผู้ขอด้วย (ปกติปิด เพื่อประหยัดโควตา)
//   LINE_DIGEST_GROUP=true + LINE_STORE_GROUP_ID=...   ส่งสรุปเข้ากลุ่มคลังด้วย (นับตามจำนวนสมาชิก!)
//
// เรียกโดย pg_cron (ดู 20261109c_line_digest_cron.sql) พร้อม header x-webhook-secret
// ทดสอบโดยไม่ส่งจริง: เรียก ?dry=1 จะได้รายการที่จะส่ง

import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const ACCESS_TOKEN = Deno.env.get('LINE_CHANNEL_ACCESS_TOKEN') ?? '';
const WEBHOOK_SECRET = Deno.env.get('WEBHOOK_SECRET') ?? '';

// เทียบข้อความแบบ constant-time กัน timing attack (ใช้กับ secret / ลายเซ็น)
function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
const SITE_URL = (Deno.env.get('SITE_URL') ?? '').replace(/\/$/, '');
const STORE_GROUP_ID = Deno.env.get('LINE_STORE_GROUP_ID') ?? '';
const MONTHLY_LIMIT = Number(Deno.env.get('LINE_MONTHLY_LIMIT') ?? 280);
const SOFT_LIMIT = Number(Deno.env.get('LINE_SOFT_LIMIT') ?? 220);
const MIN_AGE_HOURS = Number(Deno.env.get('LINE_DIGEST_MIN_AGE_HOURS') ?? 12);
const WINDOW_HOURS = Number(Deno.env.get('LINE_DIGEST_WINDOW_HOURS') ?? 24);
const INCLUDE_REQUESTS = Deno.env.get('LINE_DIGEST_INCLUDE_REQUESTS') === 'true';
const DIGEST_GROUP = Deno.env.get('LINE_DIGEST_GROUP') === 'true';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const STAFF = ['admin', 'store_head'];
const STORE_PAGES = ['store-issue', 'store-return'];
const AWAITING_ISSUE = ['pending_issue', 'waiting_stock', 'reserved', 'partially_issued'];
const MAX_APPROVALS = 10; // carousel สูงสุด 12 การ์ด: สรุป 1 + ใบอนุมัติ 10 + "ดูเพิ่ม" 1

type Req = { id: string; request_no: string; status: string; job_name: string | null; department_id: string | null; requester_id: string; submitted_at: string | null };

// ---------- โควตา ----------
async function monthlyUsage(): Promise<number | null> {
  try {
    const res = await fetch('https://api.line.me/v2/bot/message/quota/consumption', { headers: { Authorization: `Bearer ${ACCESS_TOKEN}` } });
    if (!res.ok) { console.error('line-digest: quota consumption', res.status, await res.text()); return null; }
    return Number((await res.json()).totalUsage ?? 0);
  } catch (e) { console.error('line-digest: quota consumption', e); return null; }
}

async function groupMemberCount(groupId: string): Promise<number | null> {
  try {
    const res = await fetch(`https://api.line.me/v2/bot/group/${groupId}/members/count`, { headers: { Authorization: `Bearer ${ACCESS_TOKEN}` } });
    if (!res.ok) return null;
    return Number((await res.json()).count ?? 0) || null;
  } catch { return null; }
}

// สรุปรายวันเป็นเรื่อง "รอง": ส่งได้จนถึงเพดานอ่อนเท่านั้น (เหลือโควตาไว้ให้ใบรออนุมัติเร่งด่วน)
function allowed(used: number | null, recipients: number): boolean {
  if (used === null) return true;
  return used + recipients <= SOFT_LIMIT && used + recipients <= MONTHLY_LIMIT;
}

async function pushMessage(to: string, message: Record<string, unknown>): Promise<boolean> {
  const res = await fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ACCESS_TOKEN}` },
    body: JSON.stringify({ to, messages: [message] }),
  });
  if (!res.ok) console.error('line-digest: push failed', res.status, await res.text());
  return res.ok;
}

// ---------- การ์ด ----------
function approvalBubble(r: Req, requester: string) {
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

function summaryBubble(lines: string[]) {
  return {
    type: 'bubble', size: 'kilo',
    body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
      { type: 'text', text: '🗓️ สรุปงานประจำวัน', weight: 'bold', size: 'md', color: '#566579' },
      { type: 'text', text: lines.join('\n'), wrap: true, size: 'sm', color: '#334155' },
    ] },
  };
}

function moreBubble(extra: number, uri: string) {
  return {
    type: 'bubble', size: 'kilo',
    body: { type: 'box', layout: 'vertical', spacing: 'sm', justifyContent: 'center', contents: [
      { type: 'text', text: `และอีก ${extra} ใบ`, weight: 'bold', size: 'md', align: 'center' },
      { type: 'button', style: 'link', height: 'sm', action: { type: 'uri', label: 'เปิดในเว็บ', uri } },
    ] },
  };
}

const short = (s: unknown, n = 70) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const uniq = <T,>(a: T[]) => [...new Set(a)];

Deno.serve(async (req) => {
  if (!WEBHOOK_SECRET || !safeEqual(req.headers.get('x-webhook-secret') ?? '', WEBHOOK_SECRET)) {
    return new Response('unauthorized', { status: 401 });
  }
  const dry = new URL(req.url).searchParams.get('dry') === '1';
  const now = Date.now();
  const since = new Date(now - WINDOW_HOURS * 3600_000).toISOString();
  const staleBefore = new Date(now - MIN_AGE_HOURS * 3600_000).toISOString();

  const { data: links } = await admin.from('line_links').select('user_id, line_user_id').eq('enabled', true);
  if (!links?.length) return Response.json({ sent: 0, note: 'ไม่มีผู้ที่เชื่อม LINE' });
  const userIds = links.map((l) => l.user_id);

  const [{ data: roleRows }, { data: myProfs }, { data: pendData }, { count: backlog }] = await Promise.all([
    admin.from('user_roles').select('user_id, role').in('user_id', userIds),
    admin.from('profiles').select('user_id, department_id, is_active').in('user_id', userIds),
    admin.from('stock_requests')
      .select('id, request_no, status, job_name, department_id, requester_id, submitted_at')
      .in('status', ['pending_department', 'pending_final'])
      .lte('submitted_at', staleBefore).order('submitted_at', { ascending: true }).limit(200),
    admin.from('stock_requests').select('id', { count: 'exact', head: true }).in('status', AWAITING_ISSUE),
  ]);

  const rolesBy = new Map<string, string[]>();
  for (const r of roleRows ?? []) rolesBy.set(r.user_id, [...(rolesBy.get(r.user_id) ?? []), r.role]);
  const deptBy = new Map((myProfs ?? []).map((p) => [p.user_id, p.department_id as string | null]));
  const pending = (pendData ?? []) as Req[];

  const { data: reqProfs } = pending.length
    ? await admin.from('profiles').select('user_id, full_name').in('user_id', uniq(pending.map((r) => r.requester_id)))
    : { data: [] as { user_id: string; full_name: string }[] };
  const nameBy = new Map((reqProfs ?? []).map((p) => [p.user_id, p.full_name as string]));

  // แจ้งเตือนรอจ่าย/รอรับคืน (และผลใบเบิกถ้าเปิด) ที่ไม่ได้ push ทันที ในช่วง WINDOW_HOURS
  const pages = INCLUDE_REQUESTS ? [...STORE_PAGES, 'requests'] : STORE_PAGES;
  const { data: noteRows } = await admin.from('user_notifications')
    .select('user_id, target_page, message, category, created_at')
    .in('target_page', pages).gte('created_at', since).order('created_at', { ascending: true }).limit(1000);
  const notes = (noteRows ?? []).filter((n) => !['login', 'admin_watch', 'reminder'].includes(n.category));

  const used0 = await monthlyUsage();
  let used = used0;
  const plan: Record<string, unknown>[] = [];
  let sent = 0, skippedQuota = 0;

  const inactive = new Set((myProfs ?? []).filter((p) => p.is_active === false).map((p) => p.user_id));

  for (const l of links) {
    if (inactive.has(l.user_id)) continue; // ปิดใช้งานแล้ว ไม่ส่งสรุป
    const roles = rolesBy.get(l.user_id) ?? [];
    const isAdmin = roles.includes('admin');
    const isDept = roles.some((r) => ['approver', 'department_approver'].includes(r));
    const isFinal = roles.includes('final_approver');
    const isStaff = roles.some((r) => STAFF.includes(r));
    const dept = deptBy.get(l.user_id);

    const mine = pending.filter((r) =>
      isAdmin ||
      (r.status === 'pending_department' && isDept && dept && r.department_id === dept) ||
      (r.status === 'pending_final' && isFinal));

    const lines: string[] = [];
    if (isStaff && backlog) lines.push(`📦 ค้างจ่ายวัสดุ ${backlog} ใบ`);
    const myNotes = uniq(notes
      .filter((n) => n.user_id === l.user_id && (isStaff || n.target_page === 'requests'))
      .map((n) => `• ${short(n.message)}`));
    if (myNotes.length) {
      lines.push(isStaff ? `ความเคลื่อนไหวล่าสุด (${myNotes.length})` : `ผลใบเบิก/ใบคืนของคุณ (${myNotes.length})`);
      lines.push(...myNotes.slice(0, 8));
      if (myNotes.length > 8) lines.push(`…และอีก ${myNotes.length - 8} รายการ ดูในเว็บ`);
    }
    if (!mine.length && !lines.length) continue; // ไม่มีงาน → ไม่ส่ง (ไม่เสียโควตา)

    const bubbles: Record<string, unknown>[] = [];
    if (lines.length) bubbles.push(summaryBubble(lines));
    for (const r of mine.slice(0, MAX_APPROVALS)) bubbles.push(approvalBubble(r, nameBy.get(r.requester_id) ?? ''));
    if (mine.length > MAX_APPROVALS && SITE_URL.startsWith('https://')) bubbles.push(moreBubble(mine.length - MAX_APPROVALS, `${SITE_URL}/approvals`));

    const altText = [mine.length ? `รออนุมัติ ${mine.length} ใบ` : '', isStaff && backlog ? `ค้างจ่าย ${backlog} ใบ` : '', myNotes.length ? `แจ้งเตือน ${myNotes.length} รายการ` : '']
      .filter(Boolean).join(' • ');
    plan.push({ user_id: l.user_id, approvals: mine.length, lines: lines.length });

    if (dry) continue;
    if (!allowed(used, 1)) { skippedQuota++; continue; }
    const ok = await pushMessage(l.line_user_id, { type: 'flex', altText: `สรุปงานค้าง: ${altText}`.slice(0, 380), contents: { type: 'carousel', contents: bubbles } });
    if (ok) { sent++; if (used !== null) used += 1; }
  }

  // สรุปเข้ากลุ่มคลัง (ปิดไว้เป็นค่าเริ่มต้น เพราะ LINE นับตามจำนวนสมาชิก)
  let groupSent = false;
  if (DIGEST_GROUP && STORE_GROUP_ID) {
    const groupLines = uniq(notes.filter((n) => STORE_PAGES.includes(n.target_page)).map((n) => `• ${short(n.message)}`));
    if (backlog || groupLines.length) {
      const members = await groupMemberCount(STORE_GROUP_ID);
      const text = ['🗓️ สรุปงานคลัง', backlog ? `📦 ค้างจ่ายวัสดุ ${backlog} ใบ` : '', ...groupLines.slice(0, 8)].filter(Boolean).join('\n');
      if (dry) plan.push({ group: STORE_GROUP_ID, members, text });
      else if (members && allowed(used, members)) {
        groupSent = await pushMessage(STORE_GROUP_ID, { type: 'text', text });
        if (groupSent && used !== null) used += members;
      } else console.error('line-digest: ข้ามสรุปกลุ่ม (นับสมาชิกไม่ได้ หรือโควตาไม่พอ)', members);
    }
  }

  return Response.json({ dry, quotaUsedBefore: used0, quotaUsedAfterEstimate: used, sent, groupSent, skippedQuota, plan });
});
