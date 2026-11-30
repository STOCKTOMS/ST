# รายงานตรวจสอบ TOMS Stock

## สถานะจาก ZIP ที่ได้รับ
- พบ Source Code ของ Supabase Edge Functions ครบ 7 ตัวใน `supabase/functions/`
- พบไฟล์หน้า `StoreIssuePage.jsx`, `LineSettingsPage.jsx` และ `RequestListStyle.jsx` ในโครงสร้างโปรเจกต์
- พบว่า `src/lib/stock/partSearch.js` ถูก import จาก 3 จุด แต่ไม่มีไฟล์ใน ZIP เดิม
- พบ `src/lib/stock/partSearchAliases.js` ซึ่งมี alias สำหรับค้นหาสินค้าตามรหัสสินค้า
- ไม่พบ SQL migrations จริงใน `supabase/migrations/`
- ไม่พบ `package-lock.json`

## แก้ไขในรอบนี้
1. เพิ่ม `src/lib/stock/partSearch.js` ให้ครบ exports ที่หน้าเว็บเรียกใช้: `matchesPart`, `matchParts`, `thaiPartName`
2. รวมคำค้น alias ตาม `part_code` เข้าไปใน search haystack
3. รองรับการค้นหาหลายคำ โดยทุกคำต้องตรงกับข้อมูลสินค้า
4. แก้ `supabase/functions/README.md` ให้ระบุว่า Source Code ของ 7 Functions มีอยู่จริง
5. ปรับ `supabase/migrations/README.md` และ `SOURCE_COMPLETENESS_NOTE.md` ให้บอกข้อจำกัดตามไฟล์จริง

## ยังไม่สามารถยืนยัน / ต้องดำเนินการต่อ
- ยังรัน `npm run lint` และ `npm run build` ไม่สำเร็จในสภาพแวดล้อมนี้ เพราะติดตั้ง Dependencies ใช้เวลาจนหมดเวลา
- สร้าง `package-lock.json` ไม่สำเร็จเนื่องจากคำสั่ง npm ติด timeout
- ต้องดึง SQL migrations/schema/RLS/RPC จาก Supabase project จริงก่อนแก้ฐานข้อมูล
- ต้องเทียบ Edge Functions ใน ZIP กับ Production ก่อน Deploy เพื่อป้องกันการเขียนทับเวอร์ชันใหม่กว่า
- ต้องตรวจสอบ Environment Variables และ Secrets ใน Cloudflare/Supabase Dashboard ด้วยตนเอง โดยไม่เปิดเผยค่า Secret

## คำแนะนำก่อน Production deploy
1. Commit โค้ดที่แก้แล้วขึ้น branch แยกก่อน
2. ติดตั้ง Dependencies และรัน `npm run lint` กับ `npm run build`
3. ทดสอบค้นหาสินค้า, Login, เพิ่ม/แก้ไข/ลบพนักงาน และ LINE บน Staging
4. Deploy Frontend ไป Cloudflare และ Deploy Edge Functions ไป Supabase แยกกัน
5. สำรองฐานข้อมูลและ migrations ก่อนเปลี่ยน Schema/RLS


## อัปเดตการแก้ช่องโหว่ Dependencies (รอบ 11 พ.ย. 2026)
- ปรับ `package.json` เพื่ออัปเกรด `html2pdf.js`, `jspdf`, `react-router-dom` และกำหนด overrides สำหรับ `minimatch` / `uuid` ตามผล npm audit
- ถอด `package-lock.json` เก่าออกจากชุดแก้ไข เพราะยังตรึง dependency รุ่นที่มีช่องโหว่ และ npm registry ในสภาพแวดล้อมจัดทำไฟล์ตอบ timeout จึงไม่สามารถสร้าง lockfile ใหม่ที่ตรวจสอบได้
- ให้รัน `npm install` ใน Codespaces เพื่อสร้าง lockfile ใหม่ แล้วรัน `npm audit`, `npm run lint`, `npm run build` และทดสอบ PDF/Excel ก่อน merge/deploy
- รายละเอียดและคำสั่งอยู่ใน `DEPENDENCY_SECURITY_FIX.md`
