## 2026-12-16 (เพิ่ม 3) — เทสต์เรนเดอร์หน้าจอจริง
- เพิ่ม devDependencies `jsdom`, `@testing-library/react`, `@testing-library/dom`, `@testing-library/user-event` (เทสต์ที่ต้องการ DOM ใส่ `// @vitest-environment jsdom` บรรทัดแรกของไฟล์ ไฟล์เดิมยังรันแบบ node) `npm ci` จาก lockfile ใหม่ผ่าน
- `PageErrorBoundary.test.jsx` เรนเดอร์จริง: หน้าพังแสดงข้อความ, กด "ลองใหม่" กลับมาปกติ, เปลี่ยนหน้าแล้วล้าง error; `PageHeading.test.jsx` ตรวจหัวหน้า ปุ่มเชิญพนักงาน และป้ายตัวเลข (99+) รวม 136 tests
- ใช้เป็นฐานก่อนแยก `MainApp` ต่อ: เทสต์หน้าจอที่ต้องใช้ Supabase ให้ mock `lib/core/supabase.js`

## 2026-12-16 (เพิ่ม 2) — กันหน้าพังทีละหน้า
- **`PageErrorBoundary`:** ครอบพื้นที่เนื้อหาใน `App.jsx` ถ้าหน้าที่เปิดอยู่ error ตอนแสดงผล จะเห็นข้อความ + ปุ่ม "ลองใหม่" เมนูข้าง/แถบบนยังใช้ได้ เปลี่ยนหน้าแล้วล้าง error เอง (เดิมทั้งแอปแสดงกล่องแดงให้รีเฟรช) ยังไม่ได้ทดสอบบนเบราว์เซอร์จริง (เทสต์ครอบคลุมเฉพาะตรรกะ reset)
- เพิ่ม `aria-label` ให้ช่องแก้ชื่อแผนกและช่องเลือกไฟล์ CSV รายชื่อพนักงาน เทสต์รวม 130 ตัว

## 2026-12-16 (เพิ่ม) — ค้นหาหลายคำ
- **ค้นหาใบเบิก/ใบคืนของ/ผู้ใช้งาน:** พิมพ์หลายคำได้ ทุกคำต้องตรง ลำดับไม่สำคัญ (เช่น "สมชาย คลัง") เดิมค้นทั้งประโยคเป็นข้อความเดียว (ใบเบิก/ใบคืน) หรือต้องตรงในช่องเดียว (ผู้ใช้งาน) จึงไม่เจอ ใช้ `lib/stock/textSearch.js` ร่วมกัน เทสต์เพิ่ม 5 ตัว (รวม 127)
- ยังไม่ได้ทำ: ค้นใบเบิกด้วยชื่องาน/เลขงาน/ลูกค้า เพราะหน้ารายการยังไม่ได้ดึงคอลัมน์เหล่านี้ ต้องตรวจ schema จริงก่อนเพิ่ม

## 2026-12-16 — แยกไฟล์ + PWA + การเข้าถึง (REV.17)
- **แยก `App.jsx`:** ย้ายข้อมูลคงที่ของเมนู (`PAGE_META`, `PAGE_TITLES`, `KNOWN_PAGES`, ป้ายบทบาท ฯลฯ) ไป `src/lib/core/pageMeta.js` และ `PageHeading`/`SidebarBadge` ไป `src/components/common/PageHeading.jsx` (App.jsx ลดจาก ~3,380 เหลือ ~3,230 บรรทัด พฤติกรรมเดิม) ส่วนเนื้อหาของ `MainApp` ยังไม่แตะ เพราะ state ของแผนก/เชิญพนักงาน/รายการสินค้าผูกกันอยู่ ต้องมีเทสต์หน้าจอรองรับก่อน
- **แยก `app.css` (3,929 บรรทัด):** เป็น 5 ไฟล์ใน `src/styles/app/` ตัดตามลำดับเดิมต่อเนื่อง (`app.css` เหลือเฉพาะ `@import` ห้ามสลับลำดับ) ตรวจแล้ว CSS ที่ build ออกมา **เหมือนเดิมทุกไบต์**
- **การเข้าถึง:** เพิ่มปุ่ม "ข้ามไปเนื้อหาหลัก" (skip link, โผล่เมื่อกด Tab) และ `id="main-content"` ที่ `<main>`
- **PWA (`manifest.webmanifest`):** เพิ่มไอคอน maskable (ใช้ `icon-maskable-512.png` ที่มีอยู่แล้วแต่ไม่เคยอ้างถึง), `id`, `categories` และทางลัด 3 รายการ (สร้างใบเบิก / ใบเบิกทั้งหมด / อนุมัติใบเบิก)
- **`index.html`:** เพิ่ม `description`, `robots noindex` (ระบบภายใน) และ `<noscript>`
- **`public/_headers`:** เพิ่ม `Strict-Transport-Security` และแคช manifest 1 ชั่วโมง
- **เทสต์:** เพิ่ม `pageMeta.test.js` (ตรวจเมนู/ชื่อหน้า/ไอคอนสอดคล้องกัน) และ `pwaConfig.test.js` (ไอคอน manifest มีไฟล์จริง, ทางลัดชี้หน้าที่มีอยู่, security headers ครบ) รวม 122 tests
- ยังไม่ได้ทำ: ขนาด chunk `exportPdf` (~1.3 MB) เป็นไลบรารี html2pdf/jsPDF/html2canvas ที่โหลดเมื่อกดส่งออกเท่านั้น (แคชโดย service worker) ลดได้ต้องเปลี่ยนวิธีสร้าง PDF; บังคับ CSP เต็มชุด ต้องเปิดดู Console ทุกหน้าบนเบราว์เซอร์จริงก่อน

## 2026-12-15 — แก้ช่องโหว่ audit / CSP / สิทธิ์ฟังก์ชัน (REV.16)
- **`npm audit`:** เพิ่ม `overrides` `exceljs → unzipper ^0.12.5` ปิดช่องโหว่ระดับ high (Zip Slip) เหลือระดับ moderate ที่ไม่กระทบ CI (`--audit-level=high` ผ่านแล้ว) อัปเดต `package-lock.json` ทดสอบเขียน/อ่านไฟล์ .xlsx แล้ว
- **CSP (`public/_headers`):** บังคับใช้ชุดย่อย `object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'` ชุดเต็มยังเป็น Report-Only
- **PDF (`exportPdf.js`):** เอา `@import` Google Fonts ออก (ฟอนต์ Noto Sans Thai แบบ variable ฝังในเว็บอยู่แล้ว) ไม่มีคำขอไปโดเมนภายนอก และไม่ชน CSP เมื่อบังคับเต็ม
- **ฐานข้อมูล:** เพิ่ม `20261229_revoke_record_receive_details.sql` (ปิดช่องที่ค้างใน known-gaps)
- **เทสต์:** เพิ่ม `noExternalAssets.test.js` (รวม 107 tests) กันการเอา Google Fonts กลับมา และตรวจว่า CSP ชุดบังคับยังอยู่
- ตรวจแล้วไม่พบปัญหา: ตัวสร้าง HTML สำหรับ PDF (`exportPdf.js`, `exportForms.js`) escape ค่าที่ผู้ใช้พิมพ์ครบทุกจุดที่ตรวจ, `<img>` ทุกตัวมี `alt`
- ยังไม่ได้ทำ (ต้องใช้ระบบจริง): ส่งออก schema/RLS, ตรวจสิทธิ์ฝั่งฐานข้อมูล, ตั้ง `ALLOWED_ORIGIN`, เทสต์ E2E, แยกไฟล์ใหญ่

## 2026-12-15 — เปิดแอปเร็วขึ้น + ค้นหาสินค้าลื่นขึ้น + ลดคิวรีซ้ำ (REV.15)
- **เปิดแอปครั้งแรก (`main.jsx`, `lib/core/envGuard.js`):** `App` ถูก import ตรง ไม่ใช้ `import('./App.jsx')` แบบ dynamic แล้ว เดิมเบราว์เซอร์ต้องโหลด `index` ให้เสร็จก่อนจึงเริ่มโหลด `App`/`supabase`/CSS หลัก (โหลดเป็นทอด ๆ) ตอนนี้โหลดพร้อมกันได้ ส่วนข้อความแจ้งเมื่อยังไม่ได้ตั้งค่า Supabase ย้ายไป `envGuard.js` (แสดงลง `#root` ก่อน `supabase.js` จะ throw)
- **ค้นหาในหน้ารายการสินค้า (`App.jsx`):** ใช้ `useDeferredValue` + `useMemo` แทน effect ที่เซ็ต state 4–5 ตัวทุกตัวอักษร ช่องพิมพ์ตอบสนองทันที การกรองรายการทำทีหลัง ผลลัพธ์/การแบ่งหน้าเหมือนเดิม
- **ชื่อพ้องค้นหา (`partSearch.js`):** `partSearchAliases.js` (~53 KB) แยกไฟล์ โหลดหลังเปิดแอป ก่อนโหลดเสร็จค้นหาได้ตามปกติ พอเสร็จจะรวมชื่อพ้องให้เอง (`loadPartSearchAliases`, เทสต์เพิ่ม 1 ตัว)
- **Activity log (`activityLog.js`):** ดึงเฉพาะคอลัมน์ที่ใช้ (`request_no`, `full_name`) แทน `select('*')` และจำเลขที่ใบเบิกไว้ ลดคิวรีที่ยิงเพิ่มหลังทุกการบันทึก
- **Excel (`excel.js`, `ExcelPage.jsx`):** โหลดไลบรารี Excel ล่วงหน้าตอนว่างเมื่อเปิดหน้า Excel (เหมือนที่ PDF ทำอยู่แล้ว) ข้ามเมื่อเปิดโหมดประหยัดข้อมูลหรือเน็ตช้า
- **ฐานข้อมูล:** เพิ่ม `20261228_performance_indexes.sql` (ไม่บังคับ ตรวจตาราง/คอลัมน์ก่อนสร้าง รันซ้ำได้)

## 2026-12-15 — เตือนสินค้าจะหมดล่วงหน้า + เปิดใช้ผู้ช่วย AI ร่างใบเบิก (REV.14)
- **Dashboard (admin / หัวหน้าคลัง):** เพิ่มการ์ด \"จะหมดใน 14 วัน\" และแผง \"คาดว่าจะหมดเร็ว ๆ นี้\" แสดงสินค้าที่ยังมีของแต่ตามอัตราเบิกจริงจะหมดภายใน 14 วัน เรียงหมดเร็วสุดก่อน ติด ⚠️ ถ้าหมดก่อนของใหม่มาถึง (≤ 7 วัน) พร้อมจำนวนที่แนะนำให้สั่ง ใช้ตัวพยากรณ์เดิมใน `forecast.js` (ทนค่าผิดปกติ) หักยอดจอง ข้ามสินค้าที่หมดแล้วและที่ประวัติเบิกน้อยเกินไป (`runoutSoon.js`, `useDashboardExtras.js`, `DashboardPage.jsx`) โหลดแยกจากการ์ดอื่น ล้มเหลวแล้วการ์ดอื่นยังใช้ได้ และเก็บผลไว้ 60 วินาที
- **พยากรณ์เร็วขึ้น:** `loadUsageSince` ดึงประวัติเบิกหลายหน้าพร้อมกัน (`fetchAllRows`) แทนไล่ทีละหน้า (ผลลัพธ์เหมือนเดิม)
- **ผู้ช่วย AI ร่างใบเบิก (ถอดออกจากหน้าสร้างใบเบิกแล้ว ยังไม่แสดงบนหน้าเว็บ ไฟล์ `AiDraftBox`, `aiDraft.js`, `ai-parse-request` ยังอยู่ใน repo เผื่อเปิดใช้ภายหลัง):** `AiDraftBox` พิมพ์เช่น \"เบิกสกรู 4x20 50 ตัว กับสายไฟ VCT 10 เมตร สำหรับงานโรงงาน A\" ระบบร่างรายการให้ ผู้ใช้เลือกสินค้าที่ตรงและตรวจจำนวนก่อนกด \"ใช้รายการนี้\" เสมอ ไม่ทับชื่องานที่พิมพ์ไว้เอง และรวมจำนวนเข้าแถวเดิมถ้าสินค้าซ้ำ
- **Edge Function ใหม่ `ai-parse-request`:** AI สกัดข้อความเป็น {ชื่องาน, รายการ, จำนวน, หน่วย} ผ่านเครื่องมือเดียวที่บังคับใช้ ไม่เข้าถึงฐานข้อมูล ผลผ่านการตรวจรูปแบบ/จำนวนก่อนส่งกลับ ต้องล็อกอิน จำกัด 6 ครั้ง/นาที/คน ดู `docs/setup/ai-draft.md` การจับคู่กับสินค้าจริงทำฝั่งเว็บด้วยการค้นหาเดียวกับช่องค้นหา (รองรับชื่อพ้อง) (`aiDraft.js`)
- **`npm run db:schema`:** ส่งออกโครงสร้างฐานข้อมูลเป็น `supabase/schema.sql` (ปิดช่องว่างข้อ 1 ใน known-gaps ต้องรันเองบนเครื่องที่ต่อฐานข้อมูลได้)
- เทสต์เพิ่ม 22 ตัว (รวม 103) ครอบคลุมตัวคำนวณสินค้าใกล้หมด การจับคู่/รวมรายการร่าง และตัวสกัดข้อความของ AI ส่วนหน้าจอใหม่ผ่าน lint + build แต่ยังไม่ได้เปิดดูบนเบราว์เซอร์จริงและยังไม่ได้ทดสอบเรียก Anthropic API จริง

## 2026-12-15 — พยากรณ์แม่นขึ้น + ตรวจเบิกผิดปกติ + ค้นหารวม Ctrl+K + เบิกซ้ำ (REV.13)
- **พยากรณ์ (`forecast.js`, `ForecastPage.jsx`):** เพิ่มวิธีคำนวณอัตราใช้ต่อวันแบบทนค่าผิดปกติ (ตัดสัปดาห์ที่สูงเกิน 2.5 เท่าของค่ากลาง + ถ่วงน้ำหนัก 2 สัปดาห์ล่าสุด 40%) เป็นค่าเริ่มต้น เลือกกลับไป \"เฉลี่ยเรียบแบบเดิม\" ได้ในหน้า ติดป้าย \"ตัดค่าสูงผิดปกติ\" / \"ข้อมูลน้อย\" รายสินค้า และมีบรรทัด \"ทดสอบย้อนหลังกับข้อมูลจริง\" เทียบความคลาดเคลื่อนสองวิธีบนข้อมูลของคุณเอง (ต้องดูย้อนหลัง 60 วันขึ้นไป)
- **เบิกสูงผิดปกติ:** หน้าพยากรณ์มีรายการสินค้าที่เบิกใน 7 วันล่าสุดสูงกว่าปกติรายสัปดาห์อย่างมีนัย (ค่าเฉลี่ย + 2.5 SD, ≥ 2 เท่า, ≥ 5 หน่วย, ต้องมีประวัติเบิกอย่างน้อย 2 สัปดาห์)
- **ค้นหารวม (`CommandPalette.jsx`):** กด Ctrl+K (หรือ ⌘K / ปุ่ม \"ค้นหา\" ที่แถบบน) ค้นเมนูที่ตัวเองเข้าได้ สินค้า (รองรับชื่อพ้อง) และเลขที่ใบเบิก ใช้ลูกศร + Enter
- **เบิกซ้ำ:** ปุ่ม \"เบิกซ้ำ\" ในรายละเอียดใบเบิกของตัวเอง (ไม่ใช่ฉบับร่าง) เปิดหน้าสร้างใบเบิกพร้อมชื่องาน/เลขงาน/ลูกค้าและรายการสินค้าจากใบเดิม (รวมแถวซ้ำ ข้ามสินค้าที่เลิกใช้) ให้ตรวจแก้ก่อนส่ง
- เทสต์เพิ่ม 12 ตัว (รวม 81) ครอบคลุมตัวคำนวณพยากรณ์ ทดสอบย้อนหลัง และการตรวจผิดปกติ ส่วนหน้าจอ (ค้นหารวม, เบิกซ้ำ, หน้าพยากรณ์) ตรวจด้วยการจำลองหน้าเว็บชั่วคราวแล้วถอดออก ไม่ได้อยู่ในชุดเทสต์ถาวร

## 2026-12-14 — ปรับความเร็ว/ความลื่นไหล (REV.12)
- **ประวัติใบเบิก/ใบคืนของ/ใบคืนเปล่า:** เดิมดึงทั้งตารางครั้งเดียว Supabase ตอบสูงสุด 1,000 แถว ใบที่เกินจะหายจากหน้าประวัติเงียบ ๆ — แก้เป็นดึงทีละหน้าแล้วรวม (`fetchAllRows`, ดึงหน้าที่เหลือพร้อมกัน) และแสดงรายการทีละ 50 พร้อมปุ่ม "แสดงเพิ่ม" (ตัวเลขสถานะ/ค้นหายังนับจากทุกใบ) (`StockRequestPage.jsx`, `blankReturn.js`) ตรวจด้วยข้อมูลจำลอง 2,300 ใบ: โค้ดเดิมเห็นแค่ 1,000 ใบ โค้ดใหม่เห็นครบ
- **ป้าย "สินค้าใกล้หมด" / Dashboard:** เพิ่ม RPC `get_stock_alert_summary` ให้ฐานข้อมูลนับเอง แทนการดึง `stock_balances` ทุกแถว (สูงสุด 50 รอบ) ทุก 3 นาที — ต้องรัน `supabase/migrations/20261227_stock_alert_summary.sql` ถ้ายังไม่รัน ระบบถอยไปใช้วิธีเดิมโดยไม่ขึ้นแจ้งเตือนผิดพลาด (`stockAlerts.js`, `toast.js`) เพิ่มเทสต์ 3 ตัว
- **ป้ายเมนูข้าง:** หยุดโหลดทุก 3 นาทีเมื่อแท็บถูกซ่อน และโหลดใหม่เมื่อกลับมาเปิดถ้าข้อมูลเก่าเกิน 3 นาที (`useSidebarBadges.js`)
- **ฟอนต์:** ฝัง Noto Sans Thai (woff2 ~40 KB, น้ำหนัก 300-700) ในเว็บเอง เลิกโหลดจาก Google Fonts และตัด googleapis/gstatic ออกจาก CSP (`index.css`, `index.html`, `_headers`, `public/fonts/NotoSansThai-var.woff2`) ไฟล์ `NotoSansThai.ttf` เดิมยังใช้ตอนสร้าง PDF
- **Service worker:** แคชเฉพาะ `/assets/*` และ `/fonts/*` (cache-first, เก็บสูงสุด 150 ไฟล์) ไม่แคช HTML และคำขอไป Supabase (`sw.js`)
- **ส่งออก PDF:** โหลดไลบรารีล่วงหน้าตอนเบราว์เซอร์ว่างในหน้าที่มีปุ่มส่งออก (ข้ามเมื่อเปิดโหมดประหยัดข้อมูลหรือเน็ตช้า) (`exportPdfLazy.js`)
- **package-lock.json + `.npmrc`:** เพิ่ม lockfile และตั้ง `legacy-peer-deps=true` ให้ `npm install` / `npm ci` ใช้ได้ปกติ (เดิม `npm install` ล้มด้วย error `edgesOut`) ตรวจ `npm ci` บนโฟลเดอร์ว่างผ่าน
- ยังไม่ได้แก้: ย้าย activityLog ไปเป็น trigger, ลด `select('*')`, แยกไฟล์ใหญ่ (ต้องมี schema จริงก่อน ดู known-gaps)

## 2026-12-10 — ใบคืนของเปล่าในหน้า "ตรวจรับคืนเข้าคลัง" + เก็บกวาด
- **ตรวจรับคืนเข้าคลัง:** ใบคืนของเปล่าที่ผู้อนุมัติอนุมัติแล้ว แสดงรวมในรายการเดียวกับใบคืนของ ใช้การ์ดและหน้ารายละเอียดเดียวกัน (ปุ่ม ยืนยันรับคืนวัสดุ / ไม่อนุมัติ / ยกเลิก) นับรวมในจำนวน ค้นหาได้ และรวมในตัวเลขแจ้งเตือนเมนู/Dashboard (`ReturnMaterialPage.jsx`, `blankReturn.js`, `dashboardData.js`) ใบคืนเปล่ารับคืนทั้งใบตามจำนวนที่แจ้ง และเลือกคลังที่รับเข้าได้ในหน้ารายละเอียด
- **Dashboard:** แถวใบคืนของล่าสุดเปิดหน้าตรวจรับเฉพาะใบที่ยัง "รอคลังตรวจรับ" ใบที่ปิดแล้วเปิดที่ใบเบิกต้นทางแทน (เดิมขึ้นว่า "ไม่พบใบคืนของที่ระบุ")
- **lint:** `StockCardPage.jsx` ตัวกรองวันที่ที่ไม่มีช่องกรองบนหน้าจอ ไม่ประกาศตัวตั้งค่าที่ไม่ได้ใช้ (พฤติกรรมเดิม) ทำให้ `npm run check` ผ่าน
- เก็บกวาด: ลบ `docs/archive/`, `docs/reference/` (ตามที่ known-gaps ระบุว่าลบแล้ว) และ `public/Thumbs.db` เพิ่ม `Thumbs.db`/`desktop.ini` ใน `.gitignore`

## 2026-12-09 (แก้รอบ 2) — ใบคืนของเปล่าไม่ขึ้นหน้าอนุมัติ / ไม่อยู่ในประวัติ
- **สาเหตุที่หน้า "อนุมัติใบคืนของ" ว่าง:** query ใบคืนเปล่า embed `department:departments(name)` แต่คอลัมน์ `department_id` ไม่มี foreign key (20261210 เพิ่มคอลัมน์เฉยๆ) PostgREST จึง error แล้วโค้ดคืนรายการว่างเงียบๆ (export PDF/Excel ใบเปล่าก็ใช้ embed เดียวกัน) — แก้ให้ดึงชื่อแผนกแยก (`blankReturn.js`, `exportForms.js`) และเพิ่ม `20261213_blank_return_department_fk.sql`
- **ประวัติใบเบิก → แท็บ "ประวัติใบคืนของ":** รวมใบคืนของเปล่าทุกสถานะ (รออนุมัติ/ผู้อนุมัติไม่อนุมัติ/รอคลังรับ/รับคืนแล้ว/คลังไม่รับ/ยกเลิก) เข้ารายการเดียวกับใบคืนของเดิม ค้นหา/กรองได้ เปิดดูรายละเอียดและดาวน์โหลด PDF/Excel ได้ (เพิ่มสถานะ "ผู้อนุมัติไม่อนุมัติ" ในตัวกรอง "ไม่รับคืน/ยกเลิก")
- ลำดับรัน migration: 20261209 → 20261210 → 20261211 → 20261212 → 20261213

## 2026-12-09 (แก้เพิ่ม) — ใบคืนของเปล่าไปอยู่ในเมนู "อนุมัติใบคืนของ" เหมือนใบอื่น
- หน้า "อนุมัติใบคืนของ": ใบคืนของเปล่าแสดงเป็นการ์ดแบบเดียวกับใบคืนของปกติ (กดขยายดูรายการ/ใส่ความเห็น/อนุมัติ/ไม่อนุมัติ) และนับรวมใน "พบ N ใบคืนของ"; ข้อความ "ไม่มีใบคืนของที่รออนุมัติ" ขึ้นเมื่อไม่มีทั้งสองประเภท
- Dashboard: ตัวเลข/คิว "ใบคืนของรออนุมัติ" นับรวมใบคืนของเปล่า (ตัวเลขที่เมนูด้านข้างรวมอยู่แล้ว)
- เพิ่ม `supabase/migrations/20261212_blank_return_notifications.sql`: trigger แจ้งเตือนผู้อนุมัติของแผนก/admin เมื่อมีใบใหม่ (เด้งหน้า "อนุมัติใบคืนของ" แบบเรียลไทม์), แจ้งคลังเมื่ออนุมัติแล้ว, แจ้งผู้สร้างเมื่อมีผลพิจารณา
- ลำดับรัน migration: 20261209 → 20261210 → 20261211 → 20261212 (ถ้ายังไม่ได้รัน 20261210 ใบคืนเปล่าจะไม่เข้าขั้นรออนุมัติและหน้านี้จะไม่เห็นใบ)

# รายการแก้ไข TOMS Stock

## 2026-12-09 — ใบคืนของเปล่า + ปุ่ม/ตัวกรองมาตรฐานเดียวกัน
- เพิ่มแท็บ "สร้างใบคืนของเปล่า" (คืนของโดยไม่อ้างอิงใบเบิก) ส่งให้คลังตรวจรับโดยตรง — หน้า `BlankReturnPage.jsx`, การตรวจรับแสดงรวมในหน้า "ตรวจรับคืนเข้าคลัง" (`ReturnMaterialPage.jsx`) ด้วยการ์ดและหน้ารายละเอียดแบบเดียวกับใบคืนของ
- ต้องรัน `supabase/migrations/20261209_blank_return_slips.sql` ก่อนใช้งาน (ตาราง blank_return_slips / blank_return_slip_items + ฟังก์ชัน create/cancel/receive/reject_blank_return; เพิ่มสต็อกผ่าน adjust_stock เดิม)
- ปุ่ม: ใช้ btn-primary / btn-neutral / btn-danger / btn-success ตามหน้าที่ แทน refresh-button ทั้งหมด
- ตัวกรอง: เพิ่ม `src/styles/filters.css` รวมหน้าตาช่องกรอก/ดรอปดาวน์/ป้ายชื่อ/กรอบแถบกรอง

## 7 ธ.ค. 2026 — ความปลอดภัย + LINE
**ต้องรัน `supabase/migrations/20261113_security_hardening.sql` ก่อน deploy ส่วนอื่น** (ดูลำดับ deploy ท้ายหัวข้อนี้)
- `line-webhook`: `lowStock()` ดึงข้อมูลทีละหน้า (เดิม `.in()` กับรหัสนับพัน ทำให้ URL ยาวเกินและผลถูกตัดที่ 1000 แถว); ลบ key `pending_issue` ที่ซ้ำ; `pendingCarousel` กรองสิทธิ์ใน query; ปุ่มอนุมัติในกลุ่มตอบข้อความแทนการเงียบ; ปุ่ม "ยืนยัน" เช็กสถานะใบก่อนอนุมัติ; จำกัดการเดารหัสผูกบัญชี (ผิดเกิน 5 ครั้ง/15 นาที, เก็บในหน่วยความจำ จึงเป็น best-effort)
- `login-with-username`: จำกัดจำนวนครั้งที่ลองรหัสผิด (ต่อ username+IP 5 ครั้ง, ต่อ username 30 ครั้ง, ต่อ IP 20 ครั้ง ภายใน 15 นาที → ตอบ 429) และใช้ข้อความล้มเหลวเดียวกันทุกกรณี (ไม่เปิดเผยว่า username มีอยู่จริง) ถ้าตารางยังไม่ถูกสร้างจะปล่อยผ่านและบันทึก log
- `admin-delete-user`: ตรวจประวัติ 5 ตาราง (ใบเบิก, ใบคืน, การจ่าย, ความเคลื่อนไหวสต็อก, การอนุมัติ) เดิมตรวจแค่ใบเบิก; ลบบัญชีก่อนแล้วค่อยลบทะเบียนพนักงาน (เดิมกลับลำดับ ทำให้ข้อมูลค้างได้)
- `invite-employee`: escape `_` และ `%` ใน `ilike` ตรวจ username ซ้ำ (เดิม `a_b` ชนกับ `axb`)
- `line-push`: บันทึกข้อความที่ส่งไม่สำเร็จ (โควตาเต็ม/LINE ตอบ error) ลง `line_delivery_failures` และหน้า "ตั้งค่าแจ้งเตือน LINE" ของ admin แสดงสรุป 7 วันล่าสุด
- ทุก Edge Function: ล็อก import เป็น `npm:@supabase/supabase-js@2.118.0` (เดิมบางตัวใช้ `esm.sh/...@2` ไม่ล็อกรุ่น) **ถ้า deploy แล้วหารุ่นนี้ไม่เจอ ให้แก้เป็นรุ่นที่มีจริงใน `package.json`**
- `must_change_password`: เดิมไม่มีโค้ดใดล้างธงนี้ และบังคับแค่ตอนกดล็อกอิน (เปิด `/` ข้ามได้) ตอนนี้แอปเช็กธงทุกครั้งที่เปิด และ trigger ในฐานข้อมูลล้างธงเมื่อเปลี่ยนรหัสผ่านสำเร็จ
- เพิ่ม `scripts/backup-db.sh` + `docs/setup/BACKUP.md` (สำรองฐานข้อมูล), เพิ่มเทสต์ `workflow.test.js` อีก 3 ข้อ

**ลำดับ deploy:** (1) รัน migration ใน SQL Editor → (2) `supabase functions deploy` ทุกตัว (`line-webhook`, `line-push`, `login-with-username`, `admin-delete-user`, `invite-employee`, `admin-manage-user`, `line-digest`; ตัวที่เปิดสาธารณะใช้ `--no-verify-jwt` ตามเดิม) → (3) deploy หน้าเว็บบน Cloudflare

## 11 พ.ย. 2026 — จัดระเบียบโปรเจกต์
- คืนโมดูลที่ขาด 4 ไฟล์ (`SetPassword.jsx`, `SignatureManager.jsx`, `specialDays.js`, `newYearSound.js`) ทำให้ import ครบทั้งโปรเจกต์
- `SignatureManager`: เพิ่มโหมดผู้ดูแลระบบจัดการลายเซ็นแทนพนักงาน (props `managedUserId`, `managedDirectoryId`, `managedUserName`) เพราะเวอร์ชันที่ได้มาไม่รองรับ ทำให้เมื่อ Admin เปิดจัดการลายเซ็นของคนอื่น หน้าจะแสดงและบันทึกทับลายเซ็นของ Admin เอง
  - ผู้ใช้ที่มีบัญชี → ตาราง `user_signatures`; ไม่มีบัญชี → ตาราง `employee_directory_signatures`
  - โหมดนี้ไม่ส่งสถานะลายเซ็นไปปลดล็อก/ล็อกระบบของ Admin และไม่แสดงตารางสถานะลายเซ็นทั้งระบบ
- ย้ายไฟล์ใน `src/` เข้าโฟลเดอร์ `pages/`, `components/`, `lib/`, `lib/sounds/` (แก้ import อัตโนมัติ 135 บรรทัด ไม่แตะโค้ดส่วนอื่น)
- ย้ายโค้ดที่ไม่มีหน้าใดเรียกใช้ 5 ไฟล์ไป `src/_unused/`
- ลบ key `stock_issues` ที่ซ้ำใน `activityLog.js` (ค่าเหมือนกัน)
- ลบคอมเมนต์ "← เพิ่ม" ที่ค้างจากการแพตช์
- เพิ่ม `.gitignore` (เดิมชื่อ `gitignore.txt` ซ้ำสองไฟล์ ใช้งานไม่ได้), `.env.example`
- เพิ่ม `public/` (favicon, manifest, `sw.js`, ไอคอน PWA ตัวแทนชั่วคราว) ที่ `index.html` และ `main.jsx` อ้างถึงแต่ไม่มีไฟล์
- ย้าย SQL 4 ไฟล์เข้า `supabase/migrations/` พร้อมเลขลำดับ และเพิ่ม `20261110b_employee_directory_role.sql` (โค้ดใช้คอลัมน์ `employee_directory.role` แต่ migration เดิมไม่ได้สร้าง)
- ย้าย `employee-roster-46.csv` (ชื่อพนักงานจริง) ไป `private/` ซึ่งอยู่ใน `.gitignore`
- รวมเอกสาร `.md` 11 ไฟล์ที่รากเข้า `README.md` + `docs/` และแก้ข้อมูลที่ผิด:
  README บอก Cloudflare แต่โปรเจกต์ตั้งค่าไว้สำหรับ Cloudflare; เอกสารนำเข้า CSV บอกว่าไม่ต้องมีคอลัมน์ `role` และแผนกต้องตรงกับในระบบ แต่โค้ดอ่าน `role` และสร้างแผนกใหม่ให้อัตโนมัติ; พาธ `src/supabase/migrations/` ที่ผิด

## 10 พ.ย. 2026 — PDF/Excel
- PDF ใบเบิก/ใบคืน/สต็อคการ์ด: เอาแถบสีน้ำเงินด้านบนออก ข้อมูลที่กรอกเป็นสีดำ (ป้ายและเส้นของสต็อคการ์ดยังเป็นสีแดงตามแบบฟอร์ม)
- ส่งออกรายการสินค้าทั้งหมดเป็นสต็อคการ์ดของทุกสินค้า (PDF แบ่งไฟล์ละ ≤ 500 หน้า / Excel ชีตเดียว ขึ้นหน้าใหม่ทุกสินค้า)
- เพิ่ม `src/lib/stockCards.js` (โหลดความเคลื่อนไหวของสินค้าหลายรายการเป็นชุด)
- ระบบ PDF ดาวน์โหลดโดยตรง (ไม่ใช้ `window.print`)
- ลบ `src/stockAlerts.js` (ซ้ำกับ `src/lib/stockAlerts.js`), `features/StockCardExportAll.jsx` (ไม่ถูกใช้) และโค้ดที่ไม่ถูกเรียกใช้ใน `exportPdf.js`
- เปลี่ยนชื่อไฟล์ที่มีเลข `(n)` ท้ายชื่อให้ตรงกับ import

## ก่อนหน้านี้
- เพิ่มคำแปลภาษาไทยแบบคำศัพท์เทคนิคต่อท้ายชื่อสินค้าในผลค้นหาใบเบิก และใช้คำแปลช่วยค้นหาได้ (ใช้พจนานุกรมที่ฝังไว้ในหน้าใบเบิก ไม่ใช่ระบบแปลอัตโนมัติ ชื่อที่ไม่มีในพจนานุกรมคงข้อความเดิม)
- เพิ่มยอดคงเหลือและยอดพร้อมเบิกในผลค้นหาสินค้า โดยรวมยอดจาก `stock_balances` ทุกคลัง
- ปรับปุ่มกลับไปประวัติใบเบิกให้ใหญ่และเด่นขึ้น
- เอาปุ่มดาวน์โหลด CSV ออกจากหน้าสต็อคการ์ดรายสินค้า
- ปรับตาราง Stock Card ให้ข้อความไม่ถูกตัด และจัดช่องเลขหน้าให้เห็นชัด
- ปรับการตัดพื้นหลังสีขาวของรูปลายเซ็นให้เป็นพื้นหลังโปร่งใสได้ดีขึ้น
- เอาการใช้ `employee_code` เป็นชื่อสำรองในหน้าประวัติ/รายงาน/สต็อคการ์ดออก
- เปลี่ยนชื่อไฟล์ที่มีเลขวงเล็บท้ายชื่อ เช่น `(1)` ให้ไม่มีวงเล็บ
- เพิ่มการนำเข้ารายชื่อพนักงานจำนวนมากจาก CSV (ดู [employee-directory-import.md](employee-directory-import.md))
- ซ่อนช่องรหัสพนักงานออกจากหน้าจอ ใช้รหัสเทคนิคสุ่มภายในเพื่อให้ Edge Function `invite-employee` ทำงานได้


---

# ภาคผนวก: รายงานเก่าที่รวมมาจาก docs/reports/ (บันทึกตามเวลาเดิม อาจล้าสมัยแล้ว)


<!-- จาก AUDIT_REPORT.md -->
## รายงานตรวจสอบ TOMS Stock

### สถานะจาก ZIP ที่ได้รับ
- พบ Source Code ของ Supabase Edge Functions ครบ 7 ตัวใน `supabase/functions/`
- พบไฟล์หน้า `StoreIssuePage.jsx`, `LineSettingsPage.jsx` และ `RequestListStyle.jsx` ในโครงสร้างโปรเจกต์
- พบว่า `src/lib/stock/partSearch.js` ถูก import จาก 3 จุด แต่ไม่มีไฟล์ใน ZIP เดิม
- พบ `src/lib/stock/partSearchAliases.js` ซึ่งมี alias สำหรับค้นหาสินค้าตามรหัสสินค้า
- ไม่พบ SQL migrations จริงใน `supabase/migrations/`
- ไม่พบ `package-lock.json`

### แก้ไขในรอบนี้
1. เพิ่ม `src/lib/stock/partSearch.js` ให้ครบ exports ที่หน้าเว็บเรียกใช้: `matchesPart`, `matchParts`, `thaiPartName`
2. รวมคำค้น alias ตาม `part_code` เข้าไปใน search haystack
3. รองรับการค้นหาหลายคำ โดยทุกคำต้องตรงกับข้อมูลสินค้า
4. แก้ `supabase/functions/README.md` ให้ระบุว่า Source Code ของ 7 Functions มีอยู่จริง
5. ปรับ `supabase/migrations/README.md` และ `SOURCE_COMPLETENESS_NOTE.md` ให้บอกข้อจำกัดตามไฟล์จริง

### ยังไม่สามารถยืนยัน / ต้องดำเนินการต่อ
- ยังรัน `npm run lint` และ `npm run build` ไม่สำเร็จในสภาพแวดล้อมนี้ เพราะติดตั้ง Dependencies ใช้เวลาจนหมดเวลา
- สร้าง `package-lock.json` ไม่สำเร็จเนื่องจากคำสั่ง npm ติด timeout
- ต้องดึง SQL migrations/schema/RLS/RPC จาก Supabase project จริงก่อนแก้ฐานข้อมูล
- ต้องเทียบ Edge Functions ใน ZIP กับ Production ก่อน Deploy เพื่อป้องกันการเขียนทับเวอร์ชันใหม่กว่า
- ต้องตรวจสอบ Environment Variables และ Secrets ใน Cloudflare/Supabase Dashboard ด้วยตนเอง โดยไม่เปิดเผยค่า Secret

### คำแนะนำก่อน Production deploy
1. Commit โค้ดที่แก้แล้วขึ้น branch แยกก่อน
2. ติดตั้ง Dependencies และรัน `npm run lint` กับ `npm run build`
3. ทดสอบค้นหาสินค้า, Login, เพิ่ม/แก้ไข/ลบพนักงาน และ LINE บน Staging
4. Deploy Frontend ไป Cloudflare และ Deploy Edge Functions ไป Supabase แยกกัน
5. สำรองฐานข้อมูลและ migrations ก่อนเปลี่ยน Schema/RLS


### อัปเดตการแก้ช่องโหว่ Dependencies (รอบ 11 พ.ย. 2026)
- ปรับ `package.json` เพื่ออัปเกรด `html2pdf.js`, `jspdf`, `react-router-dom` และกำหนด overrides สำหรับ `minimatch` / `uuid` ตามผล npm audit
- ถอด `package-lock.json` เก่าออกจากชุดแก้ไข เพราะยังตรึง dependency รุ่นที่มีช่องโหว่ และ npm registry ในสภาพแวดล้อมจัดทำไฟล์ตอบ timeout จึงไม่สามารถสร้าง lockfile ใหม่ที่ตรวจสอบได้
- ให้รัน `npm install` ใน Codespaces เพื่อสร้าง lockfile ใหม่ แล้วรัน `npm audit`, `npm run lint`, `npm run build` และทดสอบ PDF/Excel ก่อน merge/deploy
- รายละเอียดและคำสั่งอยู่ใน `DEPENDENCY_SECURITY_FIX.md`


<!-- จาก CHANGELOG_FIXES.md -->
## รายการแก้ไข TOMS Stock

- เพิ่มคำแปลภาษาไทยแบบคำศัพท์เทคนิคที่รู้จักต่อท้ายชื่อสินค้าในผลค้นหาใบเบิก และใช้คำแปลช่วยค้นหาได้
- เพิ่มยอดคงเหลือและยอดพร้อมเบิกในผลค้นหาสินค้า โดยรวมยอดจาก `stock_balances` ทุกคลัง
- ปรับปุ่มกลับไปประวัติใบเบิกให้ใหญ่และเด่นขึ้น
- เอาปุ่มดาวน์โหลด CSV ออกจากหน้าสต็อคการ์ดรายสินค้า
- ปรับตาราง Stock Card ให้ข้อความไม่ถูกตัด และจัดช่องเลขหน้าให้เห็นชัด
- ปรับการตัดพื้นหลังสีขาวของรูปลายเซ็นให้เป็นพื้นหลังโปร่งใสได้ดีขึ้น
- เอาการใช้ `employee_code` เป็นชื่อสำรองในหน้าประวัติ/รายงาน/สต็อคการ์ดออก
- เปลี่ยนชื่อไฟล์ที่มีเลขวงเล็บท้ายชื่อ เช่น `(1)` ให้ไม่มีวงเล็บแล้ว

### ข้อจำกัดที่ยังต้องตัดสินใจ/ทดสอบ

- คำแปลชื่อสินค้าใช้พจนานุกรมคำศัพท์ช่างที่ฝังไว้ในหน้าใบเบิก ไม่ใช่ระบบแปลภาษาอัตโนมัติ ชื่อที่ไม่มีคำศัพท์ในพจนานุกรมจะคงข้อความเดิม
- ระบบ PDF เดิมเรียกหน้าต่างพิมพ์ของเบราว์เซอร์ (`window.print`) อยู่ การดาวน์โหลด PDF โดยตรงโดยไม่ผ่านหน้าพิมพ์ และการทำหน้า Preview สำหรับทุกเอกสาร ต้องเพิ่มไลบรารีสร้าง PDF ฝั่งเบราว์เซอร์พร้อมทดสอบฟอนต์ไทย/การแบ่งหน้า ซึ่งยังไม่ได้เพิ่มในชุดนี้
- เพิ่มการนำเข้ารายชื่อพนักงานจำนวนมากจาก CSV โดยกำหนดแผนกและบทบาทร่วมกันได้
- ซ่อนช่องรหัสพนักงานออกจากหน้าจอ และใช้รหัสเทคนิคสุ่มภายในเพื่อให้ Edge Function รุ่นปัจจุบันยังทำงานได้
- การลบ `employee_code` ออกจากฐานข้อมูลและ Edge Function อย่างแท้จริงยังต้องแก้โค้ด Edge Function `invite-employee` และ migration ของ Supabase ซึ่งไม่ได้อยู่ใน ZIP ที่ได้รับ


### นำเข้าพนักงานจำนวนมาก

จากเมนูเชิญพนักงาน ให้เลือกแผนกและบทบาทก่อน จากนั้นอัปโหลด CSV สำหรับทะเบียนพนักงาน โดยใช้คอลัมน์ชื่อ นามสกุล แผนก และตำแหน่ง ระบบจะเพิ่มทีละรายการและสรุปจำนวนที่สำเร็จ/ไม่สำเร็จ

### 10 พ.ย. 2026 — PDF/Excel
- PDF ใบเบิก/ใบคืน/สต็อคการ์ด: เอาแถบสีน้ำเงินด้านบนออก ข้อมูลที่กรอกเป็นสีดำ (ป้ายและเส้นของสต็อคการ์ดยังเป็นสีแดงตามแบบฟอร์ม)
- ส่งออกรายการสินค้าทั้งหมดเป็นสต็อคการ์ดของทุกสินค้า (PDF แบ่งไฟล์ละ ≤ 500 หน้า / Excel ชีตเดียว ขึ้นหน้าใหม่ทุกสินค้า)
- เพิ่ม `src/lib/stock/stockCards.js` (โหลดความเคลื่อนไหวของสินค้าหลายรายการเป็นชุด)


<!-- จาก SOURCE_COMPLETENESS_NOTE.md -->
## Source completeness note (ตรวจจาก ZIP ที่ได้รับ)

### มีอยู่ในชุดไฟล์นี้
- Supabase Edge Function source ครบ 7 ตัวใน `supabase/functions/`:
  `admin-delete-user`, `admin-manage-user`, `invite-employee`, `line-digest`, `line-push`, `line-webhook`, `login-with-username`
- หน้า `StoreIssuePage.jsx`, `LineSettingsPage.jsx` และ `RequestListStyle.jsx` มีอยู่ในตำแหน่ง `src/pages/` หรือ `src/components/` ตามโครงสร้างจริง
- `src/lib/stock/partSearchAliases.js` มีข้อมูลคำค้นเพิ่มเติมตามรหัสสินค้า

### แก้ไขในรอบนี้
- เพิ่ม `src/lib/stock/partSearch.js` ซึ่งถูก import โดย `App.jsx`, `PartSearchBox.jsx` และ `CreateStockRequestPage.jsx` แต่ขาดหายจาก ZIP
- ปรับ README ของ Edge Functions ให้ตรงกับ Source Code ที่มีอยู่
- ระบุข้อจำกัดเรื่อง migrations ให้ชัดเจน

### ยังต้องขอจาก Supabase / GitHub ก่อนแก้ Production
1. `supabase/migrations/` ยังไม่มี SQL migration จริง มีเพียง README
2. ยังไม่มีหลักฐานว่า Edge Functions ใน GitHub/ZIP ตรงกับเวอร์ชันที่ Deploy อยู่บน Supabase Production
3. ไม่มี `package-lock.json`; พยายามสร้าง lockfile แล้วแต่ติด timeout จึงยังไม่สามารถยืนยัน dependency tree แบบ reproducible ได้
4. ต้องตรวจสอบ Cloudflare environment variables และ Supabase secrets ใน Dashboard โดยไม่ส่งค่า Secret มาในแชต

### ข้อควรระวัง
- ห้ามสร้าง placeholder แทน migration, RLS policy หรือ Edge Function production logic
- ห้าม commit `.env`, Supabase Service Role Key, LINE channel secret หรือ access token
- ทดสอบ Build และ Function บน Development/Staging ก่อน Deploy Production


<!-- จาก USERNAME_ONLY_CHANGES.md -->
## Username-only changes

- Login continues to use `login-with-username`; it resolves the profile Username to the existing Supabase Auth user and returns the first-login password-change flag.
- New employee creation requires Username + initial password and creates an Auth user using a private synthetic Auth identifier. No invitation email is sent.
- Admin user editor, user list, employee roster and activity messages no longer display or request email fields.
- Username changes update `profiles.username` and the matching `employee_directory.username`; uniqueness is checked across both tables and enforced by the existing unique indexes.
- Existing Auth email identifiers are preserved internally for backward compatibility. Do not delete or bulk-change Auth identifiers for existing accounts.

See `USERNAME_LOGIN_DEPLOY.md` before deploying.
