import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { RequestListStyle } from '../../components/request/RequestListStyle.jsx';
import { clickable } from '../../lib/core/clickable.js';
import { PHOTO_ATTACH_ENABLED } from '../../lib/core/features.js';
import { loadPhotoThumbs } from '../../lib/stock/photoLinks.js';

// ฉบับร่างที่ไม่ได้แก้ไขเกินจำนวนวันนี้จะถูกลบอัตโนมัติ (ต้องตรงกับค่าใน 4_draft_cleanup.sql)
const STALE_DAYS = 60;
const WARN_DAYS_LEFT = 7;

function errorText(error) {
  return error?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง';
}

function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
}

function daysLeft(updatedAt) {
  const age = Math.floor((Date.now() - new Date(updatedAt).getTime()) / 86400000);
  return Math.max(0, STALE_DAYS - age);
}

function jobText(row) {
  return (
    [row?.job_name, row?.job_no, row?.customer_name].filter(Boolean).join(' · ') ||
    row?.purpose ||
    'ยังไม่ระบุงาน'
  );
}

const cardStyle = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 12,
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '12px 14px',
  border: '1px solid #e2e8f0',
  borderRadius: 10,
  background: '#fff',
};

function PhotoCount({ info }) {
  if (!info?.total) return null;
  const more = info.total - info.urls.length;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      {info.urls.map((url) => (
        <img key={url} src={url} alt="รูปแนบ" width={40} height={40} style={{ objectFit: 'cover', borderRadius: 8, border: '1px solid #dbe6f3' }} />
      ))}
      <small style={{ color: '#667487' }}>
        📷 แนบรูป {info.total.toLocaleString('th-TH')} รูป{more > 0 && info.urls.length > 0 ? ` (แสดง ${info.urls.length})` : ''}
      </small>
    </div>
  );
}

function ExpiryNote({ updatedAt }) {
  const left = daysLeft(updatedAt);
  const warn = left <= WARN_DAYS_LEFT;
  return (
    <small style={{ color: warn ? '#b91c1c' : '#667487', fontWeight: warn ? 700 : 400 }}>
      {left === 0 ? 'จะถูกลบอัตโนมัติเร็วๆ นี้' : `จะถูกลบอัตโนมัติใน ${left} วัน หากไม่แก้ไข`}
    </small>
  );
}

export default function MyDraftsPage({ onOpenRequest, onEditReturnDraft }) {
  const [requestDrafts, setRequestDrafts] = useState([]);
  const [returnDrafts, setReturnDrafts] = useState([]);
  const [photoCounts, setPhotoCounts] = useState({ request: {}, ret: {} });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [pageError, setPageError] = useState('');
  const [pageMessage, setPageMessage] = useState('');
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setPageError('');
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      const uid = authData?.user?.id;
      if (!uid) throw new Error('กรุณาเข้าสู่ระบบ');

      // ล้างฉบับร่างเก่าของผู้ใช้คนนี้ (ถ้าฟังก์ชันยังไม่ถูกติดตั้ง ให้ข้ามไป ไม่ให้กระทบหน้านี้)
      const purge = await supabase.rpc('purge_my_stale_drafts', { p_days: STALE_DAYS });
      if (purge.error) console.warn('Purge stale drafts skipped:', purge.error);

      const [reqResult, retResult] = await Promise.all([
        supabase
          .from('stock_requests')
          .select(
            'id, request_no, job_name, job_no, customer_name, purpose, created_at, updated_at, items:stock_request_items(id)'
          )
          .eq('requester_id', uid)
          .eq('status', 'draft')
          .order('updated_at', { ascending: false }),
        supabase
          .from('stock_return_drafts')
          .select(
            `id, draft_no, reason, request_id, updated_at,
             request:stock_requests!stock_return_drafts_request_id_fkey(request_no, job_name, job_no, customer_name, purpose),
             items:stock_return_draft_items(id)`
          )
          .eq('requester_id', uid)
          .order('updated_at', { ascending: false }),
      ]);

      if (reqResult.error) throw reqResult.error;
      const loadedRequests = reqResult.data ?? [];
      setRequestDrafts(loadedRequests);

      let loadedReturns = [];
      if (retResult.error) {
        // ยังไม่ได้รัน 3_drafts.sql: แสดงเฉพาะฉบับร่างใบเบิก
        console.warn('Load return drafts failed:', retResult.error);
      } else {
        loadedReturns = retResult.data ?? [];
      }
      setReturnDrafts(loadedReturns);

      // รูปย่อ/จำนวนรูปแนบ (เฉพาะเมื่อเปิดฟีเจอร์แนบรูป) พลาดแล้วแค่ไม่แสดง
      if (PHOTO_ATTACH_ENABLED) {
        const [request, ret] = await Promise.all([
          loadPhotoThumbs(supabase, 'stock_request', loadedRequests.map((d) => d.id)),
          loadPhotoThumbs(supabase, 'return_draft', loadedReturns.map((d) => d.id)),
        ]);
        setPhotoCounts({ request, ret });
      }
    } catch (error) {
      console.error('Load my drafts error:', error);
      setPageError(`โหลดฉบับร่างไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function run(id, confirmText, action, successText) {
    if (busyRef.current) return;
    if (confirmText && !window.confirm(confirmText)) return;
    busyRef.current = true;
    setBusyId(id);
    setPageError('');
    setPageMessage('');
    try {
      const result = await action();
      if (result?.error) throw result.error;
      setPageMessage(typeof successText === 'function' ? successText(result?.data) : successText);
      await load();
    } catch (error) {
      console.error('Draft action error:', error);
      setPageError(errorText(error));
    } finally {
      busyRef.current = false;
      setBusyId('');
    }
  }

  const submitRequestDraft = (draft) =>
    run(
      draft.id,
      `ยืนยันส่งฉบับร่าง ${draft.request_no} เพื่อขออนุมัติใช่หรือไม่?\nการส่งใบเบิกจะยังไม่ตัดสต็อก`,
      () => supabase.rpc('submit_stock_request_draft', { p_request_id: draft.id }),
      `ส่งใบเบิก ${draft.request_no} เพื่อขออนุมัติแล้ว (รอหัวหน้าแผนกอนุมัติ)`
    );

  const cancelRequestDraft = (draft) =>
    run(
      draft.id,
      `ยกเลิกฉบับร่าง ${draft.request_no} ใช่หรือไม่?`,
      () => supabase.rpc('cancel_stock_request', { p_request_id: draft.id, p_reason: 'ยกเลิกฉบับร่าง' }),
      `ยกเลิกฉบับร่าง ${draft.request_no} แล้ว`
    );

  const submitReturnDraft = (draft) =>
    run(
      draft.id,
      `ยืนยันส่งฉบับร่าง ${draft.draft_no} เป็นใบคืนของจริงหรือไม่?\n\nใบคืนของจะถูกส่งให้ผู้อนุมัติ แล้วรอผู้รับคืน (คลัง) ตรวจรับ จึงจะเพิ่มสต็อก`,
      () => supabase.rpc('submit_return_draft', { p_draft_id: draft.id }),
      (data) => {
        const result = Array.isArray(data) ? data[0] : data;
        return `ส่งใบคืนของ เลขที่ ${result?.return_request_no || '—'} เพื่อขออนุมัติแล้ว — สต็อกจะเพิ่มเมื่ออนุมัติและคลังตรวจรับ`;
      }
    );

  const deleteReturnDraft = (draft) =>
    run(
      draft.id,
      `ลบฉบับร่างใบคืนของ ${draft.draft_no} ใช่หรือไม่?`,
      () => supabase.rpc('delete_return_draft', { p_draft_id: draft.id }),
      `ลบฉบับร่าง ${draft.draft_no} แล้ว`
    );

  const total = requestDrafts.length + returnDrafts.length;

  return (
    <section className="parts-panel stock-request-history request-list-page">
      <RequestListStyle />

      <header className="request-list-header">
        <div>
          <h2 className="request-list-title">ฉบับร่างของฉัน</h2>
          <p style={{ color: '#667487', margin: '6px 0 0', fontSize: 13 }}>
            ใบเบิกและใบคืนของที่บันทึกไว้แต่ยังไม่ส่ง — ฉบับร่างที่ไม่ได้แก้ไขเกิน {STALE_DAYS} วันจะถูกลบอัตโนมัติ
          </p>
        </div>
        <button type="button" className="refresh-button" onClick={load} disabled={loading || !!busyId}>
          {loading ? 'กำลังโหลด...' : 'รีเฟรช'}
        </button>
      </header>

      {pageMessage && <p className="success-message" role="status">{pageMessage}</p>}
      {pageError && <p className="error-message" role="alert">{pageError}</p>}

      {loading && total === 0 ? <p className="empty-state">กำลังโหลดฉบับร่าง...</p> : null}
      {!loading && total === 0 && !pageError ? (
        <p className="empty-state">ยังไม่มีฉบับร่าง — กด "บันทึกฉบับร่าง" ในหน้าสร้างใบเบิก หรือหน้าคืนของ</p>
      ) : null}

      {requestDrafts.length > 0 && (
        <section className="history-detail-shell" style={{ display: 'grid', gap: 10 }}>
          <div className="history-section-heading">
            <h3>ใบเบิกฉบับร่าง</h3>
            <span>{requestDrafts.length.toLocaleString('th-TH')} ฉบับ</span>
          </div>
          {requestDrafts.map((draft) => (
            <div key={draft.id} style={cardStyle} {...clickable(() => onOpenRequest?.(draft.id), { disabled: !!busyId, label: `เปิดฉบับร่าง ${draft.request_no || ''}` })}>
              <div style={{ display: 'grid', gap: 3, minWidth: 0 }}>
                <strong>{draft.request_no}</strong>
                <span style={{ fontSize: 13 }}>{jobText(draft)}</span>
                <small style={{ color: '#667487' }}>
                  {(draft.items ?? []).length} รายการ · แก้ล่าสุด {formatDate(draft.updated_at)}
                </small>
                <PhotoCount info={photoCounts.request[String(draft.id)]} />
                <ExpiryNote updatedAt={draft.updated_at} />
              </div>
              <div className="draft-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="refresh-button" onClick={() => onOpenRequest?.(draft.id)} disabled={!!busyId}>
                  เปิด / แก้ไข
                </button>
                <button className="btn btn-primary btn-sm"
         type="button" onClick={() => submitRequestDraft(draft)}
         disabled={!!busyId}
        >
                  {busyId === draft.id ? 'กำลังดำเนินการ...' : 'ส่งขออนุมัติ'}
                </button>
                <button className="btn btn-danger btn-sm" type="button" onClick={() => cancelRequestDraft(draft)} disabled={!!busyId}>
                  ยกเลิก
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {returnDrafts.length > 0 && (
        <section className="history-detail-shell" style={{ display: 'grid', gap: 10 }}>
          <div className="history-section-heading">
            <h3>ใบคืนของฉบับร่าง</h3>
            <span>{returnDrafts.length.toLocaleString('th-TH')} ฉบับ (ยังไม่เพิ่มสต็อก)</span>
          </div>
          {returnDrafts.map((draft) => (
            <div key={draft.id} style={cardStyle} {...clickable(() => onEditReturnDraft?.(draft.request_id, draft.id), { disabled: !!busyId, label: `แก้ไขใบคืนของฉบับร่าง ${draft.draft_no || ''}` })}>
              <div style={{ display: 'grid', gap: 3, minWidth: 0 }}>
                <strong>{draft.draft_no}</strong>
                <span style={{ fontSize: 13 }}>
                  อ้างอิงใบเบิก {draft.request?.request_no || '—'} · {jobText(draft.request)}
                </span>
                <small style={{ color: '#667487' }}>
                  {(draft.items ?? []).length} รายการ · {draft.reason || 'ยังไม่ระบุเหตุผล'} · แก้ล่าสุด{' '}
                  {formatDate(draft.updated_at)}
                </small>
                <PhotoCount info={photoCounts.ret[String(draft.id)]} />
                <ExpiryNote updatedAt={draft.updated_at} />
              </div>
              <div className="draft-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="refresh-button"
                  onClick={() => onEditReturnDraft?.(draft.request_id, draft.id)}
                  disabled={!!busyId}
                >
                  แก้ไขต่อ
                </button>
                <button className="btn btn-primary btn-sm"
         type="button" onClick={() => submitReturnDraft(draft)}
         disabled={!!busyId}
        >
                  {busyId === draft.id ? 'กำลังดำเนินการ...' : 'ส่งคืนของ'}
                </button>
                <button className="btn btn-danger btn-sm" type="button" onClick={() => deleteReturnDraft(draft)} disabled={!!busyId}>
                  ลบ
                </button>
              </div>
            </div>
          ))}
        </section>
      )}
    </section>
  );
}
