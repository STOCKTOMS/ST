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
| `src/components/<หมวด>/` | ชิ้นส่วน UI ที่ใช้ซ้ำ (common, request, stock, user) |
| `src/lib/<หมวด>/` | logic ที่ไม่ใช่ UI (core, stock, export, notify, theme) |
| `src/hooks/` | React hooks |
| `src/styles/` | CSS ทั้งหมด: ตัวแปรกลาง, layout, ปุ่ม, ตัวอักษร |
| `supabase/functions/` | Edge Functions (7 ตัว) |
| `docs/` | เอกสารทั้งหมด (ดู `docs/README.md`) |

## เอกสาร

- [`docs/CODE_GUIDE_TH.md`](docs/CODE_GUIDE_TH.md) — คู่มือโครงสร้าง ตำแหน่งไฟล์ และระบบปุ่ม/ตัวอักษร **(เริ่มที่นี่)**
- [`docs/README.md`](docs/README.md) — สารบัญเอกสารทั้งหมด

## ข้อควรทราบก่อน deploy

- ไม่มี Supabase migrations/RLS/RPC ในแพ็กเกจนี้ ต้องดึงจาก Supabase project จริง
- ไม่มี `package-lock.json` ให้รัน `npm install` แล้ว commit ไฟล์ที่ได้ จากนั้น CI (`.github/workflows/ci.yml`) จะใช้ `npm ci` ได้ (ขั้นตอนนี้ต้องทำเองเพราะต้องต่อเครือข่าย)
- `npm test` ใช้ vitest (เพิ่มเป็น devDependency แล้ว) ตรวจเวอร์ชันที่ติดตั้งว่าใช้ร่วมกับ Vite 8 ได้
- ยังไม่ได้ยืนยัน `npm run lint` และ `npm run build` หลังจัดโครงสร้างใหม่ ให้รันทั้งสองคำสั่งและทดสอบ Login, เบิก, อนุมัติ, จ่าย, คืน, LINE บน Preview ก่อน deploy production
- ก่อน deploy Edge Functions ให้รัน migration `20261114_line_link_failures.sql` และตั้ง secret `ALLOWED_ORIGIN` (ไม่บังคับ)
- ห้าม commit `.env.local`, Service Role Key, LINE channel secret
