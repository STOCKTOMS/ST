import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { supabase } from '../../lib/core/supabase.js';
import { loadAllActiveParts } from '../../lib/stock/parts.js';
import { matchParts } from '../../lib/stock/partSearch.js';

/**
 * ช่องค้นหารวม (Ctrl+K / ⌘K): ค้นเมนู สินค้า และเลขที่ใบเบิกจากช่องเดียว
 * - เมนู: เฉพาะหน้าที่ผู้ใช้เข้าได้ (App ส่ง pages มาตามสิทธิ์)
 * - สินค้า: ค้นจากรายการสินค้าที่แคชไว้ (รองรับชื่อพ้อง) ผลลัพธ์ไม่เกิน 6 รายการ
 * - ใบเบิก: ค้นเลขที่ใบผ่านฐานข้อมูล (ผู้ใช้เห็นเฉพาะใบที่สิทธิ์ RLS อนุญาต)
 * ลูกศรขึ้น/ลงเลือก, Enter เปิด, Esc ปิด
 */
const norm = (v) => String(v ?? '').toLocaleLowerCase('th-TH').trim();

export default function CommandPalette({ open, onClose, initialQuery = '', pages, onOpenPage, onOpenPart, onOpenRequest }) {
  const [query, setQuery] = useState('');
  const [parts, setParts] = useState([]);
  const [requests, setRequests] = useState([]);
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  // เปิดครั้งแรกค่อยโหลดรายการสินค้า (มีแคชร่วมกับหน้าอื่น) และเริ่มจากช่องค้นหาว่าง
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setQuery(initialQuery);
    setActive(0);
    setRequests([]);
    loadAllActiveParts().then((list) => alive && setParts(list)).catch(() => {});
    const t = setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [open, initialQuery]);

  // ค้นเลขที่ใบเบิก (หน่วงเล็กน้อยระหว่างพิมพ์ ไม่ยิงฐานข้อมูลทุกตัวอักษร)
  useEffect(() => {
    if (!open) return undefined;
    const term = query.trim();
    if (term.length < 3) {
      setRequests([]);
      return undefined;
    }
    let alive = true;
    const t = setTimeout(async () => {
      const safe = term.replace(/[\\%_,()]/g, ' ').trim();
      if (!safe) return;
      const { data, error } = await supabase
        .from('stock_requests')
        .select('id, request_no, status')
        .ilike('request_no', `%${safe}%`)
        .order('created_at', { ascending: false })
        .limit(5);
      if (alive && !error) setRequests(data ?? []);
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [query, open]);

  const results = useMemo(() => {
    const term = norm(query);
    const pageHits = (term ? pages.filter((p) => norm(`${p.label} ${p.hint || ''}`).includes(term)) : pages).slice(0, term ? 6 : 8);
    const out = pageHits.map((p) => ({ type: 'page', key: `p-${p.key}`, title: p.label, sub: p.hint, run: () => onOpenPage(p.key) }));
    if (term) {
      matchParts(parts, query, 6).forEach((p) =>
        out.push({ type: 'part', key: `s-${p.id}`, title: `${p.part_code} · ${p.part_name}`, sub: 'สินค้า', run: () => onOpenPart(p) })
      );
      requests.forEach((r) =>
        out.push({ type: 'request', key: `r-${r.id}`, title: r.request_no || String(r.id).slice(0, 8), sub: 'ใบเบิก', run: () => onOpenRequest(r) })
      );
    }
    return out;
  }, [query, pages, parts, requests, onOpenPage, onOpenPart, onOpenRequest]);

  useEffect(() => {
    setActive((i) => Math.min(i, Math.max(results.length - 1, 0)));
  }, [results.length]);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [active, results]);

  if (!open) return null;

  const choose = (item) => {
    onClose();
    item?.run();
  };

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => (results.length ? (i + 1) % results.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(results[active]);
    }
  };

  const ICONS = { page: 'grid', part: 'package', request: 'file-text' };

  return (
    <div className="cmdk-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <style>{`
        .cmdk-backdrop { position: fixed; inset: 0; z-index: 3000; background: rgba(15, 23, 42, 0.45); display: flex; justify-content: center; align-items: flex-start; padding: 12vh 12px 0; }
        .cmdk { width: min(620px, 100%); background: #fff; border-radius: 16px; box-shadow: 0 24px 60px rgba(15, 23, 42, 0.35); overflow: hidden; display: flex; flex-direction: column; max-height: 70vh; }
        .cmdk-input-row { display: flex; align-items: center; gap: 10px; padding: 12px 16px; border-bottom: 1px solid #e3e8ee; color: #667487; }
        .cmdk-input-row input { flex: 1; border: 0; outline: 0; font: inherit; font-size: 16px; color: #26384d; background: transparent; min-width: 0; }
        .cmdk-esc { font-size: 11px; border: 1px solid #dbe6f1; border-radius: 6px; padding: 1px 6px; color: #667487; }
        .cmdk-list { overflow-y: auto; padding: 6px; margin: 0; list-style: none; }
        .cmdk-item { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-radius: 10px; cursor: pointer; color: #26384d; }
        .cmdk-item[aria-selected="true"] { background: #edf3f9; }
        .cmdk-item small { display: block; color: #7d8a9b; font-size: 12px; }
        .cmdk-item .cmdk-title { font-weight: 600; overflow-wrap: anywhere; }
        .cmdk-empty { padding: 22px 16px; text-align: center; color: #7d8a9b; }
        .cmdk-foot { padding: 8px 16px; border-top: 1px solid #e3e8ee; font-size: 12px; color: #7d8a9b; display: flex; gap: 14px; flex-wrap: wrap; }
      `}</style>
      <div className="cmdk" role="dialog" aria-modal="true" aria-label="ค้นหาทั้งระบบ" onKeyDown={onKeyDown}>
        <div className="cmdk-input-row">
          <Icon name="search" size={18} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            placeholder="ค้นหาเมนู สินค้า หรือเลขที่ใบเบิก"
            aria-label="ค้นหาทั้งระบบ"
            role="combobox"
            aria-expanded="true"
            aria-controls="cmdk-list"
            autoComplete="off"
          />
          <span className="cmdk-esc">Esc</span>
        </div>
        {results.length === 0 ? (
          <div className="cmdk-empty">ไม่พบผลลัพธ์</div>
        ) : (
          <ul className="cmdk-list" id="cmdk-list" role="listbox" ref={listRef}>
            {results.map((item, index) => (
              <li
                key={item.key}
                role="option"
                aria-selected={index === active}
                className="cmdk-item"
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(item)}
              >
                <Icon name={ICONS[item.type]} size={18} />
                <span>
                  <span className="cmdk-title">{item.title}</span>
                  {item.sub ? <small>{item.sub}</small> : null}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="cmdk-foot">
          <span>↑ ↓ เลือก</span>
          <span>Enter เปิด</span>
          <span>Ctrl + K เปิด/ปิด</span>
        </div>
      </div>
    </div>
  );
}
