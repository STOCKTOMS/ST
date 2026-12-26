import { useState } from 'react';

// ขนาดตัวอักษรบนมือถือ จำไว้ในเครื่องของผู้ใช้
const KEY = 'mobile-text-size';
const SIZES = [['normal', 'ปกติ'], ['big', 'ใหญ่'], ['huge', 'ใหญ่มาก']];

function load() {
  try { return localStorage.getItem(KEY) || 'normal'; } catch { return 'normal'; }
}
const apply = (size) => { document.documentElement.dataset.text = size; };
apply(load()); // ใช้ค่าที่จำไว้ตั้งแต่เปิดแอป

export default function TextSize() {
  const [size, setSize] = useState(load);
  function pick(next) {
    setSize(next);
    apply(next);
    try { localStorage.setItem(KEY, next); } catch { /* บันทึกไม่ได้ก็ยังใช้ได้รอบนี้ */ }
  }
  return (
    <div className="text-size" role="group" aria-label="ขนาดตัวอักษร">
      <b>ขนาดตัวอักษร</b>
      {SIZES.map(([value, name]) => (
        <button key={value} type="button" aria-pressed={size === value} onClick={() => pick(value)}>{name}</button>
      ))}
    </div>
  );
}
