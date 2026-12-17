import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { copyDirectorySignature } from "./signature.ts";

// จำกัดให้เรียกจากเว็บของเราเท่านั้นด้วย secret ALLOWED_ORIGIN (เช่น https://toms-stock.example.workers.dev)
// ถ้าไม่ตั้ง จะเป็น '*' เหมือนเดิม
const ALLOWED_ORIGIN = (Deno.env.get('ALLOWED_ORIGIN') ?? '').trim().replace(/\/$/, '') || '*';
const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders,
  });
}

// ===== สร้างบัญชี Login ให้พนักงานที่มีอยู่ในทะเบียน (employee_directory) แต่ยังไม่มีบัญชี =====
// deno-lint-ignore no-explicit-any
async function createLoginForDirectory(adminClient: any, body: Record<string, unknown>) {
  const directoryId = typeof body.directory_id === "string" ? body.directory_id.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!directoryId) return json(400, { error: "ไม่พบรหัสพนักงานในทะเบียน" });
  if (password.length < 8 || password.length > 72) {
    return json(400, { error: "รหัสผ่านเริ่มต้นต้องมีความยาว 8-72 ตัวอักษร" });
  }

  const { data: dir, error: dirError } = await adminClient
    .from("employee_directory").select("*").eq("id", directoryId).maybeSingle();
  if (dirError) return json(500, { error: "อ่านข้อมูลทะเบียนพนักงานไม่สำเร็จ" });
  if (!dir) return json(404, { error: "ไม่พบพนักงานคนนี้ในทะเบียน" });

  let employeeCode = String(dir.employee_code || "").trim();
  const fullNameFromDir = String(dir.full_name || "").trim().replace(/\s+/g, " ");
  const rawUsername = typeof body.username === "string" && body.username.trim() ? body.username : dir.username;
  const username = String(rawUsername || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(username)) {
    return json(400, { error: "Username ต้องมี 3-40 ตัว ใช้ a-z, 0-9, จุด ขีดกลาง หรือขีดล่าง และขึ้นต้นด้วยตัวอักษรหรือตัวเลข" });
  }

  // ใน ilike ตัว _ และ % เป็น wildcard จึงต้อง escape
  const pattern = username.replace(/[\\%_]/g, (c) => `\\${c}`);
  const fullName = fullNameFromDir || username;

  const { data: usedByProfile } = await adminClient
    .from("profiles").select("user_id").ilike("username", pattern).maybeSingle();
  if (usedByProfile) return json(409, { error: "Username นี้ถูกใช้กับบัญชี Login อื่นแล้ว กรุณาเลือก Username อื่น" });

  const { data: usedByDirectory } = await adminClient
    .from("employee_directory").select("id").ilike("username", pattern).neq("id", directoryId).maybeSingle();
  if (usedByDirectory) return json(409, { error: "Username นี้ถูกใช้ในทะเบียนพนักงานคนอื่นแล้ว กรุณาเลือก Username อื่น" });

  // ไม่มีรหัสพนักงานก็สร้างได้: ใช้ Username เป็นรหัสแทน (หน้าเว็บจับคู่ทะเบียนกับบัญชีด้วย employee_code)
  let codeWasGenerated = false;
  if (!employeeCode) {
    employeeCode = username;
    codeWasGenerated = true;
    const { data: codeInProfiles } = await adminClient
      .from("profiles").select("user_id").eq("employee_code", employeeCode).maybeSingle();
    const { data: codeInDirectory } = await adminClient
      .from("employee_directory").select("id").eq("employee_code", employeeCode).neq("id", directoryId).maybeSingle();
    if (codeInProfiles || codeInDirectory) {
      return json(409, { error: "ใช้ Username เป็นรหัสพนักงานไม่ได้เพราะซ้ำกับรหัสที่มีอยู่ กรุณาเลือก Username อื่น" });
    }
  }

  const { data: existingCode } = await adminClient
    .from("profiles").select("user_id").eq("employee_code", employeeCode).maybeSingle();
  if (existingCode) return json(409, { error: "พนักงานคนนี้มีบัญชี Login อยู่แล้ว ให้ใช้ปุ่มจัดการรหัสผ่านแทน" });

  const allowedRoles = ["requester", "approver", "store_head", "admin"];
  const role = allowedRoles.includes(String(dir.role)) ? String(dir.role) : "requester";

  // แผนก: ใช้สิทธิ์หลายแผนกในทะเบียนก่อน ถ้าไม่มีใช้แผนกหลักของพนักงาน
  let departmentIds: string[] = [];
  const { data: accessRows } = await adminClient
    .from("employee_directory_department_access").select("department_id").eq("directory_id", directoryId);
  departmentIds = (accessRows || [])
    .map((row: { department_id: string }) => String(row.department_id || ""))
    .filter(Boolean);
  if (!departmentIds.length && dir.department_id) departmentIds = [String(dir.department_id)];
  departmentIds = [...new Set(departmentIds)];
  // แผนกไม่บังคับ: ไม่มีหรือไม่พบแผนกก็สร้างบัญชีได้ (แก้ไขภายหลังได้)
  if (departmentIds.length) {
    const { data: departments } = await adminClient.from("departments").select("id").in("id", departmentIds);
    const validIds = new Set((departments || []).map((row: { id: string }) => String(row.id)));
    departmentIds = departmentIds.filter((id) => validIds.has(id));
  }
  const primaryDepartmentId: string | null = departmentIds.length
    ? (dir.department_id && departmentIds.includes(String(dir.department_id))
        ? String(dir.department_id)
        : departmentIds[0])
    : null;

  // Supabase Auth ต้องมีอีเมล จึงใช้อีเมลภายในที่ไม่แสดงให้พนักงานเห็น
  const { data: created, error: createError } = await adminClient.auth.admin.createUser({
    email: `${username}@noemail.local`,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName, employee_code: employeeCode, username },
  });
  if (createError || !created?.user) {
    const msg = String(createError?.message || "");
    if (/already|exists|registered/i.test(msg)) {
      return json(409, { error: "Username นี้มีบัญชีอยู่ในระบบ Login แล้ว กรุณาเลือก Username อื่น" });
    }
    console.error("Create auth user failed:", msg);
    return json(400, { error: `สร้างบัญชีเข้าสู่ระบบไม่สำเร็จ${msg ? `: ${msg}` : ""}` });
  }

  const userId = created.user.id;
  const rollback = async () => {
    await adminClient.from("user_roles").delete().eq("user_id", userId);
    await adminClient.from("employee_department_access").delete().eq("user_id", userId);
    await adminClient.from("profiles").delete().eq("user_id", userId);
    await adminClient.auth.admin.deleteUser(userId);
  };

  const { error: profileError } = await adminClient.from("profiles").upsert({
    user_id: userId, employee_code: employeeCode, full_name: fullName,
    department_id: primaryDepartmentId, username, email: null, is_active: true,
    must_change_password: true,
  }, { onConflict: "user_id" });
  if (profileError) {
    await rollback();
    return json(500, { error: `บันทึกโปรไฟล์ไม่สำเร็จ: ${profileError.message}` });
  }

  const { error: accessError } = departmentIds.length
    ? await adminClient.from("employee_department_access")
        .insert(departmentIds.map((department_id) => ({ user_id: userId, department_id })))
    : { error: null };
  if (accessError) {
    await rollback();
    return json(500, { error: `บันทึกสิทธิ์แผนกไม่สำเร็จ: ${accessError.message}` });
  }

  const { error: roleError } = await adminClient.from("user_roles").insert({ user_id: userId, role });
  if (roleError) {
    await rollback();
    return json(500, { error: `บันทึกบทบาทไม่สำเร็จ: ${roleError.message}` });
  }

  // ให้ Username ในทะเบียนตรงกับที่ใช้ล็อกอินจริง (ไม่กระทบการสร้างบัญชีถ้าล้มเหลว)
  const dirSync: Record<string, unknown> = {};
  if (String(dir.username || "").trim().toLowerCase() !== username) dirSync.username = username;
  if (codeWasGenerated) dirSync.employee_code = employeeCode; // ให้หน้าเว็บจับคู่ทะเบียนกับบัญชีนี้ได้
  if (Object.keys(dirSync).length) {
    const { error: syncError } = await adminClient
      .from("employee_directory").update(dirSync).eq("id", directoryId);
    if (syncError) console.error("Sync directory username failed:", syncError.message);
  }

  // ลายเซ็นที่ผู้ดูแลเก็บไว้ในทะเบียนก่อนมีบัญชี ย้ายมาเป็นลายเซ็นของบัญชีนี้ (ไม่กระทบการสร้างบัญชีถ้าล้มเหลว)
  const signatureCopied = await copyDirectorySignature(adminClient, directoryId, userId);

  return json(200, {
    success: true,
    user_id: userId,
    username,
    signature_copied: signatureCopied,
    message: "สร้างบัญชี Login สำเร็จ ให้พนักงานเข้าสู่ระบบด้วย Username และรหัสผ่านเริ่มต้น",
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json(405, { error: "Method not allowed" });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return json(500, {
        error: "เซิร์ฟเวอร์ยังตั้งค่าไม่ครบ กรุณาตรวจสอบ Secrets ของ Edge Function",
      });
    }

    const authorization = req.headers.get("Authorization");

    if (!authorization?.startsWith("Bearer ")) {
      return json(401, { error: "กรุณาเข้าสู่ระบบใหม่" });
    }

    const accessToken = authorization.slice("Bearer ".length).trim();

    const authClient = createClient(supabaseUrl, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
      global: {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    });

    const { data: userData, error: userError } =
      await authClient.auth.getUser(accessToken);

    if (userError || !userData.user) {
      return json(401, {
        error: "เซสชันหมดอายุหรือไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่",
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const callerId = userData.user.id;

    const { data: callerRoles, error: callerRoleError } =
      await adminClient
        .from("user_roles")
        .select("role")
        .eq("user_id", callerId);

    if (callerRoleError) {
      console.error("Verify administrator failed:", callerRoleError.message);
      return json(500, {
        error: "ตรวจสอบสิทธิ์ผู้ดูแลระบบไม่สำเร็จ",
      });
    }

    if (!callerRoles?.some((item: { role: string }) => item.role === "admin")) {
      return json(403, {
        error: "คำสั่งนี้อนุญาตเฉพาะผู้ดูแลระบบ",
      });
    }

    // ปฏิเสธบัญชีผู้ดูแลที่ถูกปิดใช้งานแล้ว
    const { data: callerProfile, error: callerProfileError } =
      await adminClient
        .from("profiles")
        .select("is_active")
        .eq("user_id", callerId)
        .maybeSingle();

    if (callerProfileError) {
      return json(500, {
        error: "ตรวจสอบสถานะบัญชีผู้ดูแลระบบไม่สำเร็จ",
      });
    }

    if (!callerProfile || callerProfile.is_active === false) {
      return json(403, {
        error: "บัญชีนี้ถูกปิดใช้งานหรือไม่พบข้อมูลโปรไฟล์",
      });
    }

    const body = await req.json().catch(() => null);

    if (!body || typeof body !== "object") {
      return json(400, { error: "ข้อมูลคำขอไม่ถูกต้อง" });
    }

    const action = body.action;
    const userId =
      typeof body.user_id === "string" ? body.user_id.trim() : "";

    // ตรวจชื่อคำสั่งก่อน เพื่อไม่ให้คำสั่งที่ไม่รู้จักถูกรายงานผิดเป็น "ไม่พบรหัสผู้ใช้งาน"
    const knownActions = ["create_login", "update_password", "update_role", "deactivate", "activate"];
    if (typeof action !== "string" || !knownActions.includes(action)) {
      return json(400, { error: `ไม่รองรับคำสั่งนี้ (${String(action ?? "")})` });
    }

    // สร้างบัญชี Login ให้พนักงานในทะเบียน (ยังไม่มี user_id จึงต้องทำก่อนตรวจ user_id)
    if (action === "create_login") {
      return await createLoginForDirectory(adminClient, body as Record<string, unknown>);
    }

    if (!userId) {
      return json(400, { error: "ไม่พบรหัสผู้ใช้งาน" });
    }

    if (action === "update_password") {
      const newPassword =
        typeof body.new_password === "string" ? body.new_password : "";

      if (newPassword.length < 8) {
        return json(400, {
          error: "รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร",
        });
      }

      if (newPassword.length > 72) {
        return json(400, {
          error: "รหัสผ่านใหม่ต้องมีความยาวไม่เกิน 72 ตัวอักษร",
        });
      }

      const { data: updatedUser, error: updateError } =
        await adminClient.auth.admin.updateUserById(userId, {
          password: newPassword,
          // บัญชีที่ย้ายมาจากโปรเจกต์เก่าอาจยังไม่ยืนยันอีเมล ซึ่งทำให้ล็อกอินด้วยรหัสผ่านไม่ได้
          email_confirm: true,
        });

      if (updateError) {
        console.error("Password update failed:", updateError.message);
        const notFound =
          (updateError as { status?: number }).status === 404 ||
          /not.?found/i.test(String(updateError.message || ""));
        return json(notFound ? 404 : 400, {
          error: notFound
            ? "พบข้อมูลผู้ใช้ในตาราง profiles แต่ไม่พบบัญชีใน Supabase Auth (ข้อมูลผู้ใช้อาจย้ายมาไม่ครบ) กรุณาลบแล้วสร้างบัญชี Login ใหม่ให้พนักงานคนนี้"
            : updateError.message || "เปลี่ยนรหัสผ่านไม่สำเร็จ",
        });
      }

      if (!updatedUser.user) {
        return json(500, {
          error: "ระบบไม่สามารถยืนยันการเปลี่ยนรหัสผ่านได้",
        });
      }

      // ทดสอบล็อกอินด้วยรหัสใหม่ทันที เพื่อให้รู้ว่าใช้เข้าระบบได้จริง (ไม่ใช่แค่บันทึกสำเร็จ)
      const authEmail = updatedUser.user.email;
      if (authEmail) {
        try {
          const verifyRes = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
            method: "POST",
            headers: { "Content-Type": "application/json", apikey: anonKey },
            body: JSON.stringify({ email: authEmail, password: newPassword }),
          });
          if (!verifyRes.ok) {
            const v = await verifyRes.json().catch(() => ({}));
            const reason = v?.msg || v?.error_description || v?.message || `HTTP ${verifyRes.status}`;
            console.error("Verify new password failed:", reason);
            return json(400, {
              error: `ตั้งรหัสผ่านแล้ว แต่ทดสอบเข้าสู่ระบบด้วยรหัสใหม่ไม่ผ่าน (${reason})`,
            });
          }
        } catch (verifyError) {
          console.error("Verify new password error:", verifyError);
        }
      }

      const { data: pwProfile } = await adminClient
        .from("profiles").select("username").eq("user_id", userId).maybeSingle();

      return json(200, {
        success: true,
        message: "เปลี่ยนรหัสผ่านสำเร็จ",
        user_id: updatedUser.user.id,
        username: pwProfile?.username ?? null,
      });
    }

    // ===== เปลี่ยนบทบาท (ตรวจสอบฝั่งเซิร์ฟเวอร์) =====
    if (action === "update_role") {
      const allowedRoles = ["requester", "approver", "store_head", "admin"];
      const newRole =
        typeof body.new_role === "string" ? body.new_role.trim() : "";

      if (!allowedRoles.includes(newRole)) {
        return json(400, { error: "บทบาทที่เลือกไม่ถูกต้อง" });
      }

      const { data: currentRoleRows, error: currentRoleError } =
        await adminClient
          .from("user_roles")
          .select("role")
          .eq("user_id", userId);

      if (currentRoleError) {
        return json(500, { error: "ตรวจสอบบทบาทปัจจุบันไม่สำเร็จ" });
      }

      const currentRoleList = (currentRoleRows || []).map(
        (item: { role: string }) => item.role
      );

      // ผู้ดูแลระบบลดบทบาทของตนเองไม่ได้ เพื่อไม่ให้ระบบไม่เหลือผู้ดูแล
      if (
        userId === callerId &&
        currentRoleList.includes("admin") &&
        newRole !== "admin"
      ) {
        return json(400, {
          error: "ไม่สามารถลดบทบาทผู้ดูแลระบบของตนเองได้ กรุณาให้ผู้ดูแลระบบคนอื่นเป็นผู้เปลี่ยนให้",
        });
      }

      // ลบบทบาทเดิมทั้งหมดแล้วกำหนดบทบาทใหม่เพียงบทบาทเดียว
      const { error: deleteRolesError } = await adminClient
        .from("user_roles")
        .delete()
        .eq("user_id", userId);

      if (deleteRolesError) {
        console.error("Delete roles failed:", deleteRolesError.message);
        return json(500, {
          error: `เปลี่ยนบทบาทไม่สำเร็จ: ${deleteRolesError.message}`,
        });
      }

      const { error: insertRoleError } = await adminClient
        .from("user_roles")
        .insert({ user_id: userId, role: newRole });

      if (insertRoleError) {
        console.error("Insert role failed:", insertRoleError.message);

        // คืนบทบาทเดิม
        if (currentRoleList.length > 0) {
          const { error: restoreError } = await adminClient
            .from("user_roles")
            .insert(
              currentRoleList.map((role: string) => ({
                user_id: userId,
                role,
              }))
            );

          if (restoreError) {
            console.error("Restore roles failed:", restoreError.message);
          }
        }

        return json(500, {
          error: `เปลี่ยนบทบาทไม่สำเร็จ: ${insertRoleError.message}`,
        });
      }

      return json(200, {
        success: true,
        message: "เปลี่ยนบทบาทสำเร็จ",
        user_id: userId,
      });
    }
    // ===== จบส่วนที่เพิ่มใหม่ =====

    if (action !== "deactivate" && action !== "activate") {
      return json(400, { error: "ไม่รองรับคำสั่งนี้" });
    }

    if (action === "deactivate" && userId === callerId) {
      return json(400, {
        error: "ไม่สามารถปิดใช้งานบัญชีของตนเองได้",
      });
    }

    const { data: targetProfile, error: targetProfileError } =
      await adminClient
        .from("profiles")
        .select("user_id, is_active, full_name")
        .eq("user_id", userId)
        .maybeSingle();

    if (targetProfileError) {
      return json(500, {
        error: "ไม่สามารถตรวจสอบข้อมูลผู้ใช้งานเป้าหมายได้",
      });
    }

    if (!targetProfile) {
      return json(404, {
        error: "ไม่พบข้อมูลโปรไฟล์ผู้ใช้งานในตาราง profiles",
      });
    }

    const { data: targetRoles, error: targetRoleError } =
      await adminClient
        .from("user_roles")
        .select("role")
        .eq("user_id", userId);

    if (targetRoleError) {
      return json(500, {
        error: "ตรวจสอบบทบาทของผู้ใช้งานไม่สำเร็จ",
      });
    }

    const targetIsAdmin =
      targetRoles?.some((item: { role: string }) => item.role === "admin") ??
      false;

    if (action === "deactivate" && targetIsAdmin) {
      const { data: activeProfiles, error: activeProfilesError } =
        await adminClient
          .from("profiles")
          .select("user_id, is_active");

      if (activeProfilesError) {
        return json(500, {
          error: "ตรวจสอบผู้ดูแลระบบที่ยังใช้งานอยู่ไม่สำเร็จ",
        });
      }

      const activeProfileIds = new Set(
        (activeProfiles || [])
          .filter((profile: { user_id: string; is_active: boolean | null }) =>
            profile.is_active !== false
          )
          .map((profile: { user_id: string }) => profile.user_id)
      );

      const { data: allAdminRoles, error: allAdminRolesError } =
        await adminClient
          .from("user_roles")
          .select("user_id")
          .eq("role", "admin");

      if (allAdminRolesError) {
        return json(500, {
          error: "ตรวจสอบจำนวนผู้ดูแลระบบไม่สำเร็จ",
        });
      }

      const activeAdminIds = new Set(
        (allAdminRoles || [])
          .map((item: { user_id: string }) => item.user_id)
          .filter((id: string) => activeProfileIds.has(id))
      );

      if (activeAdminIds.size <= 1 && activeAdminIds.has(userId)) {
        return json(400, {
          error: "ไม่สามารถปิดใช้งานผู้ดูแลระบบคนสุดท้ายได้ กรุณากำหนดผู้ดูแลคนอื่นก่อน",
        });
      }
    }

    if (action === "deactivate") {
      if (targetProfile.is_active === false) {
        return json(200, {
          success: true,
          message: "บัญชีนี้ปิดใช้งานอยู่แล้ว",
          user_id: userId,
        });
      }

      // ระงับการเข้าสู่ระบบก่อน
      const { error: banError } =
        await adminClient.auth.admin.updateUserById(userId, {
          ban_duration: "876000h",
        });

      if (banError) {
        console.error("Ban user failed:", banError.message);
        return json(400, {
          error: `ระงับบัญชีไม่สำเร็จ: ${banError.message}`,
        });
      }

      // จากนั้นตั้งสถานะโปรไฟล์เป็นไม่ใช้งาน
      const { data: updatedProfiles, error: profileUpdateError } =
        await adminClient
          .from("profiles")
          .update({ is_active: false })
          .eq("user_id", userId)
          .select("user_id");

      if (profileUpdateError || !updatedProfiles?.length) {
        // พยายามยกเลิกการระงับ หากเปลี่ยนสถานะโปรไฟล์ไม่สำเร็จ
        const { error: rollbackError } =
          await adminClient.auth.admin.updateUserById(userId, {
            ban_duration: "none",
          });

        if (rollbackError) {
          console.error("Rollback unban failed:", rollbackError.message);
        }

        return json(500, {
          error:
            profileUpdateError?.message ||
            "เปลี่ยนสถานะโปรไฟล์ไม่สำเร็จ กรุณาตรวจสอบข้อมูลและสิทธิ์",
        });
      }

      return json(200, {
        success: true,
        message: "ปิดใช้งานบัญชีสำเร็จ โดยเก็บข้อมูลและประวัติเดิมไว้",
        user_id: userId,
      });
    }

    // action === "activate"
    if (targetProfile.is_active === true) {
      // ตรวจสอบและคืนสถานะ Auth ให้ตรงกับโปรไฟล์ แม้โปรไฟล์จะเปิดอยู่แล้ว
      const { error: unbanError } =
        await adminClient.auth.admin.updateUserById(userId, {
          ban_duration: "none",
        });

      if (unbanError) {
        return json(400, {
          error: `เปิดใช้งานบัญชีในระบบเข้าสู่ระบบไม่สำเร็จ: ${unbanError.message}`,
        });
      }

      return json(200, {
        success: true,
        message: "บัญชีนี้เปิดใช้งานอยู่แล้ว",
        user_id: userId,
      });
    }

    const { data: activatedProfiles, error: activateProfileError } =
      await adminClient
        .from("profiles")
        .update({ is_active: true })
        .eq("user_id", userId)
        .select("user_id");

    if (activateProfileError || !activatedProfiles?.length) {
      return json(500, {
        error:
          activateProfileError?.message ||
          "เปิดใช้งานโปรไฟล์ไม่สำเร็จ",
      });
    }

    const { error: unbanError } =
      await adminClient.auth.admin.updateUserById(userId, {
        ban_duration: "none",
      });

    if (unbanError) {
      // หากปลดระงับ Auth ไม่สำเร็จ ให้คืนโปรไฟล์เป็นไม่ใช้งาน
      const { error: rollbackError } = await adminClient
        .from("profiles")
        .update({ is_active: false })
        .eq("user_id", userId);

      if (rollbackError) {
        console.error("Rollback profile status failed:", rollbackError.message);
      }

      return json(400, {
        error: `เปิดใช้งานบัญชีไม่สำเร็จ: ${unbanError.message}`,
      });
    }

    return json(200, {
      success: true,
      message: "เปิดใช้งานบัญชีสำเร็จ",
      user_id: userId,
    });
  } catch (error) {
    console.error(
      "admin-manage-user error:",
      error instanceof Error ? error.message : error
    );

    return json(500, {
      error:
        error instanceof Error
          ? error.message
          : "เกิดข้อผิดพลาดภายในระบบ",
    });
  }
});
