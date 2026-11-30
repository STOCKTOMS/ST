# Supabase migrations

ยังไม่มีไฟล์ SQL migration ในชุด Source Code นี้

ก่อนแก้ Schema, RLS, Trigger, RPC หรือ Function ที่พึ่งพา Database ให้ดึง migration/schema จาก Supabase project ที่ใช้งานจริงมาเก็บใน `supabase/migrations/` ก่อน ห้ามสร้าง migration จากการคาดเดาชื่อตารางหรือ policy

หลังเพิ่ม migration แล้วให้ตรวจสอบบน Development/Staging และสำรองข้อมูลก่อนนำไปรัน Production
