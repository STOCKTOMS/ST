import Icon from './Icon.jsx';

// ไอคอนตามประเภทของแจ้งเตือน (ย้ายมาจาก App.jsx)
const NOTIF_ICONS = {
  login: <Icon name="key" size={15} />,
  create: <Icon name="plus" size={15} />,
  update: <Icon name="edit" size={15} />,
  delete: <Icon name="trash" size={15} />,
  info: <Icon name="info" size={15} />,
  admin_watch: <Icon name="bell" size={15} />,
};

/**
 * ปุ่มกระดิ่ง + แผงรายการแจ้งเตือนมุมขวาบน
 * @param notif ค่าที่คืนจาก hooks/useNotifications.js
 * @param openPage (page, refId) => void
 */
export default function NotificationBell({ notif, openPage }) {
  const {
    notifications, unreadCount, newNotifIds, notifOpen, notifRef,
    toggleNotifications, closeNotifications,
  } = notif;

  function openNotificationTarget(item) {
    if (!item?.targetPage) return;
    closeNotifications();
    openPage(item.targetPage, item.refId);
  }

  return (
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
              closeNotifications();
              openPage('notifications');
            }}
          >
            ดูประวัติการแจ้งเตือนทั้งหมด
          </button>
        </div>
      )}
    </div>
  );
}
