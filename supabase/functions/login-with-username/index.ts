import { createClient } from "npm:@supabase/supabase-js@2.118.0";

// จำกัดให้เรียกจากเว็บของเราเท่านั้นด้วย secret ALLOWED_ORIGIN (เช่น https://toms-stock.example.workers.dev)
// ถ้าไม่ตั้ง จะเป็น '*' เหมือนเดิม
const ALLOWED_ORIGIN = (Deno.env.get('ALLOWED_ORIGIN') ?? '').trim().replace(/\/$/, '') || '*';
const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

// ข้อความเดียวกันทุกกรณีที่ล้มเหลว เพื่อไม่ให้เดาได้ว่า username ไหนมีอยู่จริง
const GENERIC_ERROR = "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง";
const THROTTLE_ERROR = "ลองเข้าสู่ระบบผิดหลายครั้ง กรุณารอประมาณ 15 นาทีแล้วลองใหม่";

// จำกัดการลองรหัสผิด (นับในช่วง 15 นาที)
const WINDOW_MS = 15 * 60000;
const MAX_FAILS_PER_USER_AND_IP = 5;  // username เดียวกัน จาก IP เดียวกัน
const MAX_FAILS_PER_USER = 30;        // username เดียวกัน จากทุก IP (กันเดากระจายหลาย IP)
const MAX_FAILS_PER_IP = 20;          // IP เดียวกัน ทุก username

function clientIp(req: Request): string {
  const raw = req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "";
  return raw.split(",")[0].trim().slice(0, 64) || "unknown";
}

// deno-lint-ignore no-explicit-any
type Admin = any;

// ถ้าตาราง login_failures ยังไม่ถูกสร้าง (ยังไม่รัน migration) หรือ DB ขัดข้อง จะ "ปล่อยผ่าน"
// เพื่อไม่ให้ทุกคนล็อกอินไม่ได้ แต่จะบันทึกข้อผิดพลาดไว้ใน log
async function isThrottled(admin: Admin, username: string, ip: string): Promise<boolean> {
  try {
    const since = new Date(Date.now() - WINDOW_MS).toISOString();
    const [byUser, byIp] = await Promise.all([
      admin.from("login_failures").select("ip").eq("username", username).gte("attempted_at", since).limit(200),
      admin.from("login_failures").select("id", { count: "exact", head: true }).eq("ip", ip).gte("attempted_at", since),
    ]);
    if (byUser.error || byIp.error) {
      console.error("login throttle: query failed", byUser.error?.message ?? byIp.error?.message);
      return false;
    }
    const rows = (byUser.data ?? []) as { ip: string }[];
    const pair = rows.filter((r) => r.ip === ip).length;
    return pair >= MAX_FAILS_PER_USER_AND_IP || rows.length >= MAX_FAILS_PER_USER || (byIp.count ?? 0) >= MAX_FAILS_PER_IP;
  } catch (e) {
    console.error("login throttle: error", e);
    return false;
  }
}

async function recordFailure(admin: Admin, username: string, ip: string) {
  try {
    const { error } = await admin.from("login_failures").insert({ username, ip });
    if (error) console.error("login throttle: insert failed", error.message);
    // ล้างข้อมูลเก่ากว่า 1 วันเป็นครั้งคราว ไม่ให้ตารางโตไม่หยุด
    if (Math.random() < 0.02) {
      await admin.from("login_failures").delete().lt("attempted_at", new Date(Date.now() - 24 * 3600000).toISOString());
    }
  } catch (e) { console.error("login throttle: record error", e); }
}

async function clearFailures(admin: Admin, username: string) {
  try { await admin.from("login_failures").delete().eq("username", username); } catch { /* ไม่กระทบการล็อกอิน */ }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const { username, password } = await req.json();
    const normalized = String(username || "").trim().toLowerCase();
    const secret = String(password || "");
    if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(normalized) || !secret || secret.length > 72) {
      return json({ error: GENERIC_ERROR }, 400);
    }
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!url || !serviceKey || !anonKey) return json({ error: "Server configuration error" }, 500);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const ip = clientIp(req);

    if (await isThrottled(admin, normalized, ip)) return json({ error: THROTTLE_ERROR }, 429);

    const fail = async (reason: string) => {
      console.warn("login failed:", reason, normalized);
      await recordFailure(admin, normalized, ip);
      return json({ error: GENERIC_ERROR }, 401);
    };

    // ค้นแบบไม่สนตัวพิมพ์เล็ก/ใหญ่ (ในฐานข้อมูล username ไม่ซ้ำกันแบบ lower() อยู่แล้ว)
    // หลีกเลี่ยงกรณี username ที่เก็บไว้มีตัวพิมพ์ใหญ่ แล้วล็อกอินไม่เจอทั้งที่รหัสผ่านถูก
    const usernamePattern = normalized.replace(/[\\%_]/g, (c) => `\\${c}`);
    const profileCols = "user_id, is_active, must_change_password";
    let { data: profile, error: profileError } = await admin
      .from("profiles").select(profileCols).ilike("username", usernamePattern).maybeSingle();

    // สำรอง: ผู้ใช้อาจกรอก Username ที่อยู่ในทะเบียนพนักงาน หรือรหัสพนักงาน ซึ่งต่างจาก Username ใน profiles
    if (!profileError && !profile) {
      const { data: dir } = await admin
        .from("employee_directory").select("employee_code").ilike("username", usernamePattern).maybeSingle();
      const dirCode = String(dir?.employee_code || "").trim();
      if (dirCode) {
        const r = await admin.from("profiles").select(profileCols).eq("employee_code", dirCode).maybeSingle();
        profile = r.data; profileError = r.error;
      }
    }
    if (!profileError && !profile) {
      const r = await admin.from("profiles").select(profileCols).ilike("employee_code", usernamePattern).maybeSingle();
      profile = r.data; profileError = r.error;
    }
    if (profileError || !profile?.user_id || profile.is_active === false) {
      return await fail(profileError ? `profile query error: ${profileError.message}` : "no active profile");
    }

    const { data: authData, error: authUserError } = await admin.auth.admin.getUserById(profile.user_id);
    const authEmail = authData?.user?.email;
    if (authUserError || !authEmail) return await fail("account has no auth email");

    const tokenResponse = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: "POST", headers: { "Content-Type": "application/json", apikey: anonKey },
      body: JSON.stringify({ email: authEmail, password: secret }),
    });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.access_token || !tokenData.refresh_token) return await fail("wrong password");

    await clearFailures(admin, normalized);
    return json({ access_token: tokenData.access_token, refresh_token: tokenData.refresh_token, expires_in: tokenData.expires_in, token_type: tokenData.token_type, must_change_password: profile.must_change_password === true });
  } catch (error) {
    console.error("login-with-username error", error);
    return json({ error: "ไม่สามารถเข้าสู่ระบบได้ กรุณาลองใหม่" }, 500);
  }
});
