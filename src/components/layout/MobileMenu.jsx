// เมนูปุ่มใหญ่สำหรับมือถือ: แสดงเฉพาะจอแคบ (คอมพิวเตอร์ใช้เมนูด้านข้างเหมือนเดิม)
import { useEffect, useState } from 'react';
import Icon from '../common/Icon.jsx';
import '../../styles/mobile.css';

const QUERY = '(max-width: 768px)';

function useIsMobile() {
  const [mobile, setMobile] = useState(() => Boolean(window.matchMedia?.(QUERY).matches));
  useEffect(() => {
    const media = window.matchMedia?.(QUERY);
    if (!media) return undefined;
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);
  return mobile;
}

export function MobileHome({ isAdmin, isApprover, isStoreHead, hasSpecialApproval, openPage }) {
  if (!useIsMobile()) return null;
  const staff = isAdmin || isStoreHead;
  const tiles = [
    [true, 'request-create', 'เบิกของ', 'plus', '#14508c'],
    [true, 'request-return', 'คืนของ', 'rotate-ccw', '#9a4f0b'],
    [true, 'requests', 'ติดตามใบเบิก', 'file-text', '#3d4b63'],
    [true, 'parts', 'สินค้าในคลัง', 'package', '#0b6670'],
    [isAdmin || isApprover || hasSpecialApproval, 'approvals', 'อนุมัติใบเบิก', 'check-circle', '#1d6b45'],
    [isAdmin || isApprover, 'return-approvals', 'อนุมัติใบคืน', 'rotate-ccw', '#1d6b45'],
    [staff, 'store-issue', 'จ่ายของ', 'truck', '#5b3b91'],
    [staff, 'store-return', 'ตรวจรับคืน', 'repeat', '#5b3b91'],
  ];
  return (
    <nav className="mobile-home" aria-label="เมนูหลัก">
      {tiles.filter(([show]) => show).map(([, page, label, icon, color]) => (
        <button key={page} type="button" style={{ background: color }} onClick={() => openPage(page)}>
          <Icon name={icon} size={40} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

export function MobileNav({ activePage, openPage, onOpenMenu }) {
  if (!useIsMobile()) return null;
  const items = [
    ['dashboard', 'หน้าแรก', 'grid'],
    ['request-create', 'เบิก', 'plus'],
    ['requests', 'ติดตาม', 'file-text'],
  ];
  return (
    <nav className="mobile-nav" aria-label="เมนูด้านล่าง">
      {items.map(([page, label, icon]) => (
        <button key={page} type="button" aria-current={activePage === page ? 'page' : undefined} onClick={() => openPage(page)}>
          <Icon name={icon} size={24} />
          <span>{label}</span>
        </button>
      ))}
      <button type="button" onClick={onOpenMenu}>
        <Icon name="users" size={24} />
        <span>เมนู</span>
      </button>
    </nav>
  );
}
