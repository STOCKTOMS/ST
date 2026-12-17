// แถบเมนูด้านซ้าย (ย้ายมาจาก App.jsx ไม่เปลี่ยนตรรกะ รับ state/ตัวจัดการผ่าน props)
import { useEffect, useState } from 'react';
import Icon from '../common/Icon.jsx';
import { SidebarBadge } from '../common/PageHeading.jsx';

const load = (key, fallback) => {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v && Array.isArray(v) === Array.isArray(fallback) ? v : fallback;
  } catch {
    return fallback;
  }
};
const save = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // เก็บค่าไม่ได้ เมนูยังใช้งานได้ตามปกติ
  }
};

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
  onOpenSearch,
}) {
  const [term, setTerm] = useState('');
  const [editing, setEditing] = useState(false);
  const [pins, setPins] = useState(() => load('toms_menu_pins', []));
  const [opened, setOpened] = useState(() => ({ request: true, warehouse: true, report: false, mine: false, ...load('toms_menu_open', {}) }));

  const staff = isAdmin || isStoreHead;
  const b = sidebarBadges;
  const item = (show, key, label, icon, words, badge) => show && { key, label, icon, words, badge };
  const group = (id, color, title, icon, items) => ({ id, color, title, icon, items: items.filter(Boolean).map((i) => ({ ...i, group: color, groupTitle: title })) });
  const groups = [
    group('approval', 'approval', 'งานที่รอดำเนินการ', 'check-circle', [
      item(isAdmin || isApprover || hasSpecialApproval, 'approvals', 'อนุมัติใบเบิก', 'check-circle', 'approve', b.approval),
      item(isAdmin || isApprover, 'return-approvals', 'อนุมัติใบคืนของ', 'rotate-ccw', 'approve return', b.returnApproval),
      item(staff, 'store-issue', 'อนุมัติจ่ายของ', 'truck', 'issue', b.issue),
      item(staff, 'store-return', 'ตรวจรับคืนเข้าคลัง', 'repeat', 'receive return', b.returns),
    ]),
    group('request', 'request', 'ใบเบิก–คืน', 'file-text', [
      item(true, 'requests', 'ใบเบิกทั้งหมด', 'file-text', 'ติดตาม สถานะ request'),
      item(true, 'my-drafts', 'ฉบับร่างของฉัน', 'edit', 'draft'),
    ]),
    group('warehouse', 'warehouse', 'คลังสินค้า', 'package', [
      item(true, 'parts', 'รายการสินค้า', 'package', 'อะไหล่ วัสดุ parts'),
      item(staff, 'low-stock', 'สินค้าใกล้หมด', 'alert-triangle', 'หมดสต็อก low', b.lowStock),
      item(staff, 'stock-card', 'สต็อคการ์ด', 'book-open', 'สต็อกการ์ด ประวัติ stock card'),
      item(staff, 'stock-adjust', 'รับเข้า / ปรับยอดสต็อก', 'inbox', 'receive adjust'),
      item(staff, 'cycle-count', 'นับสต็อกประจำงวด', 'check-circle', 'count'),
    ]),
    group('report', 'report', 'รายงานและวางแผน', 'bar-chart-2', [
      item(staff, 'reports', 'รายงานและสถิติ', 'bar-chart-2', 'report'),
      item(staff, 'forecast', 'พยากรณ์ / จุดสั่งซื้อ', 'bar-chart-2', 'ขอซื้อ forecast'),
      item(staff, 'excel-tools', 'นำเข้า / ส่งออก Excel', 'download', 'import export'),
    ]),
    group('admin', 'admin', 'จัดการผู้ใช้งาน', 'users', [
      item(isAdmin, 'admin-users', 'ข้อมูลผู้ใช้งาน', 'users', 'สิทธิ์ บทบาท พนักงาน user'),
      item(isAdmin, 'invite', 'เชิญพนักงาน', 'plus', 'เพิ่มผู้ใช้ invite'),
      item(isAdmin, 'departments', 'จัดการแผนก', 'grid', 'department'),
      item(isAdmin, 'chain-of-command', 'จัดการสายบังคับบัญชา', 'users', 'ผู้อนุมัติ หัวหน้า'),
    ]),
    group('mine', 'notify', 'ตั้งค่าของฉัน', 'edit-3', [
      item(true, 'signature', 'จัดการลายเซ็น', 'edit-3', 'signature'),
      item(true, 'line-settings', 'ตั้งค่าแจ้งเตือน LINE', 'bell', 'ไลน์ notification'),
    ]),
  ].filter((g) => g.items.length);

  const all = groups.flatMap((g) => g.items);
  const pinned = pins.map((k) => all.find((i) => i.key === k)).filter(Boolean);
  const query = signatureLocked ? '' : term.trim().toLocaleLowerCase('th-TH');
  const create = { key: 'request-create', label: 'สร้างใบเบิกและคืนของ', icon: 'plus', group: 'request', words: 'เบิก คืน' };
  const hits = query ? [create, ...all].filter((i) => `${i.label} ${i.words || ''} ${i.groupTitle || ''}`.toLocaleLowerCase('th-TH').includes(query)) : [];

  const controlled = { approval: [approvalMenuOpen, setApprovalMenuOpen], admin: [usersMenuOpen, setUsersMenuOpen] };
  const isOpen = (id) => (signatureLocked && id === 'mine') || (controlled[id] ? controlled[id][0] : opened[id]);
  const toggle = (id) => {
    if (controlled[id]) return controlled[id][1]((v) => !v);
    const next = { ...opened, [id]: !opened[id] };
    setOpened(next);
    save('toms_menu_open', next);
  };

  // เปิดกลุ่มของหน้าที่กำลังใช้งานให้อัตโนมัติ (เช่น เข้าจากลิงก์โดยตรง)
  const activeGroup = groups.find((g) => g.items.some((i) => i.key === activePage))?.id;
  useEffect(() => {
    if (!activeGroup) return;
    if (controlled[activeGroup]) controlled[activeGroup][1](true);
    else setOpened((o) => ({ ...o, [activeGroup]: true }));
  }, [activePage, activeGroup]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (key) => {
    setTerm('');
    openPage(key);
  };
  const togglePin = (key) => {
    const next = pins.includes(key) ? pins.filter((k) => k !== key) : [...pins, key];
    setPins(next);
    save('toms_menu_pins', next);
  };
  const renderItem = (i, inGroup) => (
    <div className="menu-row" key={i.key}>
      <button data-group={i.group} data-signature={i.key === 'signature' ? 'true' : undefined} type="button"
        className={`sidebar-item ${inGroup ? 'sidebar-subitem' : ''} ${activePage === i.key ? 'active' : ''}`}
        aria-current={activePage === i.key ? 'page' : undefined} onClick={() => go(i.key)}>
        <span className="sidebar-icon"><Icon name={i.icon} size={16} /></span>
        <span className="sidebar-item-label">{i.label}</span>
        <SidebarBadge count={i.badge} label={`${i.label} รอดำเนินการ`} />
      </button>
      {editing && inGroup && (
        <button type="button" className="menu-pin" aria-pressed={pins.includes(i.key)} aria-label={`ปักหมุด ${i.label}`} onClick={() => togglePin(i.key)}>
          {pins.includes(i.key) ? '★' : '☆'}
        </button>
      )}
    </div>
  );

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
          .sidebar-locked .sidebar-item:not([data-signature]),
          .sidebar-locked .menu-tools {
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

      <div className="menu-tools">
        <label className="menu-search">
          <Icon name="search" size={16} />
          <input
            type="search"
            value={term}
            disabled={signatureLocked}
            placeholder="ค้นหาเมนู"
            aria-label="ค้นหาเมนู"
            onChange={(e) => setTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setTerm('');
              if (e.key === 'Enter' && hits[0]) go(hits[0].key);
            }}
          />
        </label>
        <button data-group="request" type="button" className={`sidebar-item menu-create ${activePage === 'request-create' ? 'active' : ''}`} onClick={() => go('request-create')}>
          <Icon name="plus" size={18} /> สร้างใบเบิกและคืนของ
        </button>
      </div>

      <nav className="sidebar-nav" aria-label="เมนูหลัก">
        {query ? (
          <>
            {hits.map((item) => renderItem(item))}
            {!hits.length && <p className="menu-empty">ไม่พบเมนูนี้</p>}
            {onOpenSearch && (
              <button type="button" className="menu-link" onClick={() => onOpenSearch(term.trim())}>
                ค้นหา “{term.trim()}” ในสินค้าและใบเบิก
              </button>
            )}
          </>
        ) : (
          <>
            {renderItem({ key: 'dashboard', label: 'หน้าหลัก', icon: 'grid', group: 'home' })}
            {pinned.length > 0 && <div className="sidebar-section-label">เมนูโปรด</div>}
            {pinned.map((item) => renderItem(item))}
            <div className="menu-divider" />
            {groups.map((g) => {
              const open = isOpen(g.id);
              const total = g.items.reduce((n, i) => n + (i.badge || 0), 0);
              return (
                <div key={g.id}>
                  <button data-group={g.color} type="button" className={`sidebar-item sidebar-parent ${g.items.some((i) => i.key === activePage) ? 'current' : ''}`} aria-expanded={open} onClick={() => toggle(g.id)}>
                    <span className="sidebar-icon"><Icon name={g.icon} size={17} /></span>
                    <span className="sidebar-item-label">{g.title}</span>
                    {!open && <SidebarBadge count={total} label="รอดำเนินการ" />}
                    <span className={`sidebar-chevron ${open ? 'expanded' : ''}`}><Icon name="chevron-down" size={16} /></span>
                  </button>
                  {open && <div className="sidebar-submenu">{g.items.map((i) => renderItem({ ...i, group: g.color }, true))}</div>}
                </div>
              );
            })}
            <button type="button" className="menu-link" disabled={signatureLocked} aria-pressed={editing} onClick={() => setEditing((v) => !v)}>
              {editing ? 'เสร็จสิ้น' : 'ปักหมุดเมนูโปรด'}
            </button>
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
