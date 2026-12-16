import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from './lib/core/supabase.js';
import SetPassword from './pages/auth/SetPassword.jsx';
import './styles/app.css';
import './styles/buttons.css';
import './styles/filters.css';
import './styles/typography.css';
import './styles/usability.css';
import Icon from './components/common/Icon.jsx';
import PageErrorBoundary from './components/common/PageErrorBoundary.jsx';
import { PageHeading, SidebarBadge } from './components/common/PageHeading.jsx';
import {
  ROLE_DISPLAY_LABELS,
  ROLE_DISPLAY_ORDER,
  PAGE_TITLES,
  PAGE_META,
  PAGE_SUBTITLES,
  KNOWN_PAGES,
} from './lib/core/pageMeta.js';
import DashboardPage from './pages/dashboard/DashboardPage.jsx';
import { LoginPage } from './pages/auth/LoginForm.jsx';
import useDashboardCounts from './hooks/useDashboardCounts.js';
import useSidebarBadges from './hooks/useSidebarBadges.js';
import { installActivityTracking, setActivityListener } from './lib/core/activityLog.js';
import { notify } from './lib/core/toast.js';

import { useLocation, useNavigate } from 'react-router-dom';

import lazyPage from './lib/core/lazyPage.js';

// หน้าที่โหลดเมื่อเปิดใช้งานจริง (แยกไฟล์ ทำให้เข้าเว็บครั้งแรกเร็วขึ้น)
const AdminUsers = lazyPage(() => import('./pages/admin/AdminUsers.jsx'));
const DepartmentsPage = lazyPage(() => import('./pages/admin/DepartmentsPage.jsx'));
const InviteEmployeePage = lazyPage(() => import('./pages/admin/InviteEmployeePage.jsx'));
const PartsPage = lazyPage(() => import('./pages/parts/PartsPage.jsx'));
const StockRequestPage = lazyPage(() => import('./pages/request/StockRequestPage.jsx'));
const ApprovalPage = lazyPage(() => import('./pages/approval/ApprovalPage.jsx'));
const ReturnApprovalPage = lazyPage(() => import('./pages/approval/ReturnApprovalPage.jsx'));
const StoreIssuePage = lazyPage(() => import('./pages/approval/StoreIssuePage.jsx'));
const ReturnMaterialPage = lazyPage(() => import('./pages/approval/ReturnMaterialPage.jsx'));
const CommandPalette = lazyPage(() => import('./components/common/CommandPalette.jsx'));
const CreateStockRequestPage = lazyPage(() => import('./pages/request/CreateStockRequestPage.jsx'));
const RequestReturnPage = lazyPage(() => import('./pages/request/RequestReturnPage.jsx'));
const BlankReturnPage = lazyPage(() => import('./pages/request/BlankReturnPage.jsx'));
const MyDraftsPage = lazyPage(() => import('./pages/request/MyDraftsPage.jsx'));
const SignatureManager = lazyPage(() => import('./components/user/SignatureManager.jsx'));
const ChainOfCommandPage = lazyPage(() => import('./pages/admin/ChainOfCommandPage.jsx'));
const NotificationHistoryPage = lazyPage(() => import('./pages/notify/NotificationHistoryPage.jsx'));
const StockCardPage = lazyPage(() => import('./pages/warehouse/StockCardPage.jsx'));
const ReportsPage = lazyPage(() => import('./pages/report/ReportsPage.jsx'));
const LowStockPage = lazyPage(() => import('./pages/lowstock/LowStockPage.jsx'));
const StockAdjustPage = lazyPage(() => import('./pages/warehouse/StockAdjustPage.jsx'));
const ForecastPage = lazyPage(() => import('./pages/lowstock/ForecastPage.jsx'));
const CycleCountPage = lazyPage(() => import('./pages/warehouse/CycleCountPage.jsx'));
const ExcelPage = lazyPage(() => import('./pages/report/ExcelPage.jsx'));
const LineSettingsPage = lazyPage(() => import('./pages/notify/LineSettingsPage.jsx'));

// ติดตามการเพิ่ม/แก้ไข/ลบข้อมูลทุกอย่างผ่าน supabase แล้วส่งเป็นการแจ้งเตือน (ติดตั้งครั้งเดียว)
installActivityTracking(supabase);










const NOTIF_ICONS = {
  login: <Icon name="key" size={15} />,
  create: <Icon name="plus" size={15} />,
  update: <Icon name="edit" size={15} />,
  delete: <Icon name="trash" size={15} />,
  info: <Icon name="info" size={15} />,
  admin_watch: <Icon name="bell" size={15} />,
};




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

  // การแจ้งเตือน (ปุ่มมุมขวาบน)
  // - ทุกการกระทำที่สำเร็จจะถูกบันทึกลงตาราง user_notifications (เก็บเป็นประวัติถาวร)
  // - ตัวเลขบนกระดิ่ง = จำนวนที่ยังไม่ได้อ่าน (is_read = false)
  // - เปิดเมนูแจ้งเตือน = อ่านแล้ว ตัวเลขหาย แต่รายการและประวัติยังอยู่
  // แต่ละรายการ: { id, text, category, time, read }
  const NOTIF_PANEL_LIMIT = 20;
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [newNotifIds, setNewNotifIds] = useState(() => new Set());
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef(null);
  const profileRef = useRef(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const notifOpenRef = useRef(false);
  const userIdRef = useRef(null);
  const pushRef = useRef(null);

  async function pushNotification(text, category = 'info') {
    const userId = userIdRef.current;
    if (!userId || !text) return;

    // ถ้าเมนูเปิดอยู่ ถือว่าผู้ใช้เห็นแล้ว
    const readNow = notifOpenRef.current;
    const tempId = `tmp-${Date.now()}-${Math.random()}`;

    setNotifications((current) =>
      [{ id: tempId, text, category, time: new Date(), read: readNow }, ...current].slice(
        0,
        NOTIF_PANEL_LIMIT
      )
    );
    if (!readNow) setUnreadCount((count) => count + 1);

    try {
      const { data, error } = await supabase
        .from('user_notifications')
        .insert({ user_id: userId, message: text, category, is_read: readNow })
        .select('id')
        .single();

      if (error) throw error;

      if (data?.id) {
        setNotifications((current) =>
          current.map((item) => (item.id === tempId ? { ...item, id: data.id } : item))
        );
      }
    } catch (err) {
      console.warn('Save notification failed:', err);
    }
  }

  // เก็บค่าล่าสุดไว้ใน ref (อัปเดตหลังเรนเดอร์ ไม่ใช่ระหว่างเรนเดอร์) ให้ callback/ตัวดักจับ activityLog อ่านได้
  useEffect(() => {
    notifOpenRef.current = notifOpen;
    userIdRef.current = user?.id ?? null;
    pushRef.current = pushNotification;
  });

  // โหลดการแจ้งเตือนล่าสุด + จำนวนที่ยังไม่ได้อ่านจากฐานข้อมูล แล้วแจ้ง "เข้าสู่ระบบสำเร็จ" หนึ่งครั้งต่อการเข้าสู่ระบบ
  useEffect(() => {
    if (!user?.id) return undefined;

    let active = true;

    async function initNotifications() {
      try {
        const [listResult, countResult] = await Promise.all([
          supabase
            .from('user_notifications')
            .select('id, message, category, created_at, is_read, target_page, ref_id')
            .eq('user_id', user.id)
            .order('created_at', { ascending: false })
            .limit(NOTIF_PANEL_LIMIT),
          supabase
            .from('user_notifications')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', user.id)
            .eq('is_read', false),
        ]);

        if (!active) return;

        if (!listResult.error) {
          setNotifications(
            (listResult.data ?? []).map((row) => ({
              id: row.id,
              text: row.message,
              category: row.category,
              time: new Date(row.created_at),
              read: row.is_read !== false,
              targetPage: row.target_page || null,
              refId: row.ref_id || null,
            }))
          );
        }

        if (!countResult.error) setUnreadCount(countResult.count ?? 0);
      } catch (err) {
        console.error('Load notifications error:', err);
      }

      if (!active) return;

      try {
        if (sessionStorage.getItem('toms_login_notified') === user.id) return;
        sessionStorage.setItem('toms_login_notified', user.id);
      } catch {
        // ใช้งาน sessionStorage ไม่ได้ ให้แจ้งเตือนตามปกติ
      }

      pushRef.current?.('เข้าสู่ระบบสำเร็จ', 'login');
    }

    initNotifications();

    // รับเหตุการณ์เพิ่ม/แก้ไข/ลบทั้งหมดจาก activityLog.js
    setActivityListener(({ message, category }) => {
      pushRef.current?.(message, category);
    });

    return () => {
      active = false;
      setActivityListener(null);
    };
  }, [user?.id]);

  // รับแจ้งเตือนที่ฐานข้อมูลสร้างให้ผู้ใช้นี้ (trigger) แบบเรียลไทม์ ไม่ต้องรีเฟรชหน้า
  // แถวที่ฝั่งเว็บสร้างเองไม่มี target_page จึงถูกข้าม (กันแจ้งซ้ำ)
  useEffect(() => {
    if (!user?.id) return undefined;

    const channel = supabase
      .channel(`user-notifications-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'user_notifications',
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          const row = payload.new;
          if (!row?.target_page) return;

          const openNow = notifOpenRef.current;
          // ให้หน้าอนุมัติ/จ่าย/รับคืนที่เปิดอยู่โหลดรายการใหม่
          setLiveRefreshKey((key) => key + 1);
          setNotifications((current) => {
            if (current.some((item) => item.id === row.id)) return current;
            return [
              {
                id: row.id,
                text: row.message,
                category: row.category,
                time: new Date(row.created_at),
                read: openNow,
                targetPage: row.target_page,
                refId: row.ref_id || null,
              },
              ...current,
            ].slice(0, NOTIF_PANEL_LIMIT);
          });

          if (openNow) {
            // เมนูเปิดอยู่ = ผู้ใช้เห็นแล้ว
            supabase
              .from('user_notifications')
              .update({ is_read: true })
              .eq('id', row.id)
              .then(({ error }) => {
                if (error) console.warn('Mark notification read failed:', error);
              });
          } else {
            setUnreadCount((count) => count + 1);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id]);

  function openNotificationTarget(item) {
    if (!item?.targetPage) return;
    setNotifOpen(false);
    openPage(item.targetPage, item.refId);
  }

  function openNotifications() {
    const unreadIds = notifications.filter((item) => !item.read).map((item) => item.id);
    setNewNotifIds(new Set(unreadIds));
    setNotifOpen(true);
    setNotifications((current) => current.map((item) => ({ ...item, read: true })));
    setUnreadCount(0);

    if (user?.id) {
      supabase
        .from('user_notifications')
        .update({ is_read: true })
        .eq('user_id', user.id)
        .eq('is_read', false)
        .then(({ error }) => {
          if (error) console.warn('Mark notifications read failed:', error);
        });
    }
  }

  // เปิดเมนู = อ่านแล้ว (ตัวเลขหาย) / ปิดเมนู = รายการยังอยู่เหมือนเดิม
  function toggleNotifications() {
    if (notifOpen) {
      setNotifOpen(false);
    } else {
      openNotifications();
    }
  }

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

  useEffect(() => {
    if (!notifOpen) return undefined;

    function closePanel() {
      setNotifOpen(false);
    }

    function handlePointerDown(event) {
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        closePanel();
      }
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') closePanel();
    }

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [notifOpen]);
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
      setNotifications([]);
      setUnreadCount(0);
      setNotifOpen(false);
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

      <div className="app-main" data-group={(PAGE_META[activePage] || PAGE_META.dashboard).group}>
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
            <div className="notif-wrap" ref={notifRef}>
              <button
                type="button"
                className="notif-button"
                onClick={toggleNotifications}
                aria-haspopup="true"
                aria-expanded={notifOpen}
              >
                <span aria-hidden="true" className="notif-bell"><Icon name="bell" size={18} /></span>
                <span className="notif-label">การแจ้งเตือน</span>
                {unreadCount > 0 && (
                  <span className="notif-badge">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="notif-panel" role="menu">
                  <div className="notif-panel-title">การแจ้งเตือน</div>

                  {notifications.length === 0 ? (
                    <p className="notif-empty">ไม่มีรายการแจ้งเตือน</p>
                  ) : (
                    <div className="notif-list">
                      {notifications.map((item) => (
                        <div
                          key={item.id}
                          className={`notif-item${
                            newNotifIds.has(item.id) ? ' notif-item-new' : ''
                          }`}
                          {...(item.targetPage
                            ? {
                                role: 'menuitem',
                                tabIndex: 0,
                                style: { cursor: 'pointer' },
                                onClick: () => openNotificationTarget(item),
                                onKeyDown: (event) => {
                                  if (event.key === 'Enter') openNotificationTarget(item);
                                },
                              }
                            : {})}
                        >
                          <span>
                            {NOTIF_ICONS[item.category] || NOTIF_ICONS.info} {item.text}
                          </span>
                          <small>
                            {item.time.toLocaleString('th-TH', {
                              day: 'numeric',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </small>
                        </div>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    className="notif-history-link"
                    onClick={() => {
                      setNotifOpen(false);
                      openPage('notifications');
                    }}
                  >
                    ดูประวัติการแจ้งเตือนทั้งหมด
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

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
          <PageErrorBoundary resetKey={`${activePage}/${focusId || ''}`}>
          <Suspense fallback={<div style={{ padding: 24, color: '#667487' }}>กำลังโหลด...</div>}>
          {/* Dashboard (แยกไปอยู่ใน pages/DashboardPage.jsx) */}
          {activePage === 'dashboard' && (
            <DashboardPage
              dashboardRequestCounts={dashboardRequestCounts}
              dashboardStatusCounts={dashboardStatusCounts}
              dashboardReturnStatusCounts={dashboardReturnStatusCounts}
              dashboardRequests={dashboardRequests}
              dashboardLoading={dashboardLoading}
              dashboardError={dashboardError}
              hideStoreCards={hideStoreCards}
              isAdmin={isAdmin}
              isApprover={isApprover}
              isStoreHead={isStoreHead}
              userName={userFullName}
              currentUserId={user?.id || ''}
              openPage={openPage}
              openFromCard={openFromCard}
              onRefresh={() => setReloadKey((current) => current + 1)}
            />
          )}

          {/* รายการสินค้า */}
          {activePage === 'parts' && <PartsPage onNavigate={openPage} />}

          {/* จัดการแผนก */}
          {activePage === 'departments' && isAdmin && (
            <DepartmentsPage
              departments={departments}
              loading={departmentLoading}
              loadError={departmentError}
              isAdmin={isAdmin}
              onRefresh={handleDepartmentRefresh}
              onNavigate={openPage}
            />
          )}

          {/* เชิญพนักงาน */}
          {activePage === 'invite' && isAdmin && (
            <InviteEmployeePage
              isAdmin={isAdmin}
              departments={departments}
              departmentLoading={departmentLoading}
              onDepartmentsChange={setDepartments}
              onNavigate={openPage}
            />
          )}

          {/* ประวัติการแจ้งเตือน */}
          {activePage === 'notifications' && (
            <>
              <PageHeading page="notifications" title={PAGE_TITLES.notifications} onNavigate={openPage} />
              <NotificationHistoryPage userId={user?.id} isAdmin={isAdmin} />
            </>
          )}

          {/* จัดการสายบังคับบัญชา */}
          {activePage === 'chain-of-command' && isAdmin && (
            <>
              <PageHeading page="chain-of-command" title={PAGE_TITLES['chain-of-command']} onNavigate={openPage} />
              <ChainOfCommandPage />
            </>
          )}

          {/* ข้อมูลผู้ใช้งาน */}
          {activePage === 'admin-users' && isAdmin && (
            <>
              <PageHeading page="admin-users" title={PAGE_TITLES['admin-users']} onNavigate={openPage} />
              <AdminUsers />
            </>
          )}

          {/* รายการเบิกจริง */}
{activePage === 'requests' && (
  <>
    <PageHeading page="requests" title={PAGE_TITLES.requests} onNavigate={openPage} />
    <StockRequestPage
      focusId={focusId}
      showReturnHistory // ผู้อนุมัติใบเบิกก็ดูประวัติใบคืนของได้ (ข้อมูลที่เห็นขึ้นกับสิทธิ์ RLS)
      currentUserId={user?.id || ''}
      canGrantSpecial={isAdmin || isStoreHead}
      restrictReturnsToMine={hideStoreCards} // ผู้อนุมัติล้วน เห็นเฉพาะใบคืนของที่เกี่ยวข้องกับตัวเอง
      onCopyRequest={(requestId) => openPage('request-create', undefined, `copy=${requestId}`)}
    />
  </>
)}

          {activePage === 'my-drafts' && (
            <>
              <PageHeading page="my-drafts" title={PAGE_TITLES['my-drafts']} onNavigate={openPage} />
              <MyDraftsPage
                onOpenRequest={(requestId) => openPage('requests', requestId)}
                onEditReturnDraft={(requestId, draftId) => {
                  setReturnFocus({ requestId, draftId });
                  openPage('request-return');
                }}
              />
            </>
          )}

          {activePage === 'request-create' && (
            <>
              <PageHeading page="request-create" title={PAGE_TITLES['request-create']} onNavigate={openPage} />

              <div className="page-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={createTab === 'create'}
                  className={`page-tab ${createTab === 'create' ? 'active' : ''}`}
                  onClick={() => setCreateTab('create')}
                >
                  <Icon name="plus" size={16} /> สร้างใบเบิก
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={createTab === 'return'}
                  className={`page-tab ${createTab === 'return' ? 'active' : ''}`}
                  onClick={() => {
                    setCreateTab('return');
                    setReturnTabKey((key) => key + 1);
                  }}
                >
                  ⇄ คืนของ (อ้างอิงใบเบิก)
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={createTab === 'blank'}
                  className={`page-tab ${createTab === 'blank' ? 'active' : ''}`}
                  onClick={() => setCreateTab('blank')}
                >
                  <Icon name="plus" size={16} /> สร้างใบคืนของเปล่า
                </button>
              </div>

              {/* แสดงทั้งสองแท็บไว้ เพื่อไม่ให้ข้อมูลที่กรอกในฟอร์มสร้างใบเบิกหายตอนสลับแท็บ */}
              <div style={{ display: createTab === 'create' ? 'block' : 'none' }}>
                <CreateStockRequestPage onViewRequests={() => openPage('requests')} />
              </div>

              {createTab === 'blank' && <BlankReturnPage />}

              {createTab === 'return' && (
                <RequestReturnPage
                  key={returnTabKey}
                  canReturnForOthers={isAdmin || isStoreHead}
                  focus={returnFocus}
                  onFocusHandled={() => setReturnFocus(null)}
                />
              )}
            </>
          )}

          {(isAdmin || isStoreHead) && activePage === 'stock-card' && (
            <>
              <PageHeading page="stock-card" title={PAGE_TITLES['stock-card']} onNavigate={openPage} />
              <StockCardPage openPage={openPage} focusId={focusId} />
            </>
          )}

          {(isAdmin || isStoreHead) && activePage === 'low-stock' && (
            <>
              <PageHeading page="low-stock" title={PAGE_TITLES['low-stock']} onNavigate={openPage} />
              <LowStockPage openPage={openPage} />
            </>
          )}

          {(isAdmin || isStoreHead) && activePage === 'stock-adjust' && (
            <>
              <PageHeading page="stock-adjust" title={PAGE_TITLES['stock-adjust']} onNavigate={openPage} />
              <StockAdjustPage openPage={openPage} />
            </>
          )}

          {(isAdmin || isStoreHead) && activePage === 'forecast' && (
            <>
              <PageHeading page="forecast" title={PAGE_TITLES['forecast']} onNavigate={openPage} />
              <ForecastPage openPage={openPage} />
            </>
          )}

          {(isAdmin || isStoreHead) && activePage === 'cycle-count' && (
            <>
              <PageHeading page="cycle-count" title={PAGE_TITLES['cycle-count']} onNavigate={openPage} />
              <CycleCountPage openPage={openPage} />
            </>
          )}

          {(isAdmin || isStoreHead) && activePage === 'excel-tools' && (
            <>
              <PageHeading page="excel-tools" title={PAGE_TITLES['excel-tools']} onNavigate={openPage} />
              <ExcelPage canReset={isAdmin} />
            </>
          )}

          {(isAdmin || isStoreHead) && activePage === 'reports' && (
            <>
              <PageHeading page="reports" title={PAGE_TITLES.reports} onNavigate={openPage} />
              <ReportsPage />
            </>
          )}

          {activePage === 'line-settings' && (
            <>
              <PageHeading page="line-settings" title={PAGE_TITLES['line-settings']} onNavigate={openPage} />
              <LineSettingsPage userId={user?.id} isAdmin={isAdmin} />
            </>
          )}

          {activePage === 'signature' && (
            <>
              <PageHeading page="signature" title={PAGE_TITLES.signature} onNavigate={openPage} />
              {signatureLocked && (
                <div
                  role="alert"
                  style={{
                    margin: '0 0 16px',
                    padding: '14px 18px',
                    borderRadius: 12,
                    border: '1px solid #f59e0b',
                    background: '#fffbeb',
                    color: '#92400e',
                    lineHeight: 1.7,
                  }}
                >
                  <strong>ต้องเพิ่มลายเซ็นก่อนเริ่มใช้งาน</strong>
                  <div>
                    บัญชีนี้ยังไม่มีลายเซ็น ระบบจะเปิดให้ใช้งานส่วนอื่นได้หลังจากบันทึกลายเซ็นเรียบร้อยแล้ว
                  </div>
                </div>
              )}
              <SignatureManager isAdmin={isAdmin} onSignatureChange={setHasSignature} />
            </>
          )}

          {/* อนุมัติรายการจริง */}
          {(isAdmin || isApprover || hasSpecialApproval) && activePage === 'approvals' && (
            <>
              <PageHeading
                page="approvals"
                title={PAGE_TITLES.approvals}
                subtitle={sidebarBadges.approval ? `มี ${sidebarBadges.approval} ใบเบิกรอพิจารณา เรียงจากค้างนานสุด` : 'ไม่มีใบเบิกรอพิจารณา'}
                onNavigate={openPage}
              />
              <ApprovalPage
                onOpenSignature={() => openPage('signature')}
                focusId={focusId}
                refreshKey={liveRefreshKey}
              />
            </>
          )}

          {(isAdmin || isApprover) && activePage === 'return-approvals' && (
            <>
              <PageHeading
                page="return-approvals"
                title={PAGE_TITLES['return-approvals']}
                subtitle={sidebarBadges.returnApproval ? `มี ${sidebarBadges.returnApproval} ใบคืนของรอพิจารณา เรียงจากค้างนานสุด` : 'ไม่มีใบคืนของรอพิจารณา'}
                onNavigate={openPage}
              />
              <ReturnApprovalPage refreshKey={liveRefreshKey} />
            </>
          )}

          {(isAdmin || isStoreHead) && activePage === 'store-issue' && (
            <>
              <PageHeading page="store-issue" title={PAGE_TITLES['store-issue']} onNavigate={openPage} />
              <StoreIssuePage
                onOpenSignature={() => openPage('signature')}
                showSignatureSection={false}
                focusId={focusId}
                refreshKey={liveRefreshKey}
              />
            </>
          )}

          {(isAdmin || isStoreHead) && activePage === 'store-return' && (
            <>
              <PageHeading page="store-return" title={PAGE_TITLES['store-return']} onNavigate={openPage} />
              <ReturnMaterialPage focusId={focusId} refreshKey={liveRefreshKey} />
            </>
          )}

          {!isAdmin && !isApprover && !(hasSpecialApproval && activePage === 'approvals') && (activePage === 'approvals' || activePage === 'return-approvals') && (
            <section className="parts-panel">
              <p className="error-message">
                หน้านี้อนุญาตเฉพาะผู้อนุมัติใบเบิกและผู้ดูแลระบบ
              </p>
            </section>
          )}

          {/* จำกัดหน้าผู้ดูแลระบบ */}
          {!isAdmin &&
            [
              'departments',
              'invite',
              'admin-users',
              'chain-of-command',
            ].includes(activePage) && (
              <section className="parts-panel">
                <p className="error-message">
                  หน้านี้อนุญาตเฉพาะผู้ดูแลระบบ
                </p>
              </section>
            )}
          </Suspense>
          </PageErrorBoundary>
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
