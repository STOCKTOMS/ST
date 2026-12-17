import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import Icon from '../../components/common/Icon.jsx';
import { STATUS_LABELS } from '../../lib/core/constants.js';
import { prefetchPdfExport, exportReportPdf } from '../../lib/export/exportPdfLazy.js';
import { exportRowsToXlsx } from '../../lib/export/excel.js';
import useStoredHours from '../../hooks/useStoredHours.js';
import { STALL_DEFAULTS, STALL_STORAGE_KEYS, buildStalledRows, findStalledRequests, formatWait, topRequesters } from '../../lib/stock/reportStats.js';
import DateRangeChips from '../../components/common/DateRangeChips.jsx';

/**
 * รายงานและสถิติ
 * - ช่วงวันที่ + แผนก
 * - สรุป: ใบเบิกทั้งหมด / อนุมัติแล้ว / ไม่อนุมัติ / เวลาอนุมัติเฉลี่ย / ใบคืนของ
 * - กราฟใบเบิกรายสัปดาห์, สินค้าถูกเบิกมากสุด, สัดส่วนตามแผนก, สัดส่วนตามสถานะ
 * - ดาวน์โหลด PDF และ Excel
 */
const BATCH = 1000;
const MAX_ROWS = 10000;
const num = (v) => Number(v || 0);
const fmt = (v) => num(v).toLocaleString('th-TH', { maximumFractionDigits: 1 });
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// ผ่านขั้นอนุมัติแล้ว
const APPROVED_SET = new Set([
  'approved', 'pending_issue', 'reserved', 'waiting_stock', 'partially_issued',
  'issued', 'partially_returned', 'returned',
]);

function weekStart(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = (d.getDay() + 6) % 7; // จันทร์ = 0
  d.setDate(d.getDate() - day);
  return d;
}

function buildReportRows(rows) {
  const head = ['เลขที่ใบเบิก', 'วันที่สร้าง', 'ผู้เบิก', 'แผนก', 'สถานะ', 'วันที่ส่งอนุมัติ', 'วันที่อนุมัติ', 'วันที่เสร็จสิ้น'];
  const d = (v) => (v ? new Date(v).toLocaleString('th-TH') : '');
  return [
    head,
    ...rows.map((r) => [
      r.request_no, d(r.created_at), r.requester?.full_name || '',
      r.department?.name || '', STATUS_LABELS[r.status] || r.status,
      d(r.submitted_at), d(r.approved_at), d(r.completed_at),
    ]),
  ];
}

export default function ReportsPage() {
  useEffect(() => {
    prefetchPdfExport(); // โหลดตัวส่งออก PDF ล่วงหน้าตอนว่าง ให้กดครั้งแรกไม่ต้องรอ
  }, []);
  const today = useMemo(() => new Date(), []);
  const [dateFrom, setDateFrom] = useState(ymd(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [dateTo, setDateTo] = useState(ymd(today));
  const [deptFilter, setDeptFilter] = useState('all');
  const [requests, setRequests] = useState([]);
  const [items, setItems] = useState([]);
  const [returnCount, setReturnCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  // เกณฑ์ชั่วโมงใบเบิกค้างนาน ผู้ใช้ปรับได้ และจำค่าไว้ในเครื่อง
  const { hours: approvalHours, inputProps: approvalInput } = useStoredHours(STALL_STORAGE_KEYS.approvalHours, STALL_DEFAULTS.approvalHours);
  const { hours: issueHours, inputProps: issueInput } = useStoredHours(STALL_STORAGE_KEYS.issueHours, STALL_DEFAULTS.issueHours);
  const [loadedAt, setLoadedAt] = useState(0); // เวลาที่โหลดข้อมูลล่าสุด ใช้คำนวณเวลาที่ใบเบิกค้าง

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const fromIso = new Date(`${dateFrom}T00:00:00`).toISOString();
      const toIso = new Date(`${dateTo}T23:59:59.999`).toISOString();

      const rows = [];
      for (let from = 0; from < MAX_ROWS; from += BATCH) {
        const { data, error: err } = await supabase
          .from('stock_requests')
          .select(`
            id, request_no, requester_id, department_id, status,
            submitted_at, approved_at, completed_at, created_at,
            requester:profiles!stock_requests_requester_id_fkey(user_id, full_name),
            department:departments!stock_requests_department_id_fkey(name)
          `)
          .gte('created_at', fromIso)
          .lte('created_at', toIso)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true }) // เวลาซ้ำกันต้องเรียงคงที่ ไม่งั้นแถวซ้ำ/หายระหว่างหน้า
          .range(from, from + BATCH - 1);
        if (err) throw err;
        rows.push(...(data ?? []));
        if ((data ?? []).length < BATCH) break;
      }

      const ids = rows.map((r) => r.id);
      const itemRows = [];
      for (let i = 0; i < ids.length; i += 150) {
        const chunk = ids.slice(i, i + 150);
        // 150 ใบอาจมีรายการรวมเกิน 1,000 แถว (ลิมิตต่อครั้งของ Supabase) จึงต้องดึงทีละหน้า
        for (let from = 0; ; from += BATCH) {
          const { data, error: err } = await supabase
            .from('stock_request_items')
            .select('request_id, part_id, quantity_requested, quantity_issued, part:parts!stock_request_items_part_id_fkey(part_code, part_name, unit)')
            .in('request_id', chunk)
            .order('id', { ascending: true })
            .range(from, from + BATCH - 1);
          if (err) throw err;
          itemRows.push(...(data ?? []));
          if ((data ?? []).length < BATCH) break;
        }
      }

      const { count } = await supabase
        .from('stock_return_requests')
        .select('id', { count: 'exact', head: true })
        .gte('created_at', fromIso)
        .lte('created_at', toIso);

      setRequests(rows);
      setItems(itemRows);
      setReturnCount(count ?? 0);
      setLoadedAt(Date.now());
    } catch (err) {
      console.error('Load report error:', err);
      setError(`โหลดรายงานไม่สำเร็จ: ${err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS'}`);
      setRequests([]);
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo]);

  useEffect(() => {
     
    load();
  }, [load]);

  const departments = useMemo(
    () => [...new Set(requests.map((r) => r.department?.name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th')),
    [requests]
  );

  const scoped = useMemo(
    () =>
      requests.filter(
        (r) => r.status !== 'draft' && (deptFilter === 'all' || r.department?.name === deptFilter)
      ),
    [requests, deptFilter]
  );

  const stats = useMemo(() => {
    const approved = scoped.filter((r) => APPROVED_SET.has(r.status)).length;
    const rejected = scoped.filter((r) => r.status === 'rejected').length;
    const waits = scoped
      .filter((r) => r.submitted_at && r.approved_at)
      .map((r) => (new Date(r.approved_at) - new Date(r.submitted_at)) / 36e5)
      .filter((h) => h >= 0);
    const avg = waits.length ? waits.reduce((s, h) => s + h, 0) / waits.length : null;

    // รายสัปดาห์ (สูงสุด 12 สัปดาห์ล่าสุดของช่วงที่เลือก)
    const weekMap = new Map();
    scoped.forEach((r) => {
      const key = ymd(weekStart(new Date(r.created_at)));
      weekMap.set(key, (weekMap.get(key) || 0) + 1);
    });
    const weeks = [...weekMap.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-12);

    const deptMap = new Map();
    const statusMap = new Map();
    scoped.forEach((r) => {
      const name = r.department?.name || 'ไม่ระบุแผนก';
      deptMap.set(name, (deptMap.get(name) || 0) + 1);
      statusMap.set(r.status, (statusMap.get(r.status) || 0) + 1);
    });

    const keep = new Set(scoped.map((r) => r.id));
    const partMap = new Map();
    items.forEach((it) => {
      if (!keep.has(it.request_id)) return;
      const qty = num(it.quantity_issued) || num(it.quantity_requested);
      if (!qty) return;
      const prev = partMap.get(it.part_id) || { name: `${it.part?.part_code || ''} ${it.part?.part_name || ''}`.trim(), unit: it.part?.unit || '', qty: 0 };
      prev.qty += qty;
      partMap.set(it.part_id, prev);
    });

    return {
      approved, rejected, avg, weeks,
      depts: [...deptMap.entries()].sort((a, b) => b[1] - a[1]),
      statuses: [...statusMap.entries()].sort((a, b) => b[1] - a[1]),
      topParts: [...partMap.values()].sort((a, b) => b.qty - a.qty).slice(0, 8),
      requesters: topRequesters(scoped, 5),
    };
  }, [scoped, items]);

  // รายการค้างนานทั้งหมด (ไม่จำกัดจำนวน) ใช้ส่งออก Excel และนับยอดรวม หน้าจอ/PDF แสดงเฉพาะอันดับต้น ๆ
  const stalledAll = useMemo(
    () => (loadedAt ? findStalledRequests(scoped, { now: loadedAt, approvalHours, issueHours, limit: Infinity }) : []),
    [scoped, loadedAt, approvalHours, issueHours]
  );
  const stalled = useMemo(() => stalledAll.slice(0, STALL_DEFAULTS.limit), [stalledAll]);

  async function downloadStalledExcel() {
    try {
      await exportRowsToXlsx(`ใบเบิกค้างนาน_${dateFrom}_${dateTo}`, 'ใบเบิกค้างนาน', buildStalledRows(stalledAll, STATUS_LABELS));
    } catch (err) {
      setError(err?.message || 'ดาวน์โหลด Excel ไม่สำเร็จ');
    }
  }


  async function downloadExcel() {
    try {
      await exportRowsToXlsx(`รายงานใบเบิก_${dateFrom}_${dateTo}`, 'รายงานใบเบิก', buildReportRows(scoped));
    } catch (err) {
      setError(err?.message || 'ดาวน์โหลด Excel ไม่สำเร็จ');
    }
  }

  async function downloadPdf() {
    setPdfBusy(true);
    try {
      await exportReportPdf({
        range: { from: dateFrom, to: dateTo },
        departmentName: deptFilter === 'all' ? 'ทุกแผนก' : deptFilter,
        kpis: {
          total: scoped.length,
          approved: stats.approved,
          rejected: stats.rejected,
          avg: stats.avg,
          returns: returnCount,
        },
        weeks: stats.weeks,
        topParts: stats.topParts,
        depts: stats.depts,
        statuses: stats.statuses,
        requesters: stats.requesters,
        stalled,
        stallLimits: { approvalHours, issueHours },
        requests: scoped,
      });
    } catch (err) {
      setError(err?.message || 'ดาวน์โหลด PDF ไม่สำเร็จ');
    } finally {
      setPdfBusy(false);
    }
  }

  const maxWeek = Math.max(1, ...stats.weeks.map(([, n]) => n));
  const maxDept = Math.max(1, ...stats.depts.map(([, n]) => n));
  const maxPart = Math.max(1, ...stats.topParts.map((p) => p.qty));
  const maxRequester = Math.max(1, ...stats.requesters.map((r) => r.count));

  return (
    <section className="parts-panel">
      <style>{`
        .rp-filters { display: flex; flex-wrap: wrap; gap: 14px; align-items: flex-end; margin-bottom: 16px; }
        .rp-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 16px; }
        .rp-kpi { padding: 14px 16px; border: 1px solid #e2e8f0; border-radius: 12px; background: #fff; }
        .rp-kpi span { color: #475569; font-size: 13px; }
        .rp-kpi b { display: block; font-size: 26px; margin-top: 4px; }
        .rp-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; }
        .rp-card { padding: 16px; border: 1px solid #e2e8f0; border-radius: 12px; background: #fff; }
        .rp-card.wide { grid-column: 1 / -1; }
        .rp-card h4 { margin: 0 0 12px; font-size: 15px; }
        .rp-bars { display: flex; align-items: flex-end; gap: 14px; height: 190px; padding: 0 8px; border-bottom: 1px solid #cbd5e1; overflow-x: auto; }
        .rp-col { display: grid; justify-items: center; align-content: end; gap: 4px; min-width: 44px; height: 100%; }
        .rp-col i { display: block; width: 36px; background: #1d4ed8; border-radius: 6px 6px 0 0; }
        .rp-labels { display: flex; gap: 14px; padding: 6px 8px; font-size: 11px; color: #475569; overflow-x: auto; }
        .rp-labels span { min-width: 44px; text-align: center; }
        .rp-row { display: grid; gap: 4px; margin-bottom: 12px; font-size: 14px; }
        .rp-row div { display: flex; justify-content: space-between; gap: 8px; }
        .rp-track { height: 10px; background: #e2e8f0; border-radius: 5px; overflow: hidden; }
        .rp-fill { height: 100%; background: #1d4ed8; border-radius: 5px; }
        .rp-stalled { width: 100%; border-collapse: collapse; font-size: 14px; }
        .rp-stalled th, .rp-stalled td { padding: 8px 10px; text-align: left; border-bottom: 1px solid #e2e8f0; white-space: nowrap; }
        .rp-stalled th { color: #475569; font-weight: 600; }
      `}</style>

      <div className="parts-heading">
        <div>
          <h3>รายงานและสถิติ</h3>
          <p className="description">สรุปการเบิก–จ่าย–รับคืนตามช่วงเวลาและแผนก (ไม่นับฉบับร่าง)</p>
        </div>
      </div>

      {error && <p className="error-message">{error}</p>}

      <DateRangeChips from={dateFrom} to={dateTo} onPick={(f, t) => { setDateFrom(f); setDateTo(t); }} />

      <div className="rp-filters">
        <label>ตั้งแต่<input type="date" value={dateFrom} max={dateTo} onChange={(e) => e.target.value && setDateFrom(e.target.value)} /></label>
        <label>ถึง<input type="date" value={dateTo} min={dateFrom} onChange={(e) => e.target.value && setDateTo(e.target.value)} /></label>
        <label>แผนก
          <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)}>
            <option value="all">ทุกแผนก</option>
            {departments.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <button type="button" className="refresh-button" onClick={load} disabled={loading}>
          <Icon name="refresh-cw" size={15} /> รีเฟรช
        </button>
        <button type="button" className="refresh-button" onClick={downloadPdf} disabled={loading || pdfBusy || scoped.length === 0}>
          <Icon name="download" size={15} /> {pdfBusy ? 'กำลังสร้าง PDF...' : 'ดาวน์โหลด PDF'}
        </button>
        <button type="button" className="refresh-button" onClick={downloadExcel} disabled={loading || scoped.length === 0}>
          <Icon name="download" size={15} /> ดาวน์โหลด Excel
        </button>
      </div>

      {loading ? (
        <p className="empty-state">กำลังโหลด...</p>
      ) : (
        <>
          <div className="rp-kpis">
            <div className="rp-kpi"><span>ใบเบิกทั้งหมด</span><b>{scoped.length}</b></div>
            <div className="rp-kpi"><span>ผ่านการอนุมัติ</span><b>{stats.approved}</b></div>
            <div className="rp-kpi"><span>ไม่อนุมัติ</span><b>{stats.rejected}</b></div>
            <div className="rp-kpi"><span>เวลาอนุมัติเฉลี่ย</span><b>{stats.avg == null ? '-' : `${fmt(stats.avg)} ชม.`}</b></div>
            <div className="rp-kpi"><span>ใบคืนของ (ทุกแผนก)</span><b>{returnCount}</b></div>
          </div>

          {scoped.length === 0 ? (
            <p className="empty-state">ไม่มีใบเบิกในช่วงที่เลือก</p>
          ) : (
            <div className="rp-grid">
              <div className="rp-card wide">
                <h4>จำนวนใบเบิกรายสัปดาห์ (เริ่มวันจันทร์)</h4>
                <div className="rp-bars">
                  {stats.weeks.map(([key, n]) => (
                    <div className="rp-col" key={key} title={`${key}: ${n} ใบ`}>
                      <small>{n}</small>
                      <i style={{ height: `${Math.max(4, (n / maxWeek) * 150)}px` }} />
                    </div>
                  ))}
                </div>
                <div className="rp-labels">
                  {stats.weeks.map(([key]) => (
                    <span key={key}>{new Date(`${key}T00:00:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })}</span>
                  ))}
                </div>
              </div>

              <div className="rp-card wide">
                <h4>ใบเบิกที่ค้างนาน</h4>
                <div className="rp-filters" style={{ marginBottom: 10 }}>
                  <label>รออนุมัติเกิน (ชม.)
                    <input {...approvalInput} style={{ width: 90 }} />
                  </label>
                  <label>รอจ่ายของเกิน (ชม.)
                    <input {...issueInput} style={{ width: 90 }} />
                  </label>
                </div>
                {stalled.length === 0 ? (
                  <p className="empty-state">ไม่มีใบเบิกค้างนานในช่วงที่เลือก</p>
                ) : (
                  <>
                  <div className="table-wrap" style={{ overflowX: 'auto' }}>
                    <table className="rp-stalled stack-table">
                      <thead>
                        <tr><th>เลขที่</th><th>ผู้เบิก</th><th>แผนก</th><th>สถานะ</th><th>ค้างมาแล้ว</th></tr>
                      </thead>
                      <tbody>
                        {stalled.map((r) => (
                          <tr key={r.id}>
                            <td data-label="เลขที่">{r.request_no}</td>
                            <td data-label="ผู้เบิก">{r.requester || '-'}</td>
                            <td data-label="แผนก">{r.department || '-'}</td>
                            <td data-label="สถานะ">{STATUS_LABELS[r.status] || r.status}</td>
                            <td data-label="ค้างมาแล้ว"><b>{formatWait(r.waitHours)}</b></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="rp-filters" style={{ marginTop: 10, alignItems: 'center' }}>
                    <span>
                      {stalledAll.length > stalled.length
                        ? `แสดง ${stalled.length} จาก ${stalledAll.length} ใบ`
                        : `ทั้งหมด ${stalledAll.length} ใบ`}
                    </span>
                    <button type="button" className="refresh-button" onClick={downloadStalledExcel}>
                      <Icon name="download" size={15} /> ส่งออก Excel (ทุกใบที่ค้าง)
                    </button>
                  </div>
                  </>
                )}
              </div>

              <div className="rp-card">
                <h4>สินค้าถูกเบิกมากสุด</h4>
                {stats.topParts.length === 0 ? (
                  <p className="empty-state">ไม่มีข้อมูล</p>
                ) : (
                  stats.topParts.map((p) => (
                    <div className="rp-row" key={p.name}>
                      <div><span>{p.name}</span><b>{fmt(p.qty)} {p.unit}</b></div>
                      <div className="rp-track"><div className="rp-fill" style={{ width: `${(p.qty / maxPart) * 100}%` }} /></div>
                    </div>
                  ))
                )}
              </div>

              <div className="rp-card">
                <h4>แยกตามแผนก</h4>
                {stats.depts.map(([name, n]) => (
                  <div className="rp-row" key={name}>
                    <div><span>{name}</span><b>{n}</b></div>
                    <div className="rp-track"><div className="rp-fill" style={{ width: `${(n / maxDept) * 100}%` }} /></div>
                  </div>
                ))}
              </div>

              <div className="rp-card">
                <h4>ผู้เบิกมากสุด</h4>
                {stats.requesters.length === 0 ? (
                  <p className="empty-state">ไม่มีข้อมูล</p>
                ) : (
                  stats.requesters.map((r) => (
                    <div className="rp-row" key={r.id}>
                      <div><span>{r.name}</span><b>{r.count} ใบ</b></div>
                      <div className="rp-track"><div className="rp-fill" style={{ width: `${(r.count / maxRequester) * 100}%` }} /></div>
                    </div>
                  ))
                )}
              </div>

              <div className="rp-card">
                <h4>แยกตามสถานะ</h4>
                {stats.statuses.map(([status, n]) => (
                  <div className="rp-row" key={status}>
                    <div><span>{STATUS_LABELS[status] || status}</span><b>{n}</b></div>
                    <div className="rp-track"><div className="rp-fill" style={{ width: `${(n / scoped.length) * 100}%` }} /></div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
