import { useState } from 'react';
import { RequestListStyle } from '../../components/request/RequestListStyle.jsx';
import ReturnApprovalSection from './ReturnApprovalSection.jsx';
import BlankReturnApprovalSection from './BlankReturnApprovalSection.jsx';

/** หน้า "อนุมัติใบคืนของ" แยกจากหน้าอนุมัติใบเบิก (ใช้การ์ดและสไตล์เดียวกัน) */
export default function ReturnApprovalPage({ refreshKey = 0 }) {
  const [localKey, setLocalKey] = useState(0);
  const [blankCount, setBlankCount] = useState(0);
  const [search, setSearch] = useState('');

  return (
    <section className="parts-panel stock-request-history request-list-page">
      <RequestListStyle />

      <header className="request-list-header">
        <div>
          <h2 className="request-list-title">ใบคืนของที่รออนุมัติ</h2>
          <p className="request-list-subtitle">
            ตรวจสอบรายการที่ขอคืนก่อนตัดสินใจ เมื่ออนุมัติ ใบคืนจะส่งต่อให้คลังตรวจรับ (สต็อกยังไม่เพิ่มจนกว่าคลังจะตรวจรับ)
          </p>
        </div>
        <button type="button" className="request-list-refresh" onClick={() => setLocalKey((k) => k + 1)}>
          <span aria-hidden="true">↻</span>
          รีเฟรช
        </button>
      </header>

      <div className="list-tools">
        <input type="search" className="search-input" aria-label="ค้นหาใบคืนของ" placeholder="ค้นหาเลขที่ใบคืน ใบเบิก หรือชื่อผู้ขอคืน" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>

      <ReturnApprovalSection search={search} standalone extraCount={blankCount} refreshKey={`${refreshKey}-${localKey}`} />
      <BlankReturnApprovalSection search={search} refreshKey={`${refreshKey}-${localKey}`} onCountChange={setBlankCount} />
    </section>
  );
}
