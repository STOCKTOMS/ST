import { useDeferredValue, useMemo, useState } from 'react';
import { usePartStock } from './PartStockInfo.jsx';
import { getCategoryCode } from '../../lib/stock/parts.js';
import { matchParts, thaiPartName } from '../../lib/stock/partSearch.js';

const NO_PARTS = [];

/**
 * ช่องค้นหาสินค้า (พิมพ์รหัสหรือชื่อสินค้า) พร้อมรายการแนะนำและยอดคงเหลือ
 * หน้าตาและวิธีค้นหาเหมือนเมนูสร้างใบเบิก
 *   parts   : สินค้าทั้งหมดที่ใช้ค้นหา
 *   value   : ข้อความที่พิมพ์   onChange(text)
 *   onPick  : เรียกเมื่อเลือกสินค้าจากรายการ (หรือกด Enter เลือกอันแรก)
 */
export default function PartSearchBox({ id, parts, value, onChange, onPick, disabled = false, placeholder = 'พิมพ์รหัสสินค้าหรือชื่อสินค้า...' }) {
  const [open, setOpen] = useState(false);
  const deferredValue = useDeferredValue(value); // ให้ช่องพิมพ์ตอบสนองทันที ส่วนรายการแนะนำตามมาทีหลัง
  const results = useMemo(() => matchParts(parts, deferredValue, 50), [parts, deferredValue]);
  const shown = open && value.trim() ? results : NO_PARTS;
  const { stockMap } = usePartStock(shown); // ดึงยอดคงเหลือเฉพาะรายการที่แสดง (ไม่เกิน 50)

  const pick = (part) => {
    onPick(part);
    setOpen(false);
  };

  return (
    <div style={{ position: 'relative' }}>
      <input
        id={id}
        className="search-input"
        type="search"
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        autoComplete="off"
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            const first = matchParts(parts, e.currentTarget.value, 1)[0]; // ใช้ค่าที่พิมพ์ล่าสุดจริง
            if (first) pick(first);
          } else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open && value.trim() && (
        <div
          role="listbox"
          style={{
            position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 20, marginTop: 4,
            maxHeight: 260, overflowY: 'auto', background: '#fff',
            border: '1px solid #cbd5e1', borderRadius: 8, boxShadow: '0 8px 24px rgba(15,23,42,.15)',
          }}
        >
          {results.length === 0 ? (
            <div style={{ padding: '10px 12px', fontWeight: 400, color: '#667487' }}>ไม่พบสินค้าที่ตรงกับคำค้น</div>
          ) : (
            results.map((part) => {
              const stock = stockMap[part.id];
              const onHand = Number(stock?.onHand || 0);
              const available = Math.max(0, onHand - Number(stock?.reserved || 0));
              const unit = part.unit || 'ชิ้น';
              const fmt = (n) => n.toLocaleString('th-TH');
              return (
                <button
                  key={part.id}
                  type="button"
                  role="option"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(part)}
                  style={{
                    display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px', border: 0,
                    borderBottom: '1px solid #eef2f7', background: '#fff', font: 'inherit', fontWeight: 400, cursor: 'pointer',
                  }}
                >
                  <b>{part.part_code}</b> — {part.part_name}
                  {thaiPartName(part.part_name) && <span style={{ color: '#0f766e' }}> ({thaiPartName(part.part_name)})</span>}
                  <small style={{ display: 'block', color: '#667487' }}>{getCategoryCode(part)}{part.unit ? ` · หน่วย ${part.unit}` : ''}</small>
                  <small style={{ display: 'block', color: onHand > 0 ? '#166534' : '#b91c1c', fontWeight: 700 }}>
                    {stock ? `คงเหลือ ${fmt(onHand)} ${unit} · พร้อมเบิก ${fmt(available)} ${unit}` : 'กำลังโหลดยอดคงเหลือ...'}
                  </small>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
