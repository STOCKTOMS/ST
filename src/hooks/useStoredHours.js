import { useState } from 'react';
import { browserStorage, loadStoredHours, parseHours, saveStoredHours } from '../lib/core/storedHours.js';

/**
 * ช่องกรอกชั่วโมงที่จำค่าไว้ในเครื่อง
 * - พิมพ์ได้อิสระ (ลบทั้งหมดแล้วพิมพ์ใหม่ได้) ค่าที่ใช้คำนวณเปลี่ยนเมื่อข้อความเป็นจำนวนเต็ม 1–720 เท่านั้น
 * - ออกจากช่อง (blur) แล้วข้อความไม่ถูกต้อง จะคืนเป็นค่าที่ใช้อยู่
 * คืน { hours, inputProps } โดย inputProps ใส่ลงใน <input> ได้ตรง ๆ
 */
export default function useStoredHours(key, fallback) {
  const [hours, setHours] = useState(() => loadStoredHours(browserStorage(), key, fallback));
  const [text, setText] = useState(() => String(hours));

  const onChange = (e) => {
    const raw = e.target.value;
    setText(raw);
    const n = parseHours(raw);
    if (n != null) {
      setHours(n);
      const storage = browserStorage();
      if (storage) saveStoredHours(storage, key, n);
    }
  };
  const onBlur = () => setText(String(hours));

  return { hours, inputProps: { type: 'number', min: 1, max: 720, step: 1, inputMode: 'numeric', value: text, onChange, onBlur } };
}
