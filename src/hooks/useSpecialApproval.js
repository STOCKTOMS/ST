import { useEffect, useState } from 'react';
import { supabase } from '../lib/core/supabase.js';

// ผู้ที่ถูกกำหนดเป็นผู้อนุมัติกรณีพิเศษ ต้องเห็นเมนู "อนุมัติใบเบิก" แม้ไม่มีบทบาทผู้อนุมัติ
// (ถ้ายังไม่ได้รัน migration 20261119 คอลัมน์จะไม่มี → ถือว่าไม่มี ไม่กระทบส่วนอื่น)
// ย้ายมาจาก MainApp ใน App.jsx โดยไม่เปลี่ยนตรรกะ
export default function useSpecialApproval(user, reloadKey, liveRefreshKey, onChecked) {
  const [hasSpecialApproval, setHasSpecialApproval] = useState(false);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) {
      setHasSpecialApproval(false);
      return undefined;
    }
    let active = true;
    (async () => {
      try {
        const { count, error } = await supabase
          .from('stock_requests')
          .select('id', { count: 'exact', head: true })
          .eq('special_approval', true)
          .eq('special_approver_id', userId)
          .in('status', ['pending_department', 'pending_final']);
        if (active) setHasSpecialApproval(!error && (count ?? 0) > 0);
      } catch {
        if (active) setHasSpecialApproval(false);
      }
      if (active) onChecked?.(userId); // ตรวจเสร็จแล้ว (onChecked ต้องคงที่ เช่น setState)
    })();
    return () => {
      active = false;
    };
  }, [userId, reloadKey, liveRefreshKey, onChecked]);

  return hasSpecialApproval;
}
