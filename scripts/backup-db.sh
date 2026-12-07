#!/usr/bin/env bash
# สำรองฐานข้อมูล Supabase เป็นไฟล์ .sql.gz  (ดู docs/setup/BACKUP.md)
# ต้องมี: pg_dump (postgresql-client) และตัวแปร SUPABASE_DB_URL
#   SUPABASE_DB_URL = Connection string (Session pooler) จาก Supabase > Connect  (มีรหัสผ่านฐานข้อมูลอยู่ข้างใน อย่า commit)
# ใช้: SUPABASE_DB_URL='postgresql://...' ./scripts/backup-db.sh [โฟลเดอร์ปลายทาง]
# ตัวเลือก: INCLUDE_AUTH=1 เพื่อสำรองตาราง auth (บัญชีผู้ใช้ + hash รหัสผ่าน) ด้วย  KEEP=14 จำนวนไฟล์ล่าสุดที่เก็บ
set -euo pipefail

: "${SUPABASE_DB_URL:?ตั้งค่า SUPABASE_DB_URL ก่อน (ดู docs/setup/BACKUP.md)}"
OUT_DIR="${1:-backups}"
KEEP="${KEEP:-14}"
mkdir -p "$OUT_DIR"
chmod 700 "$OUT_DIR"

SCHEMAS=(--schema=public)
if [ "${INCLUDE_AUTH:-0}" = "1" ]; then SCHEMAS+=(--schema=auth); fi

FILE="$OUT_DIR/toms-stock-$(date +%Y%m%d-%H%M%S).sql.gz"
umask 077
pg_dump "$SUPABASE_DB_URL" --no-owner --no-privileges "${SCHEMAS[@]}" | gzip > "$FILE"
echo "สำรองแล้ว: $FILE ($(du -h "$FILE" | cut -f1))"

# เก็บเฉพาะ $KEEP ไฟล์ล่าสุด
ls -1t "$OUT_DIR"/toms-stock-*.sql.gz 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -f --
