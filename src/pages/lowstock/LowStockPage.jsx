import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { clickable } from '../../lib/core/clickable.js';
import Icon from '../../components/common/Icon.jsx';
import { loadAllActiveParts, getCategoryCode } from '../../lib/stock/parts.js';
import { fetchAllRows } from '../../lib/core/fetchAll.js';
import { matchesPart } from '../../lib/stock/partSearch.js';
import PartSearchBox from '../../components/stock/PartSearchBox.jsx';
import { prefetchPdfExport, exportLowStockPdf } from '../../lib/export/exportPdfLazy.js';
import { exportRowsToXlsx } from '../../lib/export/excel.js';

/**
 * สินค้าใกล้หมด
 * - ใช้ยอดคงเหลือรวมทุกคลัง (stock_balances)
 * - แสดงทุกสินค้าที่ยอดคงเหลือ = 0 (หมดสต็อก) ไม่ต้องตั้งจุดขั้นต่ำ
 */
const BATCH = 1000;
const MAX_ROWS = 50000;
const num = (v) => Number(v || 0);
const fmt = (v) => num(v).toLocaleString('th-TH', { maximumFractionDigits: 3 });

function loadAllBalances() {
  return fetchAllRows(
    (from, to, withCount) =>
      supabase
        .from('stock_balances')
        .select('part_id, quantity_on_hand, quantity_reserved', withCount ? { count: 'exact' } : undefined)
        .order('part_id').order('warehouse_id').order('location_id')
        .range(from, to),
    { pageSize: BATCH, maxRows: MAX_ROWS, strict: true }
  );
}

function buildLowStockRows(rows) {
  const head = ['สถานะ', 'รหัสสินค้า', 'ชื่อสินค้า', 'ประเภทหลัก', 'หน่วย', 'คงเหลือ', 'จอง', 'พร้อมเบิก'];
  return [
    head,
    ...rows.map((r) => [r.status === 'out' ? 'หมด' : 'ใกล้หมด', r.part_code, r.part_name, r.category, r.unit || '', r.onHand, r.reserved, r.available]),
  ];
}

export default function LowStockPage({ openPage }) {
  useEffect(() => {
    prefetchPdfExport(); // โหลดตัวส่งออก PDF ล่วงหน้าตอนว่าง ให้กดครั้งแรกไม่ต้องรอ
  }, []);
  const [parts, setParts] = useState([]);
  const [balances, setBalances] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [productId, setProductId] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [p, b] = await Promise.all([loadAllActiveParts(), loadAllBalances()]);
      setParts(p);
      setBalances(b);
    } catch (err) {
      console.error('Load low stock error:', err);
      setError(`โหลดข้อมูลสต็อกไม่สำเร็จ: ${err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS ของ stock_balances'}`);
      setParts([]);
      setBalances([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
     
    load();
  }, [load]);

  const rows = useMemo(() => {
    const sums = new Map();
    balances.forEach((b) => {
      const cur = sums.get(b.part_id) || { onHand: 0, reserved: 0 };
      cur.onHand += num(b.quantity_on_hand);
      cur.reserved += num(b.quantity_reserved);
      sums.set(b.part_id, cur);
    });

    return parts
      .map((p) => {
        const s = sums.get(p.id) || { onHand: 0, reserved: 0 };
        return {
          id: p.id,
          part_code: p.part_code,
          part_name: p.part_name,
          unit: p.unit,
          category: getCategoryCode(p),
          onHand: s.onHand,
          reserved: s.reserved,
          available: s.onHand - s.reserved,
          status: s.onHand <= 0 ? 'out' : 'ok',
        };
      })
      .filter((r) => r.status !== 'ok')
      .sort((a, b) => String(a.part_code).localeCompare(String(b.part_code), 'th', { numeric: true }));
  }, [parts, balances]);

  const categories = useMemo(
    () => [...new Set(rows.map((r) => r.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th', { numeric: true })),
    [rows]
  );

  // รายการสินค้าให้เลือก: เฉพาะสินค้าที่ใกล้หมด/หมด ในประเภทหลักที่เลือก (เหมือนหน้า "รายการสินค้า")
  const productOptions = useMemo(
    () =>
      category
        ? rows
            .filter((r) => r.category === category)
            .sort((a, b) => String(a.part_code).localeCompare(String(b.part_code), 'th', { numeric: true }))
        : [],
    [rows, category]
  );
  const activeProductId = productOptions.some((o) => o.id === productId) ? productId : '';

  const visible = useMemo(() => {
    return rows.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (category && r.category !== category) return false;
      if (activeProductId && r.id !== activeProductId) return false;
      return matchesPart(r, search);
    });
  }, [rows, search, category, activeProductId, statusFilter]);

  function handleCategoryChange(e) {
    setCategory(e.target.value);
    setProductId(''); // เปลี่ยนประเภทแล้วล้างรายการสินค้าที่เลือกไว้
  }

  // เลือกสินค้าจากช่องค้นหา: ตั้งประเภทหลักและรายการสินค้าให้ตรง แล้วล้างคำค้น (เหมือนหน้า "รายการสินค้า")
  function handlePartPick(picked) {
    const pickedCategory = picked.category || getCategoryCode(picked);
    setCategory(pickedCategory);
    setProductId(picked.id);
    // สินค้าที่ไม่มีประเภทหลัก (ไม่มีรหัส) ใช้ตัวกรองสินค้าไม่ได้ เพราะช่องสินค้าต้องเลือกประเภทก่อน
    // ถ้าล้างคำค้นรายการจะเด้งกลับเป็นทุกตัว จึงคงชื่อสินค้าไว้ในช่องค้นหาแทน
    setSearch(pickedCategory ? '' : String(picked.part_name || ''));
  }

  async function downloadPdf() {
    setPdfBusy(true);
    try {
      const picked = productOptions.find((o) => o.id === activeProductId);
      await exportLowStockPdf({
        rows: visible,
        filters: {
          category,
          productLabel: picked ? `${picked.part_code} - ${picked.part_name}` : '',
          status: statusFilter,
          search: search.trim(),
        },
      });
    } catch (err) {
      setError(err?.message || 'ดาวน์โหลด PDF ไม่สำเร็จ');
    } finally {
      setPdfBusy(false);
    }
  }

  const outCount = rows.filter((r) => r.status === 'out').length;

  async function downloadExcel() {
    try {
      await exportRowsToXlsx('สินค้าใกล้หมด', 'สินค้าใกล้หมด', buildLowStockRows(visible));
    } catch (err) {
      setError(err?.message || 'ดาวน์โหลด Excel ไม่สำเร็จ');
    }
  }

  return (
    <section className="parts-panel">
      <style>{`
        .ls-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 16px; }
        .ls-kpi { padding: 14px 16px; border: 1px solid #e2e8f0; border-radius: 12px; background: #fff; text-align: left; font: inherit; color: inherit; cursor: pointer; }
        .ls-kpi span { color: #475569; font-size: 13px; }
        .ls-kpi b { display: block; font-size: 26px; margin-top: 4px; }
        .ls-kpi.out b { color: #b91c1c; } .ls-kpi.low b { color: #b45309; }
        .ls-kpi.on { border-color: #1d4ed8; background: #eff6ff; }
        .ls-tools { display: flex; flex-wrap: wrap; gap: 10px; margin: 6px 0 14px; }
        .ls-table td.num, .ls-table th.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
        .ls-pill { display: inline-block; padding: 2px 10px; border-radius: 99px; font-size: 12px; font-weight: 700; white-space: nowrap; }
        .ls-pill.out { background: #fee2e2; color: #991b1b; } .ls-pill.low { background: #fef3c7; color: #92400e; }
        .ls-link { all: unset; cursor: pointer; color: #1d4ed8; font-weight: 700; text-decoration: underline; }
      `}</style>

      <div className="parts-heading">
        <div>
          <h3>สินค้าใกล้หมด</h3>
          <p className="description">สินค้าที่ยอดคงเหลือ (รวมทุกคลัง) เป็น 0</p>
        </div>
        <button type="button" className="refresh-button" onClick={load} disabled={loading}>
          <Icon name="refresh-cw" size={15} /> รีเฟรช
        </button>
      </div>

      {error && <p className="error-message">{error}</p>}

      <div className="ls-kpis">
        <button type="button" className={`ls-kpi ${statusFilter === 'all' ? 'on' : ''}`} onClick={() => setStatusFilter('all')}>
          <span>ต้องสั่งซื้อ (ยอดเป็น 0)</span><b>{rows.length}</b>
        </button>
        <button type="button" className={`ls-kpi out ${statusFilter === 'out' ? 'on' : ''}`} onClick={() => setStatusFilter(statusFilter === 'out' ? 'all' : 'out')}>
          <span>หมดสต็อก</span><b>{outCount}</b>
        </button>
      </div>

      <div className="parts-filters">
        <label htmlFor="ls-category-select">1. เลือกประเภทหลัก</label>
        <select id="ls-category-select" className="search-input" value={category} disabled={loading} onChange={handleCategoryChange}>
          <option value="">{loading ? 'กำลังโหลดประเภทหลัก...' : '-- แสดงสินค้าทุกประเภท --'}</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>

        <label htmlFor="ls-product-select">2. เลือกรายการสินค้า</label>
        <select id="ls-product-select" className="search-input" value={activeProductId} disabled={!category || loading} onChange={(e) => setProductId(e.target.value)}>
          <option value="">{!category ? 'กรุณาเลือกประเภทหลักก่อน' : '-- แสดงสินค้าทั้งหมดในประเภทนี้ --'}</option>
          {productOptions.map((o) => <option key={o.id} value={o.id}>{o.part_code} - {o.part_name}</option>)}
        </select>

        <label htmlFor="ls-search">3. ค้นหารหัสหรือชื่อสินค้า</label>
        <PartSearchBox id="ls-search" parts={rows} value={search} onChange={setSearch} onPick={handlePartPick} disabled={loading} />
      </div>

      <div className="ls-tools">
        <button type="button" className="refresh-button" onClick={downloadExcel} disabled={loading || visible.length === 0}>
          <Icon name="download" size={15} /> ดาวน์โหลด Excel
        </button>
        <button type="button" className="refresh-button" onClick={downloadPdf} disabled={loading || pdfBusy || visible.length === 0}>
          <Icon name="file-text" size={15} /> {pdfBusy ? 'กำลังสร้าง PDF...' : 'ดาวน์โหลด PDF'}
        </button>
      </div>

      {loading ? (
        <p className="empty-state">กำลังโหลด...</p>
      ) : visible.length === 0 ? (
        <p className="empty-state">{rows.length === 0 && !error ? 'ไม่มีสินค้าที่หมดสต็อก 🎉' : 'ไม่พบสินค้าตามเงื่อนไข'}</p>
      ) : (
        <div className="table-wrap table-wrap-sticky">
          <table className="parts-table ls-table stack-table">
            <thead>
              <tr>
                <th>สถานะ</th><th>รหัส</th><th>ชื่อสินค้า</th><th>ประเภท</th><th>หน่วย</th>
                <th className="num">คงเหลือ</th><th className="num">จอง</th><th>สต็อคการ์ด</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.id} {...clickable(() => openPage?.('stock-card', r.id), { role: null, label: `ดูสต็อคการ์ด ${r.part_code}` })}>
                  <td data-label="สถานะ"><span className={`ls-pill ${r.status}`}>{r.status === 'out' ? 'หมด' : 'ใกล้หมด'}</span></td>
                  <td data-label="รหัส">{r.part_code}</td>
                  <td data-label="ชื่อสินค้า">{r.part_name}</td>
                  <td data-label="ประเภท">{r.category || '-'}</td>
                  <td data-label="หน่วย">{r.unit || '-'}</td>
                  <td data-label="คงเหลือ" className="num"><b>{fmt(r.onHand)}</b></td>
                  <td data-label="จอง" className="num">{fmt(r.reserved)}</td>
                  <td data-label="สต็อคการ์ด"><button type="button" className="ls-link" onClick={() => openPage?.('stock-card', r.id)}>ดู</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
