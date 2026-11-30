import { lazy } from 'react';

/**
 * lazy() ที่ทนต่อการ deploy เวอร์ชันใหม่ระหว่างที่ผู้ใช้เปิดหน้าเว็บค้างไว้
 * (ไฟล์ chunk เก่าถูกลบแล้วทำให้โหลดไม่ได้) → รีโหลดหน้าเว็บให้อัตโนมัติ 1 ครั้ง
 */
export default function lazyPage(factory) {
  return lazy(async () => {
    try {
      const mod = await factory();
      sessionStorage.removeItem('chunk-reloaded');
      return mod;
    } catch (err) {
      if (!sessionStorage.getItem('chunk-reloaded')) {
        sessionStorage.setItem('chunk-reloaded', '1');
        window.location.reload();
        return new Promise(() => {}); // รอให้หน้าเว็บรีโหลด
      }
      throw err;
    }
  });
}
