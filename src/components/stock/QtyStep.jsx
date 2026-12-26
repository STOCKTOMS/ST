// ปุ่ม − / + ปรับจำนวนบนมือถือ (จอคอมซ่อนด้วย CSS) ค่าเป็นข้อความเหมือนช่องกรอก
export default function QtyStep({ value, onChange, disabled, max = Infinity }) {
  const current = Number(value) || 0;
  const step = (delta) => {
    const next = Math.min(max, Math.max(0, Math.round((current + delta) * 1000) / 1000));
    onChange(next ? String(next) : '');
  };
  return (
    <div className="qty-step">
      <button type="button" aria-label="ลดจำนวน" disabled={disabled || current <= 0} onClick={() => step(-1)}>−</button>
      <button type="button" aria-label="เพิ่มจำนวน" disabled={disabled || current >= max} onClick={() => step(1)}>+</button>
    </div>
  );
}
