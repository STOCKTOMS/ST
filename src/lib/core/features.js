// สวิตช์เปิด/ปิดฟีเจอร์ที่ต้องตั้งค่าฝั่งเซิร์ฟเวอร์ก่อน (ตั้งเป็น Build variable บน Cloudflare แล้ว build ใหม่)
// VITE_AI_DRAFT=1 → แสดงกล่อง "พิมพ์ให้ระบบกรอกให้" ในหน้าสร้างใบเบิก (ต้อง deploy ai-parse-request และตั้ง ANTHROPIC_API_KEY ก่อน ดู docs/setup/ai-draft.md)
export const isAiDraftEnabled = (env = import.meta.env) => String(env?.VITE_AI_DRAFT ?? '').trim() === '1';
export const AI_DRAFT_ENABLED = isAiDraftEnabled();

// VITE_PHOTO_ATTACH=1 → แสดงปุ่ม "ถ่าย/แนบรูป" ในหน้าสร้างใบเบิก ใบคืนของ ใบคืนของเปล่า และฉบับร่างใบคืนของ
// (ต้องรัน migration 20261230_request_photos.sql และ 20270101_request_photos_blank_return.sql ก่อน)
export const isPhotoAttachEnabled = (env = import.meta.env) => String(env?.VITE_PHOTO_ATTACH ?? '').trim() === '1';
export const PHOTO_ATTACH_ENABLED = isPhotoAttachEnabled();

// มี VITE_VAPID_PUBLIC_KEY → แสดงสวิตช์ Push ในหน้าตั้งค่าแจ้งเตือน (ต้อง deploy push-send ก่อน ดู docs/upgrade-pack.md หัวข้อ 3)
export const isPushConfigured = (env = import.meta.env) => String(env?.VITE_VAPID_PUBLIC_KEY ?? '').trim() !== '';
export const PUSH_CONFIGURED = isPushConfigured();
