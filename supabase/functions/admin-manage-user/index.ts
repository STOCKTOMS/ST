import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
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
        });

      if (updateError) {
        console.error("Password update failed:", updateError.message);
        return json(400, {
          error: updateError.message || "เปลี่ยนรหัสผ่านไม่สำเร็จ",
        });
      }

      if (!updatedUser.user) {
        return json(500, {
          error: "ระบบไม่สามารถยืนยันการเปลี่ยนรหัสผ่านได้",
        });
      }

      return json(200, {
        success: true,
        message: "เปลี่ยนรหัสผ่านสำเร็จ",
        user_id: updatedUser.user.id,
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
