// ข้อมูลคงที่ของเมนู/หน้า (ชื่อหน้า, กลุ่มสี, ไอคอน, คำอธิบาย, หน้าที่เข้าผ่าน URL ได้)
// แยกออกจาก App.jsx เพื่อให้ทดสอบได้และ App.jsx สั้นลง

// ชื่อบทบาทที่แสดงในเมนูซ้ายล่าง เรียงตามลำดับความสำคัญ
export const ROLE_DISPLAY_LABELS = {
  admin: 'ผู้ดูแลระบบ',
  store_head: 'ผู้อนุมัติจ่ายของหรือรับคืน',
  approver: 'ผู้อนุมัติใบเบิก',
  department_approver: 'ผู้อนุมัติใบเบิก',
  requester: 'ผู้รับของหรือคืนของ',
};
export const ROLE_DISPLAY_ORDER = [
  'admin',
  'store_head',
  'approver',
  'department_approver',
  'requester',
];

// สีประจำกลุ่มเมนูอยู่ใน App.css ที่ [data-group="..."]

// หน้า -> กลุ่มสี + ไอคอนบนแถบหัว
export const PAGE_META = {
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
export const PAGE_SUBTITLES = {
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
export const PAGE_ACTIONS = {
  'admin-users': { label: 'เชิญพนักงาน', to: 'invite', icon: 'plus' },
};

// หน้าที่เข้าถึงได้ผ่าน URL (/<ชื่อหน้า>[/<id>])
export const KNOWN_PAGES = [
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

export const PAGE_TITLES = {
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
