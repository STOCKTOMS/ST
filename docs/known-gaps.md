# สิ่งที่ยังขาด / ควรทำต่อ

อัปเดต 7 ธ.ค. 2026 รายการที่แก้แล้วดู [changelog.md](changelog.md)

## 1. ต้องหามาใส่ใน repo (ไม่อยู่ในชุดไฟล์ที่ได้รับ)
ถ้าฐานข้อมูลหรือฟังก์ชันบน Supabase เสียหาย จะสร้างกลับจาก repo นี้ไม่ได้ จนกว่าจะส่งออกมาเก็บ
- **โครงสร้างฐานข้อมูลทั้งหมด:** ตารางพื้นฐาน (รวม `user_signatures`, `departments`), นโยบาย RLS, ฟังก์ชัน RPC และ migration ที่ README อ้างถึง
  รายชื่อครบอยู่ใน [supabase/migrations/README.md](../supabase/migrations/README.md) ส่งออกด้วย `supabase db dump --schema public > supabase/schema.sql`
- **Edge Functions:** `push-send`, `approval-reminder`, `weekly-summary`, `_shared/stock-query.ts` ยังไม่อยู่ใน repo (`supabase functions download <ชื่อ>`)
  ใน repo มี 8 ตัว: `login-with-username`, `invite-employee`, `admin-manage-user`, `admin-delete-user`, `line-push`, `line-digest`, `line-webhook`, `ai-parse-request` (เพิ่ม REV.14 ต้อง deploy และตั้ง `ANTHROPIC_API_KEY` ดู [setup/ai-draft.md](setup/ai-draft.md))
  ส่งออก schema ได้ด้วย `npm run db:schema` (ต้องมี `SUPABASE_DB_URL`) แล้ว commit `supabase/schema.sql`
- migration `20261109_receive_details_minmax.sql` (`record_receive_details`) ควรเพิ่ม `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon;` ก่อน `GRANT EXECUTE ... TO authenticated;`

## 2. ยังไม่ได้ตรวจ
- ตรวจล่าสุด 10 ธ.ค. 2026: `npm install --legacy-peer-deps` + `npm run check` (lint + build) + `npm test` (25 tests) **ผ่านทั้งหมด**
  14 ธ.ค. 2026: เพิ่ม `package-lock.json` และ `.npmrc` (`legacy-peer-deps=true`) แล้ว `npm install` / `npm ci` ใช้ได้ปกติ ตรวจ `npm ci` บนโฟลเดอร์ว่างผ่าน ถ้าเปลี่ยน dependency ให้รัน `npm install` แล้ว commit lockfile ใหม่
  **รัน `npm run check` ก่อน deploy ทุกครั้ง**
- ยังไม่ได้ทดสอบหน้าจอจริง โดยเฉพาะโหมดจัดการลายเซ็นแทนพนักงานของ `SignatureManager` (ต้องรัน `20261111c_admin_manage_signatures.sql` ก่อน)

## 3. ความปลอดภัย
- `AiDraftBox` พร้อม Edge Function `ai-parse-request` และตัวช่วย `aiDraft.js` เตรียมไว้แล้ว (REV.14) แต่ถอดออกจากหน้าสร้างใบเบิก ไม่แสดงบนหน้าเว็บ ถ้าจะเปิดใช้ ให้ deploy ฟังก์ชัน ทดสอบเรียก Anthropic API จริง แล้ว import `AiDraftBox` กับ `mergeDraftItems` กลับเข้า `CreateStockRequestPage.jsx`
- `npm audit --omit=dev` พบช่องโหว่ระดับ high 2 รายการ มาจาก `exceljs` → `unzipper` (Zip Slip ตอนแตกไฟล์ zip) ระบบนี้ใช้ exceljs เขียนไฟล์ .xlsx เท่านั้น ไม่ได้อ่าน/แตก zip จากผู้ใช้ จึงเสี่ยงต่ำ แต่ขั้นตอน `npm audit` ใน CI จะไม่ผ่านจนกว่า exceljs จะออกรุ่นแก้ (หรือปรับ CI ให้ยอมรับรายการนี้)
- `login-with-username` เปิดโดยไม่ตรวจ JWT (จำเป็นเพราะยังไม่ได้ Login) และตั้ง CORS เป็น `*` **จำกัดจำนวนครั้งที่ลองรหัสผิดแล้ว (7 ธ.ค. 2026)** ต้องรัน `20261113_security_hardening.sql` ก่อน ไม่งั้นระบบจะปล่อยผ่านโดยไม่จำกัด
  ข้อแลกเปลี่ยน: ผู้ไม่หวังดีที่ลองผิดต่อเนื่องอาจทำให้ username นั้นถูกล็อก 15 นาทีได้
- Edge Functions ล็อก import เป็น `npm:@supabase/supabase-js@2.118.0` แล้ว ตรวจให้ตรงกับ `package.json` และอัปเดตเมื่ออัปเกรด
- `must_change_password` บังคับฝั่งหน้าเว็บเท่านั้น (ผู้ใช้ที่ไม่ผ่านหน้าเว็บ เช่น เรียก API ตรงด้วย token ของตัวเอง ยังใช้งานได้ก่อนเปลี่ยนรหัส) ถ้าต้องบังคับที่ฝั่งฐานข้อมูล ต้องเพิ่มเงื่อนไขใน RLS/RPC ซึ่งต้องดู schema จริงก่อน
- ตัวนับรหัสผูกบัญชี LINE ใน `line-webhook` **ย้ายไปเก็บในตาราง `line_link_failures` แล้ว (7 ธ.ค. 2026)** ต้องรัน `20261114_line_link_failures.sql` ก่อน ไม่งั้นจะถอยไปใช้ตัวนับในหน่วยความจำ
- CORS ของ Edge Functions (`login-with-username`, `admin-manage-user`, `admin-delete-user`, `invite-employee`) จำกัดโดเมนได้ด้วย secret `ALLOWED_ORIGIN` (ค่าเดียว เช่น `https://toms-stock.xxx.workers.dev`) ถ้าไม่ตั้งจะเป็น `*` เหมือนเดิม
- `public/_headers` เพิ่ม security headers แล้ว ส่วน CSP เป็นแบบ Report-Only ให้ทดสอบทุกหน้าแล้วเปลี่ยนเป็น `Content-Security-Policy` เพื่อบังคับใช้
- ไม่พบ key หรือ secret ฝังในไฟล์ใดของ repo แต่ถ้าเคยส่งไฟล์ `.env` จริงให้ผู้อื่น ให้ตรวจว่า key ที่ใช้เป็น publishable key เท่านั้น
- ชื่อพนักงานจริงอยู่ใน `private/` (ไม่ขึ้น git) อย่าย้ายกลับมา

## 4. โค้ดที่ยังไม่ถูกเรียกใช้
ลบ `docs/archive/` (`ProductDetailPage`, `RequestCancellationPanel`, `WorkflowStatusPage`, `DashboardHero`, `RequestStatusDonut`) และ `docs/reference/` ออกแล้ว (7 ธ.ค. 2026) ถ้าต้องการกลับมาใช้ ให้ดึงจาก git history หรือ zip เดิม
`src/components/` ยังมี 3 ไฟล์ที่รอเชื่อมหรือลบ: `PushToggle`, `PhotoAttach`, `AiDraftBox` (วิธีเชื่อมดู [upgrade-pack.md](upgrade-pack.md))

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
