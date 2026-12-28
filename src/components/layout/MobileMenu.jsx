// เมนูปุ่มใหญ่สำหรับมือถือ: แสดงเฉพาะจอแคบ (คอมพิวเตอร์ใช้เมนูด้านข้างเหมือนเดิม)
import { useCallback, useEffect, useState } from 'react';
import Icon from '../common/Icon.jsx';
import InstallApp from './InstallApp.jsx';
import '../../styles/mobile.css';
import '../../styles/mobile-easy.css';
import TextSize from './TextSize.jsx';

const QUERY = '(max-width: 768px), (max-width: 1024px) and (max-height: 500px) and (pointer: coarse)';

export function useIsMobile() {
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
    <button key={page} data-page={page} type="button" onClick={() => openPage(page)}>
      <i style={{ background: color }}><Icon name={icon} size={26} /></i>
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
      <div className="mobile-hero">
        <p>สวัสดี {userName}</p>
        <small>{new Date().toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long' })}</small>
      </div>
      <nav className="mobile-tiles" aria-label="เมนูหลัก">
        <Tiles items={items} openPage={openPage} />
      </nav>
    </div>
  );
}

// คีย์บอร์ดเปิดอยู่: ติดคลาส m-kb ให้ CSS ซ่อนเมนูล่าง จะได้เห็นช่องกรอกเต็มที่
function useKeyboardClass(mobile) {
  useEffect(() => {
    const view = mobile && window.visualViewport;
    if (!view) return undefined;
    const root = document.documentElement;
    // คูณ scale เพื่อไม่ให้การซูมหน้าจอถูกนับเป็นคีย์บอร์ด
    const update = () => root.classList.toggle('m-kb', window.innerHeight - view.height * (view.scale || 1) > 150);
    update();
    view.addEventListener('resize', update);
    return () => {
      view.removeEventListener('resize', update);
      root.classList.remove('m-kb');
    };
  }, [mobile]);
}

// เมนูเปิดอยู่: ปุ่ม/ท่าย้อนกลับของ Android (CloseWatcher) หรือ Esc ปิดเมนู และหน้าด้านหลังไม่เลื่อน
function useSheet(open, close) {
  useEffect(() => {
    if (!open) return undefined;
    const watcher = window.CloseWatcher ? new window.CloseWatcher() : null;
    if (watcher) watcher.onclose = close;
    const onKey = (e) => { if (!watcher && e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      watcher?.destroy();
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = before;
    };
  }, [open, close]);
}

// เลื่อนลงไกลแล้วแสดงปุ่มกลับขึ้นบนสุด
function ToTop() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const update = () => setShow(window.scrollY > 600);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);
  if (!show) return null;
  return (
    <button type="button" className="mobile-top" aria-label="กลับขึ้นบนสุด" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>↑</button>
  );
}

export function MobileNav({ isApprover, hasSpecialApproval, badges = {}, activePage, openPage, isAdmin, isStoreHead, userName, roleLabel, onLogout, locked }) {
  const mobile = useIsMobile();
  const [mine, setMine] = useState(false);
  useCardTables(mobile);
  useKeyboardClass(mobile);
  const closeMine = useCallback(() => setMine(false), []);
  useSheet(mobile && mine, closeMine);
  // เปลี่ยนหน้าแล้วเลื่อนเข้าแบบแอป และเริ่มที่บนสุดเสมอ
  useEffect(() => {
    const main = mobile && document.getElementById('main-content');
    if (!main) return;
    window.scrollTo?.(0, 0);
    main.classList.remove('m-enter');
    void main.offsetWidth; // ให้ animation เริ่มใหม่
    main.classList.add('m-enter');
  }, [mobile, activePage]);
  // แตะช่องจำนวนแล้วเลือกตัวเลขเดิมให้ พิมพ์ทับได้ทันที
  useEffect(() => {
    if (!mobile) return undefined;
    const selectNumber = (e) => {
      if (e.target.matches?.('input[inputmode="decimal"], input[inputmode="numeric"], input[type="number"]')) {
        setTimeout(() => e.target.select(), 0);
      }
    };
    document.addEventListener('focusin', selectNumber);
    return () => document.removeEventListener('focusin', selectNumber);
  }, [mobile]);
  // ช่องค้นหา: ปุ่ม Enter บนคีย์บอร์ดเป็น "ค้นหา" กดแล้วปิดคีย์บอร์ดให้เห็นผลลัพธ์
  useEffect(() => {
    if (!mobile) return undefined;
    const isSearch = (el) => el.matches?.('input[type="search"]');
    const hint = (e) => { if (isSearch(e.target)) e.target.setAttribute('enterkeyhint', 'search'); };
    // ช่องที่จัดการ Enter เอง (preventDefault) หรือกำลังประกอบตัวอักษร ไม่ยุ่ง
    const done = (e) => {
      if (e.key === 'Enter' && !e.defaultPrevented && !e.isComposing && isSearch(e.target)) e.target.blur();
    };
    document.addEventListener('focusin', hint);
    document.addEventListener('keydown', done);
    return () => {
      document.removeEventListener('focusin', hint);
      document.removeEventListener('keydown', done);
    };
  }, [mobile]);
  if (!mobile) return null;
  const staff = isAdmin || isStoreHead;
  const go = (page) => {
    setMine(false);
    if (page === activePage) window.scrollTo?.({ top: 0, behavior: 'smooth' });
    openPage(page);
  };
  const approver = isAdmin || isApprover || hasSpecialApproval;
  // เมนู "ของฉัน" แยกเป็นหมวด: [แสดงหรือไม่, หน้า, ชื่อ, ไอคอน, จำนวนค้าง]
  const groups = [
    ['งานรอดำเนินการ', [
      [approver, 'approvals', 'อนุมัติใบเบิก', 'check-circle', badges.approval],
      [isAdmin || isApprover, 'return-approvals', 'อนุมัติใบคืน', 'rotate-ccw', badges.returnApproval],
      [staff, 'store-issue', 'จ่ายของ', 'truck', badges.issue],
      [staff, 'store-return', 'ตรวจรับคืน', 'repeat', badges.returns],
    ]],
    ['ส่วนตัว', [
      [true, 'my-drafts', 'ฉบับร่างของฉัน', 'edit'],
      [true, 'signature', 'ลายเซ็นของฉัน', 'edit-3'],
      [true, 'line-settings', 'แจ้งเตือน LINE', 'bell'],
    ]],
    ['คลังสินค้า', [
      [staff, 'low-stock', 'สินค้าใกล้หมด', 'alert-triangle', badges.lowStock],
      [staff, 'stock-card', 'สต็อคการ์ด', 'book-open'],
      [staff, 'stock-adjust', 'รับเข้า / ปรับยอดสต็อก', 'download'],
      [staff, 'cycle-count', 'นับสต็อกประจำงวด', 'check-circle'],
      [staff, 'reports', 'รายงานและสถิติ', 'bar-chart-2'],
      [staff, 'forecast', 'พยากรณ์ / จุดสั่งซื้อ', 'refresh-cw'],
      [staff, 'excel-tools', 'นำเข้า / ส่งออก Excel', 'upload'],
    ]],
    ['ผู้ดูแลระบบ', [
      [isAdmin, 'admin-users', 'ข้อมูลผู้ใช้งาน', 'users'],
      [isAdmin, 'invite', 'เชิญพนักงาน', 'plus'],
      [isAdmin, 'departments', 'จัดการแผนก', 'grid'],
      [isAdmin, 'chain-of-command', 'สายบังคับบัญชา', 'repeat'],
    ]],
  ].map(([title, items]) => [title, items.filter(([show]) => show)])
    // ยังไม่มีลายเซ็น: ไม่แสดงหมวดงานค้าง
    .filter(([title, items]) => items.length && !(locked && title === 'งานรอดำเนินการ'));
  const tabs = [
    ['dashboard', 'หน้าแรก', 'grid'],
    ['request-create', 'เบิก', 'plus'],
    ['requests', 'ติดตาม', 'file-text'],
    ...(staff ? [['reports', 'รายงาน', 'bar-chart-2']] : []),
  ];
  const approvals = (badges.approval || 0) + (badges.returnApproval || 0);
  if (!staff && (isApprover || hasSpecialApproval)) {
    // มีแต่ใบคืนรออยู่ ให้เปิดหน้าอนุมัติใบคืนเลย
    const page = !badges.approval && badges.returnApproval ? 'return-approvals' : 'approvals';
    tabs.push([page, 'อนุมัติ', 'check-circle', approvals]);
  }
  // คลัง/แอดมิน: แถบเต็มแล้ว จึงรวมจำนวนงานค้างไว้ที่ปุ่มหน้าแรก
  if (staff) tabs[0].push(approvals + (badges.issue || 0) + (badges.returns || 0));
  // เปิดลิงก์ตรงเข้าหน้าย่อย (ไม่มีประวัติในแอป) ให้กลับหน้าแรกแทนการออกจากเว็บ
  const goBack = () => {
    setMine(false);
    if (window.history.state?.idx > 0) window.history.back();
    else openPage('dashboard');
  };
  return (
    <>
      {mine && (
        <>
          <div className="mobile-scrim" aria-hidden="true" onClick={() => setMine(false)} />
          <div className="mobile-me" role="dialog" aria-label="ของฉัน">
            <header>
              <b aria-hidden="true">{(userName || '?').trim().charAt(0)}</b>
              <p><strong>{userName}</strong><br />{roleLabel}</p>
              <button type="button" className="mobile-close" aria-label="ปิดเมนู" onClick={closeMine}>✕</button>
            </header>
            {groups.map(([title, items]) => (
              <section key={title} aria-label={title}>
                <h3 className="mobile-group">{title}</h3>
                <div className="mobile-list">
                  {items.map(([, page, label, icon, count]) => (
                    <button key={page} type="button" data-page={page} onClick={() => go(page)}>
                      <Icon name={icon} size={22} />
                      <span>{label}</span>
                      {count > 0 && <b className="mobile-count">{count > 99 ? '99+' : count}</b>}
                    </button>
                  ))}
                </div>
              </section>
            ))}
            <TextSize />
            <InstallApp />
            <button type="button" className="mobile-logout" onClick={onLogout}>ออกจากระบบ</button>
          </div>
        </>
      )}
      {!locked && activePage && !tabs.some(([page]) => page === activePage) && (
        <button type="button" className="mobile-back" aria-label="ย้อนกลับ" onClick={goBack}>‹</button>
      )}
      {!mine && <ToTop />}
      <nav className="mobile-nav" aria-label="เมนูด้านล่าง">
        {!locked && tabs.map(([page, label, icon, count]) => (
          <button key={page} type="button" data-page={page} aria-current={!mine && activePage === page ? 'page' : undefined} onClick={() => go(page)}>
            <i><Icon name={icon} size={24} /></i>
            <span>{label}</span>
            {count > 0 && <b className="mobile-badge" aria-label={`งานค้าง ${count} รายการ`}>{count > 99 ? '99+' : count}</b>}
          </button>
        ))}
        <button type="button" aria-expanded={mine} onClick={() => setMine((open) => !open)}>
          <i><Icon name="users" size={24} /></i>
          <span>ของฉัน</span>
        </button>
      </nav>
    </>
  );
}
