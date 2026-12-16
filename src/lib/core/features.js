// สวิตช์เปิด/ปิดฟีเจอร์ที่ต้องตั้งค่าฝั่งเซิร์ฟเวอร์ก่อน (ตั้งเป็น Build variable บน Cloudflare แล้ว build ใหม่)
// VITE_AI_DRAFT=1 → แสดงกล่อง "พิมพ์ให้ระบบกรอกให้" ในหน้าสร้างใบเบิก (ต้อง deploy ai-parse-request และตั้ง ANTHROPIC_API_KEY ก่อน ดู docs/setup/ai-draft.md)
export const isAiDraftEnabled = (env = import.meta.env) => String(env?.VITE_AI_DRAFT ?? '').trim() === '1';
export const AI_DRAFT_ENABLED = isAiDraftEnabled();
