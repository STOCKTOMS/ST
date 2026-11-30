# อัปเดต Dependencies เพื่อแก้ช่องโหว่

ไฟล์ `package.json` รอบนี้ปรับเวอร์ชัน/กำหนด overrides ตามผล `npm audit` ที่ได้รับ:

- `html2pdf.js` → `^0.14.0` เพื่อใช้ dependency tree รุ่นที่อัปเดตแล้ว
- `jspdf` → `^4.2.1`
- `react-router-dom` → `^7.18.5`
- `@eslint/config-array` ใช้ `minimatch ^11.0.1` แทนรุ่นที่อยู่ในช่วงช่องโหว่
- `exceljs` ใช้ `uuid ^11.1.1` แทน `uuid 8.x` ที่ติดช่องโหว่

## สำคัญ: สร้าง package-lock.json ใหม่ใน Codespaces

ไม่แนบ lockfile เก่าไว้ในชุดนี้ เพราะ lockfile เดิมยังตรึงแพ็กเกจรุ่นที่มีช่องโหว่ และไม่สามารถสร้าง lockfile ใหม่จากสภาพแวดล้อมที่จัดทำไฟล์นี้ได้ (npm registry request timeout) อย่าใช้ `npm ci` ก่อนสร้าง lockfile ใหม่

รันจากโฟลเดอร์โปรเจกต์:

```bash
npm install
npm audit
npm ls html2pdf.js jspdf dompurify minimatch react-router-dom react-router uuid exceljs
npm run lint
npm run build
```

ถ้าคำสั่ง `npm install` สำเร็จ ให้ commit ทั้ง `package.json` และ `package-lock.json` ที่สร้างใหม่เข้า GitHub จากนั้น CI/เครื่องอื่นจึงใช้ `npm ci` ได้

## ทดสอบการทำงานที่ต้องเน้น

1. ส่งออก PDF ใบเบิก/ใบคืน/Stock Card/รายงาน และตรวจภาษาไทย ฟอนต์ ลายเซ็น และเลขหน้า
2. เปิดหน้าเว็บและทดสอบการนำทาง/ย้อนกลับ หลังอัปเกรด React Router v7
3. ส่งออก Excel และตรวจไฟล์ที่สร้างได้จริง หลังเปลี่ยน uuid dependency ของ ExcelJS

การแก้ไขนี้ยังไม่ถือว่าผ่านจนกว่า `npm audit`, `npm run lint`, `npm run build` และการทดสอบ PDF/Excel ใน Codespaces จะผ่าน
