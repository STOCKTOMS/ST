import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from './lib/core/supabase.js';
import SetPassword from './pages/auth/SetPassword.jsx';
import './styles/app.css';
import './styles/buttons.css';
import './styles/filters.css';
import './styles/typography.css';
import './styles/usability.css';
import './styles/mobile-refresh.css';
import './styles/mobile-colors.css';
import './styles/design-refresh.css';
import AppSidebar from './components/layout/AppSidebar.jsx';
import AppTopbar from './components/layout/AppTopbar.jsx';
import AppPages from './components/layout/AppPages.jsx';
import { MobileNav } from './components/layout/MobileMenu.jsx';
import {
  PAGE_TITLES,
  PAGE_META,
  PAGE_SUBTITLES,
  KNOWN_PAGES,
} from './lib/core/pageMeta.js';
import { LoginPage } from './pages/auth/LoginForm.jsx';
import useDashboardCounts from './hooks/useDashboardCounts.js';
import useSidebarBadges from './hooks/useSidebarBadges.js';
import useNotifications from './hooks/useNotifications.js';
import useAuthSession from './hooks/useAuthSession.js';
import useSignatureGate from './hooks/useSignatureGate.js';
import useUserAccess from './hooks/useUserAccess.js';
import useSpecialApproval from './hooks/useSpecialApproval.js';
import { installActivityTracking, setActivityListener } from './lib/core/activityLog.js';
import { notify } from './lib/core/toast.js';

import { useLocation, useNavigate } from 'react-router-dom';

import lazyPage from './lib/core/lazyPage.js';

// หน้าที่โหลดเมื่อเปิดใช้งานจริง (แยกไฟล์ ทำให้เข้าเว็บครั้งแรกเร็วขึ้น)
const CommandPalette = lazyPage(() => import('./components/common/CommandPalette.jsx'));

// ติดตามการเพิ่ม/แก้ไข/ลบข้อมูลทุกอย่างผ่าน supabase แล้วส่งเป็นการแจ้งเตือน (ติดตั้งครั้งเดียว)
installActivityTracking(supabase);

function MainApp() {
  const { user, loading, error, clearError } = useAuthSession();
  // บังคับมีลายเซ็น: hasSignature null = กำลังตรวจ, true = มีแล้ว, false = ยังไม่มี (ล็อกทุกหน้าที่ไม่ใช่หน้าลายเซ็น)
  const {
    setHasSignature,
    hasSignature,
    signatureCheckError,
    signatureLocked,
    retrySignatureCheck,
  } = useSignatureGate(user);
  // หน้าปัจจุบันมาจาก URL (เช่น /approvals/<id>) ทำให้รีเฟรช/Back/ลิงก์ตรงใช้งานได้
  const location = useLocation();
  const navigate = useNavigate();
  const [pathPage = '', pathEntityId = ''] = location.pathname.split('/').filter(Boolean);
  // ลิงก์เก่า /workflow ถูกรวมเข้ากับหน้า "ใบเบิกทั้งหมด" แล้ว
  const effectivePage = pathPage === 'workflow' ? 'requests' : pathPage;
  // ถ้ายังไม่มีลายเซ็น บังคับให้อยู่หน้า "จัดการลายเซ็น" เท่านั้น
  const activePage = signatureLocked
    ? 'signature'
    : KNOWN_PAGES.includes(effectivePage)
      ? effectivePage
      : 'dashboard';
  const focusId = !signatureLocked && KNOWN_PAGES.includes(effectivePage) ? pathEntityId : '';
  const [liveRefreshKey, setLiveRefreshKey] = useState(0);

  function setActivePage(page, entityId, query) {
    const path = page === 'dashboard' ? '/' : `/${page}${entityId ? `/${entityId}` : ''}`;
    const search = query ? `?${query}` : '';
    if (path + search !== location.pathname + location.search) navigate(path + search);
  }
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [usersMenuOpen, setUsersMenuOpen] = useState(false);
  const [approvalMenuOpen, setApprovalMenuOpen] = useState(false);
  const [createTab, setCreateTab] = useState('create'); // create | return | blank
  const [returnTabKey, setReturnTabKey] = useState(0);
  // เปิดฉบับร่างใบคืนของจากหน้า "ฉบับร่างของฉัน" : { requestId, draftId }
  const [returnFocus, setReturnFocus] = useState(null);

  // การรีเฟรช
  const [reloadKey, setReloadKey] = useState(0);

  // บทบาท ชื่อผู้ใช้ และแผนก — logic ทั้งหมดอยู่ใน hooks/useUserAccess.js
  const {
    departments,
    setDepartments,
    departmentLoading,
    departmentError,
    clearDepartmentError,
    reloadDepartments,
    accessReady,
    isAdmin,
    isStoreHead,
    isApprover,
    userFullName,
    userRoleLabel,
  } = useUserAccess(user);

  // การแจ้งเตือน (ปุ่มกระดิ่งมุมขวาบน) — logic ทั้งหมดอยู่ใน hooks/useNotifications.js
  const notif = useNotifications({
    userId: user?.id,
    onLiveRefresh: () => setLiveRefreshKey((key) => key + 1),
  });
  const { pushNotification } = notif;
  const profileRef = useRef(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  // ปิดเมนูแจ้งเตือนเมื่อคลิกข้างนอกหรือกด Esc
  useEffect(() => {
    if (!profileMenuOpen) return undefined;
    const close = (event) => {
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('touchstart', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('touchstart', close);
    };
  }, [profileMenuOpen]);

  // ผู้อนุมัติล้วน (ไม่ใช่ admin/คลัง): ไม่แสดงข้อมูลใบคืนของ/จ่ายของ/รับคืนในแดชบอร์ด
  const hideStoreCards = isApprover && !isAdmin && !isStoreHead;

  // --------------------------------------------------
  // 6. โหลดข้อมูล Dashboard (แยกไปอยู่ใน hooks/useDashboardCounts.js)
  // --------------------------------------------------
  const {
    dashboardRequests,
    dashboardStatusCounts,
    dashboardReturnStatusCounts,
    dashboardRequestCounts,
    dashboardLoading,
    dashboardError,
  } = useDashboardCounts({ user, activePage, reloadKey, hideStoreCards });

  // ตัวเลขสีที่แถบเมนูด้านข้าง (สินค้าใกล้หมด / การอนุมัติ)
  const sidebarBadges = useSidebarBadges({
    user,
    isAdmin,
    isStoreHead,
    isApprover,
    reloadKey,
    liveRefreshKey,
  });

  // ผู้ที่ถูกกำหนดเป็นผู้อนุมัติกรณีพิเศษ ต้องเห็นเมนู "อนุมัติใบเบิก" แม้ไม่มีบทบาทผู้อนุมัติ
  const [specialCheckedUser, setSpecialCheckedUser] = useState('');
  const hasSpecialApproval = useSpecialApproval(user, reloadKey, liveRefreshKey, setSpecialCheckedUser);

  // --------------------------------------------------
  // 7. ฟังก์ชันทั่วไป
  // --------------------------------------------------
  async function handleLogout() {
    // บันทึกประวัติก่อนออกจากระบบ (หลัง signOut จะไม่มีสิทธิ์เขียนข้อมูลแล้ว)
    await pushNotification('ออกจากระบบ', 'login');
    setActivityListener(null);

    const { error } = await supabase.auth.signOut();

    if (error) {
      notify.error('ออกจากระบบไม่สำเร็จ กรุณาลองอีกครั้ง');
    } else {
      try {
        sessionStorage.removeItem('toms_login_notified');
        sessionStorage.removeItem('toms_pw_changed');
      } catch {
        // ไม่มีผลต่อการออกจากระบบ
      }
      notif.resetNotifications();
      clearError();
      clearDepartmentError();
      setActivePage('dashboard');
      setMobileMenuOpen(false);
      setUsersMenuOpen(false);
    }
  }

  // ───── ช่องค้นหารวม (Ctrl+K / ⌘K) ─────
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const canUsePalette = Boolean(user) && !signatureLocked;

  useEffect(() => {
    if (!canUsePalette) return undefined;
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteQuery('');
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canUsePalette]);

  // กด "/" เพื่อไปที่ช่องค้นหาของหน้าปัจจุบันทันที
  useEffect(() => {
    const onSlash = (event) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      const box = document.querySelector('#main-content input[type="search"]');
      if (!box) return;
      event.preventDefault();
      box.focus();
    };
    window.addEventListener('keydown', onSlash);
    return () => window.removeEventListener('keydown', onSlash);
  }, []);

  // เมนูที่ค้นหาได้ = เฉพาะหน้าที่ผู้ใช้คนนี้เข้าได้ (ตรงกับเมนูด้านข้าง)
  const palettePages = useMemo(() => {
    const labels = {
      dashboard: 'หน้าหลัก',
      parts: 'รายการสินค้า',
      'admin-users': 'จัดการผู้ใช้และสิทธิ์',
      'chain-of-command': 'สายบังคับบัญชา',
      invite: 'เชิญพนักงาน',
      departments: 'จัดการแผนก',
      ...PAGE_TITLES,
    };
    const staff = isAdmin || isStoreHead;
    const keys = [
      'dashboard', 'request-create', 'requests', 'my-drafts', 'parts',
      ...(isAdmin || isApprover || hasSpecialApproval ? ['approvals', 'return-approvals'] : []),
      ...(staff ? ['store-issue', 'store-return', 'low-stock', 'stock-card', 'stock-adjust', 'cycle-count', 'forecast', 'reports', 'excel-tools'] : []),
      'notifications', 'signature', 'line-settings',
      ...(isAdmin ? ['admin-users', 'chain-of-command', 'invite', 'departments'] : []),
    ];
    return keys.map((key) => ({ key, label: labels[key] || key, hint: PAGE_SUBTITLES[key] || '' }));
  }, [isAdmin, isStoreHead, isApprover, hasSpecialApproval]);

  function openPage(pageName, entityId, query) {
    // ยังไม่มีลายเซ็น: ไปได้เฉพาะหน้าจัดการลายเซ็น
    if (signatureLocked && pageName !== 'signature') {
      notify.error('กรุณาเพิ่มลายเซ็นก่อน จึงจะใช้งานส่วนอื่นของระบบได้');
      setMobileMenuOpen(false);
      setProfileMenuOpen(false);
      return;
    }
    let targetPage =
      pageName === 'categories' ? 'parts' : pageName;

    // ขอคืนวัสดุรวมอยู่ในหน้า "สร้างใบเบิกและคืนของ" (แท็บคืนของ)
    if (targetPage === 'request-return') {
      targetPage = 'request-create';
      setCreateTab('return');
      setReturnTabKey((key) => key + 1);
    } else if (targetPage === 'request-create') {
      setCreateTab('create');
    }

    setActivePage(targetPage, entityId, query);
    setMobileMenuOpen(false);
    setProfileMenuOpen(false);

    if (
      targetPage === 'admin-users' ||
      targetPage === 'chain-of-command' ||
      targetPage === 'invite' ||
      targetPage === 'departments'
    ) {
      setUsersMenuOpen(true);
    }

    if (
      targetPage === 'approvals' ||
      targetPage === 'return-approvals' ||
      targetPage === 'store-issue' ||
      targetPage === 'store-return'
    ) {
      setApprovalMenuOpen(true);
    }

    if (targetPage === 'departments') {
      clearDepartmentError();
    }
  }

  const handleDepartmentRefresh = reloadDepartments;

  function openFromCard(target) {
    const map = {
      requests: 'requests',
      returnSlips: 'requests',
      approvals: 'approvals',
      returnApprovals: 'return-approvals',
      issue: 'store-issue',
      returning: 'store-return',
    };
    openPage(map[target]);
  }


  // --------------------------------------------------
  // 13. กำลังตรวจสอบบัญชี
  // --------------------------------------------------
  if (loading) {
    return (
      <main className="loading-screen">
        กำลังตรวจสอบบัญชี...
      </main>
    );
  }

  // --------------------------------------------------
  // 14. หน้าเข้าสู่ระบบ
  // --------------------------------------------------
  if (!user) {
    return <LoginPage error={error} />;
  }

  // --------------------------------------------------
  // 14.5 ตรวจลายเซ็นก่อนเข้าใช้งาน
  // --------------------------------------------------
  if (hasSignature === null) {
    return (
      <main className="loading-screen">
        {signatureCheckError ? (
          <div style={{ display: 'grid', gap: 12, justifyItems: 'center', textAlign: 'center' }}>
            <p className="error-message">ตรวจสอบลายเซ็นไม่สำเร็จ: {signatureCheckError}</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="refresh-button"
                onClick={retrySignatureCheck}
              >
                ลองใหม่
              </button>
              <button type="button" className="text-action" onClick={handleLogout}>
                ออกจากระบบ
              </button>
            </div>
          </div>
        ) : (
          'กำลังตรวจสอบลายเซ็น...'
        )}
      </main>
    );
  }

  // --------------------------------------------------
  // 15. หน้าหลักของระบบ
  // --------------------------------------------------
  return (
    <div
      className={`app app-layout ${
        mobileMenuOpen ? 'mobile-menu-open' : ''
      }`}
    >
      <a
        href="#main-content"
        className="skip-link"
        onClick={(event) => {
          // ไม่ใช้ hash จริง เพราะ URL ของแอปใช้เป็นเส้นทางหน้า: โฟกัสเนื้อหาหลักโดยตรง
          event.preventDefault();
          const main = document.getElementById('main-content');
          if (main) {
            main.focus();
            main.scrollIntoView({ block: 'start' });
          }
        }}
      >
        ข้ามไปเนื้อหาหลัก
      </a>

      {mobileMenuOpen && (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="ปิดเมนู"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <AppSidebar
        activePage={activePage}
        mobileMenuOpen={mobileMenuOpen}
        signatureLocked={signatureLocked}
        approvalMenuOpen={approvalMenuOpen}
        setApprovalMenuOpen={setApprovalMenuOpen}
        usersMenuOpen={usersMenuOpen}
        setUsersMenuOpen={setUsersMenuOpen}
        isAdmin={isAdmin}
        isApprover={isApprover}
        isStoreHead={isStoreHead}
        hasSpecialApproval={hasSpecialApproval}
        sidebarBadges={sidebarBadges}
        userFullName={userFullName}
        userRoleLabel={userRoleLabel}
        handleLogout={handleLogout}
        openPage={openPage}
        onOpenSearch={(text) => {
          setPaletteQuery(text);
          setMobileMenuOpen(false);
          setPaletteOpen(true);
        }}
      />

      <div className="app-main" data-group={(PAGE_META[activePage] || PAGE_META.dashboard).group}>
        <AppTopbar
          activePage={activePage}
          mobileMenuOpen={mobileMenuOpen}
          setMobileMenuOpen={setMobileMenuOpen}
          setPaletteOpen={setPaletteOpen}
          notif={notif}
          openPage={openPage}
        />

        {paletteOpen && canUsePalette && (
          <Suspense fallback={null}>
            <CommandPalette
              initialQuery={paletteQuery}
              open
              pages={palettePages}
              onClose={() => setPaletteOpen(false)}
              onOpenPage={(key) => openPage(key)}
              onOpenPart={(part) => (isAdmin || isStoreHead ? openPage('stock-card', part.id) : openPage('parts'))}
              onOpenRequest={(request) => openPage('requests', request.id)}
            />
          </Suspense>
        )}

        <main className="dashboard" id="main-content" tabIndex={-1}>
          <AppPages
            accessReady={accessReady}
            specialReady={Boolean(user?.id) && specialCheckedUser === user.id}
            activePage={activePage}
            createTab={createTab}
            dashboardError={dashboardError}
            dashboardLoading={dashboardLoading}
            dashboardRequestCounts={dashboardRequestCounts}
            dashboardRequests={dashboardRequests}
            dashboardReturnStatusCounts={dashboardReturnStatusCounts}
            dashboardStatusCounts={dashboardStatusCounts}
            departmentError={departmentError}
            departmentLoading={departmentLoading}
            departments={departments}
            focusId={focusId}
            handleDepartmentRefresh={handleDepartmentRefresh}
            hasSpecialApproval={hasSpecialApproval}
            hideStoreCards={hideStoreCards}
            isAdmin={isAdmin}
            isApprover={isApprover}
            isStoreHead={isStoreHead}
            liveRefreshKey={liveRefreshKey}
            openFromCard={openFromCard}
            openPage={openPage}
            returnFocus={returnFocus}
            returnTabKey={returnTabKey}
            setCreateTab={setCreateTab}
            setDepartments={setDepartments}
            setHasSignature={setHasSignature}
            setReloadKey={setReloadKey}
            setReturnFocus={setReturnFocus}
            setReturnTabKey={setReturnTabKey}
            sidebarBadges={sidebarBadges}
            signatureLocked={signatureLocked}
            user={user}
            userFullName={userFullName}
          />
        </main>

        <MobileNav
          activePage={activePage}
          openPage={openPage}
          isAdmin={isAdmin}
          isStoreHead={isStoreHead}
          isApprover={isApprover}
          hasSpecialApproval={hasSpecialApproval}
          badges={sidebarBadges}
          userName={userFullName}
          roleLabel={userRoleLabel}
          onLogout={handleLogout}
          locked={signatureLocked}
        />

        <footer>
          © Thai Oil Tool Machinery Services Co., Ltd.
        </footer>
      </div>
    </div>
  );
}

// --------------------------------------------------
// เส้นทางตั้งรหัสผ่านใหม่
// --------------------------------------------------
// จับค่า URL ตอนเปิดหน้าเว็บ (ก่อนที่ Supabase จะล้าง token ออกจากแถบที่อยู่)
const INITIAL_URL = {
  pathname: window.location.pathname,
  hash: window.location.hash,
  search: window.location.search,
};

// ลิงก์ยืนยันตัวตนเดิมยังคงรองรับเพื่อไม่กระทบบัญชีเก่า
// แม้ Supabase จะพากลับมาที่หน้าแรก (/) เพราะ Redirect URL ไม่ตรงรายการที่อนุญาต
function isPasswordLinkLanding() {
  const { pathname, hash, search } = INITIAL_URL;

  if (pathname === '/set-password') return true;

  const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
  const searchParams = new URLSearchParams(search);
  const linkTypes = ['invite', 'recovery'];

  // ลิงก์แบบ /#access_token=...&type=invite หรือ recovery
  if (
    hashParams.get('access_token') &&
    linkTypes.includes(hashParams.get('type'))
  ) {
    return true;
  }

  // ลิงก์แบบ ?token_hash=...&type=invite หรือ recovery
  if (
    searchParams.get('token_hash') &&
    linkTypes.includes(searchParams.get('type'))
  ) {
    return true;
  }

  // ลิงก์หมดอายุหรือถูกใช้ไปแล้ว: Supabase ส่ง error กลับมาใน hash
  if (hashParams.get('error_code')) return true;

  return false;
}

function App() {
  if (isPasswordLinkLanding()) {
    return <SetPassword supabase={supabase} />;
  }

  return <MainApp />;
}

export default App;
