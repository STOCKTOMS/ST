# สำรองฐานข้อมูล

แผนฟรีของ Supabase ไม่มี point-in-time recovery ควรสำรองเองเป็นประจำ (อย่างน้อยวันละครั้ง และก่อนรัน migration ทุกครั้ง)

## วิธีใช้
1. ติดตั้ง `pg_dump` (แพ็กเกจ `postgresql-client` เวอร์ชันเท่ากับหรือใหม่กว่า Postgres ของโปรเจกต์)
2. ที่ Supabase Dashboard กด **Connect** แล้วคัดลอก Connection string แบบ **Session pooler** ใส่รหัสผ่านฐานข้อมูล
3. รัน
   ```
   SUPABASE_DB_URL='postgresql://postgres.<ref>:<รหัสผ่าน>@<host>:5432/postgres' ./scripts/backup-db.sh
   ```
   ได้ไฟล์ `backups/toms-stock-YYYYMMDD-HHMMSS.sql.gz` (เก็บ 14 ไฟล์ล่าสุด ปรับด้วย `KEEP=30`)
4. ใส่ `INCLUDE_AUTH=1` ถ้าต้องการสำรองบัญชีผู้ใช้ (ตาราง `auth`) ด้วย ไฟล์จะมี hash รหัสผ่าน ต้องเก็บให้ปลอดภัยมากขึ้น

## ข้อควรระวัง
- ไฟล์สำรองมีข้อมูลส่วนบุคคล (ชื่อพนักงาน ฯลฯ) **ห้าม commit** (`backups/` อยู่ใน `.gitignore` แล้ว) และห้ามเก็บใน repo สาธารณะหรือ artifact ของ GitHub Actions ที่คนอื่นเปิดดูได้
- ทดสอบกู้คืนบนโปรเจกต์ทดลองสักครั้ง ไฟล์สำรองที่ไม่เคยลองกู้ยังไม่ถือว่าเชื่อถือได้
- สคริปต์สำรองเฉพาะข้อมูลในฐานข้อมูล ไม่รวม Edge Functions และ secrets (ดึง function ด้วย `supabase functions download <ชื่อ>`)
