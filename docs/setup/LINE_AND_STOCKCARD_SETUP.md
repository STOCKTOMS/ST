# คู่มือติดตั้ง: แจ้งเตือน LINE + สต็อคการ์ด

## วางไฟล์ลงโปรเจกต์
| ไฟล์ในแพ็กนี้ | วางที่ |
|---|---|
| `src/App.jsx`, `src/exportPdf.js`, `src/PartStockInfo.jsx`, `src/Icon.jsx` | `src/` (แทนของเดิม) |
| `src/StockCardPage.jsx`, `src/LineSettingsPage.jsx` | `src/` (ไฟล์ใหม่) |
| `src/pages/dashboard/DashboardPage.jsx` | `src/pages/` (แทนของเดิม) |
| `supabase/migrations/20261027b_line_notifications.sql` | รันใน SQL Editor |
| `supabase/functions/line-push`, `line-webhook` | deploy ด้วย Supabase CLI |

## สต็อคการ์ด
ไม่ต้องตั้งค่าเพิ่ม ใช้ตาราง `stock_transactions` / `stock_balances` เดิม
เมนู **สต็อคการ์ด** แสดงเฉพาะ admin และ store_head
(ต้องมีสิทธิ์ RLS อ่าน `stock_transactions` และ `stock_balances` อยู่แล้ว เหมือนหน้าประวัติสต็อกเดิม)

## แจ้งเตือน LINE
หมายเหตุ: LINE Notify ปิดบริการแล้ว (มีนาคม 2025) จึงใช้ **LINE Messaging API**

1. สร้าง Messaging API channel ที่ https://developers.line.biz (ผูกกับ LINE Official Account)
   เก็บ **Channel secret** และออก **Channel access token (long-lived)**
2. รัน `supabase/migrations/20261027b_line_notifications.sql`
3. ตั้ง secrets และ deploy:
   ```bash
   supabase secrets set LINE_CHANNEL_SECRET=... LINE_CHANNEL_ACCESS_TOKEN=... \
     WEBHOOK_SECRET=<ข้อความสุ่มยาวๆ> SITE_URL=https://<ชื่อโปรเจกต์>.<subdomain>.workers.dev
   # (ไม่บังคับ) แจ้งเข้ากลุ่มคลังด้วย
   supabase secrets set LINE_STORE_GROUP_ID=<groupId>
   supabase functions deploy line-webhook --no-verify-jwt
   supabase functions deploy line-push --no-verify-jwt
   ```
4. LINE Developers Console → Messaging API → **Webhook URL** =
   `https://<project-ref-ใหม่>.supabase.co/functions/v1/line-webhook` แล้วกด Verify, เปิด Use webhook
   และปิด Auto-reply messages
5. Supabase Dashboard → Database → **Webhooks** → Create:
   Table `user_notifications`, Event `Insert`, Type = Supabase Edge Functions → `line-push`,
   เพิ่ม HTTP Header `x-webhook-secret` = ค่าเดียวกับ `WEBHOOK_SECRET`
6. (ไม่บังคับ) ใส่ `VITE_LINE_OA_ID=@xxxx` ใน `.env.local` / Cloudflare เพื่อให้หน้าเว็บมีลิงก์เพิ่มเพื่อน
7. ผู้ใช้แต่ละคน: เมนู จัดการผู้ใช้งาน → **ตั้งค่าแจ้งเตือน LINE** → สร้างรหัส → ส่งรหัส 6 หลักในแชท LINE

ระบบแจ้งเฉพาะการแจ้งเตือนที่ส่งถึงผู้ใช้คนอื่น (มี `target_page`) เช่น ใบเบิกรออนุมัติ,
รอจ่ายของ, รอตรวจรับคืน, ผลการอนุมัติ ไม่ส่งข้อความ "บันทึกสำเร็จ/เข้าสู่ระบบ"
เพื่อไม่ให้ LINE รบกวนเกินไป

วิธีหา `groupId`: เชิญบอทเข้ากลุ่ม แล้วดู `source.groupId` ใน log ของ `line-webhook`
(Supabase → Edge Functions → Logs) ตอนมีคนพิมพ์ในกลุ่ม

## สินค้าใกล้หมด / รับเข้า-ปรับยอดสต็อก (admin และ store_head)
- **สินค้าใกล้หมด**: อ่านจาก `parts.min_stock` เทียบกับ `stock_balances` ไม่ต้องตั้งค่าเพิ่ม
  (แสดงเฉพาะสินค้าที่ตั้งจุดขั้นต่ำไว้)
- **รับเข้า / ปรับยอดสต็อก**: ต้องรัน `supabase/migrations/20261028_stock_receive_adjust.sql` ใน SQL Editor ก่อน
  ไฟล์นี้เป็นร่างที่เขียนจากชื่อคอลัมน์ในโค้ดเว็บ **ให้ทดสอบกับฐานข้อมูลสำเนาก่อน** และแก้ชื่อคอลัมน์ /
  ค่า `transaction_type` ('receive', 'adjust') ให้ตรงกับ schema จริง
