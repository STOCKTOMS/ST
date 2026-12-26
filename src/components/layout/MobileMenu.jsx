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

// ตารางบนมือถือแสดงเป็นการ์ด: คัดลอกหัวคอลัมน์ไปกำกับแต่ละช่อง (ข้ามตารางที่หัวซับซ้อน เช่น แบบฟอร์มเอกสาร)
function useCardTables(mobile) {
  useEffect(() => {
    const main = mobile && document.getElementById('main-content');
    if (!main) return undefined;
    const label = () => {
      main.querySelectorAll('table').forEach((table) => {
        const rows = table.tHead?.rows;
        if (rows?.length !== 1) return;
        const heads = [...rows[0].cells];
        if (heads.some((cell) => cell.colSpan > 1 || cell.rowSpan > 1)) return;
        table.classList.add('m-cards');
        [...table.tBodies].forEach((body) => [...body.rows].forEach((row) => {
          [...row.cells].forEach((cell, index) => {
            const text = cell.colSpan > 1 ? '' : heads[index]?.textContent.trim() || '';
            if (cell.getAttribute('data-label') !== text) cell.setAttribute('data-label', text);
          });
        }));
      });
    };
    label();
    const observer = new MutationObserver(label);
    observer.observe(main, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [mobile]);
}

function Tiles({ items, openPage }) {
  return items.filter(([show]) => show).map(([, page, label, icon, color, badge]) => (
    <button key={page} type="button" style={{ background: color }} onClick={() => openPage(page)}>
      <Icon name={icon} size={40} />
      <span>{label}</span>
      {badge > 0 && <b className="mobile-badge">{badge}</b>}
    </button>
  ));
}

export function MobileHome({ isAdmin, isApprover, isStoreHead, hasSpecialApproval, openPage, userName, badges = {} }) {
  if (!useIsMobile()) return null;
  const staff = isAdmin || isStoreHead;
  const items = [
    [true, 'request-create', 'เบิกของ', 'plus', '#14508c'],
    [true, 'request-return', 'คืนของ', 'rotate-ccw', '#9a4f0b'],
    [true, 'requests', 'ติดตามใบเบิก', 'file-text', '#3d4b63'],
    [true, 'parts', 'สินค้าในคลัง', 'package', '#0b6670'],
    [isAdmin || isApprover || hasSpecialApproval, 'approvals', 'อนุมัติใบเบิก', 'check-circle', '#1d6b45', badges.approval],
    [isAdmin || isApprover, 'return-approvals', 'อนุมัติใบคืน', 'rotate-ccw', '#1d6b45', badges.returnApproval],
    [staff, 'store-issue', 'จ่ายของ', 'truck', '#5b3b91', badges.issue],
    [staff, 'store-return', 'ตรวจรับคืน', 'repeat', '#5b3b91', badges.returns],
  ];
  return (
    <div className="mobile-home">
      <p>สวัสดี {userName}</p>
      <nav className="mobile-tiles" aria-label="เมนูหลัก">
        <Tiles items={items} openPage={openPage} />
      </nav>
    </div>
  );
}

export function MobileNav({ activePage, openPage, isAdmin, isStoreHead, userName, roleLabel, onLogout, locked }) {
  const mobile = useIsMobile();
  const [mine, setMine] = useState(false);
  useCardTables(mobile);
  if (!mobile) return null;
  const staff = isAdmin || isStoreHead;
  const go = (page) => {
    setMine(false);
    openPage(page);
  };
  const links = [
    [true, 'my-drafts', 'ฉบับร่างของฉัน'],
    [true, 'signature', 'ลายเซ็นของฉัน'],
    [true, 'line-settings', 'แจ้งเตือน LINE'],
    [staff, 'low-stock', 'สินค้าใกล้หมด'],
    [staff, 'stock-card', 'สต็อคการ์ด'],
    [staff, 'stock-adjust', 'รับเข้า / ปรับยอดสต็อก'],
    [staff, 'cycle-count', 'นับสต็อกประจำงวด'],
    [staff, 'reports', 'รายงานและสถิติ'],
    [staff, 'forecast', 'พยากรณ์ / จุดสั่งซื้อ'],
    [staff, 'excel-tools', 'นำเข้า / ส่งออก Excel'],
    [isAdmin, 'admin-users', 'ข้อมูลผู้ใช้งาน'],
    [isAdmin, 'invite', 'เชิญพนักงาน'],
    [isAdmin, 'departments', 'จัดการแผนก'],
    [isAdmin, 'chain-of-command', 'สายบังคับบัญชา'],
  ];
  const tabs = [
    ['dashboard', 'หน้าแรก', 'grid'],
    ['request-create', 'เบิก', 'plus'],
    ['requests', 'ติดตาม', 'file-text'],
  ];
  return (
    <>
      {mine && (
        <div className="mobile-me" role="dialog" aria-label="ของฉัน">
          <h2>ของฉัน</h2>
          <p><strong>{userName}</strong><br />{roleLabel}</p>
          {links.filter(([show]) => show).map(([, page, label]) => (
            <button key={page} type="button" onClick={() => go(page)}>{label}</button>
          ))}
          <button type="button" className="mobile-logout" onClick={onLogout}>ออกจากระบบ</button>
        </div>
      )}
      <nav className="mobile-nav" aria-label="เมนูด้านล่าง">
        {!locked && tabs.map(([page, label, icon]) => (
          <button key={page} type="button" aria-current={!mine && activePage === page ? 'page' : undefined} onClick={() => go(page)}>
            <Icon name={icon} size={24} />
            <span>{label}</span>
          </button>
        ))}
        <button type="button" aria-expanded={mine} onClick={() => setMine((open) => !open)}>
          <Icon name="users" size={24} />
          <span>ของฉัน</span>
        </button>
      </nav>
    </>
  );
}
