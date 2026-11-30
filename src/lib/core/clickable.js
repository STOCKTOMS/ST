// ทำให้ "กล่อง/แถว" ทั้งใบคลิกได้ (เมาส์ + คีย์บอร์ด Enter/Space) โดยไม่ต้องกดปุ่มเล็กๆ
// ปุ่ม/ลิงก์/ช่องกรอก/ checkbox ที่อยู่ข้างในยังทำงานของมันเองตามเดิม ไม่ถูกแย่งคลิก
const INNER_INTERACTIVE = 'button, a, input, select, textarea, label, [role="button"]';

/**
 * ใช้: <div {...clickable(() => open(id), { label: 'เปิดใบเบิก X', className: 'card' })}>
 * options.role: 'button' (ค่าเริ่มต้น) ใช้ null กับ <tr> เพื่อไม่ทำลาย semantics ของตาราง
 */
export function clickable(onActivate, { disabled = false, label, className = '', role = 'button' } = {}) {
  const run = (event) => {
    if (disabled) return;
    onActivate(event);
  };
  return {
    ...(role ? { role } : {}),
    tabIndex: disabled ? -1 : 0,
    'aria-disabled': disabled || undefined,
    'aria-label': label,
    className: `${className} is-clickable${disabled ? ' is-clickable-disabled' : ''}`.trim(),
    onClick: (event) => {
      const inner = event.target.closest?.(INNER_INTERACTIVE);
      if (inner && inner !== event.currentTarget) return; // คลิกโดนปุ่ม/ช่องกรอกข้างใน ให้มันทำงานเอง
      run(event);
    },
    onKeyDown: (event) => {
      if (event.target !== event.currentTarget) return; // กำลังพิมพ์ในช่องกรอกข้างใน ห้ามแย่ง
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        run(event);
      }
    },
  };
}
