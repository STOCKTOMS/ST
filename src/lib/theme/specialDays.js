/**
 * วันสำคัญและธีมของแถบต้อนรับหน้า Dashboard
 *
 * getSpecialDay(date) คืนค่า
 *   { kind: 'today', day }              วันนี้ตรงกับวันสำคัญ (แสดงธีมเต็ม)
 *   { kind: 'soon', day, daysLeft }     อีก 1-SOON_DAYS วันจะถึงวันสำคัญ (แสดงป้ายนับถอยหลัง)
 *   { kind: 'none' }                    ไม่มี (ใช้แถบสีปกติ)
 *
 * วันที่คงที่ใส่ด้วย fixed(เดือน, วัน) ส่วนวันตามจันทรคติเปลี่ยนทุกปี ใส่เป็นรายปีใน lunar({...})
 * ความครอบคลุมของตารางจันทรคติ (ปี ค.ศ.):
 *   ตรุษจีน 2026-2030 | ลอยกระทง 2026-2030 | มาฆบูชา วิสาขบูชา อาสาฬหบูชา 2026-2028
 * ปีที่ไม่มีในตารางจะไม่แสดงธีมของวันนั้น (ระบบไม่พัง) วันพระใหญ่ปี 2029 เป็นต้นไปให้เพิ่มเมื่อมีปฏิทินทางการ
 * ตรวจกับปฏิทินวันหยุดราชการ/ปฏิทินจันทรคติไทยก่อนใส่ (วันที่ตามจันทรคติอาจต่างจากวันเพ็ญทางดาราศาสตร์ 1 วัน)
 */
export const SOON_DAYS = 7;

const day = (y, m, d) => new Date(y, m - 1, d);

// วันที่คงที่ทุกปี (ช่วงข้ามปีได้ เช่น ปีใหม่)
const fixed = (m, d, m2 = m, d2 = d, yearShift = 0) => (y) => [day(y, m, d), day(y + yearShift, m2, d2)];

// วันที่ตามจันทรคติ: ใส่เป็นรายปี (ค.ศ.) ปีที่ไม่มีในตารางจะไม่แสดงธีม
const lunar = (table) => (y) => (table[y] ? [day(y, ...table[y]), day(y, ...table[y])] : null);

// วันเด็กแห่งชาติ = วันเสาร์ที่สองของเดือนมกราคม
const childrenDay = (y) => {
  const firstDow = day(y, 1, 1).getDay(); // 0 = อาทิตย์
  const firstSat = 1 + ((6 - firstDow + 7) % 7);
  const d = firstSat + 7;
  return [day(y, 1, d), day(y, 1, d)];
};

/**
 * ธีมแต่ละวัน: from/to = สีไล่ระดับของแถบ, emoji = [ตัวใหญ่, ตัวตกแต่ง 1, 2, 3]
 * mood: 'calm' = วันสงบ/ไว้อาลัย (แสดงอีโมจิตัวเดียว ไม่ตกแต่งเยอะ)
 * ลำดับในตารางคือลำดับความสำคัญเมื่อวันซ้อนกัน (ตัวบนก่อน)
 */
export const SPECIAL_DAYS = [
  {
    key: 'mourning',
    name: 'วันนวมินทรมหาราช',
    line: 'น้อมรำลึกในพระมหากรุณาธิคุณ',
    from: '#111827',
    to: '#4b5563',
    emoji: ['🕯️'],
    mood: 'calm',
    on: fixed(10, 13),
  },
  {
    key: 'newyear',
    name: 'เทศกาลปีใหม่',
    line: 'สุขสันต์วันปีใหม่',
    from: '#1f2a44',
    to: '#5b4a8a',
    emoji: ['🎆', '✨', '🎉', '⭐'],
    on: fixed(12, 31, 1, 7, 1), // 31 ธ.ค. ถึง 7 ม.ค. (สัปดาห์แรกของเดือนมกราคม)
  },
  {
    key: 'children',
    name: 'วันเด็กแห่งชาติ',
    line: 'สุขสันต์วันเด็ก',
    from: '#6d28d9',
    to: '#ec4899',
    emoji: ['🎈', '⭐', '🎁', '🎈'],
    on: childrenDay,
  },
  {
    key: 'chinese-new-year',
    name: 'วันตรุษจีน',
    line: 'สวัสดีปีใหม่จีน ซินเจียยู่อี่',
    from: '#b91c1c',
    to: '#f59e0b',
    emoji: ['🧧', '🏮', '✨', '🏮'],
    on: lunar({ 2026: [2, 17], 2027: [2, 6], 2028: [1, 26], 2029: [2, 13], 2030: [2, 3] }),
  },
  {
    key: 'valentine',
    name: 'วันวาเลนไทน์',
    line: 'สุขสันต์วันแห่งความรัก',
    from: '#be185d',
    to: '#f472b6',
    emoji: ['💝', '💖', '🌹', '💗'],
    on: fixed(2, 14),
  },
  {
    key: 'makha',
    name: 'วันมาฆบูชา',
    line: 'วันธรรมสวนะสำคัญ',
    from: '#6b4f1d',
    to: '#b8860b',
    emoji: ['🪷'],
    mood: 'calm',
    on: lunar({ 2026: [3, 3], 2027: [2, 21], 2028: [2, 10] }),
  },
  {
    key: 'songkran',
    name: 'วันสงกรานต์',
    line: 'สุขสันต์วันสงกรานต์',
    from: '#0e7490',
    to: '#22d3ee',
    emoji: ['💦', '💧', '🌼', '💧'],
    on: fixed(4, 13, 4, 15),
  },
  {
    key: 'labour',
    name: 'วันแรงงานแห่งชาติ',
    line: 'ขอบคุณทุกแรงกายแรงใจ',
    from: '#1e3a8a',
    to: '#2563eb',
    emoji: ['🛠️', '⚙️', '⭐', '⚙️'],
    on: fixed(5, 1),
  },
  {
    key: 'visakha',
    name: 'วันวิสาขบูชา',
    line: 'วันธรรมสวนะสำคัญ',
    from: '#6b4f1d',
    to: '#b8860b',
    emoji: ['🪷'],
    mood: 'calm',
    on: lunar({ 2026: [5, 31], 2027: [5, 20], 2028: [5, 8] }),
  },
  {
    key: 'asanha',
    name: 'วันอาสาฬหบูชา',
    line: 'วันธรรมสวนะสำคัญ',
    from: '#6b4f1d',
    to: '#b8860b',
    emoji: ['🪷'],
    mood: 'calm',
    on: lunar({ 2026: [7, 29], 2027: [7, 18], 2028: [7, 6] }),
  },
  {
    key: 'mothers',
    name: 'วันแม่แห่งชาติ',
    line: 'สุขสันต์วันแม่',
    from: '#2f6fb0',
    to: '#60a5fa',
    emoji: ['🌼', '🤍', '🌼', '🤍'],
    on: fixed(8, 12),
  },
  {
    key: 'chulalongkorn',
    name: 'วันปิยมหาราช',
    line: 'น้อมรำลึกพระมหากรุณาธิคุณ',
    from: '#be185d',
    to: '#ec4899',
    emoji: ['🌸'],
    mood: 'calm',
    on: fixed(10, 23),
  },
  {
    key: 'halloween',
    name: 'วันฮาโลวีน',
    line: 'ฮาโลวีนนี้ระวังผีหลอก',
    from: '#2b1b3d',
    to: '#9a3412',
    emoji: ['👻', '🎃', '🦇', '🎃'],
    on: fixed(10, 31),
  },
  {
    key: 'loy-krathong',
    name: 'วันลอยกระทง',
    line: 'สุขสันต์วันลอยกระทง',
    from: '#1e1b4b',
    to: '#4338ca',
    emoji: ['🪔', '🌕', '✨', '🪷'],
    on: lunar({ 2026: [11, 24], 2027: [11, 13], 2028: [11, 1], 2029: [11, 20], 2030: [11, 9] }),
  },
  {
    key: 'fathers',
    name: 'วันพ่อแห่งชาติ',
    line: 'สุขสันต์วันพ่อ',
    from: '#92400e',
    to: '#d97706',
    emoji: ['💛', '🌻', '💛', '🌻'],
    on: fixed(12, 5),
  },
  {
    key: 'constitution',
    name: 'วันรัฐธรรมนูญ',
    line: 'วันหยุดราชการ',
    from: '#1e3a8a',
    to: '#b91c1c',
    emoji: ['📜'],
    mood: 'calm',
    on: fixed(12, 10),
  },
  {
    key: 'christmas',
    name: 'เทศกาลคริสต์มาส',
    line: 'Merry Christmas',
    from: '#14532d',
    to: '#b91c1c',
    emoji: ['🎄', '❄️', '🎁', '⭐'],
    on: fixed(12, 1, 12, 31), // ทั้งเดือนธันวาคม (วันพ่อ/รัฐธรรมนูญ/ปีใหม่ มาก่อนตามลำดับในตาราง จึงใช้ธีมของวันนั้นแทน)
  },
];

const DAY_MS = 24 * 60 * 60 * 1000;

export function getSpecialDay(date = new Date()) {
  const today = day(date.getFullYear(), date.getMonth() + 1, date.getDate());
  const years = [today.getFullYear() - 1, today.getFullYear(), today.getFullYear() + 1];

  let upcoming = null;
  for (const def of SPECIAL_DAYS) {
    for (const year of years) {
      const range = def.on(year);
      if (!range) continue;
      const [start, end] = range;
      if (start <= today && today <= end) return { kind: 'today', day: def };
      const daysLeft = Math.round((start - today) / DAY_MS);
      if (daysLeft >= 1 && daysLeft <= SOON_DAYS && (!upcoming || daysLeft < upcoming.daysLeft)) {
        upcoming = { kind: 'soon', day: def, daysLeft };
      }
    }
  }
  return upcoming || { kind: 'none' };
}

/** อ่านวันที่ทดสอบจาก URL เช่น /?previewDate=2026-12-25 (ใช้ดูธีมล่วงหน้า) */
export function readPreviewDate() {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get('previewDate');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
  const [y, m, d] = value.split('-').map(Number);
  return day(y, m, d);
}
