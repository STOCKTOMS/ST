
import { createClient } from '@supabase/supabase-js';
import { trackedFetch } from './toast.js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    'กรุณาตรวจสอบค่า Supabase ในไฟล์ .env.local'
  );
}

export const supabase = createClient(
  supabaseUrl,
  supabaseKey,
  // แจ้งเตือนผลการบันทึก/แก้ไข/ลบ/เข้าสู่ระบบทุกครั้งผ่านระบบ toast
  { global: { fetch: trackedFetch } }
);
