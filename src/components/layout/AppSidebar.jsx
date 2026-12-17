// แถบเมนูด้านซ้าย (ย้ายมาจาก App.jsx ไม่เปลี่ยนตรรกะ รับ state/ตัวจัดการผ่าน props)
import Icon from '../common/Icon.jsx';
import { SidebarBadge } from '../common/PageHeading.jsx';

export default function AppSidebar({
  activePage,
  mobileMenuOpen,
  signatureLocked,
  approvalMenuOpen,
  setApprovalMenuOpen,
  usersMenuOpen,
  setUsersMenuOpen,
  isAdmin,
  isApprover,
  isStoreHead,
  hasSpecialApproval,
  sidebarBadges,
  userFullName,
  userRoleLabel,
  handleLogout,
  openPage,
}) {
  return (
    <aside
      id="app-sidebar"
      className={`sidebar ${
        mobileMenuOpen ? 'sidebar-open' : ''
      } ${signatureLocked ? 'sidebar-locked' : ''}`}
    >
      {signatureLocked && (
        <style>{`
          .sidebar-locked .sidebar-brand,
          .sidebar-locked .sidebar-item:not([data-signature]) {
            opacity: 0.4;
            pointer-events: none;
          }
        `}</style>
      )}
      <button
        type="button"
        className="sidebar-brand"
        onClick={() => openPage('dashboard')}
      >
        <span className="sidebar-brand-icon">
          <img src="/toms-logo.png" alt="TOMS" width="26" height="35" />
        </span>
        <span className="sidebar-brand-copy">
          <strong>TOMS STOCK</strong>
          <small>SMART INVENTORY</small>
          <small className="sidebar-brand-company">Thai Oil Tool Machinery Services Co., Ltd.</small>
        </span>
      </button>

      <nav className="sidebar-nav" aria-label="เมนูหลัก">
      <button data-group="home"
        type="button"
        className={`sidebar-item ${
          activePage === 'dashboard' ? 'active' : ''
        }`}
        onClick={() => openPage('dashboard')}
      >
        <span className="sidebar-icon"><Icon name="grid" size={18} /></span>
        หน้าหลัก
      </button>

      {(isAdmin || isApprover || isStoreHead || hasSpecialApproval) && (
        <>
          <div className="sidebar-section-label">อนุมัติและจ่ายของ</div>
          <button data-group="approval"
            type="button"
            className={`sidebar-item sidebar-parent ${
              ['approvals', 'return-approvals', 'store-issue', 'store-return'].includes(activePage)
                ? 'active'
                : ''
            }`}
            onClick={() => setApprovalMenuOpen((open) => !open)}
            aria-expanded={approvalMenuOpen}
            aria-controls="approval-submenu"
          >
            <span className="sidebar-icon"><Icon name="check-circle" size={18} /></span>
            <span className="sidebar-item-label">งานที่รอดำเนินการ</span>
            {!approvalMenuOpen && (
              <SidebarBadge count={(sidebarBadges.approval || 0) + (sidebarBadges.returnApproval || 0) + (sidebarBadges.issue || 0) + (sidebarBadges.returns || 0)} label="รอดำเนินการ" />
            )}
            <span
              className={`sidebar-chevron ${approvalMenuOpen ? 'expanded' : ''}`}
            ><Icon name="chevron-down" size={16} /></span>
          </button>

          {approvalMenuOpen && (
            <div id="approval-submenu" className="sidebar-submenu">
              {(isAdmin || isApprover || hasSpecialApproval) && (
                <button data-group="approval"
                  type="button"
                  className={`sidebar-item sidebar-subitem ${
                    activePage === 'approvals' ? 'active' : ''
                  }`}
                  onClick={() => openPage('approvals')}
                >
                  <span className="sidebar-subitem-dot">•</span>
                  <span className="sidebar-item-label">อนุมัติใบเบิก</span>
                  <SidebarBadge count={sidebarBadges.approval} label="ใบเบิกรออนุมัติ" />
                </button>
              )}

              {(isAdmin || isApprover) && (
                <button data-group="approval"
                  type="button"
                  className={`sidebar-item sidebar-subitem ${
                    activePage === 'return-approvals' ? 'active' : ''
                  }`}
                  onClick={() => openPage('return-approvals')}
                >
                  <span className="sidebar-subitem-dot">•</span>
                  <span className="sidebar-item-label">อนุมัติใบคืนของ</span>
                  <SidebarBadge count={sidebarBadges.returnApproval} label="ใบคืนของรออนุมัติ" />
                </button>
              )}

              {(isAdmin || isStoreHead) && (
                <button data-group="approval"
                  type="button"
                  className={`sidebar-item sidebar-subitem ${
                    activePage === 'store-issue' ? 'active' : ''
                  }`}
                  onClick={() => openPage('store-issue')}
                >
                  <span className="sidebar-subitem-dot">•</span>
                  <span className="sidebar-item-label">อนุมัติจ่ายของ</span>
                  <SidebarBadge count={sidebarBadges.issue} label="รอจ่ายของ" />
                </button>
              )}

              {(isAdmin || isStoreHead) && (
                <button data-group="approval"
                  type="button"
                  className={`sidebar-item sidebar-subitem ${
                    activePage === 'store-return' ? 'active' : ''
                  }`}
                  onClick={() => openPage('store-return')}
                >
                  <span className="sidebar-subitem-dot">•</span>
                  <span className="sidebar-item-label">ตรวจรับคืนเข้าคลัง</span>
                  <SidebarBadge count={sidebarBadges.returns} label="รอรับคืน" />
                </button>
              )}
            </div>
          )}
        </>
      )}

      <div className="sidebar-section-label">งานเบิก–คืน</div>

      <button data-group="request"
        type="button"
        className={`sidebar-item ${
          activePage === 'request-create' ? 'active' : ''
        }`}
        onClick={() => openPage('request-create')}
      >
        <span className="sidebar-icon"><Icon name="plus" size={18} /></span>
        สร้างใบเบิกและคืนของ
      </button>

      <button data-group="request"
        type="button"
        className={`sidebar-item ${
          activePage === 'requests' ? 'active' : ''
        }`}
        onClick={() => openPage('requests')}
      >
        <span className="sidebar-icon"><Icon name="file-text" size={18} /></span>
        ใบเบิกทั้งหมด
      </button>

      <button data-group="request"
        type="button"
        className={`sidebar-item ${
          activePage === 'my-drafts' ? 'active' : ''
        }`}
        onClick={() => openPage('my-drafts')}
      >
        <span className="sidebar-icon"><Icon name="edit" size={18} /></span>
        ฉบับร่างของฉัน
      </button>

      <div className="sidebar-section-label">คลังสินค้า</div>

      {(isAdmin || isStoreHead) && (
        <button data-group="lowstock"
          type="button"
          className={`sidebar-item ${activePage === 'low-stock' ? 'active' : ''}`}
          onClick={() => openPage('low-stock')}
        >
          <span className="sidebar-icon"><Icon name="alert-triangle" size={18} /></span>
          <span className="sidebar-item-label">สินค้าใกล้หมด</span>
          <SidebarBadge count={sidebarBadges.lowStock} label="สินค้าใกล้หมดหรือหมด" />
        </button>
      )}

      <button data-group="warehouse"
        type="button"
        className={`sidebar-item ${
          activePage === 'parts' ? 'active' : ''
        }`}
        onClick={() => openPage('parts')}
      >
        <span className="sidebar-icon"><Icon name="package" size={18} /></span>
        รายการสินค้า
      </button>

      {(isAdmin || isStoreHead) && (
        <button data-group="warehouse"
          type="button"
          className={`sidebar-item ${
            activePage === 'stock-card' ? 'active' : ''
          }`}
          onClick={() => openPage('stock-card')}
        >
          <span className="sidebar-icon"><Icon name="book-open" size={18} /></span>
          สต็อคการ์ด
        </button>
      )}

      {(isAdmin || isStoreHead) && (
        <button data-group="warehouse"
          type="button"
          className={`sidebar-item ${activePage === 'stock-adjust' ? 'active' : ''}`}
          onClick={() => openPage('stock-adjust')}
        >
          <span className="sidebar-icon"><Icon name="inbox" size={18} /></span>
          รับเข้า / ปรับยอดสต็อก
        </button>
      )}

      {(isAdmin || isStoreHead) && (
        <button data-group="warehouse"
          type="button"
          className={`sidebar-item ${activePage === 'cycle-count' ? 'active' : ''}`}
          onClick={() => openPage('cycle-count')}
        >
          <span className="sidebar-icon"><Icon name="check-circle" size={18} /></span>
          นับสต็อกประจำงวด
        </button>
      )}

      {(isAdmin || isStoreHead) && (
        <>
          <div className="sidebar-section-label">รายงานและส่งออก</div>

      {(isAdmin || isStoreHead) && (
        <button data-group="lowstock"
          type="button"
          className={`sidebar-item ${activePage === 'forecast' ? 'active' : ''}`}
          onClick={() => openPage('forecast')}
        >
          <span className="sidebar-icon"><Icon name="bar-chart-2" size={18} /></span>
          พยากรณ์ / จุดสั่งซื้อ
        </button>
      )}

      {(isAdmin || isStoreHead) && (
        <button data-group="report"
          type="button"
          className={`sidebar-item ${activePage === 'reports' ? 'active' : ''}`}
          onClick={() => openPage('reports')}
        >
          <span className="sidebar-icon"><Icon name="bar-chart-2" size={18} /></span>
          รายงานและสถิติ
        </button>
      )}

      {(isAdmin || isStoreHead) && (
        <button data-group="report"
          type="button"
          className={`sidebar-item ${activePage === 'excel-tools' ? 'active' : ''}`}
          onClick={() => openPage('excel-tools')}
        >
          <span className="sidebar-icon"><Icon name="download" size={18} /></span>
          นำเข้า / ส่งออก Excel
        </button>
      )}

        </>
      )}

      <div className="sidebar-section-label">ตั้งค่าของฉัน</div>

      <button
        data-group="admin"
        data-signature="true"
        type="button"
        className={`sidebar-item ${activePage === 'signature' ? 'active' : ''}`}
        onClick={() => openPage('signature')}
      >
        <span className="sidebar-icon"><Icon name="edit-3" size={18} /></span>
        จัดการลายเซ็น
      </button>

      <button
        data-group="notify"
        type="button"
        className={`sidebar-item ${activePage === 'line-settings' ? 'active' : ''}`}
        onClick={() => openPage('line-settings')}
      >
        <span className="sidebar-icon"><Icon name="bell" size={18} /></span>
        ตั้งค่าแจ้งเตือน LINE
      </button>

      {isAdmin && (
        <div className="sidebar-section-label">ผู้ดูแลระบบ</div>
      )}

      {isAdmin && (
        <>
      <button data-group="admin"
        type="button"
        className={`sidebar-item sidebar-parent ${
          ['admin-users', 'chain-of-command', 'invite', 'departments'].includes(
            activePage
          )
            ? 'active'
            : ''
        }`}
        onClick={() => setUsersMenuOpen((open) => !open)}
        aria-expanded={usersMenuOpen}
        aria-controls="users-submenu"
      >
        <span className="sidebar-icon"><Icon name="users" size={18} /></span>
        <span className="sidebar-item-label">จัดการผู้ใช้งาน</span>
        <span
          className={`sidebar-chevron ${usersMenuOpen ? 'expanded' : ''}`}
        ><Icon name="chevron-down" size={16} /></span>
      </button>

      {usersMenuOpen && (
        <div id="users-submenu" className="sidebar-submenu">
          {isAdmin && (
            <>
              <button data-group="admin"
                type="button"
                className={`sidebar-item sidebar-subitem ${
                  activePage === 'admin-users' ? 'active' : ''
                }`}
                onClick={() => openPage('admin-users')}
              >
                <span className="sidebar-subitem-dot">•</span>
                ข้อมูลผู้ใช้งาน
              </button>

              <button data-group="admin"
                type="button"
                className={`sidebar-item sidebar-subitem ${
                  activePage === 'chain-of-command' ? 'active' : ''
                }`}
                onClick={() => openPage('chain-of-command')}
              >
                <span className="sidebar-subitem-dot">•</span>
                จัดการสายบังคับบัญชา
              </button>

              <button data-group="admin"
                type="button"
                className={`sidebar-item sidebar-subitem ${
                  activePage === 'invite' ? 'active' : ''
                }`}
                onClick={() => openPage('invite')}
              >
                <span className="sidebar-subitem-dot">•</span>
                เชิญพนักงาน
              </button>

              <button data-group="admin"
                type="button"
                className={`sidebar-item sidebar-subitem ${
                  activePage === 'departments' ? 'active' : ''
                }`}
                onClick={() => openPage('departments')}
              >
                <span className="sidebar-subitem-dot">•</span>
                จัดการแผนก
              </button>
            </>
          )}
        </div>
      )}
        </>
      )}

      </nav>

      <div className="sidebar-bottom">
        <div className="sidebar-user">
          <span className="user-avatar">
            {(userFullName || 'U').charAt(0).toUpperCase()}
          </span>
          <span className="sidebar-user-copy">
            <strong>{userFullName || 'ผู้ใช้งาน'}</strong>
            <small>
              {userRoleLabel || (isAdmin ? 'ผู้ดูแลระบบ' : 'ผู้ใช้งาน')}
            </small>
          </span>
        </div>

        <button
          type="button"
          className="sidebar-logout"
          onClick={handleLogout}
        >
          <Icon name="log-out" size={16} /> ออกจากระบบ
        </button>
      </div>
    </aside>
  );
}
