// แถบบนของหน้าหลัก: ปุ่มเมนูมือถือ ชื่อหน้า ค้นหาทั้งระบบ และกระดิ่งแจ้งเตือน
// (ย้ายมาจาก App.jsx ไม่เปลี่ยนตรรกะ)
import Icon from '../common/Icon.jsx';
import NotificationBell from '../common/NotificationBell.jsx';
import { PAGE_TITLES } from '../../lib/core/pageMeta.js';

export default function AppTopbar({
  activePage,
  mobileMenuOpen,
  setMobileMenuOpen,
  setPaletteOpen,
  notif,
  openPage,
}) {
  return (
    <header className="topbar">
      <button
        type="button"
        className="mobile-menu-toggle"
        aria-label={
          mobileMenuOpen ? 'ปิดเมนู' : 'เปิดเมนู'
        }
        aria-expanded={mobileMenuOpen}
        aria-controls="app-sidebar"
        onClick={() =>
          setMobileMenuOpen((open) => !open)
        }
      >
        <Icon name={mobileMenuOpen ? 'x' : 'menu'} size={22} />
      </button>

      <div className="topbar-page-title">
        <span className="topbar-kicker">
          Thai Oil Tool Machinery Services Co., Ltd.
        </span>
        <strong>
          {PAGE_TITLES[activePage] || 'หน้าหลัก'}
        </strong>
      </div>

      <div className="topbar-actions">
        <button
          type="button"
          className="notif-button"
          onClick={() => setPaletteOpen(true)}
          aria-label="ค้นหาทั้งระบบ (Ctrl+K)"
          title="ค้นหาทั้งระบบ (Ctrl+K)"
        >
          <span aria-hidden="true" className="notif-bell"><Icon name="search" size={18} /></span>
          <span className="notif-label">ค้นหา</span>
        </button>
        <NotificationBell notif={notif} openPage={openPage} />
      </div>
    </header>
  );
}
