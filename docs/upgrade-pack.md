# TOMS STOCK Upgrade Pack — คู่มือติดตั้ง

> **หมายเหตุหลังจัดโครงสร้างใหม่:** ชื่อไฟล์หน้าจอในคู่มือนี้เขียนก่อนย้ายโฟลเดอร์ ปัจจุบัน
> `App.jsx`/`main.jsx` อยู่ที่ `src/` ส่วน `StockAdjustPage.jsx`, `ApprovalPage.jsx`, `LineSettingsPage.jsx`,
> `RequestReturnPage.jsx`, `ReturnMaterialPage.jsx`, `CreateStockRequestPage.jsx` อยู่ที่ `src/pages/`

## สถานะใน repo นี้

| ฟีเจอร์ | สถานะ |
|---|---|
| สแกนบาร์โค้ด, ตรวจนับ (`CycleCountPage`), พยากรณ์ (`ForecastPage`), Excel (`ExcelPage`), อนุมัติหลายใบ (`BatchApproveBar`) | เชื่อมใช้งานแล้ว |
| Service worker / manifest / ไอคอน PWA | มีใน `public/` แต่ **ไอคอนเป็นตัวแทนชั่วคราว** (ตัว T บนพื้นสีน้ำเงิน) ให้เปลี่ยนเป็นโลโก้จริง และ `sw.js` เขียนตามรูปแบบ payload `{title, body, url}` ให้ตรวจกับ `push-send` ของคุณ |
| `PushToggle`, `PhotoAttach`, `AiDraftBox` | มีไฟล์ใน `src/features/` แต่ **ยังไม่ได้เชื่อมเข้าหน้าใด** (ขั้นตอนอยู่ด้านล่าง) |
| Edge Functions `push-send`, `approval-reminder`, `weekly-summary`, `ai-parse-request`, `_shared/stock-query.ts` และ migration `20261107_upgrade_pack.sql` | **ไม่อยู่ใน repo** ต้องนำกลับมาจากต้นฉบับ (ดู [known-gaps.md](known-gaps.md)) ขั้นตอนด้านล่างใช้ได้เมื่อมีไฟล์เหล่านี้แล้ว |

---

ไฟล์ในแพ็กนี้ใช้ชื่อมาตรฐาน (เช่น `App.jsx`) ซึ่งสร้างจากไฟล์ใน zip ที่ส่งมา (`App (36).jsx` ฯลฯ)
**ก่อนวางทับ ให้ commit/สำรองโปรเจกต์จริงของคุณก่อน และ diff ดูว่าไฟล์จริงไม่ได้ถูกแก้ต่อจากเวอร์ชันใน zip**

## 1) วางไฟล์
| ไฟล์ | ทำอะไร |
|---|---|
| `src/features/*`, `src/lib/{forecast,excel,push}.js` | ไฟล์ใหม่ (วางเพิ่ม) |
| `src/App.jsx`, `src/main.jsx`, `src/StockAdjustPage.jsx`, `src/ApprovalPage.jsx` | แทนของเดิม (แก้เฉพาะจุดที่ระบุด้านล่าง) |
| `public/sw.js`, `public/manifest.webmanifest`, `public/pwa-192.png`, `public/pwa-512.png` | PWA (ไอคอนเป็นตัวแทน — เปลี่ยนเป็นโลโก้จริง) |
| `package.json` | เพิ่ม `@zxing/browser`, `@zxing/library`, `exceljs` → รัน `npm install` |
| `supabase/migrations/20261107_upgrade_pack.sql` | รันใน SQL Editor (**ทดสอบบนฐานสำเนาก่อน**) |
| `supabase/functions/*` | deploy ด้วย Supabase CLI |

จุดที่แก้ในไฟล์เดิม:
- `App.jsx`: เพิ่ม 3 หน้า (`forecast`, `cycle-count`, `excel-tools`) ในเมนู/เส้นทาง — เฉพาะ admin และ store_head
- `main.jsx`: เรียก `registerServiceWorker()`
- `StockAdjustPage.jsx`: ปุ่มสแกนข้างช่องค้นหา (สแกนแล้วเลือกสินค้าให้เลย)
- `ApprovalPage.jsx`: ช่องติ๊กเลือกใบ + แถบ "อนุมัติหลายใบ"

## 2) ฐานข้อมูล
รัน `20261107_upgrade_pack.sql` แล้วตรวจ/แก้ให้ตรง schema จริง โดยเฉพาะ
`user_roles(user_id, role)`, `profiles(user_id, department_id)`, `parts.is_active`, `stock_transactions.transaction_type/delta`
และค่า `transaction_type` ที่ใช้แยก "การใช้" ออกจากรับเข้า/ปรับยอด (`EXCLUDE_TYPES` ใน `src/lib/forecast.js` และใน SQL `detect_issue_anomalies`)

## 3) Push แจ้งเตือน (PWA)
```bash
npx web-push generate-vapid-keys
supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com WEBHOOK_SECRET=<ค่าเดียวกับ line-push>
supabase functions deploy push-send --no-verify-jwt
```
Database → Webhooks → ตาราง `user_notifications` (Insert) → Edge Function `push-send` + header `x-webhook-secret`
ตั้ง `VITE_VAPID_PUBLIC_KEY` ใน `.env.local` / Cloudflare แล้ววาง `<PushToggle />` (จาก `src/features/PushToggle.jsx`) ในหน้า `LineSettingsPage.jsx`
iPhone: ต้อง "เพิ่มไปยังหน้าจอโฮม" ก่อน Push จึงจะทำงาน และต้องเปิดเว็บผ่าน https
`public/_redirects` ต้องมีกฎ `/*  /index.html  200` ตาม README เดิม และห้ามให้ `sw.js` ถูก redirect (Cloudflare ส่งไฟล์จริงก่อนอยู่แล้ว)

## 4) แนบรูปถ่าย
วาง `<PhotoAttach value={photos} onChange={setPhotos} />` ในหน้าสร้างใบคืน (`RequestReturnPage.jsx`) / ใบเบิก
เมื่อบันทึกเอกสารสำเร็จและได้ id แล้ว เรียก `await savePhotoLinks('return_request', returnId, photos)`
ฝั่งคลังแสดงรูปด้วย `<PhotoGallery refType="return_request" refId={id} />` (ในหน้า `ReturnMaterialPage.jsx`)
ยังไม่ได้ต่อให้เพราะไฟล์เหล่านี้ยาว 600–900 บรรทัดและต้องดู flow การ submit ของคุณก่อน — ต่อได้ 3 บรรทัดตามนี้

## 5) เตือนใบค้างอนุมัติ + สรุปรายสัปดาห์
```bash
supabase functions deploy approval-reminder --no-verify-jwt
supabase functions deploy weekly-summary --no-verify-jwt
supabase secrets set LINE_CHANNEL_ACCESS_TOKEN=... [LINE_EXEC_GROUP_ID=...] [REMINDER_AFTER_DAYS=2]
```
ตั้ง Schedule (cron): `approval-reminder` ทุกวัน `30 1 * * *` (08:30 ไทย), `weekly-summary` `0 1 * * 1` (จันทร์ 08:00 ไทย)
ส่ง header `x-webhook-secret` ทั้งสองตัว  การเตือนจะเข้า `user_notifications` แล้ว LINE/Push ส่งต่อเองผ่าน webhook เดิม

## 6) พิมพ์ภาษาคนให้ AI กรอกฉบับร่าง
```bash
supabase secrets set ANTHROPIC_API_KEY=...
supabase functions deploy ai-parse-request
```
วาง `<AiDraftBox onApply={({ jobName, items }) => ...} />` ในหน้าสร้างใบเบิก แล้วเติม `items` (part + quantity) เข้า state รายการของฟอร์ม
(ต้องต่อตาม state ของ `CreateStockRequestPage.jsx`)

## 7) แชตบอท LINE ถามสต็อก
`supabase/functions/_shared/stock-query.ts` พร้อมใช้ แต่ `line-webhook` ของคุณไม่ได้อยู่ใน zip จึงต้องเรียกใช้เอง (ดูตัวอย่างในหัวไฟล์)

## ยังไม่ได้ทำ (และเหตุผล)
- อนุมัติจาก LINE ด้วยปุ่ม Flex/LIFF, มอบอำนาจแทนช่วงลา — ต้องแก้ `line-push`, `line-webhook`, `decide_stock_request` และ RLS ซึ่งไม่อยู่ใน zip
- ดาวน์โหลด PDF ฝั่งเซิร์ฟเวอร์ — ต้องเลือกวิธี render (headless browser/ไลบรารี PDF) และแปลง `exportPdf.js` (816 บรรทัด) ทั้งไฟล์
