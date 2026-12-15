// พิมพ์เป็นภาษาคนแล้วให้ระบบร่างใบเบิกให้ (เรียกจาก AiDraftBox ในหน้าสร้างใบเบิก)
// ตั้ง secret: ANTHROPIC_API_KEY (จำเป็น), AI_PARSE_MODEL (ไม่บังคับ ค่าเริ่มต้น claude-haiku-5-5), ALLOWED_ORIGIN (ไม่บังคับ)
// deploy: supabase functions deploy ai-parse-request   (เปิดตรวจ JWT ตามค่าเริ่มต้น ต้องล็อกอินก่อนเรียก)
// ผลลัพธ์: { job_name, items: [{ query, quantity, unit }] } หรือ { error } (ตอบ 200 เพื่อให้หน้าเว็บแสดงข้อความได้)
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { MAX_TEXT, parseRequestText } from './parse.ts';

const ALLOWED_ORIGIN = (Deno.env.get('ALLOWED_ORIGIN') ?? '').trim().replace(/\/$/, '') || '*';
const corsHeaders = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
};
const respond = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: corsHeaders });

const AI_KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? '';
const AI_MODEL = Deno.env.get('AI_PARSE_MODEL') ?? 'claude-haiku-5-5';

// กันกดรัว ๆ ค่า AI: จำกัดต่อคนต่อนาที (นับในหน่วยความจำของ instance นั้น ๆ เป็นแค่ตัวกันเบื้องต้น)
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 6;
const hits = new Map<string, number[]>();
function tooMany(userId: string): boolean {
  const now = Date.now();
  const recent = (hits.get(userId) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX) {
    hits.set(userId, recent);
    return true;
  }
  recent.push(now);
  hits.set(userId, recent);
  return false;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return respond(405, { error: 'รองรับเฉพาะคำขอ POST' });
  if (!AI_KEY) return respond(200, { error: 'ยังไม่เปิดใช้ผู้ช่วย AI (ผู้ดูแลระบบต้องตั้งค่า ANTHROPIC_API_KEY)' });

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
  if (!url || !anonKey) return respond(500, { error: 'ระบบยังตั้งค่าตัวแปรไม่ครบ' });

  const authorization = req.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) return respond(401, { error: 'กรุณาเข้าสู่ระบบก่อน' });

  const client = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) return respond(401, { error: 'เซสชันไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่' });

  const body = await req.json().catch(() => null);
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (text.length < 3) return respond(200, { error: 'พิมพ์รายการที่ต้องการเบิกอย่างน้อย 3 ตัวอักษร' });
  if (text.length > MAX_TEXT) return respond(200, { error: `ข้อความยาวเกิน ${MAX_TEXT} ตัวอักษร` });
  if (tooMany(user.id)) return respond(200, { error: 'ใช้งานถี่เกินไป กรุณารอสักครู่แล้วลองใหม่' });

  try {
    const parsed = await parseRequestText({ apiKey: AI_KEY, model: AI_MODEL, text });
    return respond(200, parsed);
  } catch (e) {
    console.error('ai-parse-request error', e);
    return respond(200, { error: 'ผู้ช่วย AI ตอบไม่ได้ในตอนนี้ ลองใหม่อีกครั้ง หรือเพิ่มรายการเองด้านล่าง' });
  }
});
