import { STATUS_LABELS } from '../../../src/lib/core/constants.js';

// --------------------------------------------------
// วงล้อสถานะใบเบิก (คิดเป็นเปอร์เซ็นต์)
// --------------------------------------------------
const STATUS_CHART_COLORS = {
  draft: '#94a3b8',
  pending_department: '#f59e0b',
  pending_final: '#fb923c',
  pending_approval: '#fbbf24',
  approved: '#22c55e',
  pending_issue: '#3b82f6',
  waiting_stock: '#a16207',
  reserved: '#06b6d4',
  partially_issued: '#8b5cf6',
  issued: '#16a34a',
  partially_returned: '#eab308',
  returned: '#0d9488',
  rejected: '#dc2626',
  cancelled: '#667487',
};

// สถานะที่แสดงในวงล้อ (ใบเบิก + ใบคืนของ)
const DONUT_STATUS_KEYS = [
  'draft',
  'pending_approval',
  'approved',
  'pending_issue',
  'waiting_stock',
  'reserved',
  'partially_issued',
  'issued',
  'partially_returned',
  'returned',
  'rejected',
  'cancelled',
  'return_pending',
  'return_received',
  'return_rejected',
  'return_cancelled',
];

const DONUT_EXTRA_LABELS = {
  return_pending: 'ใบคืนของ: รอคลังตรวจรับ',
  return_received: 'ใบคืนของ: สมบูรณ์',
  return_rejected: 'ใบคืนของ: คลังไม่รับคืน',
  return_cancelled: 'ใบคืนของ: ยกเลิกแล้ว',
};

const DONUT_EXTRA_COLORS = {
  return_pending: '#f97316',
  return_received: '#14b8a6',
  return_rejected: '#e11d48',
  return_cancelled: '#475569',
};

export default function RequestStatusDonut({ counts, loading, variant = 'request' }) {
  const isReturn = variant === 'return';
  const docName = isReturn ? 'ใบคืนของ' : 'ใบเบิก';

  if (loading) {
    return <p className="empty-state">กำลังโหลดสถานะ{docName}...</p>;
  }

  const entries = Object.entries(counts || {})
    .filter(([key, value]) => {
      if (value <= 0) return false;
      // กราฟใบคืนของนับเฉพาะสถานะ return_* / กราฟใบเบิกไม่รวม return_*
      return isReturn
        ? key.startsWith('return_')
        : DONUT_STATUS_KEYS.includes(key) && !key.startsWith('return_');
    })
    .sort((a, b) => b[1] - a[1]);

  const total = entries.reduce((sum, [, value]) => sum + value, 0);

  if (total === 0) {
    return (
      <p className="empty-state">
        ยังไม่มีข้อมูล{docName} หรือบัญชีนี้ไม่มีสิทธิ์อ่านข้อมูล
      </p>
    );
  }

  const arcs = entries.reduce((acc, [key, value]) => {
    const percent = (value / total) * 100;
    const previous = acc[acc.length - 1];
    const offset = previous ? previous.offset + previous.percent : 0;
    acc.push({
      key,
      value,
      percent,
      offset,
      label: (DONUT_EXTRA_LABELS[key] || STATUS_LABELS[key] || key).replace('ใบคืนของ: ', ''),
      color: DONUT_EXTRA_COLORS[key] || STATUS_CHART_COLORS[key] || '#cbd5e1',
    });
    return acc;
  }, []);

  const formatPercent = (value) =>
    value.toLocaleString('th-TH', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });

  // วางป้ายกำกับรอบวงกลม: เส้นนำจากกึ่งกลางส่วนโค้งออกไปด้านนอก
  const CX = 230;
  const CY = 135;
  const R = 62; // รัศมีเส้นกลางของวงแหวน
  const RING = 26; // ความหนาวงแหวน
  const labels = arcs.map((arc) => {
    const angle = ((arc.offset + arc.percent / 2) / 100) * 2 * Math.PI - Math.PI / 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const rIn = R + RING / 2 + 2;
    const rOut = R + RING / 2 + 16;
    return {
      arc,
      side: cos >= 0 ? 'right' : 'left',
      x1: CX + cos * rIn,
      y1: CY + sin * rIn,
      x2: CX + cos * rOut,
      y2: CY + sin * rOut,
    };
  });

  // กันป้ายซ้อนกัน: จัดแต่ละฝั่งให้ห่างกันอย่างน้อย 30 หน่วย
  ['left', 'right'].forEach((side) => {
    const group = labels.filter((item) => item.side === side).sort((a, b) => a.y2 - b.y2);
    for (let i = 1; i < group.length; i += 1) {
      if (group[i].y2 - group[i - 1].y2 < 30) group[i].y2 = group[i - 1].y2 + 30;
    }
  });

  return (
    <div
      className="stock-donut"
      style={{ display: 'flex', justifyContent: 'center', width: '100%' }}
    >
      <svg
        viewBox="0 0 460 270"
        role="img"
        aria-label={`วงล้อสถานะ${docName}`}
        style={{ width: '100%', maxWidth: 520, height: 'auto', display: 'block' }}
      >
        <circle
          cx={CX}
          cy={CY}
          r={R}
          fill="none"
          stroke="#ebeff4"
          strokeWidth={RING}
        />
        {arcs.map((arc) => (
          <circle
            key={arc.key}
            cx={CX}
            cy={CY}
            r={R}
            fill="none"
            stroke={arc.color}
            strokeWidth={RING}
            pathLength="100"
            strokeDasharray={`${arc.percent} ${100 - arc.percent}`}
            strokeDashoffset={-arc.offset}
            transform={`rotate(-90 ${CX} ${CY})`}
          />
        ))}

        <text x={CX} y={CY - 2} textAnchor="middle" fontSize="24" fontWeight="700" fill="#2c3a4b">
          {total.toLocaleString('th-TH')}
        </text>
        <text x={CX} y={CY + 16} textAnchor="middle" fontSize="11" fill="#667487">
          {docName}
        </text>

        {labels.map(({ arc, side, x1, y1, x2, y2 }) => {
          const tx = side === 'right' ? x2 + 20 : x2 - 20;
          const anchor = side === 'right' ? 'start' : 'end';
          return (
            <g key={arc.key}>
              <polyline
                points={`${x1},${y1} ${x2},${y2} ${tx - (side === 'right' ? 4 : -4)},${y2}`}
                fill="none"
                stroke={arc.color}
                strokeWidth="1.4"
              />
              <circle cx={x1} cy={y1} r="2.2" fill={arc.color} />
              <text x={tx} y={y2 - 2} textAnchor={anchor} fontSize="12.5" fontWeight="600" fill="#2c3a4b">
                {arc.label}
              </text>
              <text x={tx} y={y2 + 13} textAnchor={anchor} fontSize="11.5" fill="#667487">
                {arc.value.toLocaleString('th-TH')} ใบ ({formatPercent(arc.percent)}%)
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
