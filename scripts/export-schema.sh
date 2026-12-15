#!/usr/bin/env bash
# ส่งออกโครงสร้างฐานข้อมูล (ตาราง, RLS, RPC, trigger) จาก Supabase project จริงมาเก็บใน repo เป็น supabase/schema.sql
# เพื่อให้สร้างฐานข้อมูลกลับจาก repo ได้ (ดู docs/known-gaps.md ข้อ 1) — ไม่มีข้อมูลในตาราง ส่งออกเฉพาะโครงสร้าง
# ต้องมี: pg_dump (postgresql-client) และตัวแปร SUPABASE_DB_URL (Session pooler จาก Supabase > Connect มีรหัสผ่านอยู่ข้างใน อย่า commit)
# ใช้: SUPABASE_DB_URL='postgresql://...' npm run db:schema
set -euo pipefail

: "${SUPABASE_DB_URL:?ตั้งค่า SUPABASE_DB_URL ก่อน (ดู docs/setup/BACKUP.md)}"
OUT="${1:-supabase/schema.sql}"
mkdir -p "$(dirname "$OUT")"

pg_dump "$SUPABASE_DB_URL" --schema-only --no-owner --no-privileges --schema=public > "$OUT.tmp"
mv "$OUT.tmp" "$OUT"
echo "ส่งออกแล้ว: $OUT ($(wc -l < "$OUT") บรรทัด)"
echo "ตรวจดูก่อน commit: ไฟล์นี้มีชื่อตาราง/นโยบาย RLS ทั้งหมด แต่ไม่มีข้อมูลหรือรหัสผ่าน"
