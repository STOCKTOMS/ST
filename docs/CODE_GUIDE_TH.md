# คู่มือโค้ด TOMS STOCK (ฉบับจัดระเบียบ)

> สร้างจาก ZIP ที่ได้รับวันที่ 11 พฤศจิกายน 2026 โดยคงโฟลเดอร์ runtime เดิมไว้เพื่อไม่ทำให้ import path เปลี่ยนโดยไม่จำเป็น

## สถานะของชุดไฟล์นี้

- ปรับชื่อไฟล์ที่มีเลขต่อท้ายจากการ export เช่น `App (38).jsx` เป็น `App.jsx` ให้ตรงกับ import ในโค้ด
- จัดชื่อไฟล์ตั้งค่าหลักให้เป็นมาตรฐาน: `package.json`, `index.html`, `vite.config.js`, `wrangler.jsonc`, `.gitignore`, `.env.example`
- รวมตัวอย่าง environment ไว้ที่ `.env.example`
- ตัดไฟล์ `.download` ที่มีค่าตั้งค่าจริง และ SQL backup ออกจาก ZIP เพื่อไม่เผยข้อมูลลับ/ข้อมูลพนักงานโดยไม่จำเป็น
- ไม่ย้ายไฟล์ภายใน `src/` ข้ามโฟลเดอร์ เพราะอาจทำให้ import พัง
- มี Source Code ของ Supabase Edge Functions ครบ 7 ตัวใน `supabase/functions/`; ต้องตรวจเทียบกับ Production ก่อน Deploy

## 0) โครงสร้างโฟลเดอร์ (จัดใหม่ตามกลุ่มเมนูของระบบ)

```
src/
├─ main.jsx · App.jsx            จุดเริ่มต้น + routing + เมนู
├─ styles/                       CSS ทั้งหมด (ลำดับการโหลดสำคัญ)
│  ├─ index.css                  ตัวแปรกลาง: ฟอนต์ สี ขนาดตัวอักษร มุมโค้ง ขนาดปุ่ม
│  ├─ app.css                    layout, sidebar, การ์ด, ตาราง, responsive (ไฟล์เดิม)
│  ├─ buttons.css                ปุ่ม แท็บ ลิงก์ แพทเทิร์นเดียวทั้งระบบ
│  └─ typography.css             ขนาดตัวอักษรต่ำสุด 12px
├─ pages/                        หน้าเว็บ แยกตามกลุ่มสีเมนู (data-group)
│  ├─ auth/        LoginForm, SetPassword
│  ├─ dashboard/   DashboardPage
│  ├─ request/     สร้างใบเบิก, ใบคืน, รายการใบเบิก, ฉบับร่าง
│  ├─ approval/    อนุมัติ, จ่ายของ, ตรวจรับคืน
│  ├─ warehouse/   Stock Card, ปรับยอด/รับเข้า, ตรวจนับ
│  ├─ lowstock/    สินค้าใกล้หมด, พยากรณ์
│  ├─ report/      รายงาน, Excel
│  ├─ admin/       จัดการผู้ใช้, สายบังคับบัญชา
│  └─ notify/      ประวัติแจ้งเตือน, ตั้งค่า LINE
├─ components/                   ชิ้นส่วน UI ที่ใช้ซ้ำ
│  ├─ common/      Icon, ToastHost
│  ├─ request/     เอกสารใบเบิก, รายการ, ปุ่มเจ้าของ, AI ร่าง, อนุมัติหลายรายการ, แนบรูป
│  ├─ stock/       ค้นหาสินค้า, ข้อมูลสต็อก, สแกนบาร์โค้ด
│  └─ user/        ลายเซ็น, เปิด/ปิด Push
├─ hooks/                        ตัวนับ Dashboard, badge เมนู
└─ lib/                          logic ที่ไม่ใช่ UI
   ├─ core/        supabase, constants, workflow, toast, activityLog, lazyPage
   ├─ stock/       parts, ค้นหา, แจ้งเตือนสต็อก, stock card, พยากรณ์, ข้อมูล dashboard
   ├─ export/      PDF, ฟอร์ม, Excel
   ├─ notify/      Push / service worker
   └─ theme/       วันพิเศษ + เสียงเทศกาล

docs/
├─ CODE_GUIDE_TH.md · changelog.md · known-gaps.md
├─ setup/       คู่มือติดตั้ง
├─ deploy/      ขั้นตอน deploy / แก้ปัญหาเฉพาะเรื่อง
├─ employees/   นำเข้าข้อมูลพนักงาน
└─ patches/     patch ที่ยังไม่ได้ apply
```

**หลักการวางไฟล์:** หน้าใหม่ → ดูว่าอยู่เมนูกลุ่มไหน (ตรงกับ `PAGE_META` ใน `App.jsx`) แล้ววางใน `pages/<กลุ่มนั้น>/`

## 0.1) ระบบปุ่มและตัวอักษร (ใช้แพทเทิร์นเดียวทั้งระบบ)

ค่ากลางอยู่ใน `src/styles/index.css` (`--fs-*`, `--radius-*`, `--btn-*`) และรูปแบบปุ่มอยู่ใน `src/styles/buttons.css`

| ต้องการ | ใช้คลาส | ขนาด |
|---|---|---|
| ปุ่มหลัก (บันทึก, ส่ง) | `btn btn-primary` | สูง 40px ตัวอักษร 13px/600 |
| ปุ่มรอง (รีเฟรช, ย้อนกลับ) | `btn btn-secondary` (หรือ `refresh-button` เดิม) | เท่ากัน |
| ยกเลิก/ลบ | `btn btn-danger` | เท่ากัน |
| อนุมัติ / ไม่อนุมัติ / ยกเลิก | `btn-action btn-approve / btn-reject / btn-cancel` | เท่ากัน |
| แท็บสลับมุมมอง | `page-tab` + `active` | สูง 40px |
| ลิงก์ในตาราง | `btn-link` (หรือ `text-action`) | 13px/600 |
| ปุ่มเล็ก (ในแถว/ข้างหัวข้อ) | เติม `btn-sm` | สูง 32px, 12px |
| ปุ่มใหญ่ (Login) | เติม `btn-lg` | สูง 46px |

**ข้อห้าม:** อย่าเขียนสไตล์ปุ่มเองด้วย `style={{ ... }}` หรือ `<style>` ฝังในหน้า ให้เติมคลาสด้านบนแทน ถ้าต้องการสีใหม่ให้เพิ่มที่ `buttons.css` ที่เดียว

**ลำดับการโหลด CSS:** `index.css` → `app.css` → `buttons.css` → `typography.css` (ไฟล์หลังชนะไฟล์ก่อน ห้ามสลับ)

## 1) แผนที่ระบบ

| ส่วน | หน้าที่ | จุดแก้ไขหลัก |
|---|---|---|
| React + Vite | หน้าเว็บและ UI | `src/` |
| Cloudflare Pages/Workers Assets | เสิร์ฟไฟล์ build | `wrangler.jsonc`, `dist/` |
| Supabase JS client | เชื่อมฐานข้อมูล/Auth | `src/lib/core/supabase.js` |
| Supabase Edge Functions | งาน server-side เช่น login/admin/LINE | `supabase/functions/<function>/index.ts` |
| Supabase Database/RLS | ตาราง, policy, RPC | migrations/SQL ใน Supabase (ไม่รวมใน ZIP นี้) |

## 2) ไฟล์เริ่มต้นและ config

| ไฟล์ | ทำหน้าที่ | เมื่อแก้ให้ทำอะไร |
|---|---|---|
| `index.html` | HTML shell และ metadata/font links | ตรวจหน้าเว็บเริ่มต้น แล้ว build ใหม่ |
| `src/main.jsx` | จุด mount React, Router, ToastHost, Service Worker และ error boundary | แก้เฉพาะการ bootstrap แอป |
| `src/App.jsx` | routing, เมนู, role/page metadata และ state หลักของแอป | แก้เมนู/การนำทาง/การเชื่อมหน้าต่าง ๆ |
| `src/styles/app.css` | CSS ของ layout, sidebar, page และ component จำนวนมาก | ตรวจ selector ที่เกี่ยวข้องและ responsive ก่อนแก้ |
| `src/styles/index.css` | design tokens/global typography/reset | จุดหลักสำหรับ font, สีพื้นฐาน, สีข้อความ, radius |
| `package.json` | dependencies และ scripts | ติดตั้ง package ด้วย `npm install` หลังแก้ |
| `vite.config.js` | Vite + React plugin | เปลี่ยนเฉพาะ build config |
| `wrangler.jsonc` | Cloudflare config และ assets directory | ตรวจ target deployment ก่อน deploy |
| `.env.example` | ตัวอย่างค่าตั้งค่า public ฝั่ง Vite | คัดลอกเป็น `.env.local` ในเครื่อง ห้ามใส่ secret |
| `.gitignore` | กัน node_modules, dist, env และ backup จาก Git | ตรวจให้ `.env.local` ถูก ignore |

## 3) หน้าเว็บ (`src/pages/<กลุ่มเมนู>/`)

| ไฟล์ | หน้าที่ | แก้เมื่อ |
|---|---|---|
| `dashboard/DashboardPage.jsx` | หน้า Dashboard | เปลี่ยนการแสดงภาพรวม |
| `auth/LoginForm.jsx` | UI เข้าสู่ระบบ | เปลี่ยนช่อง Username/Password หรือ validation หน้าเว็บ |
| `auth/SetPassword.jsx` | ตั้งรหัสผ่าน | เปลี่ยนขั้นตอนตั้งรหัสผ่าน |
| `admin/AdminUsers.jsx` | หน้าจัดการผู้ใช้/พนักงาน | เปลี่ยนตารางผู้ใช้ ปุ่มเชิญ/แก้ไข/ลบ |
| `admin/ChainOfCommandPage.jsx` | สายบังคับบัญชา | เปลี่ยนการกำหนดผู้อนุมัติ |
| `request/CreateStockRequestPage.jsx` | สร้างใบเบิก | เปลี่ยนแบบฟอร์มใบเบิก |
| `request/StockRequestPage.jsx` | รายการ/รายละเอียดใบเบิก | เปลี่ยนหน้ารายการใบเบิก |
| `request/MyDraftsPage.jsx` | เอกสารฉบับร่าง | เปลี่ยนการจัดการ draft |
| `approval/ApprovalPage.jsx` | อนุมัติใบเบิก | เปลี่ยน workflow การอนุมัติ |
| `approval/StoreIssuePage.jsx` | หน้าจ่ายวัสดุ | เปลี่ยนหน้าจ่ายของ; ตรวจ RPC/workflow ก่อนแก้ |
| `request/RequestReturnPage.jsx` | สร้างคำขอคืน | เปลี่ยนแบบฟอร์มคืนของ |
| `approval/ReturnMaterialPage.jsx` | ตรวจรับวัสดุคืน | เปลี่ยนขั้นตอนรับคืน |
| `warehouse/StockAdjustPage.jsx` | ปรับยอด/รับเข้า | เปลี่ยนการปรับยอดคลัง |
| `warehouse/StockCardPage.jsx` | ประวัติเคลื่อนไหวสินค้า | เปลี่ยน Stock Card |
| `lowstock/LowStockPage.jsx` | สินค้าคงเหลือน้อย/หมด | เปลี่ยนรายการแจ้งเตือนสินค้า |
| `report/ReportsPage.jsx` | รายงาน | เปลี่ยนรายงาน/ตัวกรอง |
| `notify/NotificationHistoryPage.jsx` | ประวัติแจ้งเตือน | เปลี่ยนประวัติการแจ้งเตือน |
| `notify/LineSettingsPage.jsx` | ตั้งค่าการเชื่อม LINE | เปลี่ยนการเชื่อมบัญชี/ตัวเลือกแจ้งเตือน |

## 4) Components (`src/components/<หมวด>/`)

| ไฟล์ | หน้าที่ |
|---|---|
| `common/Icon.jsx` | ตัวกลางแสดงไอคอน |
| `stock/PartSearchBox.jsx` | ช่องค้นหาสินค้า |
| `stock/PartStockInfo.jsx` | ข้อมูล/สถานะสต็อกของสินค้า |
| `request/RequestDocument.jsx` | ส่วนเอกสารใบเบิก/ใบคืน |
| `request/RequestListStyle.jsx` | รูปแบบรายการ/ส่วนแสดงผลรายการคำขอ |
| `request/RequestOwnerActions.jsx` | ปุ่มและ action ของเจ้าของคำขอ |
| `user/SignatureManager.jsx` | จัดการลายเซ็น |
| `common/ToastHost.jsx` | พื้นที่แสดง toast notification |

## 5) ส่วนที่เคยอยู่ใน `features/` (ตอนนี้ย้ายเข้าหมวดแล้ว)

| ไฟล์ | หน้าที่ |
|---|---|
| `components/request/AiDraftBox.jsx` | UI ช่วยสร้างร่างด้วย AI |
| `components/stock/BarcodeScanner.jsx` | สแกนบาร์โค้ด |
| `components/request/BatchApproveBar.jsx` | แถบอนุมัติหลายรายการ |
| `pages/warehouse/CycleCountPage.jsx` | ตรวจนับสต็อก |
| `pages/report/ExcelPage.jsx` | หน้านำเข้า/ส่งออก Excel |
| `pages/lowstock/ForecastPage.jsx` | พยากรณ์สต็อก/จุดสั่งซื้อ |
| `components/request/PhotoAttach.jsx` | แนบรูปภาพ |
| `components/user/PushToggle.jsx` | เปิด/ปิด Push Notification |

## 6) Hooks (`src/hooks/`)

| ไฟล์ | หน้าที่ |
|---|---|
| `useDashboardCounts.js` | นับจำนวนรายการสำหรับ Dashboard |
| `useDashboardExtras.js` | โหลดข้อมูลเสริม Dashboard |
| `useSidebarBadges.js` | คำนวณ badge ตัวเลขบนเมนู |
| `useNotifications.js` | การแจ้งเตือนของกระดิ่งมุมขวาบน |
| `useAuthSession.js` | เซสชันเข้าสู่ระบบ: `user`, `loading`, `error` |
| `useUserAccess.js` | บทบาท (admin/หัวหน้าสโตร์/ผู้อนุมัติ), ชื่อผู้ใช้, รายการแผนก, บังคับเปลี่ยนรหัสผ่านที่ผู้ดูแลตั้งให้ |
| `useSignatureGate.js` | บังคับมีลายเซ็นก่อนใช้งานส่วนอื่น (`signatureLocked`) |
| `useSpecialApproval.js` | เป็นผู้อนุมัติกรณีพิเศษของใบเบิกที่ค้างอยู่หรือไม่ (ให้เห็นเมนูอนุมัติ) |

## 7) Logic / Services (`src/lib/<หมวด>/`)

| ไฟล์ | หน้าที่ |
|---|---|
| `core/supabase.js` | สร้าง Supabase client |
| `core/constants.js` | ค่าคงที่ของระบบ |
| `core/workflow.js` | กติกาสถานะ/ลำดับ workflow |
| `stock/parts.js` | โหลด/จัดการข้อมูลสินค้า |
| `stock/requestHistoryView.js` | ตรรกะกรอง/นับ/ค้นหาของหน้าประวัติใบเบิก-ใบคืนของ และกติกา "ใบคืนที่เกี่ยวกับฉัน" |
| `stock/partSearchAliases.js` | คำพ้อง/alias สำหรับค้นหาสินค้า |
| `core/activityLog.js` | บันทึกกิจกรรมและติดตามการเปลี่ยนแปลง |
| `core/toast.js` | API แสดงข้อความแจ้งเตือน |
| `stock/dashboardData.js` | เตรียมข้อมูล Dashboard |
| `stock/stockAlerts.js` | เงื่อนไขเตือนสต็อก |
| `stock/stockCards.js` | ประกอบข้อมูล Stock Card |
| `stock/forecast.js` | logic พยากรณ์ |
| `export/excel.js` | logic Excel |
| `export/exportPdf.js` | สร้าง PDF |
| `export/exportPdfLazy.js` | โหลด PDF แบบ lazy |
| `export/exportForms.js` | ส่งออกแบบฟอร์ม |
| `notify/push.js` | logic Push Notification / service worker |
| `theme/specialDays.js` | ธีม/วันพิเศษ |
| `core/lazyPage.js` | helper สำหรับ lazy-load หน้า |
| `sounds/` | เสียงตามเทศกาล |

> `src/lib/stock/partSearch.js` ถูกเพิ่มกลับในรอบแก้ไขนี้ โดยใช้ `partSearchAliases.js` เพื่อค้นหาคำพ้องตามรหัสสินค้า

## 8) Supabase Edge Functions (ชื่อที่ผู้ใช้แจ้ง)

| Function | หน้าที่ตามชื่อ/เอกสารประกอบ | จุดที่ควรตรวจ |
|---|---|---|
| `admin-delete-user` | ลบบัญชีผู้ใช้ | ตรวจสิทธิ์ admin, การลบ Auth, foreign keys และ audit log |
| `admin-manage-user` | จัดการข้อมูล/บัญชีผู้ใช้ | ตรวจ role, profile, password และ service-role use |
| `invite-employee` | เชิญ/สร้างบัญชีพนักงาน | ตรวจ username, profile, initial password และ first-login flow |
| `line-digest` | ส่งสรุป LINE ตามรอบ/เงื่อนไข | ตรวจ trigger/schedule, กลุ่มผู้รับ และ deduplication |
| `line-push` | ส่งข้อความ push ผ่าน LINE | ตรวจ token, recipients, retry และ rate limits |
| `line-webhook` | รับ webhook event จาก LINE และเชื่อมบัญชี | ตรวจ signature, replay protection และ linking code |
| `login-with-username` | เข้าสู่ระบบด้วย username/password | ตรวจ input validation, rate limit และ response ไม่เปิดเผยข้อมูลลับ |

**สำคัญ:** ZIP นี้มี Source Code ของ Edge Functions ทั้ง 7 ตัว แต่ไม่มี SQL migrations จริงสำหรับ Schema/RLS/RPC จึงต้องดึง migrations จาก Supabase project ก่อนเปลี่ยนฐานข้อมูล ห้ามวาง Service Role Key ไว้ใน React/Vite หรือไฟล์ `VITE_*`

## 9) งานที่ต้องแก้ไฟล์ไหน

| เป้าหมาย | เริ่มดูที่ | อาจต้องดูเพิ่ม |
|---|---|---|
| เปลี่ยนเมนู | `src/App.jsx` | `src/styles/app.css` |
| เปลี่ยน font/สี/ขนาดตัวอักษร/มุมโค้ง | `src/styles/index.css` | `src/styles/typography.css`, `src/styles/app.css` |
| เปลี่ยนปุ่มเฉพาะหน้า | page/component ที่สร้างปุ่ม | `src/styles/app.css`, `src/styles/index.css` |
| เปลี่ยนปุ่มมาตรฐาน/คลาสร่วม | `src/styles/buttons.css` | component ที่ใช้คลาสนั้น |
| เปลี่ยนหน้า Login | `src/pages/auth/LoginForm.jsx` | Edge Function `login-with-username`, `src/lib/core/supabase.js` |
| เพิ่ม/แก้/ลบพนักงาน | `src/pages/admin/AdminUsers.jsx` | `invite-employee`, `admin-manage-user`, `admin-delete-user` |
| เปลี่ยน LINE | `src/pages/notify/LineSettingsPage.jsx` | `line-webhook`, `line-push`, `line-digest` |
| เปลี่ยนกติกาอนุมัติ | `src/lib/core/workflow.js` และ `src/pages/approval/ApprovalPage.jsx` | Database/RPC/RLS |
| เปลี่ยนการคำนวณ stock | `src/lib/stock/stockAlerts.js`, `src/lib/stock/stockCards.js` | หน้า stock ที่เรียกใช้ |
| เปลี่ยน PDF | `src/lib/export/exportPdf.js`, `src/lib/export/exportForms.js` | หน้าที่เรียก export |
| เปลี่ยน Excel | `src/lib/export/excel.js`, `src/pages/report/ExcelPage.jsx` | schema ของข้อมูล |

## 10) ขั้นตอนทำงาน GitHub → Cloudflare

1. สร้าง branch ก่อนแก้ เช่น `chore/ui-consistency` หรือ `fix/login-flow`
2. แก้ไฟล์ใน GitHub หรือ local clone
3. รัน `npm install` (ZIP นี้ไม่มี `package-lock.json`; จึงยังใช้ `npm ci` ไม่ได้)
4. รัน `npm run lint` และ `npm run build`
5. ทดสอบ Preview โดยเฉพาะ Login, เบิก, อนุมัติ, จ่าย, คืน และ LINE
6. Commit และ Push / เปิด Pull Request
7. Merge branch ที่ผ่านการทดสอบ แล้วให้ Cloudflare deploy ตาม branch ที่ตั้งไว้

## 11) Deploy Edge Function ไป Supabase

เมื่อได้ source function จริงแล้ว ให้ deploy แยกจาก Cloudflare เช่น:

```bash
supabase functions deploy login-with-username
supabase functions deploy admin-manage-user
supabase functions deploy admin-delete-user
supabase functions deploy invite-employee
supabase functions deploy line-webhook
supabase functions deploy line-push
supabase functions deploy line-digest
```

ตั้งค่า secrets ผ่าน Supabase Dashboard/CLI เท่านั้น ห้าม commit secrets ลง GitHub

## 12) ข้อจำกัด/รายการต้องกู้คืนก่อน Build

- `src/lib/stock/partSearch.js` ถูกเพิ่มกลับแล้วในรอบแก้ไขนี้
- มี Source Code ของ Edge Functions ครบ 7 ตัวใน `supabase/functions/`; ต้องตรวจเทียบกับ Production ก่อน Deploy
- `supabase/migrations/` ไม่มี SQL migration ใน ZIP
- ไม่มี `package-lock.json` จึงยังยืนยัน reproducible install ไม่ได้
- ไฟล์ backup SQL และ `.download` ที่อาจมีข้อมูลจริงถูกละออกจากแพ็กเกจเพื่อความปลอดภัย
- ไม่ได้รัน build/lint ในสภาพแวดล้อมนี้ จึงห้ามถือว่าแพ็กเกจพร้อม deploy production

## 13) แนวทางจัดหมวดหมู่ในอนาคต

ควรย้ายเป็นกลุ่ม `pages/dashboard`, `pages/requests`, `pages/warehouse`, `pages/admin`, `components/buttons`, `components/forms`, `components/tables`, `lib/stock`, `lib/workflow` ใน branch แยก พร้อมแก้ import และทดสอบทุก route ก่อน merge การจัดหมวดนี้ยังไม่ทำในแพ็กเกจนี้เพื่อป้องกันการเปลี่ยน path โดยไม่มี test suite ครบถ้วน
