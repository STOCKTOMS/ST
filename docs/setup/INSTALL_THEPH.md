# "เทพ" — ผู้ช่วย AI ใน LINE (เพิ่มจากแพ็กเดิม)

เทพคือแชตบอท LINE ที่ผูกกับบัญชีในระบบ ตอบจากข้อมูลจริง และ "ร่างใบเบิกให้ แต่ผู้ใช้ต้องพิมพ์ ยืนยัน เอง"

| ผู้ใช้พิมพ์ใน LINE | เทพทำ |
|---|---|
| สกรู 4x20 เหลือเท่าไหร่ | ค้นสินค้า + คงเหลือ/จอง/พร้อมเบิก |
| ใบ REQ-xxxx ถึงไหนแล้ว / ใบเบิกของฉัน | สถานะใบ (คนทั่วไปเห็นเฉพาะใบตัวเอง) |
| ของใกล้หมดมีอะไรบ้าง | admin/หัวหน้าคลัง |
| เบิกผิดปกติสัปดาห์นี้ | admin/หัวหน้าคลัง |
| มีใบรออนุมัติไหม | ผู้อนุมัติ (อนุมัติจริงต้องทำในเว็บ) |
| เบิกสายไฟ VCT 10 เมตร งานโรงงาน A | ร่างใบ → ผู้ใช้พิมพ์ **ยืนยัน** → บันทึกเป็นฉบับร่าง (ไม่ส่งอนุมัติ ไม่ตัดสต็อก) |

ในแชตกลุ่ม เทพตอบเมื่อข้อความขึ้นต้นด้วย "เทพ" เท่านั้น (เช่น `เทพ A-001 เหลือเท่าไหร่`)

## ติดตั้ง
1. รัน `supabase/migrations/20261108_theph_ai.sql` (**ทดสอบบนฐานสำเนาก่อน**) แล้วเช็กชื่อตาราง/คอลัมน์ให้ตรงของจริง โดยเฉพาะ `stock_requests.requester_id`, `stock_balances.quantity_on_hand/quantity_reserved`, และลำดับอาร์กิวเมนต์ของ `create_stock_request_draft`
2. วาง `supabase/functions/_shared/theph-agent.ts`
3. ใน `line-webhook/index.ts` เดิม (หลังตรวจลายเซ็น LINE แล้ว) เพิ่ม:
```ts
import { handleThephMessage } from '../_shared/theph-agent.ts';
// ... ในลูป events ของข้อความตัวอักษร ก่อนโค้ดตอบเดิม / answerStockQuestion:
if (ev.type === 'message' && ev.message?.type === 'text' && ev.replyToken) {
  const handled = await handleThephMessage(admin, {
    lineUserId: ev.source.userId, text: ev.message.text, replyToken: ev.replyToken,
    isGroup: ev.source.type !== 'user',
  });
  if (handled) continue;
}
```
   (รหัสผูกบัญชี 6 หลักเทพจะไม่แตะ ปล่อยให้โค้ดเดิมจัดการ)
4. ตั้งค่าและ deploy
```bash
supabase secrets set ANTHROPIC_API_KEY=... THEPH_DAILY_LIMIT=40   # AI_MODEL ไม่บังคับ
supabase functions deploy line-webhook --no-verify-jwt
supabase functions deploy ai-parse-request   # แก้ให้มีโควตารายวันแล้ว
```
5. ทดสอบ: ผูกบัญชี LINE ตัวเองก่อน แล้วลองถามทั้ง 6 แบบด้านบน และลองด้วยบัญชีสิทธิ์ต่ำว่าเห็นเฉพาะที่ควรเห็น

## ข้อควรรู้
- ค่า AI: ราว 1–3 ครั้งเรียก API ต่อข้อความ โควตาต่อคนต่อวันกันค่าใช้จ่ายบาน
- ข้อความของพนักงานถูกส่งไป Anthropic API — แจ้งนโยบายภายในด้วย
- `detect_issue_anomalies` ใช้คอลัมน์ `quantity_delta` แต่ INSTALL.md เดิมเขียน `delta` — ตรวจให้ตรง schema จริง
- ไม่มี `line-webhook` ใน zip จึงยังไม่ได้ทดสอบกับของจริง; โค้ดผ่านการเช็กไวยากรณ์เท่านั้น
