import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const { username, password } = await req.json();
    const normalized = String(username || "").trim().toLowerCase();
    const secret = String(password || "");
    if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(normalized) || !secret || secret.length > 72) {
      return json({ error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" }, 400);
    }
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!url || !serviceKey || !anonKey) return json({ error: "Server configuration error" }, 500);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: profile, error: profileError } = await admin
      .from("profiles").select("user_id, is_active, must_change_password").eq("username", normalized).maybeSingle();
    if (profileError || !profile?.user_id || profile.is_active === false) {
      return json({ error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" }, 401);
    }
    const { data: authData, error: authUserError } = await admin.auth.admin.getUserById(profile.user_id);
    const authEmail = authData?.user?.email;
    if (authUserError || !authEmail) return json({ error: "บัญชีนี้ยังไม่พร้อมเข้าสู่ระบบ กรุณาติดต่อผู้ดูแลระบบ" }, 401);

    const tokenResponse = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: "POST", headers: { "Content-Type": "application/json", apikey: anonKey },
      body: JSON.stringify({ email: authEmail, password: secret }),
    });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.access_token || !tokenData.refresh_token) {
      return json({ error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" }, 401);
    }
    return json({ access_token: tokenData.access_token, refresh_token: tokenData.refresh_token, expires_in: tokenData.expires_in, token_type: tokenData.token_type, must_change_password: profile.must_change_password === true });
  } catch (error) {
    console.error("login-with-username error", error);
    return json({ error: "ไม่สามารถเข้าสู่ระบบได้ กรุณาลองใหม่" }, 500);
  }
});
