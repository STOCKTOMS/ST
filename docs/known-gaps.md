# สิ่งที่ยังขาด / ควรทำต่อ

อัปเดต 11 พ.ย. 2026 รายการที่แก้แล้วดู [changelog.md](changelog.md)

## 1. ต้องหามาใส่ใน repo (ไม่อยู่ในชุดไฟล์ที่ได้รับ)
ถ้าฐานข้อมูลหรือฟังก์ชันบน Supabase เสียหาย จะสร้างกลับจาก repo นี้ไม่ได้ จนกว่าจะส่งออกมาเก็บ
- **โครงสร้างฐานข้อมูลทั้งหมด:** ตารางพื้นฐาน (รวม `user_signatures`, `departments`), นโยบาย RLS, ฟังก์ชัน RPC และ migration ที่ README อ้างถึง
  รายชื่อครบอยู่ใน [supabase/migrations/README.md](../supabase/migrations/README.md) ส่งออกด้วย `supabase db dump --schema public > supabase/schema.sql`
- **Edge Functions:** `push-send`, `approval-reminder`, `weekly-summary`, `ai-parse-request`, `_shared/stock-query.ts` ยังไม่อยู่ใน repo (`supabase functions download <ชื่อ>`)
  ใน repo มี 7 ตัว: `login-with-username`, `invite-employee`, `admin-manage-user`, `admin-delete-user`, `line-push`, `line-digest`, `line-webhook`
  `AiDraftBox` (ต้องใช้ `ai-parse-request`) ยังไม่ถูกเชื่อมเข้าหน้าใด จึงไม่กระทบระบบที่ใช้งานอยู่
- migration `20261109_receive_details_minmax.sql` (`record_receive_details`) ควรเพิ่ม `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon;` ก่อน `GRANT EXECUTE ... TO authenticated;`

## 2. ยังไม่ได้ตรวจ
- `npm ci && npm run check` (lint + build) **ยังไม่ได้รัน** เพราะสภาพแวดล้อมที่ตรวจไม่มีเครือข่ายสำหรับติดตั้งแพ็กเกจ
  สิ่งที่ตรวจแล้วคือ bundle ทั้งโปรเจกต์ด้วย esbuild ผ่าน (import ครบ, syntax ถูก) แต่ยังไม่ได้ผ่าน ESLint และ Vite จริง
  **รัน `npm ci && npm run check` ก่อน deploy ทุกครั้ง**
- ยังไม่ได้ทดสอบหน้าจอจริง โดยเฉพาะโหมดจัดการลายเซ็นแทนพนักงานของ `SignatureManager` (ต้องรัน `20261111c_admin_manage_signatures.sql` ก่อน)

## 3. ความปลอดภัย
- `login-with-username` เปิดโดยไม่ตรวจ JWT (จำเป็นเพราะยังไม่ได้ Login) และตั้ง CORS เป็น `*` **จำกัดจำนวนครั้งที่ลองรหัสผิดแล้ว (7 ธ.ค. 2026)** ต้องรัน `20261113_security_hardening.sql` ก่อน ไม่งั้นระบบจะปล่อยผ่านโดยไม่จำกัด
  ข้อแลกเปลี่ยน: ผู้ไม่หวังดีที่ลองผิดต่อเนื่องอาจทำให้ username นั้นถูกล็อก 15 นาทีได้
- Edge Functions ล็อก import เป็น `npm:@supabase/supabase-js@2.118.0` แล้ว ตรวจให้ตรงกับ `package.json` และอัปเดตเมื่ออัปเกรด
- `must_change_password` บังคับฝั่งหน้าเว็บเท่านั้น (ผู้ใช้ที่ไม่ผ่านหน้าเว็บ เช่น เรียก API ตรงด้วย token ของตัวเอง ยังใช้งานได้ก่อนเปลี่ยนรหัส) ถ้าต้องบังคับที่ฝั่งฐานข้อมูล ต้องเพิ่มเงื่อนไขใน RLS/RPC ซึ่งต้องดู schema จริงก่อน
- ตัวนับรหัสผูกบัญชี LINE ใน `line-webhook` เก็บในหน่วยความจำของ function (best-effort) ถ้าต้องการแน่นหนา ให้เก็บตัวนับในตาราง
- ไม่พบ key หรือ secret ฝังในไฟล์ใดของ repo แต่ถ้าเคยส่งไฟล์ `.env` จริงให้ผู้อื่น ให้ตรวจว่า key ที่ใช้เป็น publishable key เท่านั้น
- ชื่อพนักงานจริงอยู่ใน `private/` (ไม่ขึ้น git) อย่าย้ายกลับมา

## 4. โค้ดที่ยังไม่ถูกเรียกใช้
ย้ายไว้ใน `docs/archive/unused-components/` (ไม่ถูก build) ตัดสินใจว่าจะเชื่อมกลับหรือลบ: `ProductDetailPage`, `RequestCancellationPanel`, `WorkflowStatusPage`, `DashboardHero`, `RequestStatusDonut`
`src/components/` มีอีก 3 ไฟล์ที่รอเชื่อม: `PushToggle`, `PhotoAttach`, `AiDraftBox` (วิธีเชื่อมดู [upgrade-pack.md](upgrade-pack.md))
ตรวจจาก import แบบ static ถ้ามีโค้ดเรียกผ่านตัวแปรที่ประกอบพาธเอง ให้ย้ายกลับ

## 5. งานปรับปรุงโครงสร้าง (ไม่เร่งด่วน)
ยังไม่ได้ทำ เพราะเสี่ยงสูงถ้าไม่มี build/test จริงรองรับ:
- แยกไฟล์ใหญ่: `App.jsx` (~3,200 บรรทัด), `App.css` (~3,900), `AdminUsers.jsx` (~2,200), `StockRequestPage.jsx` (~1,900)
- จัดกลุ่มเมนูใน `App.jsx`: ภาพรวม / งานเบิก–คืน / คลังสินค้า / อนุมัติและจ่ายของ / รายงานและส่งออก / ตั้งค่าระบบ
- ล้าง `employee_code` ที่ยังค้างใน `App.jsx`, `pages/AdminUsers.jsx`, `pages/ChainOfCommandPage.jsx` (ตัวนำเข้า CSV ยังใช้เป็นรหัสภายในทางเทคนิค ต้องแก้พร้อม Edge Function `invite-employee` และ migration)

## 6. ข้อมูลที่เป็นตัวแทนชั่วคราว
- ไอคอนใน `public/` (favicon, `pwa-192.png`, `pwa-512.png`, `apple-touch-icon.png`) เป็นตัวแทน ให้เปลี่ยนเป็นโลโก้จริง
  **ถ้าโปรเจกต์จริงของคุณมี `public/` อยู่แล้ว อย่าให้ไฟล์ในนี้เขียนทับ**
- `public/sw.js` เขียนใหม่ตามรูปแบบ payload `{title, body, url}` ตรวจให้ตรงกับ `push-send` ของคุณ
- ทะเบียนพนักงานที่ลายเซ็นเก็บใน `employee_directory_signatures` ยังไม่มีโค้ดส่วนใดอ่านไปใส่ในเอกสาร (เอกสารอ่านจาก `user_signatures` เท่านั้น)
