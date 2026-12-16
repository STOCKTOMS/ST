import Icon from './Icon.jsx';
import { PAGE_META, PAGE_ACTIONS, PAGE_SUBTITLES } from '../../lib/core/pageMeta.js';

export function PageHeading({ title, page, subtitle, onNavigate }) {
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
export function SidebarBadge({ count, label }) {
  if (!count) return null;
  return (
    <span className="sidebar-badge" aria-label={`${label} ${count} รายการ`}>
      {count > 99 ? '99+' : count}
    </span>
  );
}
