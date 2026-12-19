import Icon from '../../components/common/Icon.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';

const PAGE_SIZE = 50;

const CATEGORY_ICONS = {
  login: <Icon name="key" size={15} />,
  create: <Icon name="plus" size={15} />,
  update: <Icon name="edit" size={15} />,
  delete: <Icon name="trash" size={15} />,
  info: <Icon name="info" size={15} />,
};

const CATEGORY_OPTIONS = [
  { value: 'all', label: 'ทุกประเภท' },
  { value: 'login', label: 'เข้าสู่ระบบ' },
  { value: 'create', label: 'เพิ่มข้อมูล' },
  { value: 'update', label: 'แก้ไข/อัปเดต' },
  { value: 'delete', label: 'ลบข้อมูล' },
];

const ROLE_LABELS = {
  admin: 'ผู้ดูแลระบบ',
  store_head: 'ผู้อนุมัติจ่ายของหรือรับคืน',
  approver: 'ผู้อนุมัติใบเบิก',
  department_approver: 'ผู้อนุมัติใบเบิก (แผนก)',
  requester: 'ผู้รับของหรือคืนของ',
};

const ROLE_ORDER = ['admin', 'store_head', 'approver', 'department_approver', 'requester'];

const ROLE_OPTIONS = [
  { value: 'all', label: 'ทุกบทบาท' },
  ...ROLE_ORDER.filter((role) => role !== 'department_approver').map((role) => ({
    value: role,
    label: ROLE_LABELS[role],
  })),
];

// ชื่อฟังก์ชันในระบบ -> ชื่อภาษาไทย (เพิ่มรายการใหม่ได้ที่นี่)
const ACTION_LABELS = {
  purge_my_stale_drafts: 'ล้างฉบับร่างที่ค้างเก่าของฉัน',
  create_stock_request_draft: 'สร้างฉบับร่างใบเบิกสินค้า',
};

function translateMessage(message) {
  if (!message) return '';

  // รูปแบบ: "ดำเนินการ xxx_yyy สำเร็จ" หรือ "ดำเนินการ xxx_yyy ไม่สำเร็จ"
  return message.replace(
    /ดำเนินการ\s+([a-z0-9_]+)\s+(สำเร็จ|ไม่สำเร็จ)/gi,
    (_, fnName, result) => {
      const label = ACTION_LABELS[fnName];
      return label
        ? `${label}${result}`
        : `ดำเนินการคำสั่งระบบ${result} (${fnName})`;
    }
  );
}

function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';

  return date.toLocaleString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function roleText(roles) {
  if (!roles || roles.length === 0) return '';
  const top = ROLE_ORDER.find((role) => roles.includes(role));
  return ROLE_LABELS[top] || ROLE_LABELS[roles[0]] || roles[0];
}

export default function NotificationHistoryPage({ userId, isAdmin = false }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [scope, setScope] = useState('all'); // all = ทุกคน (เฉพาะ admin) | mine = ของฉัน
  const [roleFilter, setRoleFilter] = useState('all');
  const [reloadKey, setReloadKey] = useState(0);
  const generationRef = useRef(0); // เลขรอบการโหลด: เปลี่ยนตัวกรอง/รีเฟรชแล้ว คำตอบ "โหลดเพิ่ม" ของรอบเก่าต้องถูกทิ้ง

  const showAll = isAdmin && scope === 'all';

  const loadPage = useCallback(
    async (offset) => {
      let query = supabase
        .from('user_notifications')
        .select('id, user_id, message, category, created_at')
        .order('created_at', { ascending: false })
        .order('id')
        .range(offset, offset + PAGE_SIZE - 1);

      if (showAll) {
        // กรองตามบทบาท: หา user_id ของบทบาทนั้นก่อน
        if (roleFilter !== 'all') {
          const { data: roleRows, error: roleError } = await supabase
            .from('user_roles')
            .select('user_id')
            .eq('role', roleFilter);
          if (roleError) throw roleError;
          const ids = [...new Set((roleRows ?? []).map((row) => row.user_id))];
          if (ids.length === 0) return [];
          query = query.in('user_id', ids);
        }
      } else {
        query = query.eq('user_id', userId);
      }

      if (category !== 'all') query = query.eq('category', category);

      const { data, error: loadError } = await query;
      if (loadError) throw loadError;

      const rows = data ?? [];

      // เติมชื่อและบทบาทของคนที่ทำรายการ (ใช้เฉพาะตอน admin ดูของทุกคน)
      if (showAll && rows.length) {
        const userIds = [...new Set(rows.map((row) => row.user_id).filter(Boolean))];
        const [profileResult, roleResult] = await Promise.all([
          supabase.from('profiles').select('user_id, full_name').in('user_id', userIds),
          supabase.from('user_roles').select('user_id, role').in('user_id', userIds),
        ]);

        const profileMap = {};
        (profileResult.data ?? []).forEach((row) => {
          profileMap[row.user_id] = row;
        });
        const roleMap = {};
        (roleResult.data ?? []).forEach((row) => {
          (roleMap[row.user_id] ||= []).push(row.role);
        });

        return rows.map((row) => {
          const profile = profileMap[row.user_id];
          const name = profile?.full_name?.trim() || `ผู้ใช้ ${String(row.user_id).slice(0, 8)}`;
          return {
            ...row,
            _name: name,
            _role: roleText(roleMap[row.user_id]),
          };
        });
      }

      return rows;
    },
    [userId, category, showAll, roleFilter]
  );

  useEffect(() => {
    if (!userId) return undefined;

    let active = true;
    generationRef.current += 1;

    async function load() {
      setLoading(true);
      setLoadingMore(false);
      setError('');

      try {
        const rows = await loadPage(0);
        if (!active) return;
        setItems(rows);
        setHasMore(rows.length === PAGE_SIZE);
      } catch (err) {
        console.error('Load notification history error:', err);
        if (active) {
          setError(
            `โหลดประวัติการแจ้งเตือนไม่สำเร็จ: ${
              err?.message || 'กรุณาตรวจสอบตาราง user_notifications ใน Supabase'
            }`
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    load();

    return () => {
      active = false;
    };
  }, [userId, loadPage, reloadKey]);

  async function handleLoadMore() {
    const generation = generationRef.current;
    setLoadingMore(true);
    setError('');

    try {
      const rows = await loadPage(items.length);
      if (generation !== generationRef.current) return; // ตัวกรองเปลี่ยนระหว่างรอ: ไม่เอาแถวเก่าไปต่อท้ายรายการใหม่
      setItems((current) => [...current, ...rows]);
      setHasMore(rows.length === PAGE_SIZE);
    } catch (err) {
      console.error('Load more notifications error:', err);
      if (generation === generationRef.current) setError(`โหลดเพิ่มไม่สำเร็จ: ${err?.message || ''}`);
    } finally {
      if (generation === generationRef.current) setLoadingMore(false);
    }
  }

  const keyword = search.trim().toLowerCase();
  const visibleItems = keyword
    ? items.filter(
        (item) =>
          translateMessage(item.message).toLowerCase().includes(keyword) ||
          String(item._name || '').toLowerCase().includes(keyword)
      )
    : items;

  return (
    <section className="parts-panel">
      <div className="parts-heading">
        <div>
          <h3>ประวัติการแจ้งเตือน</h3>
          <p className="description">
            {showAll
              ? 'รายการที่ผู้ใช้ทุกบทบาททำในระบบ เช่น เข้าสู่ระบบ เพิ่ม แก้ไข หรือลบข้อมูล'
              : 'รายการสิ่งที่คุณทำในระบบ เช่น เข้าสู่ระบบ เพิ่ม แก้ไข หรือลบข้อมูล'}
          </p>
        </div>

        <button
          type="button"
          className="refresh-button"
          onClick={() => setReloadKey((value) => value + 1)}
        >
          รีเฟรช
        </button>
      </div>

      {error && <p className="error-message">{error}</p>}

      <div className="notif-history-filters">
        <input
          type="search"
          className="search-input"
          placeholder={showAll ? 'ค้นหาในประวัติ หรือชื่อผู้ใช้' : 'ค้นหาในประวัติ'}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />

        {isAdmin && (
          <select
            className="search-input"
            value={scope}
            onChange={(event) => {
              setScope(event.target.value);
              setRoleFilter('all');
            }}
          >
            <option value="all">ของทุกคน</option>
            <option value="mine">เฉพาะของฉัน</option>
          </select>
        )}

        {showAll && (
          <select
            className="search-input"
            value={roleFilter}
            onChange={(event) => setRoleFilter(event.target.value)}
          >
            {ROLE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        )}

        <select
          className="search-input"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
        >
          {CATEGORY_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <p className="empty-state">กำลังโหลดประวัติ...</p>
      ) : visibleItems.length === 0 ? (
        <p className="empty-state">
          {keyword && hasMore
            ? 'ไม่พบในรายการที่โหลดแล้ว ลองกด “โหลดเพิ่ม” เพื่อค้นหาในรายการที่เก่ากว่า'
            : keyword
              ? 'ไม่พบรายการที่ตรงกับคำค้นหา'
              : 'ยังไม่มีประวัติการแจ้งเตือน'}
        </p>
      ) : (
        <div className="table-wrap table-wrap-sticky">
          <table className="parts-table stack-table">
            <thead>
              <tr>
                <th style={{ whiteSpace: 'nowrap' }}>วันเวลา</th>
                {showAll && <th style={{ whiteSpace: 'nowrap' }}>ผู้ทำรายการ</th>}
                <th>รายการ</th>
              </tr>
            </thead>
            <tbody>
              {visibleItems.map((item) => (
                <tr key={item.id}>
                  <td data-label="วันเวลา" style={{ whiteSpace: 'nowrap' }}>
                    {formatDateTime(item.created_at)}
                  </td>
                  {showAll && (
                    <td data-label="ผู้ทำรายการ" style={{ whiteSpace: 'nowrap' }}>
                      <div>
                        <strong>{item._name}</strong>
                        {item._role && (
                          <div style={{ color: '#667487', fontSize: 12 }}>{item._role}</div>
                        )}
                      </div>
                    </td>
                  )}
                  <td data-label="รายการ">
                    <span>
                      {CATEGORY_ICONS[item.category] || CATEGORY_ICONS.info}{' '}
                      {translateMessage(item.message)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {hasMore && !loading && (
        <div className="action-buttons">
          <button
            type="button"
            className="refresh-button"
            onClick={handleLoadMore}
            disabled={loadingMore}
          >
            {loadingMore ? 'กำลังโหลด...' : 'โหลดเพิ่ม'}
          </button>
        </div>
      )}
    </section>
  );
}
