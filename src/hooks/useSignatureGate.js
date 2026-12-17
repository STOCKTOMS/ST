import { useEffect, useState } from 'react';
import { supabase } from '../lib/core/supabase.js';

// ประตูบังคับมีลายเซ็น: ผู้ใช้ที่ยังไม่มีลายเซ็นถูกล็อกให้ใช้ได้เฉพาะหน้าจัดการลายเซ็น
// ตรวจตอนเข้าระบบ และตรวจซ้ำเงียบ ๆ เมื่อกลับมาที่หน้าต่างนี้ (เช่น เพิ่มลายเซ็นจากอีกแท็บ)
//   hasSignature = null (กำลังตรวจ) | true | false
//   signatureLocked = ล็อกอินแล้วแต่ยังไม่ยืนยันว่ามีลายเซ็น
// ย้ายมาจาก MainApp ใน App.jsx โดยไม่เปลี่ยนตรรกะ
export default function useSignatureGate(user) {
  const [hasSignature, setHasSignature] = useState(null);
  const [signatureCheckError, setSignatureCheckError] = useState('');
  const [signatureRecheck, setSignatureRecheck] = useState(0);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) {
      setHasSignature(null);
      setSignatureCheckError('');
      return undefined;
    }
    let cancelled = false;

    const check = async (silent) => {
      const { data, error } = await supabase
        .from('user_signatures')
        .select('user_id')
        .eq('user_id', userId)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        // ตรวจซ้ำเงียบ ๆ แล้วพลาด ให้คงสถานะเดิมไว้ ไม่ล็อกผู้ใช้เพราะเน็ตหลุดชั่วคราว
        if (!silent) setSignatureCheckError(error.message || 'ตรวจสอบลายเซ็นไม่สำเร็จ');
        return;
      }
      setSignatureCheckError('');
      setHasSignature(Boolean(data));
    };

    check(false);
    const recheck = () => {
      if (document.visibilityState === 'visible') check(true);
    };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [userId, signatureRecheck]);

  return {
    hasSignature,
    setHasSignature,
    signatureCheckError,
    signatureLocked: Boolean(user) && hasSignature !== true,
    retrySignatureCheck: () => {
      setSignatureCheckError('');
      setSignatureRecheck((key) => key + 1);
    },
  };
}
