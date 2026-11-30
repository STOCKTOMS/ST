import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../../src/lib/core/supabase.js';
import Icon from '../../../src/components/common/Icon.jsx';
import { STATUS_LABELS, STATUS_COLORS, APPROVAL_STATUSES, ISSUE_STATUSES } from '../../../src/lib/core/constants.js';
import { lastModifiedValue } from '../../../src/lib/stock/dashboardData.js';

/**
 * สถานะการเบิกจ่าย (workflow)
 * ขั้นตอน: เบิก → อนุมัติ → จ่าย → คืน
 * - แถบสรุปจำนวนใบเบิกในแต่ละขั้น (กดเพื่อกรอง)
 * - ตารางใบเบิกพร้อมตัวบอกความคืบหน้า และไทม์ไลน์เมื่อกดแถว
 * ผู้ใช้ทั่วไปเห็นเฉพาะใบเบิกที่ตัวเองมีสิทธิ์ตาม RLS
 */
const LIMIT = 300;
const STEPS = ['เบิก', 'อนุมัติ', 'จ่าย', 'คืน'];

const STAGES = [
  { key: 'approval', label: 'รออนุมัติ' },
  { key: 'issue', label: 'รอจ่ายของ' },
  { key: 'issued', label: 'จ่ายแล้ว' },
  { key: 'return', label: 'รอตรวจรับคืน' },
  { key: 'done', label: 'เสร็จสิ้น' },
  { key: 'closed', label: 'ไม่อนุมัติ/ยกเลิก' },
];

function fmtDate(v) {
  const d = new Date(v);
  return !v || Number.isNaN(d.getTime())
    ? '-'
    : d.toLocaleString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** ขั้นปัจจุบันของใบเบิก + จำนวนขั้นที่ผ่านแล้ว (0-4) + ขั้นที่กำลังรอ (index หรือ -1) */
function classify(request, hasPendingReturn) {
  const s = request.status;
  if (s === 'rejected' || s === 'cancelled') return { stage: 'closed', done: 1, current: -1, stopped: true };
  if (s === 'draft' || APPROVAL_STATUSES.includes(s)) return { stage: 'approval', done: 1, current: 1 };
  if (ISSUE_STATUSES.includes(s)) return { stage: 'issue', done: 2, current: 2 };
  if (s === 'issued' || s === 'partially_returned') {
    if (hasPendingReturn) return { stage: 'return', done: 3, current: 3 };
    return { stage: s === 'issued' ? 'issued' : 'return', done: 3, current: s === 'partially_returned' ? 3 : -1 };
  }
  if (s === 'returned') return { stage: 'done', done: 4, current: -1 };
  return { stage: 'approval', done: 1, current: 1 };
}

export default function WorkflowStatusPage({ openPage, liveRefreshKey = 0 }) {
  const [requests, setRequests] = useState([]);
  const [pendingReturns, setPendingReturns] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [stage, setStage] = useState('all');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data, error: err } = await supabase
        .from('stock_requests')
        .select(`
          id, request_no, requester_id, department_id, status,
          submitted_at, approved_at, completed_at, created_at, updated_at,
          requester:profiles!stock_requests_requester_id_fkey(user_id, full_name),
          department:departments!stock_requests_department_id_fkey(name)
        `)
        .order('created_at', { ascending: false })
        .limit(LIMIT);
      if (err) throw err;
      setRequests(data ?? []);

      const ret = await supabase.from('stock_return_requests').select('request_id').eq('status', 'pending');
      setPendingReturns(new Set((ret.error ? [] : ret.data ?? []).map((r) => r.request_id)));
    } catch (err) {
      console.error('Load workflow error:', err);
      setError(`โหลดสถานะไม่สำเร็จ: ${err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS'}`);
      setRequests([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
     
    load();
  }, [load, liveRefreshKey]);

  const rows = useMemo(
    () => requests.map((r) => ({ ...r, flow: classify(r, pendingReturns.has(r.id)) })),
    [requests, pendingReturns]
  );

  const counts = useMemo(() => {
    const c = {};
    rows.forEach((r) => {
      c[r.flow.stage] = (c[r.flow.stage] || 0) + 1;
    });
    return c;
  }, [rows]);

  const visible = useMemo(() => {
    const text = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (stage !== 'all' && r.flow.stage !== stage) return false;
      if (!text) return true;
      return `${r.request_no} ${r.requester?.full_name || ''} ${r.department?.name || ''}`.toLowerCase().includes(text);
    });
  }, [rows, stage, search]);

  return (
    <section className="parts-panel">
      <style>{`
        .wf-stages { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; margin-bottom: 16px; }
        .wf-stage { padding: 12px; border: 1px solid #e2e8f0; border-radius: 12px; background: #fff; text-align: center; cursor: pointer; font: inherit; color: inherit; }
        .wf-stage b { display: block; font-size: 26px; }
        .wf-stage span { font-size: 13px; color: #475569; }
        .wf-stage.on { border-color: #1d4ed8; background: #eff6ff; }
        .wf-tools { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; }
        .wf-tools input { padding: 9px 12px; border: 1px solid #cbd5e1; border-radius: 10px; font: inherit; min-width: 240px; }
        .wf-wrap { overflow-x: auto; max-width: 100%; -webkit-overflow-scrolling: touch; border: 1px solid #e2e8f0; border-radius: 12px; background: #fff; }
        .wf-hint { display: none; margin: 0 0 6px; font-size: 12px; color: #64748b; }
        .wf-table { width: 100%; min-width: 820px; border-collapse: collapse; font-size: 14px; }
        .wf-table th, .wf-table td { white-space: nowrap; }
        .wf-detail td { white-space: normal; }
        @media (max-width: 768px) {
          .wf-hint { display: block; }
          /* ชนะกฎมือถือของแอปที่ทำให้ตารางบีบเป็น block: คงตารางเต็มความกว้างแล้วเลื่อนซ้าย-ขวาในกรอบ */
          .app-layout .dashboard .wf-wrap .wf-table { display: table; width: 100%; min-width: 820px; max-width: none; overflow: visible; }
          .app-layout .dashboard .wf-wrap .wf-table th,
          .app-layout .dashboard .wf-wrap .wf-table td { white-space: nowrap; overflow-wrap: normal; }
          .app-layout .dashboard .wf-wrap .wf-table .wf-detail td { white-space: normal; }
        }
        .wf-table th { text-align: left; font-size: 12px; color: #475569; padding: 10px; border-bottom: 1px solid #e2e8f0; white-space: nowrap; }
        .wf-table td { padding: 10px; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
        .wf-link { all: unset; cursor: pointer; font-weight: 700; color: #1d4ed8; text-decoration: underline; }
        .wf-row { cursor: pointer; } .wf-row:hover { background: #f8fafc; }
        .wf-pill { display: inline-block; padding: 2px 10px; border-radius: 99px; font-size: 12px; font-weight: 600; white-space: nowrap; }
        .wf-steps { display: flex; align-items: center; gap: 4px; }
        .wf-step { padding: 2px 9px; border-radius: 99px; font-size: 12px; font-weight: 600; background: #f1f5f9; color: #475569; }
        .wf-step.done { background: #dcfce7; color: #166534; }
        .wf-step.cur { background: #fef3c7; color: #92400e; }
        .wf-step.stop { background: #fee2e2; color: #991b1b; }
        .wf-line { width: 8px; height: 2px; background: #cbd5e1; }
        .wf-detail td { background: #f8fafc; }
        .wf-timeline { display: flex; flex-wrap: wrap; gap: 20px; font-size: 13px; align-items: center; }
        .wf-timeline div { display: grid; gap: 2px; } .wf-timeline small { color: #475569; }
      `}</style>

      <div className="parts-heading">
        <div>
          <h3>สถานะการเบิกจ่าย</h3>
          <p className="description">ติดตามใบเบิกแต่ละใบว่าอยู่ขั้นไหน: เบิก → อนุมัติ → จ่าย → คืน (แสดง {LIMIT} ใบล่าสุด)</p>
        </div>
        <button type="button" className="refresh-button" onClick={load} disabled={loading}>
          <Icon name="refresh-cw" size={15} /> รีเฟรช
        </button>
      </div>

      {error && <p className="error-message">{error}</p>}

      <div className="wf-stages">
        <button type="button" className={`wf-stage ${stage === 'all' ? 'on' : ''}`} onClick={() => setStage('all')}>
          <b>{rows.length}</b><span>ทั้งหมด</span>
        </button>
        {STAGES.map((s) => (
          <button key={s.key} type="button" className={`wf-stage ${stage === s.key ? 'on' : ''}`} onClick={() => setStage(stage === s.key ? 'all' : s.key)}>
            <b>{counts[s.key] || 0}</b><span>{s.label}</span>
          </button>
        ))}
      </div>

      <div className="wf-tools">
        <input type="search" placeholder="ค้นหาเลขที่ใบเบิก / ผู้เบิก / แผนก" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="ค้นหาใบเบิก" />
      </div>

      {loading ? (
        <p className="empty-state">กำลังโหลด...</p>
      ) : visible.length === 0 ? (
        <p className="empty-state">ไม่พบใบเบิก</p>
      ) : (
        <>
        <p className="wf-hint">← เลื่อนตารางไปทางขวาเพื่อดูข้อมูลทั้งหมด →</p>
        <div className="wf-wrap">
          <table className="wf-table">
            <thead>
              <tr><th>เลขที่</th><th>ผู้เบิก</th><th>แผนก</th><th>สถานะ</th><th>ความคืบหน้า</th><th>อัปเดตล่าสุด</th></tr>
            </thead>
            <tbody>
              {visible.map((r) => {
                const [bg, color] = STATUS_COLORS[r.status] || ['#f1f5f9', '#475569'];
                const open = openId === r.id;
                return (
                  <Fragment key={r.id}>
                    <tr className="wf-row" onClick={() => setOpenId(open ? '' : r.id)}>
                      <td>
                        <button type="button" className="wf-link" onClick={(e) => { e.stopPropagation(); openPage?.('requests', r.id); }}>
                          {r.request_no || '-'}
                        </button>
                      </td>
                      <td>{r.requester?.full_name || '-'}</td>
                      <td>{r.department?.name || '-'}</td>
                      <td><span className="wf-pill" style={{ background: bg, color }}>{STATUS_LABELS[r.status] || r.status}</span></td>
                      <td>
                        <div className="wf-steps" aria-label={`ความคืบหน้า: ${STATUS_LABELS[r.status] || r.status}`}>
                          {STEPS.map((label, i) => {
                            const cls = r.flow.stopped && i === 1 ? 'stop' : i < r.flow.done ? 'done' : i === r.flow.current ? 'cur' : '';
                            return (
                              <span key={label} style={{ display: 'contents' }}>
                                {i > 0 && <span className="wf-line" />}
                                <span className={`wf-step ${cls}`}>{label}</span>
                              </span>
                            );
                          })}
                        </div>
                      </td>
                      <td>{fmtDate(lastModifiedValue(r))}</td>
                    </tr>
                    {open && (
                      <tr className="wf-detail">
                        <td colSpan={6}>
                          <div className="wf-timeline">
                            <div><small>สร้างใบเบิก</small><span>{fmtDate(r.created_at)}</span></div>
                            <div><small>ส่งอนุมัติ</small><span>{fmtDate(r.submitted_at)}</span></div>
                            <div><small>อนุมัติ</small><span>{fmtDate(r.approved_at)}</span></div>
                            <div><small>เสร็จสิ้น</small><span>{fmtDate(r.completed_at)}</span></div>
                            <button type="button" className="refresh-button" onClick={(e) => { e.stopPropagation(); openPage?.('requests', r.id); }}>
                              <Icon name="file-text" size={15} /> เปิดใบเบิก
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}
    </section>
  );
}
