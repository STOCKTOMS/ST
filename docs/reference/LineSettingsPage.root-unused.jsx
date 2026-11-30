export default function LineSettingsPage() {
  return (
    <section className="parts-panel" style={{ padding:20 }}>
      <h2 style={{ marginTop:0 }}>ตั้งค่าการแจ้งเตือน LINE</h2>
      <p>ไฟล์หน้าตั้งค่า LINE ฉบับเดิมไม่อยู่ในชุดโปรเจกต์ที่ได้รับ จึงยังไม่สามารถแสดงการตั้งค่าและบันทึกค่าจริงได้</p>
      <div role="note" style={{ padding:12, borderRadius:10, background:'#fff7ed', color:'#9a3412', lineHeight:1.65 }}>
        เพื่อความปลอดภัย หน้านี้ยังไม่สร้างการเชื่อมต่อหรือเปลี่ยนแปลงข้อมูล LINE โดยอัตโนมัติ กรุณานำไฟล์ LineSettingsPage.jsx ฉบับเดิมกลับมาเพื่อเชื่อมต่อฟังก์ชันเดิมโดยไม่สูญเสียการตั้งค่า
      </div>
    </section>
  );
}
