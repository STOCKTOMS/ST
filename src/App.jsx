import { Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { supabase } from './lib/core/supabase.js';
import SetPassword from './pages/auth/SetPassword.jsx';
import './styles/app.css';
import './styles/buttons.css';
import './styles/filters.css';
import './styles/typography.css';
import './styles/usability.css';
import Icon from './components/common/Icon.jsx';
import DashboardPage from './pages/dashboard/DashboardPage.jsx';
import { LoginPage } from './pages/auth/LoginForm.jsx';
import useDashboardCounts from './hooks/useDashboardCounts.js';
import useSidebarBadges from './hooks/useSidebarBadges.js';
import { loadAllActiveParts, getCategoryCode } from './lib/stock/parts.js';
import { matchesPart, loadPartSearchAliases, subscribePartSearch, getPartSearchVersion } from './lib/stock/partSearch.js';
import PartSearchBox from './components/stock/PartSearchBox.jsx';
import { usePartStock } from './components/stock/PartStockInfo.jsx';
import { installActivityTracking, setActivityListener } from './lib/core/activityLog.js';
import { notify } from './lib/core/toast.js';

import { useLocation, useNavigate } from 'react-router-dom';

import lazyPage from './lib/core/lazyPage.js';

// หน้าที่โหลดเมื่อเปิดใช้งานจริง (แยกไฟล์ ทำให้เข้าเว็บครั้งแรกเร็วขึ้น)
const AdminUsers = lazyPage(() => import('./pages/admin/AdminUsers.jsx'));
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

const PAGE_SIZE = 20;









// ชื่อบทบาทที่แสดงในเมนูซ้ายล่าง เรียงตามลำดับความสำคัญ
const ROLE_DISPLAY_LABELS = {
  admin: 'ผู้ดูแลระบบ',
  store_head: 'ผู้อนุมัติจ่ายของหรือรับคืน',
  approver: 'ผู้อนุมัติใบเบิก',
  department_approver: 'ผู้อนุมัติใบเบิก',
  requester: 'ผู้รับของหรือคืนของ',
};
const ROLE_DISPLAY_ORDER = [
  'admin',
  'store_head',
  'approver',
  'department_approver',
  'requester',
];

// สีประจำกลุ่มเมนูอยู่ใน App.css ที่ [data-group="..."]

// หน้า -> กลุ่มสี + ไอคอนบนแถบหัว
const PAGE_META = {
  dashboard: { group: 'home', icon: 'grid' },
  'request-create': { group: 'request', icon: 'plus' },
  'request-return': { group: 'request', icon: 'rotate-ccw' },
  requests: { group: 'request', icon: 'file-text' },
  'my-drafts': { group: 'request', icon: 'edit' },
  parts: { group: 'warehouse', icon: 'package' },
  'stock-card': { group: 'warehouse', icon: 'book-open' },
  'stock-adjust': { group: 'warehouse', icon: 'inbox' },
  forecast: { group: 'lowstock', icon: 'bar-chart-2' },
  'cycle-count': { group: 'warehouse', icon: 'check-circle' },
  'excel-tools': { group: 'report', icon: 'download' },
  'low-stock': { group: 'lowstock', icon: 'alert-triangle' },
  approvals: { group: 'approval', icon: 'check-circle' },
  'return-approvals': { group: 'approval', icon: 'rotate-ccw' },
  'store-issue': { group: 'approval', icon: 'truck' },
  'store-return': { group: 'approval', icon: 'repeat' },
  reports: { group: 'report', icon: 'bar-chart-2' },
  'admin-users': { group: 'admin', icon: 'users' },
  'chain-of-command': { group: 'admin', icon: 'users' },
  invite: { group: 'admin', icon: 'users' },
  departments: { group: 'admin', icon: 'grid' },
  signature: { group: 'admin', icon: 'edit-3' },
  notifications: { group: 'notify', icon: 'bell' },
  'line-settings': { group: 'notify', icon: 'bell' },
};

// คำอธิบายใต้ชื่อหน้าบนแถบหัว
const PAGE_SUBTITLES = {
  requests: 'ติดตามความคืบหน้า เบิก → อนุมัติ → จ่าย → คืน',
  'request-create': 'สร้างใบเบิก หรือคืนของโดยอ้างอิงใบเบิก',
  'my-drafts': 'ใบเบิกและใบคืนของที่บันทึกไว้แต่ยังไม่ส่ง',
  parts: 'ค้นหาและจัดการวัสดุในคลัง',
  'stock-card': 'ประวัติเข้า-ออกของสินค้าแต่ละรายการ',
  'stock-adjust': 'บันทึกรับเข้าและปรับยอดสต็อก',
  forecast: 'พยากรณ์วันหมดและจุดสั่งซื้อ พร้อมสร้างใบขอซื้อ',
  'cycle-count': 'นับสต็อกด้วยมือถือและปรับยอดตามส่วนต่าง',
  'excel-tools': 'นำเข้า/ส่งออกไฟล์ Excel',
  'low-stock': 'สินค้าที่คงเหลือ 0 (หมดสต็อก)',
  approvals: 'ใบเบิกที่รอพิจารณา เรียงจากค้างนานสุด',
  'return-approvals': 'ใบคืนของที่รอพิจารณา เรียงจากค้างนานสุด',
  'store-issue': 'ตรวจสอบและจ่ายของตามใบเบิกที่อนุมัติแล้ว',
  'store-return': 'ตรวจรับของที่ส่งคืนเข้าคลัง',
  reports: 'สรุปการเบิกจ่ายและมูลค่าสต็อก',
  'admin-users': 'บทบาทและสิทธิ์ของพนักงาน',
  'chain-of-command': 'กำหนดสายบังคับบัญชาของแต่ละแผนก',
  invite: 'เชิญพนักงานเข้าใช้งานระบบ',
  departments: 'จัดการแผนกในองค์กร',
  signature: 'ลายเซ็นสำหรับเอกสารใบเบิก',
  notifications: 'ประวัติการแจ้งเตือนทั้งหมด',
  'line-settings': 'เลือกเหตุการณ์ที่ต้องการให้แจ้งเข้า LINE',
};

// ปุ่มหลักบนแถบหัวของแต่ละหน้า (เฉพาะหน้าที่มีทางไปต่อที่ชัดเจน)
// ปุ่มดาวน์โหลด PDF ของหน้าสินค้าใกล้หมด/รายงาน มีอยู่ในหน้านั้นแล้ว จึงไม่ซ้ำที่นี่
const PAGE_ACTIONS = {
  'admin-users': { label: 'เชิญพนักงาน', to: 'invite', icon: 'plus' },
};

function PageHeading({ title, page, subtitle, onNavigate }) {
  const meta = PAGE_META[page];
  if (!meta) {
    return (
      <div className="page-heading">
        <h2>{title}</h2>
      </div>
    );
  }
  const action = PAGE_ACTIONS[page];
  const sub = subtitle || PAGE_SUBTITLES[page];
  return (
    <div className="page-heading page-heading-colored" data-group={meta.group}>
      <span className="page-heading-icon" aria-hidden="true">
        <Icon name={meta.icon} size={22} />
      </span>
      <div className="page-heading-copy">
        <h2>{title}</h2>
        {sub && <span className="page-heading-sub">{sub}</span>}
      </div>
      {action && onNavigate && (
        <button
          type="button"
          className="page-heading-action"
          onClick={() => onNavigate(action.to)}
        >
          <Icon name={action.icon} size={16} /> {action.label}
        </button>
      )}
    </div>
  );
}

// ป้ายตัวเลขที่แถบเมนูด้านข้าง (ตัวเลขบอกความหมาย ไม่พึ่งสีอย่างเดียว)
function SidebarBadge({ count, label }) {
  if (!count) return null;
  return (
    <span className="sidebar-badge" aria-label={`${label} ${count} รายการ`}>
      {count > 99 ? '99+' : count}
    </span>
  );
}

// หน้าที่เข้าถึงได้ผ่าน URL (/<ชื่อหน้า>[/<id>])
const KNOWN_PAGES = [
  'requests',
  'my-drafts',
  'request-create',
  'approvals',
  'return-approvals',
  'store-issue',
  'store-return',
  'parts',
  'notifications',
  'admin-users',
  'chain-of-command',
  'invite',
  'departments',
  'signature',
  'stock-card',
  'low-stock',
  'stock-adjust',
  'forecast',
  'cycle-count',
  'excel-tools',
  'line-settings',
  'reports',
];

const NOTIF_ICONS = {
  login: <Icon name="key" size={15} />,
  create: <Icon name="plus" size={15} />,
  update: <Icon name="edit" size={15} />,
  delete: <Icon name="trash" size={15} />,
  info: <Icon name="info" size={15} />,
  admin_watch: <Icon name="bell" size={15} />,
};

const PAGE_TITLES = {
  dashboard: 'หน้าหลัก',
  parts: 'รายการสินค้า',
  categories: 'ประเภทหลัก',
  departments: 'จัดการแผนก',
  invite: 'เชิญพนักงาน',
  'admin-users': 'จัดการผู้ใช้งาน',
  'chain-of-command': 'จัดการสายบังคับบัญชา',
  requests: 'ใบเบิกทั้งหมด',
  'my-drafts': 'ฉบับร่างของฉัน',
  'request-create': 'สร้างใบเบิกและคืนของ',
  'request-return': 'ขอคืนวัสดุ',
  signature: 'จัดการลายเซ็น',
  'stock-card': 'สต็อคการ์ด',
  'low-stock': 'สินค้าใกล้หมด',
  'stock-adjust': 'รับเข้า / ปรับยอดสต็อก',
  forecast: 'พยากรณ์และจุดสั่งซื้อ',
  'cycle-count': 'นับสต็อกประจำงวด',
  'excel-tools': 'นำเข้า / ส่งออก Excel',
  reports: 'รายงานและสถิติ',
  'line-settings': 'ตั้งค่าแจ้งเตือน LINE',
  approvals: 'อนุมัติใบเบิก',
  'return-approvals': 'อนุมัติใบคืนของ',
  'store-issue': 'อนุมัติจ่ายของ',
  'store-return': 'ตรวจรับคืนเข้าคลัง',
  notifications: 'ประวัติการแจ้งเตือน',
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

  // รายการสินค้า
  const [allActiveParts, setAllActiveParts] = useState([]);
  const [partsLoading, setPartsLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);

    // ประเภทหลักและตัวเลือกสินค้า
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [productOptions, setProductOptions] = useState([]);
  const [productOptionsLoading, setProductOptionsLoading] = useState(false);
  const [selectedPartId, setSelectedPartId] = useState('');
  const selectedCategoryRef = useRef(selectedCategory);
  useEffect(() => {
    selectedCategoryRef.current = selectedCategory;
  }, [selectedCategory]);
  
  // ข้อความและการรีเฟรช
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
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

  const [departmentName, setDepartmentName] = useState('');
  const [departmentMessage, setDepartmentMessage] = useState('');
  const [departmentReloadKey, setDepartmentReloadKey] = useState(0);
  const [departmentSubmitting, setDepartmentSubmitting] = useState(false);

  const [departmentEditingId, setDepartmentEditingId] = useState(null);
  const [departmentEditForm, setDepartmentEditForm] = useState({
    name: '',
  });
  const [departmentSavingEdit, setDepartmentSavingEdit] = useState(false);
  const [departmentDeactivatingId, setDepartmentDeactivatingId] =
    useState(null);

  // เชิญพนักงาน
  const [inviteUsername, setInviteUsername] = useState('');
  const [inviteFullName, setInviteFullName] = useState('');
  const [inviteDepartmentIds, setInviteDepartmentIds] = useState([]);
  const [inviteRole, setInviteRole] = useState('requester');
  const [invitePassword, setInvitePassword] = useState('');
  const [inviteMessage, setInviteMessage] = useState('');
  const [inviteError, setInviteError] = useState('');
  const [inviteSubmitting, setInviteSubmitting] = useState(false);
  const [bulkEmployeeFile, setBulkEmployeeFile] = useState(null);
  const [bulkEmployeeStatus, setBulkEmployeeStatus] = useState('');
  const [bulkEmployeeBusy, setBulkEmployeeBusy] = useState(false);
  const [employeeDirectory, setEmployeeDirectory] = useState([]);
  const [employeeDirectoryLoading, setEmployeeDirectoryLoading] = useState(false);
  const [employeeDirectoryError, setEmployeeDirectoryError] = useState('');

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
  // 3. โหลดสินค้าและสร้างรายการประเภทหลัก
  //
  // อ่านจาก parts."ประเภทหลัก" โดยตรง
  // ไม่ใช้ part_categories เพราะ category_name
  // ในตารางนั้นยังไม่มีชื่อประเภทหลัก
  // --------------------------------------------------
  useEffect(() => {
    if (!user) {
      setCategories([]);
      setCategoriesLoading(false);
      setAllActiveParts([]);
      setProductOptions([]);
      return;
    }

    let active = true;

    async function loadCategories() {
      setCategoriesLoading(true);

      try {
        const data = await loadAllActiveParts();

        if (!active) return;

        setAllActiveParts(data);

        const uniqueCategories = [
          ...new Set(
            data
              .map((part) => getCategoryCode(part))
              .filter((categoryCode) => categoryCode !== '')
          ),
        ].sort((a, b) =>
          a.localeCompare(b, 'th', { numeric: true })
        );

        setCategories(
          uniqueCategories.map((categoryCode) => ({
            category_code: categoryCode,
          }))
        );

        // ถ้าประเภทที่เลือกไม่มีอยู่ในข้อมูลล่าสุด
        // ให้ล้างตัวเลือกประเภทและสินค้าเพื่อไม่ให้แสดงข้อมูลเก่า
                const currentCategory = String(selectedCategoryRef.current ?? '').trim();

        if (
          currentCategory &&
          !uniqueCategories.includes(currentCategory)
        ) {
          setSelectedCategory('');
          setSelectedPartId('');
          setProductOptions([]);
          setPage(0);
        }
      } catch (err) {
        console.error('Load categories error:', err);

        if (active) {
          setCategories([]);
          setError(
            `โหลดประเภทหลักไม่สำเร็จ: ${
              err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS'
            }`
          );
        }
      } finally {
        if (active) setCategoriesLoading(false);
      }
    }

    loadCategories();

    return () => {
      active = false;
    };
     }, [user, reloadKey]);

  // --------------------------------------------------
  // 4. โหลดรายการสินค้าในประเภทหลักที่เลือก
  // --------------------------------------------------
  useEffect(() => {
    if (!user || !selectedCategory) {
      setProductOptions([]);
      setProductOptionsLoading(false);
      return;
    }

    let active = true;

    async function loadProductOptions() {
      setProductOptionsLoading(true);

      try {
        let data = allActiveParts;

        // ใช้ข้อมูลที่โหลดไว้แล้วก่อน
        // โหลดใหม่เฉพาะกรณีที่ยังไม่มีข้อมูลสินค้า
        if (data.length === 0) {
          data = await loadAllActiveParts();

          if (!active) return;

          setAllActiveParts(data);
        }

        const categoryCode = String(selectedCategory).trim();

        const options = data
          .filter(
            (part) => getCategoryCode(part) === categoryCode
          )
          .map((part) => ({
            id: part.id,
            part_code: part.part_code,
            part_name: part.part_name,
            unit: part.unit,
          }));

        if (!active) return;

        setProductOptions(options);

        // หากสินค้าเดิมไม่ได้อยู่ในประเภทที่เลือกแล้ว
        // ให้ล้างตัวเลือกสินค้าเดิม
        if (
          selectedPartId &&
          !options.some((part) => part.id === selectedPartId)
        ) {
          setSelectedPartId('');
        }
      } catch (err) {
        if (!active) return;

        console.error('Load product options error:', err);
        setProductOptions([]);

        setError(
          `โหลดรายการสินค้าไม่สำเร็จ: ${
            err?.message || 'ไม่ทราบสาเหตุ'
          }`
        );
      } finally {
        if (active) setProductOptionsLoading(false);
      }
    }

    loadProductOptions();

    return () => {
      active = false;
    };
  }, [user, selectedCategory, allActiveParts, selectedPartId]);

  // --------------------------------------------------
  // 5. กรองรายการสินค้าในหน้ารายการสินค้า
  //    ใช้ useMemo คำนวณจากรายการที่โหลดไว้แล้ว (ไม่ผ่าน effect + state หลายตัว) และใช้ useDeferredValue
  //    ให้ช่องพิมพ์ตอบสนองทันที ส่วนการกรองรายการหลายพันชิ้นทำทีหลังเมื่อว่าง
  // --------------------------------------------------
  // ชื่อพ้องโหลดแยกหลังเปิดแอป: พอโหลดเสร็จให้คำนวณผลค้นหาใหม่
  const aliasVersion = useSyncExternalStore(subscribePartSearch, getPartSearchVersion);
  useEffect(() => {
    loadPartSearchAliases();
  }, []);

  const deferredSearch = useDeferredValue(search);

  // เผื่อกรณีรายการสินค้ายังไม่ถูกโหลด (ปกติโหลดพร้อมประเภทหลักในข้อ 4 แล้ว)
  useEffect(() => {
    if (!user || activePage !== 'parts' || allActiveParts.length > 0) {
      setPartsLoading(false);
      return undefined;
    }

    let active = true;
    setPartsLoading(true);
    setError('');
    loadAllActiveParts()
      .then((data) => {
        if (active) setAllActiveParts(data);
      })
      .catch((err) => {
        if (!active) return;
        console.error('Load parts error:', err);
        setError(`โหลดรายการสินค้าไม่สำเร็จ: ${err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS'}`);
      })
      .finally(() => {
        if (active) setPartsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user, activePage, reloadKey, allActiveParts.length]);

  const filteredParts = useMemo(() => {
    let filtered = allActiveParts;
    if (selectedCategory) {
      const categoryCode = String(selectedCategory).trim();
      filtered = filtered.filter((part) => getCategoryCode(part) === categoryCode);
    }
    if (selectedPartId) {
      filtered = filtered.filter((part) => part.id === selectedPartId);
    }
    // ค้นหาแบบเดียวกับเมนูสร้างใบเบิก: พิมพ์หลายคำได้ ค้นได้ทั้งรหัส/ชื่อ/ชื่อไทย/ประเภทหลัก
    if (deferredSearch.trim()) {
      filtered = filtered.filter((part) => matchesPart(part, deferredSearch));
    }
    return filtered;
    // aliasVersion: ผลค้นหาต้องคำนวณใหม่เมื่อชื่อพ้องโหลดเสร็จ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allActiveParts, selectedCategory, selectedPartId, deferredSearch, aliasVersion]);

  const totalCount = filteredParts.length;
  const maxPartsPage = Math.max(0, Math.ceil(totalCount / PAGE_SIZE) - 1);
  const safePartsPage = Math.min(page, maxPartsPage);
  const parts = useMemo(
    () => filteredParts.slice(safePartsPage * PAGE_SIZE, (safePartsPage + 1) * PAGE_SIZE),
    [filteredParts, safePartsPage]
  );

  useEffect(() => {
    if (safePartsPage !== page) setPage(safePartsPage);
  }, [safePartsPage, page]);

  // ยอดคงเหลือของสินค้าที่แสดงในหน้านี้ (ต้องอยู่หลังตัวแปร parts)
  const { stockMap, stockError } = usePartStock(parts);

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
      setMessage('ออกจากระบบไม่สำเร็จ กรุณาลองอีกครั้ง');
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
      setMessage('');
      setSearch('');
      setPage(0);
      setError('');
      setDepartmentMessage('');
      setDepartmentError('');
      setInviteMessage('');
      setInviteError('');
      setActivePage('dashboard');
      setMobileMenuOpen(false);
      setUsersMenuOpen(false);
      setSelectedCategory('');
      setSelectedPartId('');
      setProductOptions([]);
      setAllActiveParts([]);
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

    if (targetPage === 'parts') {
      setPage(0);
      setError('');
    }

    if (targetPage === 'departments') {
      setDepartmentMessage('');
      setDepartmentError('');
    }

    if (targetPage === 'invite') {
      setInviteMessage('');
      setInviteError('');
    }
  }

  function handleRefresh() {
    setAllActiveParts([]);
    setReloadKey((current) => current + 1);
  }

  function handleDepartmentRefresh() {
    setDepartmentReloadKey((current) => current + 1);
  }

  function handleCategoryChange(event) {
    setSelectedCategory(event.target.value);
    setSelectedPartId('');
    setPage(0);
    setSearch('');
    setError('');
    setMessage('');
  }

  function handleProductChange(event) {
    setSelectedPartId(event.target.value);
    setPage(0);
    setError('');
  }

  // เลือกสินค้าจากช่องค้นหา → ตั้งประเภทหลักและรายการสินค้าให้อัตโนมัติ เหมือนเมนูสร้างใบเบิก
  function handlePartPick(part) {
    setSelectedCategory(getCategoryCode(part));
    setSelectedPartId(part.id);
    setSearch('');
    setPage(0);
    setError('');
    setMessage('');
  }

  // --------------------------------------------------
  // 8. เพิ่มแผนก
  // --------------------------------------------------
  async function handleAddDepartment(event) {
    event.preventDefault();
    setDepartmentMessage('');
    setDepartmentError('');

    if (!isAdmin) {
      setDepartmentError('บัญชีนี้ไม่มีสิทธิ์เพิ่มแผนก');
      return;
    }

    const name = departmentName.trim();

    if (!name) {
      setDepartmentError('กรุณากรอกชื่อแผนก');
      return;
    }

    setDepartmentSubmitting(true);

    try {
      const { error } = await supabase
        .from('departments')
        .insert({
          name,
          is_active: true,
        });

      if (error) throw error;

      setDepartmentName('');
      setDepartmentMessage('เพิ่มแผนกสำเร็จ');
      handleDepartmentRefresh();
    } catch (err) {
      console.error('Add department error:', err);

      if (err?.code === '23505') {
        setDepartmentError(
          'ชื่อแผนกนี้มีอยู่แล้ว กรุณาตรวจสอบชื่อแผนก'
        );
      } else {
        setDepartmentError(
          `เพิ่มแผนกไม่สำเร็จ: ${
            err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS'
          }`
        );
      }
    } finally {
      setDepartmentSubmitting(false);
    }
  }

  function startDepartmentEdit(department) {
    setDepartmentEditingId(department.id);
    setDepartmentEditForm({
      name: department.name || '',
    });
    setDepartmentMessage('');
    setDepartmentError('');
  }

  function cancelDepartmentEdit() {
    setDepartmentEditingId(null);
    setDepartmentEditForm({ name: '' });
    setDepartmentError('');
  }

  // --------------------------------------------------
  // 9. แก้ไขแผนก
  // --------------------------------------------------
  async function handleSaveDepartmentEdit() {
    if (!isAdmin || !departmentEditingId) {
      setDepartmentError('บัญชีนี้ไม่มีสิทธิ์แก้ไขแผนก');
      return;
    }

    const name = departmentEditForm.name.trim();

    if (!name) {
      setDepartmentError('กรุณากรอกชื่อแผนก');
      return;
    }

    setDepartmentSavingEdit(true);
    setDepartmentError('');
    setDepartmentMessage('');

    try {
      const { error } = await supabase
        .from('departments')
        .update({ name })
        .eq('id', departmentEditingId);

      if (error) throw error;

      setDepartmentEditingId(null);
      setDepartmentEditForm({ name: '' });
      setDepartmentMessage('บันทึกการแก้ไขแผนกสำเร็จ');
      handleDepartmentRefresh();
    } catch (err) {
      console.error('Update department error:', err);

      if (err?.code === '23505') {
        setDepartmentError(
          'ชื่อแผนกนี้มีอยู่แล้ว กรุณาตรวจสอบชื่อแผนก'
        );
      } else {
        setDepartmentError(
          `แก้ไขแผนกไม่สำเร็จ: ${
            err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS'
          }`
        );
      }
    } finally {
      setDepartmentSavingEdit(false);
    }
  }

  // --------------------------------------------------
  // 10. ปิดใช้งานแผนก
  // --------------------------------------------------
  async function handleDeactivateDepartment(department) {
    if (!isAdmin) {
      setDepartmentError('บัญชีนี้ไม่มีสิทธิ์ปิดใช้งานแผนก');
      return;
    }

    if (!department.is_active) {
      setDepartmentError('แผนกนี้ปิดใช้งานอยู่แล้ว');
      return;
    }

    const confirmed = window.confirm(
      `ต้องการปิดใช้งานแผนก "${department.name}" ใช่หรือไม่?\n\nข้อมูลแผนกจะไม่ถูกลบออกจากฐานข้อมูล`
    );

    if (!confirmed) return;

    setDepartmentDeactivatingId(department.id);
    setDepartmentError('');
    setDepartmentMessage('');

    try {
      const { data, error } = await supabase
        .from('departments')
        .update({ is_active: false })
        .eq('id', department.id)
        .select('id, name, is_active');

      if (error) throw error;

      if (!data || data.length === 0) {
        throw new Error(
          'ไม่มีข้อมูลที่ถูกแก้ไข กรุณาตรวจสอบสิทธิ์ RLS'
        );
      }

      if (departmentEditingId === department.id) {
        cancelDepartmentEdit();
      }

      setDepartmentMessage(
        `ปิดใช้งานแผนก "${department.name}" สำเร็จ`
      );

      handleDepartmentRefresh();
    } catch (err) {
      console.error('Deactivate department error:', err);

      setDepartmentError(
        `ปิดใช้งานแผนกไม่สำเร็จ: ${
          err?.message ||
          'กรุณาตรวจสอบสิทธิ์ RLS และข้อมูลที่เชื่อมโยงกับแผนก'
        }`
      );
    } finally {
      setDepartmentDeactivatingId(null);
    }
  }

  // --------------------------------------------------
  // 11. เปิดใช้งานแผนก
  // --------------------------------------------------
  async function handleActivateDepartment(department) {
    if (!isAdmin) {
      setDepartmentError('บัญชีนี้ไม่มีสิทธิ์เปิดใช้งานแผนก');
      return;
    }

    if (department.is_active) {
      setDepartmentError('แผนกนี้เปิดใช้งานอยู่แล้ว');
      return;
    }

    const confirmed = window.confirm(
      `ต้องการเปิดใช้งานแผนก "${department.name}" ใช่หรือไม่?`
    );

    if (!confirmed) return;

    setDepartmentDeactivatingId(department.id);
    setDepartmentError('');
    setDepartmentMessage('');

    try {
      const { data, error } = await supabase
        .from('departments')
        .update({ is_active: true })
        .eq('id', department.id)
        .select('id, name, is_active');

      if (error) throw error;

      if (!data || data.length === 0) {
        throw new Error(
          'ไม่มีข้อมูลที่ถูกแก้ไข กรุณาตรวจสอบสิทธิ์ RLS'
        );
      }

      setDepartmentMessage(
        `เปิดใช้งานแผนก "${department.name}" สำเร็จ`
      );

      handleDepartmentRefresh();
    } catch (err) {
      console.error('Activate department error:', err);

      setDepartmentError(
        `เปิดใช้งานแผนกไม่สำเร็จ: ${
          err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS ใน Supabase'
        }`
      );
    } finally {
      setDepartmentDeactivatingId(null);
    }
  }

  // --------------------------------------------------
  // 12. เชิญพนักงาน
  // --------------------------------------------------
  async function handleInviteEmployee(event) {
    event.preventDefault();
    setInviteMessage('');
    setInviteError('');

    if (!isAdmin) {
      setInviteError('บัญชีนี้ไม่มีสิทธิ์เชิญพนักงาน');
      return;
    }

    const username = inviteUsername.trim().toLowerCase();

    if (!inviteFullName.trim()) {
      setInviteError('กรุณากรอกชื่อ–นามสกุล');
      return;
    }

    if (!inviteDepartmentIds.length) {
      setInviteError('กรุณาเลือกอย่างน้อย 1 แผนก');
      return;
    }

    if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(username)) {
      setInviteError('Username ต้องมี 3-40 ตัว ใช้ a-z, 0-9, จุด ขีดกลาง หรือขีดล่าง');
      return;
    }

    const initialPassword = invitePassword.trim();

    if (initialPassword.length < 8 || initialPassword.length > 72) {
      setInviteError('รหัสผ่านเริ่มต้นต้องมีความยาว 8-72 ตัวอักษร');
      return;
    }

    setInviteSubmitting(true);

    try {
      const { data, error } = await supabase.functions.invoke(
        'invite-employee',
        {
          body: {
            username,
            // Compatibility token for the current invite-employee Edge Function.
            // This is generated internally and is not an employee number shown to users.
            employee_code: `AUTO-${crypto.randomUUID()}`,
            full_name: inviteFullName.trim(),
            department_ids: inviteDepartmentIds,
            department_id: inviteDepartmentIds[0] || '',
            role: inviteRole,
            password: initialPassword,
          },
        }
      );

      if (error) {
        console.error('Invite employee error:', error);

        // อ่านข้อความ error จริงที่ Edge Function ส่งกลับมา (แทนข้อความทั่วไป)
        let detail = '';
        try {
          const body = await error.context?.json?.();
          detail = body?.message || body?.error || '';
        } catch {
          detail = '';
        }

        throw new Error(
          detail
            ? `ส่งคำเชิญไม่สำเร็จ: ${detail}`
            : 'ส่งคำเชิญไม่สำเร็จ กรุณาตรวจสอบการเข้าสู่ระบบและรายละเอียด Function'
        );
      }

      if (!data?.success) {
        throw new Error(
          data?.message || 'ระบบไม่สามารถเชิญพนักงานได้'
        );
      }

      setInviteMessage(
        data.message || 'สร้างบัญชีพนักงานสำเร็จ'
      );

      setInviteUsername('');
      setInviteFullName('');
      setInviteDepartmentIds([]);
      setInviteRole('requester');
      setInvitePassword('');
    } catch (err) {
      console.error('Invite employee error:', err);
      setInviteError(
        err.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่'
      );
    } finally {
      setInviteSubmitting(false);
    }
  }

  const totalPages = Math.ceil(totalCount / PAGE_SIZE);
  const firstRecord =
    totalCount === 0 ? 0 : page * PAGE_SIZE + 1;
  const lastRecord = Math.min(
    (page + 1) * PAGE_SIZE,
    totalCount
  );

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


  const loadEmployeeDirectory = useCallback(async () => {
    if (!isAdmin) return;
    setEmployeeDirectoryLoading(true);
    setEmployeeDirectoryError('');
    try {
      const { data, error } = await supabase
        .from('employee_directory')
        .select('id, employee_code, first_name, last_name, full_name, department_id, position, role, is_active, created_at')
        .order('full_name', { ascending: true });
      if (error) throw error;
      setEmployeeDirectory(data || []);
    } catch (err) {
      console.error('Load employee directory error:', err);
      setEmployeeDirectoryError(err.message || 'โหลดทะเบียนพนักงานไม่สำเร็จ');
    } finally {
      setEmployeeDirectoryLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (activePage === 'invite' && isAdmin) loadEmployeeDirectory();
  }, [activePage, isAdmin, loadEmployeeDirectory]);

  async function handleBulkInviteEmployees(event) {
    event.preventDefault();
    setBulkEmployeeStatus('');

    if (!isAdmin) {
      setBulkEmployeeStatus('บัญชีนี้ไม่มีสิทธิ์เพิ่มพนักงาน');
      return;
    }
    if (!bulkEmployeeFile) {
      setBulkEmployeeStatus('กรุณาเลือกไฟล์ CSV');
      return;
    }

    setBulkEmployeeBusy(true);
    let successCount = 0;
    const failures = [];
    try {
      const raw = await bulkEmployeeFile.text();
      const lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim());
      if (lines.length < 2) throw new Error('ไฟล์ต้องมีหัวตารางและข้อมูลพนักงานอย่างน้อย 1 รายการ');

      // รองรับ CSV ที่มีเครื่องหมาย comma อยู่ในข้อความที่ครอบด้วย double quote
      const parseLine = (line) => {
        const values = [];
        let value = '';
        let quoted = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"' && line[i + 1] === '"' && quoted) { value += '"'; i++; }
          else if (ch === '"') quoted = !quoted;
          else if (ch === ',' && !quoted) { values.push(value.trim()); value = ''; }
          else value += ch;
        }
        values.push(value.trim());
        return values;
      };

      const normalize = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const headers = parseLine(lines[0]).map(v => normalize(v));
      const findColumn = (...names) => headers.findIndex(v => names.includes(v));
      const firstNameIndex = findColumn('first_name', 'ชื่อ');
      const lastNameIndex = findColumn('last_name', 'นามสกุล');
      const fullNameIndex = findColumn('full_name', 'name', 'ชื่อ-นามสกุล', 'ชื่อ นามสกุล');
      const departmentIndex = findColumn('department', 'department_name', 'แผนก');
      const positionIndex = findColumn('position', 'job_title', 'ตำแหน่ง');
      const roleIndex = findColumn('role', 'บทบาท');
      if ((firstNameIndex < 0 || lastNameIndex < 0) && fullNameIndex < 0) {
        throw new Error('ไม่พบคอลัมน์ชื่อและนามสกุล กรุณาใช้ไฟล์ตัวอย่างที่ระบบให้');
      }

      // สร้างแผนกที่ยังไม่มีในระบบจากชื่อแผนกในไฟล์ แล้วผูก employee_directory ด้วย department_id
      const departmentByName = new Map((departments || []).map(d => [normalize(d.name), d]));
      const importedDepartmentNames = [...new Set(lines.slice(1).map(line => {
        const values = parseLine(line);
        return departmentIndex >= 0 ? (values[departmentIndex] || '').trim() : '';
      }).filter(Boolean))];
      for (const departmentName of importedDepartmentNames) {
        const key = normalize(departmentName);
        if (departmentByName.has(key)) continue;
        const { data: createdDepartment, error: createDepartmentError } = await supabase
          .from('departments')
          .insert({ name: departmentName, is_active: true })
          .select('id, name, is_active')
          .single();
        if (createDepartmentError) {
          // กรณีชื่อแผนกถูกสร้างพร้อมกันโดยผู้ดูแลอีกคน ให้โหลดชื่อเดิมมาใช้
          const { data: existingDepartment, error: lookupError } = await supabase
            .from('departments').select('id, name, is_active').ilike('name', departmentName).maybeSingle();
          if (lookupError || !existingDepartment) throw createDepartmentError;
          departmentByName.set(key, existingDepartment);
        } else {
          departmentByName.set(key, createdDepartment);
        }
      }
      setDepartments([...departmentByName.values()].sort((a, b) => a.name.localeCompare(b.name, 'th')));

      // ทะเบียนพนักงานเป็นข้อมูลบุคลากร ไม่สร้างบัญชี Auth และไม่เรียก invite-employee
      // ใช้ employee_code แบบคงที่จากลำดับแถว + ข้อมูลบุคคล เพื่อให้นำเข้าไฟล์เดิมซ้ำได้โดยไม่สร้างแถวซ้ำ
      const stableCode = (value) => {
        let hash = 2166136261;
        for (let j = 0; j < value.length; j++) { hash ^= value.charCodeAt(j); hash = Math.imul(hash, 16777619); }
        return `CSV-${(hash >>> 0).toString(16).toUpperCase()}`;
      };
      for (let i = 1; i < lines.length; i++) {
        const values = parseLine(lines[i]);
        const firstName = firstNameIndex >= 0 ? values[firstNameIndex] || '' : '';
        const lastName = lastNameIndex >= 0 ? values[lastNameIndex] || '' : '';
        const fullName = fullNameIndex >= 0
          ? (values[fullNameIndex] || '').trim()
          : `${firstName} ${lastName}`.trim();
        const departmentName = departmentIndex >= 0 ? (values[departmentIndex] || '').trim() : '';
        const position = positionIndex >= 0 ? (values[positionIndex] || '').trim() : '';
        const importedRole = roleIndex >= 0 ? (values[roleIndex] || '').trim().toLowerCase() : 'requester';
        const role = ['requester', 'approver', 'store_head', 'admin'].includes(importedRole) ? importedRole : 'requester';
        const department = departmentByName.get(normalize(departmentName));

        if (!fullName) { failures.push(`แถว ${i + 1}: กรุณาระบุชื่อพนักงาน`); continue; }
        if (departmentName && !department) {
          failures.push(`แถว ${i + 1} (${fullName}): ไม่พบแผนก "${departmentName}" หรือชื่อแผนกไม่ตรงกับระบบ`);
          continue;
        }

        const employee = {
          first_name: firstName || fullName.split(/\s+/)[0] || '',
          last_name: lastName || fullName.split(/\s+/).slice(1).join(' ') || null,
          full_name: fullName,
          department_id: department?.id || null,
          position: position || null,
          role,
          employee_code: stableCode(`${i}|${normalize(fullName)}|${normalize(departmentName)}|${normalize(position)}`),
          is_active: true,
        };
        try {
          const { error } = await supabase.from('employee_directory').upsert(employee, { onConflict: 'employee_code' });
          if (error) throw error;
          successCount++;
        } catch (err) {
          failures.push(`แถว ${i + 1} (${fullName}): ${err.message || 'บันทึกทะเบียนพนักงานไม่สำเร็จ'}`);
        }
      }

      setBulkEmployeeStatus(
        `เพิ่มสำเร็จ ${successCount} รายการ${failures.length ? ` · ไม่สำเร็จ ${failures.length} รายการ\n${failures.slice(0, 15).join('\n')}` : ''}`
      );
      setBulkEmployeeFile(null);
      event.target.reset();
      await loadEmployeeDirectory();
    } catch (err) {
      setBulkEmployeeStatus(err.message || 'อ่านไฟล์ไม่สำเร็จ');
    } finally {
      setBulkEmployeeBusy(false);
    }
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

        <main className="dashboard">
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
          {activePage === 'parts' && (
            <>
              <PageHeading page="parts" title="รายการสินค้า" onNavigate={openPage} />

              <section className="parts-panel">
                <div className="parts-heading">
                  <div>
                    <h3>รายการสินค้า</h3>
                    <p>
                      เลือกประเภทหลัก แล้วเลือกรายการสินค้าที่ต้องการ
                    </p>
                  </div>

                  <button
                    type="button"
                    className="refresh-button"
                    onClick={handleRefresh}
                    disabled={
                      partsLoading || productOptionsLoading
                    }
                  >
                    {partsLoading || productOptionsLoading
                      ? 'กำลังโหลด...'
                      : 'รีเฟรช'}
                  </button>
                </div>

                <div className="parts-filters">
                  <label htmlFor="part-category-select">
                    1. เลือกประเภทหลัก
                  </label>

                  <select
                    id="part-category-select"
                    className="search-input"
                    value={selectedCategory}
                    disabled={categoriesLoading}
                    onChange={handleCategoryChange}
                  >
                    <option value="">
                      {categoriesLoading
                        ? 'กำลังโหลดประเภทหลัก...'
                        : '-- แสดงสินค้าทุกประเภท --'}
                    </option>

                    {categories.map((category) => (
                      <option
                        key={category.category_code}
                        value={category.category_code}
                      >
                        {category.category_code}
                      </option>
                    ))}
                  </select>

                  <label htmlFor="part-product-select">
                    2. เลือกรายการสินค้า
                  </label>

                  <select
                    id="part-product-select"
                    className="search-input"
                    value={selectedPartId}
                    disabled={
                      !selectedCategory || productOptionsLoading
                    }
                    onChange={handleProductChange}
                  >
                    <option value="">
                      {!selectedCategory
                        ? 'กรุณาเลือกประเภทหลักก่อน'
                        : productOptionsLoading
                          ? 'กำลังโหลดรายการสินค้า...'
                          : '-- แสดงสินค้าทั้งหมดในประเภทนี้ --'}
                    </option>

                    {productOptions.map((part) => (
                      <option key={part.id} value={part.id}>
                        {part.part_code} - {part.part_name}
                      </option>
                    ))}
                  </select>

                  <label htmlFor="part-search">
                    3. ค้นหารหัสหรือชื่อสินค้า
                  </label>

                  <PartSearchBox
                    id="part-search"
                    parts={allActiveParts}
                    value={search}
                    onChange={(text) => {
                      setSearch(text);
                      setPage(0);
                    }}
                    onPick={handlePartPick}
                  />

                  {selectedCategory && (
                    <p className="description">
                      ประเภทหลัก:{' '}
                      <strong>{selectedCategory}</strong>
                      {' · '}พบสินค้า{' '}
                      {productOptions.length.toLocaleString('th-TH')}{' '}
                      รายการ
                    </p>
                  )}
                </div>

                {error && (
                  <p className="error-message">{error}</p>
                )}

                {message && <p className="message">{message}</p>}
                {stockError && <p className="error-message">{stockError}</p>}

                {partsLoading ? (
                  <p className="empty-state">
                    กำลังโหลดรายการสินค้า...
                  </p>
                ) : (
                  <>
                    <div className="table-wrap table-wrap-sticky">
                      <table className="parts-table">
                        <thead>
                          <tr>
                            <th>ลำดับ</th>
                            <th>รหัสสินค้า</th>
                            <th>รายละเอียดวัสดุ</th>
                            <th>หน่วยนับ</th>
                            <th>คงเหลือ</th>
                          </tr>
                        </thead>

                        <tbody>
                          {parts.map((part, index) => (
                            <tr key={part.id}>
                              <td>
                                {page * PAGE_SIZE + index + 1}
                              </td>
                              <td>{part.part_code}</td>
                              <td>{part.part_name}</td>
                              <td>{part.unit || '-'}</td>
                              <td
                                style={{
                                  fontWeight: 700,
                                  color: (stockMap[part.id]?.onHand ?? 0) <= 0 ? '#b91c1c' : undefined,
                                }}
                              >
                                {(stockMap[part.id]?.onHand ?? 0).toLocaleString('th-TH', {
                                  maximumFractionDigits: 2,
                                })}
                              </td>
                            </tr>
                          ))}

                          {!error && parts.length === 0 && (
                            <tr>
                              <td
                                colSpan="5"
                                className="empty-state"
                              >
                                ไม่พบรายการสินค้า
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="pagination">
                      <p className="table-footer">
                        แสดง {firstRecord}-{lastRecord} จาก{' '}
                        {totalCount} รายการ
                      </p>

                      <div className="pagination-buttons">
                        <button
                          type="button"
                          className="refresh-button"
                          onClick={() =>
                            setPage((current) =>
                              Math.max(0, current - 1)
                            )
                          }
                          disabled={page === 0 || partsLoading}
                        >
                          ก่อนหน้า
                        </button>

                        <span>
                          หน้า {totalPages === 0 ? 0 : page + 1} /{' '}
                          {totalPages}
                        </span>

                        <button
                          type="button"
                          className="refresh-button"
                          onClick={() =>
                            setPage((current) =>
                              Math.min(
                                Math.max(0, totalPages - 1),
                                current + 1
                              )
                            )
                          }
                          disabled={
                            page + 1 >= totalPages || partsLoading
                          }
                        >
                          ถัดไป
                        </button>
                      </div>
                    </div>
                  </>
                )}

              </section>
            </>
          )}

          {/* จัดการแผนก */}
          {activePage === 'departments' && isAdmin && (
            <>
              <PageHeading page="departments" title={PAGE_TITLES.departments} onNavigate={openPage} />

              <section className="parts-panel">
                <div className="parts-heading">
                  <div>
                    <h3>จัดการแผนก</h3>
                  </div>

                  <button
                    type="button"
                    className="refresh-button"
                    onClick={handleDepartmentRefresh}
                    disabled={
                      departmentLoading || departmentSavingEdit
                    }
                  >
                    {departmentLoading
                      ? 'กำลังโหลด...'
                      : 'รีเฟรชแผนก'}
                  </button>
                </div>

                <form
                  onSubmit={handleAddDepartment}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <label
                    htmlFor="department-name"
                    style={{ margin: 0, whiteSpace: 'nowrap' }}
                  >
                    ชื่อแผนก
                  </label>

                  <input
                    id="department-name"
                    className="search-input"
                    style={{ flex: '1 1 240px', width: 'auto', margin: 0 }}
                    value={departmentName}
                    onChange={(event) =>
                      setDepartmentName(event.target.value)
                    }
                    placeholder="กรอกชื่อแผนก"
                    maxLength={150}
                    required
                  />

                  <button
                    type="submit"
                    className="refresh-button"
                    disabled={departmentSubmitting}
                  >
                    {departmentSubmitting
                      ? 'กำลังเพิ่ม...'
                      : 'เพิ่มแผนก'}
                  </button>
                </form>

                {departmentMessage && (
                  <p className="message">{departmentMessage}</p>
                )}

                {departmentError && (
                  <p className="error-message">
                    {departmentError}
                  </p>
                )}

                {departmentLoading ? (
                  <p className="empty-state">
                    กำลังโหลดแผนก...
                  </p>
                ) : (
                  <div className="table-wrap">
                    <table className="parts-table">
                      <thead>
                        <tr>
                          <th>ชื่อแผนก</th>
                          <th>สถานะ</th>
                          <th>จัดการ</th>
                        </tr>
                      </thead>

                      <tbody>
                        {departments.map((department) => {
                          const editing =
                            departmentEditingId === department.id;

                          const deactivating =
                            departmentDeactivatingId === department.id;

                          return (
                            <tr key={department.id}>
                              <td>
                                {editing ? (
                                  <input
                                    className="search-input inline-edit-input"
                                    value={departmentEditForm.name}
                                    onChange={(event) =>
                                      setDepartmentEditForm(
                                        (current) => ({
                                          ...current,
                                          name: event.target.value,
                                        })
                                      )
                                    }
                                    maxLength={150}
                                    aria-label="ชื่อแผนก"
                                  />
                                ) : (
                                  department.name
                                )}
                              </td>

                              <td>
                                {department.is_active
                                  ? 'เปิดใช้งาน'
                                  : 'ปิดใช้งาน'}
                              </td>

                              <td className="action-cell">
                                {editing ? (
                                  <>
                                    <button
                                      type="button"
                                      className="btn btn-primary"
                                      onClick={
                                        handleSaveDepartmentEdit
                                      }
                                      disabled={departmentSavingEdit}
                                    >
                                      {departmentSavingEdit
                                        ? 'กำลังบันทึก...'
                                        : 'บันทึก'}
                                    </button>

                                    <button
                                      type="button"
                                      className="btn btn-neutral"
                                      onClick={cancelDepartmentEdit}
                                      disabled={departmentSavingEdit}
                                    >
                                      ยกเลิก
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      className="refresh-button"
                                      onClick={() =>
                                        startDepartmentEdit(
                                          department
                                        )
                                      }
                                      disabled={
                                        departmentSavingEdit ||
                                        deactivating
                                      }
                                    >
                                      แก้ไข
                                    </button>

                                    {department.is_active ? (
                                      <button
                                        type="button"
                                        className="danger-button"
                                        onClick={() =>
                                          handleDeactivateDepartment(
                                            department
                                          )
                                        }
                                        disabled={
                                          deactivating ||
                                          departmentSavingEdit
                                        }
                                      >
                                        {deactivating
                                          ? 'กำลังดำเนินการ...'
                                          : 'ปิดใช้งาน'}
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        className="refresh-button"
                                        onClick={() =>
                                          handleActivateDepartment(
                                            department
                                          )
                                        }
                                        disabled={
                                          deactivating ||
                                          departmentSavingEdit
                                        }
                                      >
                                        {deactivating
                                          ? 'กำลังดำเนินการ...'
                                          : 'เปิดใช้งาน'}
                                      </button>
                                    )}
                                  </>
                                )}
                              </td>
                            </tr>
                          );
                        })}

                        {departments.length === 0 &&
                          !departmentError && (
                            <tr>
                              <td
                                colSpan="3"
                                className="empty-state"
                              >
                                ยังไม่มีข้อมูลแผนก
                              </td>
                            </tr>
                          )}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          {/* เชิญพนักงาน */}
          {activePage === 'invite' && isAdmin && (
            <>
              <PageHeading page="invite" title={PAGE_TITLES.invite} onNavigate={openPage} />

              <section className="parts-panel">
                <h3>เชิญพนักงาน</h3>

                <form className="invite-form" onSubmit={handleInviteEmployee}>
                  <style>{`
                    .invite-form {
                      display: grid;
                      grid-template-columns: minmax(130px, 240px) minmax(0, 1fr);
                      align-items: center;
                      gap: 14px 20px;
                      margin-top: 18px;
                      max-width: 820px;
                    }
                    .invite-form label {
                      margin: 0;
                      font-weight: 600;
                      color: #334155;
                      text-align: left;
                    }
                    .invite-form .search-input {
                      margin: 0;
                      background: #fff;
                      color: #0f172a;
                      border: 1px solid #cbd5e1;
                    }
                    .invite-form .search-input:focus {
                      outline: none;
                      border-color: #2f5d8f;
                      box-shadow: 0 0 0 3px #2f5d8f22;
                    }
                    .invite-form button[type="submit"] {
                      grid-column: 2;
                      justify-self: start;
                    }
                    @media (max-width: 600px) {
                      .invite-form { grid-template-columns: minmax(0, 1fr); gap: 6px; }
                      .invite-form label { margin-top: 8px; }
                      .invite-form button[type="submit"] { grid-column: 1; }
                    }
                  `}</style>
                  <label htmlFor="invite-username">Username สำหรับเข้าสู่ระบบ</label>
                  <input id="invite-username" type="text" className="search-input" autoComplete="off" minLength={3} maxLength={40} required placeholder="เช่น somchai.j" value={inviteUsername} onChange={(event) => setInviteUsername(event.target.value)} />

                  <label htmlFor="invite-full-name">
                    ชื่อ–นามสกุล
                  </label>

                  <input
                    id="invite-full-name"
                    className="search-input"
                    value={inviteFullName}
                    onChange={(event) =>
                      setInviteFullName(event.target.value)
                    }
                    maxLength={150}
                    required
                  />

                  <label htmlFor="invite-department">แผนก</label>

                  <select
                    id="invite-department"
                    className="search-input"
                    multiple
                    value={inviteDepartmentIds}
                    onChange={(event) =>
                      setInviteDepartmentIds(Array.from(event.target.selectedOptions, (option) => option.value))
                    }
                    required
                    style={{ minHeight: 110 }}
                  >
                    {departments
                      .filter((department) => department.is_active)
                      .map((department) => (
                        <option key={department.id} value={department.id}>
                          {department.name}
                        </option>
                      ))}
                  </select>
                  <small className="description">เลือกได้มากกว่า 1 แผนก (กด Ctrl ค้างไว้เพื่อเลือกหลายรายการ)</small>

                  <label htmlFor="invite-role">
                    บทบาทผู้ใช้งาน
                  </label>

                  <select
                    id="invite-role"
                    className="search-input"
                    value={inviteRole}
                    onChange={(event) =>
                      setInviteRole(event.target.value)
                    }
                    required
                  >
                    <option value="requester">ผู้รับของหรือคืนของ</option>
                    <option value="approver">ผู้อนุมัติใบเบิก</option>
                    <option value="store_head">ผู้อนุมัติจ่ายของหรือรับคืน</option>
                  </select>

                  <label htmlFor="invite-password">
                    รหัสผ่านเริ่มต้น
                  </label>

                  <div>
                    <input
                      id="invite-password"
                      type="password"
                      className="search-input"
                      autoComplete="off"
                      placeholder="กำหนดรหัสผ่าน 8-72 ตัวอักษร"
                      value={invitePassword}
                      onChange={(event) =>
                        setInvitePassword(event.target.value)
                      }
                      minLength={8}
                      maxLength={72}
                      required
                    />
                    <small className="description">
                      กำหนดรหัสผ่านสำหรับบัญชีใหม่ (8-72 ตัวอักษร) พนักงานเข้าสู่ระบบด้วย Username นี้
                    </small>
                  </div>

                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={
                      inviteSubmitting || departmentLoading
                    }
                  >
                    {inviteSubmitting
                      ? 'กำลังดำเนินการ...'
                      : 'สร้างบัญชีพนักงาน'}
                  </button>
                </form>

                <div className="invite-bulk-panel" style={{ marginTop: 28, padding: 18, border: '1px solid #dbe3ee', borderRadius: 12, maxWidth: 820 }}>
                  <h4 style={{ marginTop: 0 }}>เพิ่มพนักงานหลายคนพร้อมกัน</h4>
                  <p className="description">
                    กรอกข้อมูลแยกเป็นรายคนในไฟล์ตัวอย่าง โดยกำหนดชื่อ นามสกุล แผนก ตำแหน่ง และบทบาทได้แตกต่างกันในแต่ละแถว
                    ระบบจะสร้างแผนกที่ยังไม่มีให้อัตโนมัติ และนำเข้าบทบาทเพื่อใช้จัดสายบังคับบัญชา
                  </p>
                  <form onSubmit={handleBulkInviteEmployees}>
                    <input
                      type="file"
                      accept=".csv,text/csv"
                      onChange={(event) => setBulkEmployeeFile(event.target.files?.[0] || null)}
                      disabled={bulkEmployeeBusy}
                    />
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
                      <button type="submit" className="refresh-button" disabled={bulkEmployeeBusy || !bulkEmployeeFile}>
                        {bulkEmployeeBusy ? 'กำลังเพิ่มรายชื่อ...' : 'นำเข้าพนักงานจาก CSV'}
                      </button>
                      <button type="button" className="secondary-button" onClick={() => {
                        const csv = [
                          'first_name,last_name,department,position',
                          'สมชาย,ใจดี,คลังสินค้า,เจ้าหน้าที่คลัง',
                          'สมหญิง,รักงาน,บัญชี,,',
                          'วิชัย,ตั้งใจ,คลังสินค้า,หัวหน้าสโตร์',
                        ].join('\r\n');
                        // UTF-8 BOM เป็น byte จริง เพื่อให้ Excel เปิดภาษาไทยได้ถูกต้อง
                        const utf8Bom = new Uint8Array([0xEF, 0xBB, 0xBF]);
                        const blob = new Blob([utf8Bom, csv], { type: 'text/csv;charset=utf-8;' });
                        const url = URL.createObjectURL(blob);
                        const link = document.createElement('a');
                        link.href = url;
                        link.download = 'employee-import-template.csv';
                        document.body.appendChild(link);
                        link.click();
                        link.remove();
                        URL.revokeObjectURL(url);
                      }}>ดาวน์โหลดไฟล์ตัวอย่าง CSV</button>
                    </div>
                  </form>
                  <small className="description" style={{ display: 'block', marginTop: 10 }}>
                    นำเข้าเป็นทะเบียนพนักงานแยกจากบัญชีเข้าสู่ระบบ ไม่สร้างบัญชี Login;
                    นามสกุลและตำแหน่งเว้นว่างได้ ระบบจะสร้างแผนกจากไฟล์ให้อัตโนมัติ และใช้บทบาท requester/approver จัดสายบังคับบัญชา
                  </small>
                  {bulkEmployeeStatus && <p className="message" style={{ whiteSpace: 'pre-wrap' }}>{bulkEmployeeStatus}</p>}
                </div>

                <div className="parts-panel" style={{ marginTop: 22 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <h3 style={{ margin: 0 }}>ทะเบียนพนักงานทั้งหมด ({employeeDirectory.length} คน)</h3>
                    <button type="button" className="secondary-button" onClick={loadEmployeeDirectory} disabled={employeeDirectoryLoading}>
                      {employeeDirectoryLoading ? 'กำลังโหลด...' : 'รีเฟรชรายชื่อ'}
                    </button>
                  </div>
                  {employeeDirectoryError && <p className="error-message">{employeeDirectoryError}</p>}
                  {employeeDirectoryLoading ? <p className="description">กำลังโหลดทะเบียนพนักงาน...</p> : (
                    <div style={{ overflowX: 'auto', marginTop: 14 }}>
                      <table className="data-table" style={{ width: '100%' }}>
                        <thead><tr><th>ลำดับ</th><th>ชื่อ-นามสกุล</th><th>แผนก</th><th>ตำแหน่ง</th><th>บทบาท</th><th>สถานะ</th></tr></thead>
                        <tbody>
                          {employeeDirectory.map((employee, index) => {
                            const department = departments.find((item) => String(item.id) === String(employee.department_id));
                            return <tr key={employee.id}>
                              <td>{index + 1}</td>
                              <td>{employee.full_name || `${employee.first_name || ''} ${employee.last_name || ''}`.trim()}</td>
                              <td>{department?.name || '-'}</td>
                              <td>{employee.position || '-'}</td>
                              <td>{({ requester: 'ผู้ขอเบิก', approver: 'หัวหน้า/ผู้อนุมัติ', store_head: 'หัวหน้าคลัง', admin: 'ผู้ดูแลระบบ' }[employee.role] || 'ผู้ขอเบิก')}</td>
                              <td>{employee.is_active ? 'ปฏิบัติงาน' : 'ไม่ปฏิบัติงาน'}</td>
                            </tr>;
                          })}
                          {!employeeDirectory.length && <tr><td colSpan="6" className="empty-state">ยังไม่มีรายชื่อพนักงานในทะเบียน</td></tr>}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {inviteMessage && (
                  <p className="message">{inviteMessage}</p>
                )}

                {inviteError && (
                  <p className="error-message">{inviteError}</p>
                )}
              </section>
            </>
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
