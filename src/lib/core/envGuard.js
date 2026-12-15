// ต้อง import เป็นตัวแรกใน main.jsx
// ถ้าไม่ได้ตั้งค่า Supabase (.env.local / ตัวแปรตอน deploy) supabase.js จะ throw ตอนโหลด ทำให้หน้าขาว
// ไฟล์นี้จึงแสดงข้อความบอกสาเหตุลงใน #root ก่อน (เดิมใช้ import('./App.jsx') แบบ dynamic เพื่อจับ error นี้
// แต่ทำให้โหลดไฟล์เป็นทอด ๆ ตอนเปิดแอป จึงเปลี่ยนเป็น import ตรง)
const missing = !import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (missing && typeof document !== 'undefined') {
  const root = document.getElementById('root');
  if (root) {
    const box = document.createElement('div');
    box.setAttribute('role', 'alert');
    box.style.cssText =
      'max-width:820px;margin:40px auto;padding:20px;border:1px solid #fecaca;background:#fef2f2;color:#7f1d1d;border-radius:10px;font-family:inherit';
    const title = document.createElement('h2');
    title.style.cssText = 'margin-top:0;color:#991b1b';
    title.textContent = 'ยังไม่ได้ตั้งค่าการเชื่อมต่อฐานข้อมูล';
    const text = document.createElement('p');
    text.textContent = import.meta.env.PROD
      ? 'กรุณาแจ้งผู้ดูแลระบบ'
      : 'กรุณาตรวจสอบ VITE_SUPABASE_URL และ VITE_SUPABASE_PUBLISHABLE_KEY ในไฟล์ .env.local';
    box.append(title, text);
    root.replaceChildren(box);
  }
}
