import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from './lib/core/supabase.js';
import SetPassword from './pages/auth/SetPassword.jsx';
import './styles/app.css';
import './styles/buttons.css';
import './styles/filters.css';
import './styles/typography.css';
import './styles/usability.css';
import AppSidebar from './components/layout/AppSidebar.jsx';
import AppTopbar from './components/layout/AppTopbar.jsx';
import AppPages from './components/layout/AppPages.jsx';
import {
  ROLE_DISPLAY_LABELS,
  ROLE_DISPLAY_ORDER,
  PAGE_TITLES,
  PAGE_META,
  PAGE_SUBTITLES,
  KNOWN_PAGES,
} from './lib/core/pageMeta.js';
import { LoginPage } from './pages/auth/LoginForm.jsx';
import useDashboardCounts from './hooks/useDashboardCounts.js';
import useSidebarBadges from './hooks/useSidebarBadges.js';
import useNotifications from './hooks/useNotifications.js';
import { installActivityTracking, setActivityListener } from './lib/core/activityLog.js';
import { notify } from './lib/core/toast.js';

import { useLocation, useNavigate } from 'react-router-dom';

import lazyPage from './lib/core/lazyPage.js';

// หน้าที่โหลดเมื่อเปิดใช้งานจริง (แยกไฟล์ ทำให้เข้าเว็บครั้งแรกเร็วขึ้น)
const CommandPalette = lazyPage(() => import('./components/common/CommandPalette.jsx'));

// ติดตามการเพิ่ม/แก้ไข/ลบข้อมูลทุกอย่างผ่าน supabase แล้วส่งเป็นการแจ้งเตือน (ติดตั้งครั้งเดียว)
installActivityTracking(supabase);














function MainApp() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  // บังคับมีลายเซ็น: null = กำลังตรวจ, true = มีแล้ว, false = ยังไม่มี (ล็อกทุกหน้าที่ไม่ใช่หน้าลายเซ็น)
  const [hasSignature, setHasSignature] = useState(null);
  const [signatureCheckError, setSignatureCheckError] = useState('');
  const [signatureRecheck, setSignatureRecheck] = useState(0);
  const signatureLocked = Boolean(user) && hasSignature !== true;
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

  // ตรวจว่าผู้ใช้มีลายเซ็นหรือยัง (ตรวจตอนเข้าระบบ และตรวจซ้ำเมื่อกลับมาที่หน้าต่างนี้)
  useEffect(() => {
    if (!user?.id) {
      setHasSignature(null);
      setSignatureCheckError('');
      return undefined;
    }
    let cancelled = false;

    const check = async (silent) => {
      const { data, error } = await supabase
        .from('user_signatures')
        .select('user_id')
        .eq('user_id', user.id)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        // ตรวจซ้ำเงียบ ๆ แล้วพลาด ให้คงสถานะเดิมไว้ ไม่ล็อกผู้ใช้เพราะเน็ตหลุดชั่วคราว
        if (!silent) setSignatureCheckError(error.message || 'ตรวจสอบลายเซ็นไม่สำเร็จ');
        return;
      }
      setSignatureCheckError('');
      setHasSignature(Boolean(data));
    };

    check(false);
    const recheck = () => {
      if (document.visibilityState === 'visible') check(true);
    };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [user?.id, signatureRecheck]);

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

  // ข้อความและการรีเฟรช
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  // จัดการแผนก
  const [departments, setDepartments] = useState([]);
  const [departmentLoading, setDepartmentLoading] = useState(false);
  const [departmentError, setDepartmentError] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [isStoreHead, setIsStoreHead] = useState(false);
  const [isApprover, setIsApprover] = useState(false);
  // ถูกกำหนดเป็นผู้อนุมัติกรณีพิเศษของใบเบิกที่ยังรออนุมัติ (ไม่ต้องมีบทบาทผู้อนุมัติ)
  const [hasSpecialApproval, setHasSpecialApproval] = useState(false);
  const [userFullName, setUserFullName] = useState('');
  const [userRoleLabel, setUserRoleLabel] = useState('');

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

  const [departmentReloadKey, setDepartmentReloadKey] = useState(0);

  // เชิญพนักงาน

  // --------------------------------------------------
  // 1. ตรวจสอบสถานะการเข้าสู่ระบบ
  // --------------------------------------------------
  useEffect(() => {
    let active = true;

    async function loadSession() {
      try {
        const { data, error } = await supabase.auth.getSession();

        if (!active) return;

        if (error) {
          setError('ตรวจสอบสถานะเข้าสู่ระบบไม่สำเร็จ');
        } else {
          setUser(data.session?.user ?? null);
        }
      } catch (err) {
        console.error('Load session error:', err);

        if (active) {
          setError('เชื่อมต่อ Supabase ไม่สำเร็จ');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) {
        setUser(session?.user ?? null);
        setLoading(false);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  // --------------------------------------------------
  // 2. โหลดบทบาทผู้ใช้และข้อมูลแผนก
  // --------------------------------------------------
  useEffect(() => {
    if (!user) {
      setDepartments([]);
      setIsAdmin(false);
      setIsStoreHead(false);
      setIsApprover(false);
      setDepartmentError('');
      setDepartmentLoading(false);
      return;
    }

    let active = true;

    async function loadDepartments() {
      setDepartmentLoading(true);
      setDepartmentError('');

      try {
        const { data: roleData, error: roleError } = await supabase
          .from('user_roles')
          .select('role')
          .eq('user_id', user.id);

        if (roleError) throw roleError;
        if (!active) return;

        const admin = (roleData ?? []).some(
          (item) => item.role === 'admin'
        );

        setIsAdmin(admin);
        // หัวหน้าสโตร์ (store_head) เท่านั้นที่จ่ายของ/รับคืนได้ (นอกจาก admin)
        // บทบาท store_head แสดงชื่อว่า "ผู้อนุมัติจ่ายของหรือรับคืน" (storekeeper เลิกใช้แล้ว)
        setIsStoreHead((roleData ?? []).some((item) => item.role === 'store_head'));
        setIsApprover(
          (roleData ?? []).some(
            (item) => item.role === 'approver' || item.role === 'department_approver'
          )
        );

        // ชื่อ-นามสกุลและบทบาทสำหรับแสดงในเมนูซ้ายล่าง (ถ้าโหลดไม่ได้ จะไม่ขัดขวางส่วนอื่น)
        const roleValues = (roleData ?? []).map((item) => item.role);
        const topRole = ROLE_DISPLAY_ORDER.find((role) => roleValues.includes(role));
        setUserRoleLabel(topRole ? ROLE_DISPLAY_LABELS[topRole] : '');

        const { data: ownProfile } = await supabase
          .from('profiles')
          .select('full_name, must_change_password')
          .eq('user_id', user.id)
          .maybeSingle();

        if (!active) return;
        setUserFullName(ownProfile?.full_name?.trim() || '');

        // บังคับเปลี่ยนรหัสผ่านที่ผู้ดูแลตั้งให้ ทุกครั้งที่เปิดแอป (เดิมบังคับแค่ตอนกดล็อกอิน เปิดหน้าอื่นข้ามได้)
        // ธงจะถูกล้างโดย trigger ในฐานข้อมูลเมื่อเปลี่ยนรหัสสำเร็จ (20261113_security_hardening.sql)
        // ตัวกันวนซ้ำ: ถ้าเปลี่ยนรหัสสำเร็จในเซสชันนี้แล้ว จะไม่เด้งกลับอีก
        if (ownProfile?.must_change_password === true) {
          let changed = false;
          try { changed = sessionStorage.getItem('toms_pw_changed') === '1'; } catch { /* ใช้ sessionStorage ไม่ได้ */ }
          if (!changed) {
            window.location.assign('/set-password?force=1');
            return;
          }
        }

        let query = supabase
          .from('departments')
          .select('id, name, is_active')
          .order('name', { ascending: true });

        if (!admin) {
          query = query.eq('is_active', true);
        }

        const { data, error } = await query;

        if (error) throw error;
        if (!active) return;

        setDepartments(data ?? []);
      } catch (err) {
        console.error('Load departments error:', err);

        if (active) {
          setDepartmentError(
            `โหลดแผนกไม่สำเร็จ: ${
              err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS ใน Supabase'
            }`
          );
        }
      } finally {
        if (active) setDepartmentLoading(false);
      }
    }

    loadDepartments();

    return () => {
      active = false;
    };
  }, [user, departmentReloadKey]);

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
  // (ถ้ายังไม่ได้รัน migration 20261119 คอลัมน์จะไม่มี → ถือว่าไม่มี ไม่กระทบส่วนอื่น)
  useEffect(() => {
    if (!user?.id) {
      setHasSpecialApproval(false);
      return undefined;
    }
    let active = true;
    (async () => {
      try {
        const { count, error: specialError } = await supabase
          .from('stock_requests')
          .select('id', { count: 'exact', head: true })
          .eq('special_approval', true)
          .eq('special_approver_id', user.id)
          .in('status', ['pending_department', 'pending_final']);
        if (active) setHasSpecialApproval(!specialError && (count ?? 0) > 0);
      } catch {
        if (active) setHasSpecialApproval(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user?.id, reloadKey, liveRefreshKey]);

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
      setError('');
      setDepartmentError('');
      setActivePage('dashboard');
      setMobileMenuOpen(false);
      setUsersMenuOpen(false);
    }
  }

  // ───── ช่องค้นหารวม (Ctrl+K / ⌘K) ─────
  const [paletteOpen, setPaletteOpen] = useState(false);
  const canUsePalette = Boolean(user) && !signatureLocked;

  useEffect(() => {
    if (!canUsePalette) return undefined;
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canUsePalette]);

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
      setDepartmentError('');
    }

  }

  function handleDepartmentRefresh() {
    setDepartmentReloadKey((current) => current + 1);
  }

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
                onClick={() => {
                  setSignatureCheckError('');
                  setSignatureRecheck((key) => key + 1);
                }}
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
