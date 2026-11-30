# Source completeness note (ตรวจจาก ZIP ที่ได้รับ)

## มีอยู่ในชุดไฟล์นี้
- Supabase Edge Function source ครบ 7 ตัวใน `supabase/functions/`:
  `admin-delete-user`, `admin-manage-user`, `invite-employee`, `line-digest`, `line-push`, `line-webhook`, `login-with-username`
- หน้า `StoreIssuePage.jsx`, `LineSettingsPage.jsx` และ `RequestListStyle.jsx` มีอยู่ในตำแหน่ง `src/pages/` หรือ `src/components/` ตามโครงสร้างจริง
- `src/lib/stock/partSearchAliases.js` มีข้อมูลคำค้นเพิ่มเติมตามรหัสสินค้า

## แก้ไขในรอบนี้
- เพิ่ม `src/lib/stock/partSearch.js` ซึ่งถูก import โดย `App.jsx`, `PartSearchBox.jsx` และ `CreateStockRequestPage.jsx` แต่ขาดหายจาก ZIP
- ปรับ README ของ Edge Functions ให้ตรงกับ Source Code ที่มีอยู่
- ระบุข้อจำกัดเรื่อง migrations ให้ชัดเจน

## ยังต้องขอจาก Supabase / GitHub ก่อนแก้ Production
1. `supabase/migrations/` ยังไม่มี SQL migration จริง มีเพียง README
2. ยังไม่มีหลักฐานว่า Edge Functions ใน GitHub/ZIP ตรงกับเวอร์ชันที่ Deploy อยู่บน Supabase Production
3. ไม่มี `package-lock.json`; พยายามสร้าง lockfile แล้วแต่ติด timeout จึงยังไม่สามารถยืนยัน dependency tree แบบ reproducible ได้
4. ต้องตรวจสอบ Cloudflare environment variables และ Supabase secrets ใน Dashboard โดยไม่ส่งค่า Secret มาในแชต

## ข้อควรระวัง
- ห้ามสร้าง placeholder แทน migration, RLS policy หรือ Edge Function production logic
- ห้าม commit `.env`, Supabase Service Role Key, LINE channel secret หรือ access token
- ทดสอบ Build และ Function บน Development/Staging ก่อน Deploy Production
