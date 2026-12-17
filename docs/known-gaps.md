# สิ่งที่ยังขาด / ควรทำต่อ

อัปเดต 15 ธ.ค. 2026 รายการที่แก้แล้วดู [changelog.md](changelog.md)

## 1. ต้องหามาใส่ใน repo (ไม่อยู่ในชุดไฟล์ที่ได้รับ)
ถ้าฐานข้อมูลหรือฟังก์ชันบน Supabase เสียหาย จะสร้างกลับจาก repo นี้ไม่ได้ จนกว่าจะส่งออกมาเก็บ
- **โครงสร้างฐานข้อมูลทั้งหมด:** ตารางพื้นฐาน (รวม `user_signatures`, `departments`), นโยบาย RLS, ฟังก์ชัน RPC และ migration ที่ README อ้างถึง
  รายชื่อครบอยู่ใน [supabase/migrations/README.md](../supabase/migrations/README.md) ส่งออกด้วย `supabase db dump --schema public > supabase/schema.sql`
- **Edge Functions:** `push-send`, `approval-reminder`, `weekly-summary`, `_shared/stock-query.ts` ยังไม่อยู่ใน repo (`supabase functions download <ชื่อ>`)
  ใน repo มี 8 ตัว: `login-with-username`, `invite-employee`, `admin-manage-user`, `admin-delete-user`, `line-push`, `line-digest`, `line-webhook`, `ai-parse-request` (เพิ่ม REV.14 ต้อง deploy และตั้ง `ANTHROPIC_API_KEY` ดู [setup/ai-draft.md](setup/ai-draft.md))
  ส่งออก schema ได้ด้วย `npm run db:schema` (ต้องมี `SUPABASE_DB_URL`) แล้ว commit `supabase/schema.sql`
- ~~migration `20261109_receive_details_minmax.sql` (`record_receive_details`) ควรเพิ่ม REVOKE~~ แก้แล้ว 15 ธ.ค. 2026 ด้วย `20261229_revoke_record_receive_details.sql` (รันใน Supabase SQL Editor ครั้งเดียว รันซ้ำได้ ข้ามเองถ้าไม่มีฟังก์ชันนี้)
- **สิทธิ์ฝั่งเบราว์เซอร์ไม่ใช่การป้องกัน:** `App.jsx` ซ่อนเมนูตาม role (admin / store_head / approver) เท่านั้น ต้องตรวจจากไฟล์ schema ที่ส่งออกว่า RLS และ RPC สำคัญ (อนุมัติ, จ่ายของ, ปรับสต็อก, ลายเซ็น, จัดการผู้ใช้) ตรวจ role ด้วย `auth.uid()` ฝั่งฐานข้อมูลเองทุกตัว

## 2. ยังไม่ได้ตรวจ
- ตรวจล่าสุด 16 ธ.ค. 2026: `npm ci` + `npm run lint` + `npm test` (220 tests) + `npm run build` + `npm audit --omit=dev --audit-level=high` **ผ่านทั้งหมด**
  14 ธ.ค. 2026: เพิ่ม `package-lock.json` และ `.npmrc` (`legacy-peer-deps=true`) แล้ว `npm install` / `npm ci` ใช้ได้ปกติ ตรวจ `npm ci` บนโฟลเดอร์ว่างผ่าน ถ้าเปลี่ยน dependency ให้รัน `npm install` แล้ว commit lockfile ใหม่
  **รัน `npm run check` ก่อน deploy ทุกครั้ง**
- ยังไม่ได้ทดสอบหน้าจอจริง โดยเฉพาะโหมดจัดการลายเซ็นแทนพนักงานของ `SignatureManager` (ต้องรัน `20261111c_admin_manage_signatures.sql` ก่อน)

## 3. ความปลอดภัย
- `AiDraftBox` ("พิมพ์ให้ระบบกรอกให้") เชื่อมกลับเข้าหน้าสร้างใบเบิกแล้วใน REV.23 แต่ **ปิดไว้เป็นค่าเริ่มต้น** เปิดด้วย `VITE_AI_DRAFT=1` หลัง deploy `ai-parse-request` และตั้ง `ANTHROPIC_API_KEY` ทดสอบเรียก Anthropic API จริงกับบัญชีทดลองก่อน (ดู [setup/ai-draft.md](setup/ai-draft.md))
- `npm audit`: ช่องโหว่ระดับ high จาก `exceljs` → `unzipper` **แก้แล้ว 15 ธ.ค. 2026** ด้วย `overrides` ให้ใช้ `unzipper ^0.12.5` (ทดสอบเขียน/อ่านไฟล์ .xlsx ผ่าน) CI (`--audit-level=high`) จึงผ่าน เหลือระดับ moderate 5 รายการ (`glob` ในโซ่ `archiver`) เป็นช่องโหว่ของ CLI ที่ระบบนี้ไม่เรียกใช้ รอ exceljs ออกรุ่นใหม่ ตรวจซ้ำเป็นระยะ
- `login-with-username` เปิดโดยไม่ตรวจ JWT (จำเป็นเพราะยังไม่ได้ Login) และตั้ง CORS เป็น `*` **จำกัดจำนวนครั้งที่ลองรหัสผิดแล้ว (7 ธ.ค. 2026)** ต้องรัน `20261113_security_hardening.sql` ก่อน ไม่งั้นระบบจะปล่อยผ่านโดยไม่จำกัด
  ข้อแลกเปลี่ยน: ผู้ไม่หวังดีที่ลองผิดต่อเนื่องอาจทำให้ username นั้นถูกล็อก 15 นาทีได้
- Edge Functions ล็อก import เป็น `npm:@supabase/supabase-js@2.118.0` แล้ว ตรวจให้ตรงกับ `package.json` และอัปเดตเมื่ออัปเกรด
- `must_change_password` บังคับฝั่งหน้าเว็บเท่านั้น (ผู้ใช้ที่ไม่ผ่านหน้าเว็บ เช่น เรียก API ตรงด้วย token ของตัวเอง ยังใช้งานได้ก่อนเปลี่ยนรหัส) ถ้าต้องบังคับที่ฝั่งฐานข้อมูล ต้องเพิ่มเงื่อนไขใน RLS/RPC ซึ่งต้องดู schema จริงก่อน
- ตัวนับรหัสผูกบัญชี LINE ใน `line-webhook` **ย้ายไปเก็บในตาราง `line_link_failures` แล้ว (7 ธ.ค. 2026)** ต้องรัน `20261114_line_link_failures.sql` ก่อน ไม่งั้นจะถอยไปใช้ตัวนับในหน่วยความจำ
- CORS ของ Edge Functions (`login-with-username`, `admin-manage-user`, `admin-delete-user`, `invite-employee`) จำกัดโดเมนได้ด้วย secret `ALLOWED_ORIGIN` (ค่าเดียว เช่น `https://toms-stock.xxx.workers.dev`) ถ้าไม่ตั้งจะเป็น `*` เหมือนเดิม
- `public/_headers` เพิ่ม security headers แล้ว CSP ชุดย่อย (`object-src`, `base-uri`, `form-action`, `frame-ancestors`) **บังคับใช้แล้ว** ส่วนชุดเต็ม (`default-src 'self'` ฯลฯ) ยังเป็น Report-Only ตรวจโค้ดแล้วไม่มี inline script/eval และเอา `@import` Google Fonts ใน PDF ออกแล้ว (ฟอนต์ใช้ `/fonts/` ในเว็บเอง) แต่ต้องเปิดดู Console ทุกหน้าบนเบราว์เซอร์จริงก่อนเปลี่ยนเป็นบังคับเต็ม
- ไม่พบ key หรือ secret ฝังในไฟล์ใดของ repo แต่ถ้าเคยส่งไฟล์ `.env` จริงให้ผู้อื่น ให้ตรวจว่า key ที่ใช้เป็น publishable key เท่านั้น
- ชื่อพนักงานจริงอยู่ใน `private/` (ไม่ขึ้น git) อย่าย้ายกลับมา

## 4. โค้ดที่ยังไม่ถูกเรียกใช้
ลบ `docs/archive/` (`ProductDetailPage`, `RequestCancellationPanel`, `WorkflowStatusPage`, `DashboardHero`, `RequestStatusDonut`) และ `docs/reference/` ออกแล้ว (7 ธ.ค. 2026) ถ้าต้องการกลับมาใช้ ให้ดึงจาก git history หรือ zip เดิม
`PushToggle` และ `PhotoAttach` เชื่อมแล้ว (REV.19) แต่ปิดไว้เป็นค่าเริ่มต้น เปิดด้วย `VITE_VAPID_PUBLIC_KEY` / `VITE_PHOTO_ATTACH=1` และ REV.20 เชื่อมการแสดงรูปฝั่งอนุมัติ/คลังกับแนบรูปในใบคืนของแล้ว ยังเหลือ **การแนบรูป** ในฉบับร่างใบคืนของและใบคืนของเปล่า (ฉบับร่างและใบเปล่ามีอยู่แล้ว แต่ยังไม่ผูกรูป) ต้องตัดสินใจเรื่อง schema ก่อน: `request_photos.ref_type` จำกัดไว้ `stock_request`/`return_request` และ id ของใบเปล่าอยู่คนละตารางกับใบคืนปกติ อาจชนกันใน `ref_id` จึงต้องเพิ่ม `ref_type` ใหม่ (เช่น `blank_return`) ด้วย migration แล้วทดสอบบน staging

## 5. งานปรับปรุงโครงสร้าง (ไม่เร่งด่วน)
ยังไม่ได้ทำ เพราะเสี่ยงสูงถ้าไม่มี build/test จริงรองรับ:
- แยกไฟล์ใหญ่: `App.jsx` (แยก session/สิทธิ์/ลายเซ็น/ผู้อนุมัติพิเศษเป็น hook 4 ตัวใน REV.22 เหลือ ~500 บรรทัด มีเทสต์ระดับทั้งแอปแล้วใน REV.23 ยังเหลือเส้นทาง/เมนู/ช่องค้นหา Ctrl+K ใน `MainApp`; แยกแถบเมนูซ้ายเป็น `AppSidebar` ใน REV.20 แยกแถบบนและส่วนเลือกหน้าเป็น `AppTopbar`/`AppPages` ใน REV.21, แยกข้อมูลเมนูใน REV.17, หน้าจัดการแผนกใน REV.20, หน้ารายการสินค้าใน REV.21, หน้าเชิญพนักงานใน REV.22 กล่องแจ้งเตือนใน REV.19 การโหลดแผนก/สิทธิ์อยู่ใน `hooks/useUserAccess.js` แล้ว ตรวจ 17 ธ.ค. 2026), ~~`app.css`~~ (แยกเป็น 5 ไฟล์แล้ว REV.17), `AdminUsers.jsx` (ย้ายตัวช่วย ตรรกะรวม/กรองรายชื่อ และ CSS ออกแล้ว REV.19), `StockRequestPage.jsx` (ย้ายป้ายสถานะและ CSS ~700 บรรทัดออกแล้ว REV.19 ย้ายตรรกะกรอง/นับไป `lib/stock/requestHistoryView.js` และมีเทสต์เรนเดอร์แล้ว REV.24 แยกส่วนโหลดข้อมูล/เปิดรายละเอียดเป็น `hooks/useRequestHistory.js` พร้อมเทสต์ใน REV.25 REV.26 แยกส่วนส่งออก PDF/Excel เป็น `hooks/useRequestExports.js` พร้อมเทสต์ REV.27 แยกส่วนเรนเดอร์เป็น `RequestCard`/`ReturnCard`/`RequestDetail`/`ReturnDetail` พร้อมเทสต์ REV.28 แยกแถบแท็บ/ขั้น/ค้นหา/ตัวนับเป็น `HistoryFilters` เหลือ ~352 บรรทัด ถือว่าแยกเสร็จแล้ว) `AdminUsers.jsx` REV.29 แยกแผงฟอร์ม 4 ตัว (`components/admin/`) และมีเทสต์ระดับหน้าแล้ว REV.30 แยกส่วนโหลดข้อมูลเป็น `hooks/useAdminUsersData.js` REV.31 แยกตารางรายชื่อเป็น `components/admin/UsersTable.jsx` REV.32 แยกแถบตัวกรองเป็น `components/admin/UsersFilterBar.jsx` REV.33 แยก state/handler เป็น `hooks/useAdminUserActions.js` พร้อมเทสต์ handler 30 ตัว (หน้าเหลือ ~345 บรรทัด hook ~510 บรรทัด) ถือว่าแยกเสร็จแล้ว `handleSaveEdit` แยกขั้นตอนเป็น `lib/admin/userSave.js` แล้ว (REV.36)
- ~~จัดกลุ่มเมนูใน `App.jsx`~~ ทำแล้ว: แถบเมนูซ้ายมีหัวข้อกลุ่ม อนุมัติและจ่ายของ / งานเบิก–คืน / คลังสินค้า / รายงานและส่งออก / ตั้งค่าของฉัน / ผู้ดูแลระบบ (ตรวจจากโค้ด 16 ธ.ค. 2026)
- ล้าง `employee_code` ที่ยังค้างใน `App.jsx`, `pages/AdminUsers.jsx`, `pages/ChainOfCommandPage.jsx` (ตัวนำเข้า CSV ยังใช้เป็นรหัสภายในทางเทคนิค ต้องแก้พร้อม Edge Function `invite-employee` และ migration)

## 6. ข้อมูลที่เป็นตัวแทนชั่วคราว
- ไอคอนใน `public/` (favicon, `pwa-192.png`, `pwa-512.png`, `apple-touch-icon.png`) เป็นตัวแทน ให้เปลี่ยนเป็นโลโก้จริง
  **ถ้าโปรเจกต์จริงของคุณมี `public/` อยู่แล้ว อย่าให้ไฟล์ในนี้เขียนทับ**
- `public/sw.js` เขียนใหม่ตามรูปแบบ payload `{title, body, url}` ตรวจให้ตรงกับ `push-send` ของคุณ
- ~~ทะเบียนพนักงานที่ลายเซ็นเก็บใน `employee_directory_signatures` ยังไม่มีโค้ดส่วนใดอ่านไปใส่ในเอกสาร~~ แก้แล้ว 17 ธ.ค. 2026 (REV.34): เอกสารอ้างผู้ลงนามด้วย user_id จึงอ่านจาก `user_signatures` เท่านั้นถูกแล้ว ตอนนี้ `admin-manage-user` (create_login) คัดลอกลายเซ็นจากทะเบียนไปบัญชีที่สร้างใหม่ให้อัตโนมัติ และ migration `20261231_copy_directory_signatures.sql` ทำย้อนหลังให้บัญชีเดิมที่จับคู่ด้วย `employee_code` ต้อง deploy `admin-manage-user` ใหม่ และรัน migration ครั้งเดียว ไม่ต้องทำเพิ่มกับ `invite-employee`: ฟังก์ชันนี้ใช้จากหน้าเชิญพนักงานเท่านั้น (นำเข้า CSV เขียนลง `employee_directory` โดยตรง ไม่เรียกฟังก์ชันนี้) และตอบ 409 ถ้ารหัสพนักงาน/Username อยู่ในทะเบียนแล้ว บัญชีที่สร้างทางนี้จึงไม่มีแถวทะเบียนหรือลายเซ็นให้คัดลอก (ตรวจโค้ด 17 ธ.ค. 2026)
