// ตัวช่วยผูกรูปแนบกับเอกสารหลังบันทึกเอกสารสำเร็จ (ย้ายจาก pages/request/RequestReturnPage.jsx ไม่เปลี่ยนตรรกะ)

// ข้อความต่อท้ายข้อความสำเร็จเมื่อผูกรูปไม่สำเร็จ (เอกสารยังถูกส่งแล้ว)
export const PHOTO_ATTACH_FAILED_NOTE = ' (แต่แนบรูปไม่สำเร็จ กรุณาแจ้งผู้ดูแลระบบ)';

// หา id ของใบคืนของที่เพิ่งสร้างจากผลลัพธ์ของ RPC create_return_for_approval
// RPC ส่งเลขที่ใบคืนกลับมาแน่นอน แต่ชื่อฟิลด์ id อาจต่างกัน จึงลองหลายชื่อ แล้วค้นจากเลขที่ใบคืนเป็นทางสำรอง
// throw เมื่อหาไม่ได้ หรือคิวรีพลาด (ผู้เรียกจับแล้วแจ้งผู้ใช้)
export async function resolveReturnRefId(client, result) {
  let refId = result?.result_return_request_id || result?.return_request_id || result?.id || null;
  const refNo = result?.result_return_request_no || result?.return_request_no;
  if (!refId && refNo) {
    const { data: found, error: findError } = await client
      .from('stock_return_requests')
      .select('id')
      .eq('return_request_no', refNo)
      .maybeSingle();
    if (findError) throw findError;
    refId = found?.id || null;
  }
  if (!refId) throw new Error('ไม่พบรหัสใบคืนของสำหรับผูกรูป');
  return refId;
}

// ---------- รูปของฉบับร่างใบคืนของ (ref_type = 'return_draft') ----------
// ฉบับร่างบันทึกซ้ำได้หลายครั้ง และ request_photos.storage_path ต้องไม่ซ้ำ จึงซิงก์ตามส่วนต่างแทนการ insert ทั้งชุด
const DRAFT_REF = 'return_draft';
const BUCKET = 'request-photos';

// รูปที่ผูกกับฉบับร่างอยู่ตอนนี้ → [{ path }]
export async function loadDraftPhotos(client, draftId) {
  if (!draftId) return [];
  const { data, error } = await client
    .from('request_photos')
    .select('storage_path')
    .eq('ref_type', DRAFT_REF)
    .eq('ref_id', String(draftId));
  if (error) throw error;
  return (data ?? []).map((row) => ({ path: row.storage_path }));
}

// ทำให้รูปที่ผูกกับฉบับร่างตรงกับ photos (เพิ่มที่ขาด ลบที่ถูกเอาออก) แล้วลบไฟล์ที่เอาออกใน storage แบบไม่บังคับสำเร็จ
export async function syncDraftPhotos(client, draftId, photos) {
  if (!draftId) return;
  const wanted = (photos ?? []).map((p) => p.path);
  const have = (await loadDraftPhotos(client, draftId)).map((p) => p.path);
  const toAdd = wanted.filter((path) => !have.includes(path));
  const toRemove = have.filter((path) => !wanted.includes(path));
  if (toAdd.length) {
    const { error } = await client
      .from('request_photos')
      .insert(toAdd.map((path) => ({ ref_type: DRAFT_REF, ref_id: String(draftId), storage_path: path })));
    if (error) throw error;
  }
  if (toRemove.length) {
    const { error } = await client
      .from('request_photos')
      .delete()
      .eq('ref_type', DRAFT_REF)
      .eq('ref_id', String(draftId))
      .in('storage_path', toRemove);
    if (error) throw error;
    // ลบไฟล์จริง: ถ้าพลาดก็ปล่อย (เหลือไฟล์ค้างโดยไม่มีแถวผูก ไม่กระทบการใช้งาน)
    await client.storage.from(BUCKET).remove(toRemove).catch(() => {});
  }
}

// ส่งฉบับร่างเป็นใบคืนจริงแล้ว: ย้ายรูปของฉบับร่างไปผูกกับใบคืนของ
export async function moveDraftPhotosToReturn(client, draftId, returnRefId) {
  if (!draftId || !returnRefId) return;
  const { error } = await client
    .from('request_photos')
    .update({ ref_type: 'return_request', ref_id: String(returnRefId) })
    .eq('ref_type', DRAFT_REF)
    .eq('ref_id', String(draftId));
  if (error) throw error;
}

// ---------- จำนวนรูปของฉบับร่างหลายใบ (หน้า "ฉบับร่างของฉัน") ----------
// คิวรีครั้งเดียวต่อชนิดเอกสาร (ไม่คิวรีทีละใบ) คืน { [id เป็นข้อความ]: จำนวนรูป } เฉพาะใบที่มีรูป
// คิวรีพลาด (เช่น ยังไม่ได้รัน migration) → คืนวัตถุว่าง ไม่ให้กระทบหน้าที่เรียก
export async function countPhotosByRef(client, refType, ids) {
  const refIds = [...new Set((ids ?? []).filter((id) => id !== null && id !== undefined && id !== '').map(String))];
  if (!refIds.length) return {};
  const { data, error } = await client
    .from('request_photos')
    .select('ref_id')
    .eq('ref_type', refType)
    .in('ref_id', refIds);
  if (error) return {};
  const counts = {};
  for (const row of data ?? []) counts[row.ref_id] = (counts[row.ref_id] || 0) + 1;
  return counts;
}
