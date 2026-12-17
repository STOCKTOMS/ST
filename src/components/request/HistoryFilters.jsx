/**
 * ชิ้นส่วนตัวกรองของหน้าประวัติใบเบิก/ใบคืนของ (แสดงผลล้วน รับค่าและตัวจัดการผ่าน props)
 */

/** แท็บสลับ "ประวัติใบเบิก" / "ประวัติใบคืนของ" พร้อมจำนวน */
export function HistoryTabs({ tab, requestCount, returnCount, onChange }) {
  const tabs = [
    ['requests', 'ประวัติใบเบิก', requestCount],
    ['returns', 'ประวัติใบคืนของ', returnCount],
  ];
  return (
    <div className="rq-tabs" role="tablist">
      {tabs.map(([key, label, count]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={tab === key}
          className={`rq-tab ${tab === key ? 'on' : ''}`}
          onClick={() => onChange(key)}
        >
          {label}<span>{count.toLocaleString('th-TH')}</span>
        </button>
      ))}
    </div>
  );
}

/** แถบกรองตามขั้น: "ทั้งหมด" + แต่ละขั้น กดขั้นเดิมซ้ำ = ล้างตัวกรอง */
export function StageTabs({ total, stages, counts, value, onChange }) {
  return (
    <div className="rq-stages">
      <button type="button" className={`rq-stage ${value === 'all' ? 'on' : ''}`} onClick={() => onChange('all')}>
        <b>{total}</b><span>ทั้งหมด</span>
      </button>
      {stages.map((stage) => (
        <button
          key={stage.key}
          type="button"
          className={`rq-stage ${value === stage.key ? 'on' : ''}`}
          onClick={() => onChange(value === stage.key ? 'all' : stage.key)}
        >
          <b>{counts[stage.key] || 0}</b><span>{stage.label}</span>
        </button>
      ))}
    </div>
  );
}

/** ช่องค้นหา + เลือกสถานะ (ใช้ร่วมกันทั้งใบเบิกและใบคืนของ) */
export function ListToolbar({
  searchLabel,
  searchPlaceholder,
  search,
  onSearch,
  status,
  onStatus,
  statusOptions,
  statusLabels,
}) {
  return (
    <div className="request-list-toolbar">
      <label className="request-list-label">
        {searchLabel}
        <input
          type="search"
          className="request-list-input"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
          placeholder={searchPlaceholder}
        />
      </label>

      <label className="request-list-label">
        กรองตามสถานะ
        <select
          className="request-list-input"
          value={status}
          onChange={(event) => onStatus(event.target.value)}
        >
          <option value="all">ทุกสถานะ</option>
          {statusOptions.map((option) => (
            <option key={option} value={option}>
              {statusLabels[option] || option}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** แถบ "พบ X <หน่วยเอกสาร> / ทั้งหมด Y ใบ" */
export function CountBar({ found, total, noun }) {
  return (
    <div className="request-list-count">
      <span>
        พบ <strong>{found.toLocaleString('th-TH')}</strong> {noun}
      </span>
      <span>
        ทั้งหมด {total.toLocaleString('th-TH')} ใบ
      </span>
    </div>
  );
}
