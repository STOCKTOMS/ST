// ตัวช่วยผูกรูปแนบกับเอกสารหลังบันทึกเอกสารสำเร็จ (ย้ายจาก pages/request/RequestReturnPage.jsx ไม่เปลี่ยนตรรกะ)

// ข้อความต่อท้ายข้อความสำเร็จเมื่อผูกรูปไม่สำเร็จ (เอกสารยังถูกส่งแล้ว)
export const PHOTO_ATTACH_FAILED_NOTE = ' (แต่แนบรูปไม่สำเร็จ กรุณาแจ้งผู้ดูแลระบบ)';

// หา id ของใบคืนของที่เพิ่งสร้างจากผลลัพธ์ของ RPC create_return_for_approval
// RPC ส่งเลขที่ใบคืนกลับมาแน่นอน แต่ชื่อฟิลด์ id อาจต่างกัน จึงลองหลายชื่อ แล้วค้นจากเลขที่ใบคืนเป็นทางสำรอง
// throw เมื่อหาไม่ได้ หรือคิวรีพลาด (ผู้เรียกจับแล้วแจ้งผู้ใช้)
export async function resolveReturnRefId(client, result) {
  let refId = result?.result_return_request_id || result?.return_request_id || result?.id || null;
  if (!refId && result?.result_return_request_no) {
    const { data: found, error: findError } = await client
      .from('stock_return_requests')
      .select('id')
      .eq('return_request_no', result.result_return_request_no)
      .maybeSingle();
    if (findError) throw findError;
    refId = found?.id || null;
  }
  if (!refId) throw new Error('ไม่พบรหัสใบคืนของสำหรับผูกรูป');
  return refId;
}
