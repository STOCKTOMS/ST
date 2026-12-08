-- (ไม่บังคับ) ปรับค่าในคอลัมน์ "ประเภทหลัก" ของสินค้าเดิมให้เป็น 5 ตัวแรกของรหัสสินค้า
-- เหมือนสูตร =LEFT(รหัส,5) ในไฟล์ stock.xlsx (เช่น CS-BE0010001 -> CS-BE)
-- หน้าเว็บคำนวณจากรหัสสินค้าอยู่แล้ว ไฟล์นี้ใช้เพื่อให้ข้อมูลในฐานข้อมูล (และรายงานที่อ่านตารางตรง) ตรงกัน
-- สำรองข้อมูลตาราง parts และทดลองบน Development/Staging ก่อนรันบน Production

update public."parts"
   set "ประเภทหลัก" = left(btrim(part_code), 5)
 where part_code is not null
   and btrim(part_code) <> ''
   and "ประเภทหลัก" is distinct from left(btrim(part_code), 5);
