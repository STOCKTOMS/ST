# TOMS STOCK

ระบบเบิก-จ่าย-คืนวัสดุและติดตามสต็อก (React + Vite + Supabase, deploy บน Cloudflare)

## เริ่มต้น

1. ติดตั้ง Node.js รุ่นที่รองรับ Vite 8
2. คัดลอก `.env.example` เป็น `.env.local` แล้วใส่ Supabase URL และ publishable key
3. `npm install`
4. `npm run dev`

## โครงสร้างโปรเจกต์

| โฟลเดอร์ | เก็บอะไร |
|---|---|
| `src/pages/<กลุ่มเมนู>/` | หน้าเว็บ แยกตามกลุ่มเมนู (auth, dashboard, request, approval, warehouse, lowstock, report, admin, notify) |
| `src/components/<หมวด>/` | ชิ้นส่วน UI ที่ใช้ซ้ำ (common, request, stock, user, admin) |
| `src/lib/<หมวด>/` | logic ที่ไม่ใช่ UI (core, stock, export, notify, theme) |
| `src/hooks/` | React hooks |
| `src/styles/` | CSS ทั้งหมด: ตัวแปรกลาง, layout, ปุ่ม, ตัวอักษร |
| `supabase/functions/` | Edge Functions (8 ตัว) |
| `docs/` | เอกสารทั้งหมด (ดู `docs/README.md`) |

## เอกสาร

- [`docs/CODE_GUIDE_TH.md`](docs/CODE_GUIDE_TH.md) — คู่มือโครงสร้าง ตำแหน่งไฟล์ และระบบปุ่ม/ตัวอักษร **(เริ่มที่นี่)**
- [`docs/README.md`](docs/README.md) — สารบัญเอกสารทั้งหมด

## ข้อควรทราบก่อน deploy

- migrations ในแพ็กเกจนี้มีเพียงบางส่วน ไม่มีตารางพื้นฐาน/RLS/RPC ส่วนใหญ่ ให้ส่งออกจาก Supabase project จริงด้วย `npm run db:schema`
- มี `package-lock.json` และ `.npmrc` แล้ว ใช้ `npm ci` ได้ ถ้าเปลี่ยน dependency ให้รัน `npm install` แล้ว commit lockfile ใหม่
- `npm test` ใช้ vitest (เพิ่มเป็น devDependency แล้ว) ตรวจเวอร์ชันที่ติดตั้งว่าใช้ร่วมกับ Vite 8 ได้
- `npm run lint`, `npm test` (1,743 tests) และ `npm run build` ผ่านแล้ว (21 ธ.ค. 2026, REV.79) แต่หน้าจอบางหน้ายังไม่มีเทสต์อัตโนมัติ (ดู `docs/changelog.md` รายการล่าสุด) ให้ทดสอบ Login, เบิก, อนุมัติ, จ่าย, คืน, LINE บน Preview ก่อน deploy production
- ก่อน deploy Edge Functions ให้รัน migration `20261114_line_link_failures.sql` และตั้ง secret `ALLOWED_ORIGIN` เป็นโดเมนจริงของเว็บ (ถ้าไม่ตั้ง CORS จะเป็น `*`) และรัน `20261229_revoke_record_receive_details.sql` กับ `20261231_copy_directory_signatures.sql` (และ deploy `admin-manage-user` ใหม่)
- ห้าม commit `.env.local`, Service Role Key, LINE channel secret
