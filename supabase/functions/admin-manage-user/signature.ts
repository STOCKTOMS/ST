// คัดลอกลายเซ็นของพนักงานในทะเบียน (employee_directory_signatures) ไปเป็นลายเซ็นของบัญชีที่เพิ่งสร้าง (user_signatures)
// เอกสารทุกใบอ้างผู้ลงนามด้วย user_id และอ่านจาก user_signatures เท่านั้น ถ้าไม่คัดลอก
// ลายเซ็นที่ผู้ดูแลเก็บไว้ในทะเบียนก่อนพนักงานมีบัญชีจะไม่ถูกใช้ในเอกสารเลย
//
// คืน true เมื่อคัดลอกแล้ว, false เมื่อไม่มีลายเซ็นในทะเบียน/ข้อมูลไม่ใช่รูปภาพ/ทำไม่สำเร็จ
// ไม่ throw: ความล้มเหลวตรงนี้ต้องไม่ทำให้การสร้างบัญชีล้ม (พนักงานเซ็นเองทีหลังได้)
// ไม่ทับลายเซ็นที่บัญชีมีอยู่แล้ว (ignoreDuplicates)

// deno-lint-ignore no-explicit-any
export async function copyDirectorySignature(adminClient: any, directoryId: string, userId: string): Promise<boolean> {
  try {
    if (!directoryId || !userId) return false;
    const { data, error } = await adminClient
      .from("employee_directory_signatures")
      .select("signature_data")
      .eq("employee_directory_id", directoryId)
      .maybeSingle();
    if (error) {
      console.error("Read directory signature failed:", error.message);
      return false;
    }
    const signature = typeof data?.signature_data === "string" ? data.signature_data : "";
    if (!/^data:image\/(png|jpeg|webp);base64,/.test(signature)) return false;

    const { error: upsertError } = await adminClient
      .from("user_signatures")
      .upsert(
        { user_id: userId, signature_data: signature, updated_at: new Date().toISOString() },
        { onConflict: "user_id", ignoreDuplicates: true },
      );
    if (upsertError) {
      console.error("Copy directory signature failed:", upsertError.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error("Copy directory signature threw:", err instanceof Error ? err.message : String(err));
    return false;
  }
}
