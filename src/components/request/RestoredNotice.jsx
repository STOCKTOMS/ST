// แถบแจ้งว่าเติมข้อมูลที่กรอกค้างไว้ให้แล้ว (ไม่ใช้คลาส .message เพราะระบบแจ้งเตือนลอยจะดึงชื่อปุ่มไปด้วย)
export default function RestoredNotice({ onDiscard, disabled }) {
  return (
    <div role="status" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '10px 12px', marginBottom: 12, borderRadius: 10, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e3a8a', fontSize: 14 }}>
      <span style={{ flex: '1 1 180px' }}>เติมข้อมูลที่กรอกค้างไว้ในเครื่องนี้ให้แล้ว กรุณาตรวจก่อนส่ง</span>
      <button type="button" className="refresh-button" onClick={onDiscard} disabled={disabled}>เริ่มใบใหม่</button>
    </div>
  );
}
