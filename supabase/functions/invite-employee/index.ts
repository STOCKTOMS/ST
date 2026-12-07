import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

// จำกัดให้เรียกจากเว็บของเราเท่านั้นด้วย secret ALLOWED_ORIGIN (เช่น https://toms-stock.example.workers.dev)
// ถ้าไม่ตั้ง จะเป็น '*' เหมือนเดิม
const ALLOWED_ORIGIN = (Deno.env.get('ALLOWED_ORIGIN') ?? '').trim().replace(/\/$/, '') || '*';
const corsHeaders = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
};

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return respond(405, { success: false, message: 'รองรับเฉพาะคำขอ POST' });

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) return respond(500, { success: false, message: 'ระบบยังตั้งค่าตัวแปรไม่ครบ' });

  const authorization = req.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) return respond(401, { success: false, message: 'กรุณาเข้าสู่ระบบก่อน' });

  const callerClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    const { data: { user: caller }, error: authError } = await callerClient.auth.getUser();
    if (authError || !caller) return respond(401, { success: false, message: 'เซสชันไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่' });

    const { data: adminRole, error: roleError } = await admin.from('user_roles')
      .select('id').eq('user_id', caller.id).eq('role', 'admin').limit(1).maybeSingle();
    if (roleError) return respond(500, { success: false, message: 'ตรวจสอบสิทธิ์ Admin ไม่สำเร็จ' });
    if (!adminRole) return respond(403, { success: false, message: 'เฉพาะ Admin เท่านั้นที่สร้างบัญชีพนักงานได้' });

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') return respond(400, { success: false, message: 'ข้อมูลคำขอไม่ถูกต้อง' });

    const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const employeeCode = typeof body.employee_code === 'string' ? body.employee_code.trim() : '';
    const fullName = typeof body.full_name === 'string' ? body.full_name.trim().replace(/\s+/g, ' ') : '';
    const legacyDepartmentId = typeof body.department_id === 'string' ? body.department_id.trim() : '';
    const departmentIds = Array.isArray(body.department_ids)
      ? [...new Set(body.department_ids.filter((v: unknown): v is string => typeof v === 'string').map((v: string) => v.trim()).filter(Boolean))]
      : (legacyDepartmentId ? [legacyDepartmentId] : []);
    const role = typeof body.role === 'string' ? body.role.trim() : '';

    if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(username)) return respond(400, { success: false, message: 'Username ต้องมี 3-40 ตัว ใช้ a-z, 0-9, จุด ขีดกลาง หรือขีดล่าง' });
    if (password.length < 8 || password.length > 72) return respond(400, { success: false, message: 'รหัสผ่านเริ่มต้นต้องมีความยาว 8-72 ตัวอักษร' });
    if (!employeeCode || !fullName || !departmentIds.length || !['requester', 'approver', 'store_head'].includes(role)) {
      return respond(400, { success: false, message: 'กรุณาตรวจสอบ Username รหัสพนักงาน ชื่อ แผนก และบทบาท' });
    }

    // ใน ilike ตัว _ และ % เป็น wildcard จึงต้อง escape ไม่งั้น a_b จะชนกับ axb
    const usernamePattern = username.replace(/[\\%_]/g, (c) => `\\${c}`);
    const { data: existingUsername, error: usernameError } = await admin.from('profiles')
      .select('user_id').ilike('username', usernamePattern).maybeSingle();
    if (usernameError) return respond(500, { success: false, message: 'ตรวจสอบ Username ไม่สำเร็จ' });
    const { data: directoryUsername, error: directoryUsernameError } = await admin.from('employee_directory')
      .select('id').ilike('username', usernamePattern).maybeSingle();
    if (directoryUsernameError) return respond(500, { success: false, message: 'ตรวจสอบ Username ในทะเบียนไม่สำเร็จ' });
    if (existingUsername || directoryUsername) return respond(409, { success: false, message: 'Username นี้ถูกใช้งานแล้ว กรุณาเลือก Username อื่น' });

    const { data: existingCode } = await admin.from('profiles').select('user_id').eq('employee_code', employeeCode).maybeSingle();
    const { data: existingDirectoryCode } = await admin.from('employee_directory').select('id').eq('employee_code', employeeCode).maybeSingle();
    if (existingCode || existingDirectoryCode) return respond(409, { success: false, message: 'รหัสพนักงานนี้มีอยู่แล้ว' });

    const { data: departments, error: departmentError } = await admin.from('departments')
      .select('id').in('id', departmentIds).eq('is_active', true);
    if (departmentError) return respond(500, { success: false, message: 'ตรวจสอบแผนกไม่สำเร็จ' });
    const validIds = new Set((departments || []).map((row: { id: string }) => String(row.id)));
    if (departmentIds.some((id: string) => !validIds.has(id))) return respond(400, { success: false, message: 'มีแผนกที่ไม่พบหรือถูกปิดใช้งาน' });

    // Supabase Auth still requires an email identifier. This private synthetic address is never shown to staff.
    const internalAuthEmail = `${username}@noemail.local`;
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: internalAuthEmail,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, employee_code: employeeCode, username },
    });
    if (createError || !created.user) {
      const msg = String(createError?.message || '');
      if (/already|exists|registered/i.test(msg)) return respond(409, { success: false, message: 'Username นี้มีบัญชีอยู่แล้ว กรุณาเลือก Username อื่น' });
      console.error('Create auth user failed:', createError);
      return respond(400, { success: false, message: `สร้างบัญชีเข้าสู่ระบบไม่สำเร็จ${msg ? `: ${msg}` : ''}` });
    }

    const userId = created.user.id;
    const { error: profileError } = await admin.from('profiles').upsert({
      user_id: userId, employee_code: employeeCode, full_name: fullName,
      department_id: departmentIds[0], username, email: null, is_active: true,
      must_change_password: true,
    }, { onConflict: 'user_id' });
    if (profileError) {
      await admin.auth.admin.deleteUser(userId);
      return respond(500, { success: false, message: `บันทึกโปรไฟล์ไม่สำเร็จ: ${profileError.message}` });
    }

    const { error: accessError } = await admin.from('employee_department_access')
      .insert(departmentIds.map((department_id: string) => ({ user_id: userId, department_id })));
    if (accessError) {
      await admin.from('profiles').delete().eq('user_id', userId);
      await admin.auth.admin.deleteUser(userId);
      return respond(500, { success: false, message: `บันทึกสิทธิ์แผนกไม่สำเร็จ: ${accessError.message}` });
    }

    const { error: roleInsertError } = await admin.from('user_roles').insert({ user_id: userId, role });
    if (roleInsertError) {
      await admin.from('employee_department_access').delete().eq('user_id', userId);
      await admin.from('profiles').delete().eq('user_id', userId);
      await admin.auth.admin.deleteUser(userId);
      return respond(500, { success: false, message: `บันทึกบทบาทไม่สำเร็จ: ${roleInsertError.message}` });
    }

    return respond(200, {
      success: true, login_created: true, user_id: userId, username,
      message: 'สร้างบัญชีพนักงานสำเร็จ ให้พนักงานเข้าสู่ระบบด้วย Username และรหัสผ่านเริ่มต้น',
    });
  } catch (error) {
    console.error('Invite employee error:', error);
    return respond(500, { success: false, message: 'เกิดข้อผิดพลาดในการสร้างบัญชีพนักงาน กรุณาตรวจสอบ Logs' });
  }
});
