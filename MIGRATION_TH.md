# ย้ายระบบไป GitHub / Supabase / Cloudflare ชุดใหม่

โค้ดฝั่งเว็บไม่ได้ฝัง URL หรือคีย์ของบัญชีเดิมไว้ในซอร์ส (อ่านจาก `VITE_*` ทั้งหมด) จึงย้ายได้โดยเปลี่ยนค่า env + ทำตามลำดับด้านล่าง

> **สำคัญ:** ชุดสำรองเดิมมีแต่ **ข้อมูล** (`backup-data.sql` เป็น INSERT ล้วน) ไม่มี CREATE TABLE / RLS / Function / Trigger และ `supabase/migrations/` มีแค่ 7 ไฟล์ล่าสุดที่ต้องพึ่งตารางเดิม
> ต้องดึง schema จาก Supabase **โปรเจกต์เดิม** ก่อนปิดหรือลบโปรเจกต์นั้น (ขั้นที่ 2)

## 1. GitHub
```bash
cd toms-stock
git init && git add . && git commit -m "initial commit"
git branch -M main
git remote add origin https://github.com/<บัญชีใหม่>/<repo>.git
git push -u origin main
```
`.gitignore` กัน `.env*`, `backup-*.sql`, `private/` ไว้แล้ว

## 2. Supabase ใหม่
ติดตั้ง Supabase CLI แล้วดึง schema + ข้อมูลจากโปรเจกต์เดิม (ใช้ connection string ของ Database > Connect)
```bash
supabase db dump --db-url "<OLD_DB_URL>" -f schema.sql
supabase db dump --db-url "<OLD_DB_URL>" -f data.sql --use-copy --data-only
```
แล้วนำเข้าโปรเจกต์ใหม่ (ลำดับ: schema → data) ตามคู่มือ Backup & Restore ของ Supabase:
```bash
psql "<NEW_DB_URL>" -f schema.sql
psql "<NEW_DB_URL>" -v ON_ERROR_STOP=0 -c "SET session_replication_role = replica;" -f data.sql
```
- `backup-data.sql` ที่มีอยู่นำเข้าได้ **หลังมี schema แล้วเท่านั้น** (ไฟล์ `backup-2026-11-11.sql` ว่างเปล่า 0 ไบต์)
- รัน `supabase/migrations/*.sql` เฉพาะที่ schema ที่ dump มายังไม่มี (ดูวันที่ไฟล์ตั้งแต่ 20261110 เป็นต้นไป)
- ผู้ใช้เดิมอยู่ใน `auth.users` ของ backup ถ้านำเข้าสำเร็จรหัสผ่านเดิมใช้ต่อได้ ถ้าไม่ได้ให้ใช้ฟังก์ชัน invite/ตั้งรหัสผ่านใหม่

### Auth settings (Authentication > URL Configuration)
- Site URL = ที่อยู่เว็บบน Cloudflare
- Redirect URLs = เพิ่มที่อยู่เว็บเดียวกัน (รวม `/**`)

### Edge Functions
```bash
supabase link --project-ref <project-ref-ใหม่>
supabase functions deploy login-with-username
supabase functions deploy admin-manage-user
supabase functions deploy admin-delete-user
supabase functions deploy invite-employee
supabase functions deploy line-webhook --no-verify-jwt
supabase functions deploy line-push --no-verify-jwt
supabase functions deploy line-digest --no-verify-jwt
```
`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` Supabase ใส่ให้อัตโนมัติ ส่วน LINE ตั้งเอง:
```bash
supabase secrets set LINE_CHANNEL_SECRET=... LINE_CHANNEL_ACCESS_TOKEN=... \
  WEBHOOK_SECRET=<ข้อความสุ่มยาว> SITE_URL=https://<ที่อยู่เว็บบน Cloudflare>
```
แล้วเปลี่ยน LINE Webhook URL เป็น `https://<project-ref-ใหม่>.supabase.co/functions/v1/line-webhook`
ถ้ามี Cron/Database Webhook ที่เรียก `line-push` / `line-digest` ต้องสร้างใหม่ให้ชี้โปรเจกต์ใหม่ (ไม่อยู่ใน migrations)

## 3. Cloudflare (Workers & Pages)
1. Workers & Pages > Create > Import a repository > เลือก repo ใหม่
2. Build command: `npm run build` / Deploy command: `npx wrangler deploy` (`wrangler.jsonc` ตั้งไว้แล้ว ชื่อ `toms-stock`)
3. Settings > Variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (และ `VITE_SITE_URL`, `VITE_LINE_OA_ID` ถ้าใช้)
4. Deploy แล้วนำ URL ที่ได้ไปใส่ใน Supabase Auth (ข้างบน) และ secret `SITE_URL`

## 4. ทดสอบ
Login ด้วยชื่อผู้ใช้, เบิก, อนุมัติ, จ่าย, คืน, ส่งออก PDF/Excel, LINE

## หมายเหตุที่พบระหว่างตรวจ
- `src/` เรียก Edge Function `ai-parse-request` แต่ไม่มีโค้ดฟังก์ชันนี้ในแพ็กเกจ ต้องดึงจากโปรเจกต์เดิมถ้ายังใช้
- เอาไฟล์ `env*.download/.txt` ที่มี URL + key ของโปรเจกต์เดิมออกจากชุดนี้แล้ว
- ไม่มี `package-lock.json` (ของเดิมไม่ตรงกับ package.json) ให้รัน `npm install` แล้ว commit ไฟล์ที่สร้างใหม่
- ยังไม่ได้รัน `npm run build` ในที่นี้ (ไม่มีเครือข่ายสำหรับติดตั้งแพ็กเกจ) ตรวจแล้วว่า import ภายในโปรเจกต์ครบทุกไฟล์
