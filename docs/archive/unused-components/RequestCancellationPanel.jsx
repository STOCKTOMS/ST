import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../../src/lib/core/supabase.js';

const CANCELLABLE_STATUSES = [
  'draft',
  'pending_department',
  'pending_final',
  'pending_approval',
  'approved',
  'pending_issue',
  'waiting_stock',
  'reserved',
];

const STATUS_LABELS = {
  draft: 'ฉบับร่าง',
  pending_department: 'รออนุมัติจากแผนก',
  pending_final: 'รออนุมัติขั้นสุดท้าย',
  pending_approval: 'รออนุมัติ',
  approved: 'อนุมัติแล้ว',
  pending_issue: 'รอคลังจ่ายวัสดุ',
  waiting_stock: 'รอสินค้า',
  reserved: 'จองสินค้าแล้ว',
};

function formatDate(value) {
  if (!value) return '-';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';

  return date.toLocaleString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function RequestCancellationPanel({ userId, isAdmin = false }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [cancellingId, setCancellingId] = useState('');
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const loadRequests = useCallback(async () => {
    if (!userId) {
      setRequests([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMessage('');

    try {
      let query = supabase
        .from('stock_requests')
        .select('id, request_no, purpose, status, created_at, requester_id')
        .in('status', CANCELLABLE_STATUSES)
        .order('created_at', { ascending: false })
        .limit(100);

      if (!isAdmin) {
        query = query.eq('requester_id', userId);
      }

      const { data, error } = await query;
      if (error) throw error;
      setRequests(data ?? []);
    } catch (err) {
      console.error('Load cancellable stock requests error:', err);
      setErrorMessage(
        'โหลดรายการใบเบิกที่ยกเลิกได้ไม่สำเร็จ กรุณาตรวจสอบสิทธิ์การอ่านตาราง stock_requests ใน Supabase'
      );
      setRequests([]);
    } finally {
      setLoading(false);
    }
  }, [userId, isAdmin]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests, reloadKey]);

  async function handleCancel(request) {
    const reasonInput = window.prompt(
      `ระบุเหตุผลในการยกเลิกใบเบิก ${request.request_no} (ไม่บังคับ):`,
      ''
    );

    if (reasonInput === null) return;

    const confirmed = window.confirm(
      `ยืนยันยกเลิกใบเบิก ${request.request_no} ใช่หรือไม่?\n\nระบบจะเก็บประวัติใบเบิกไว้ และไม่ลบข้อมูลถาวร`
    );

    if (!confirmed) return;

    setCancellingId(request.id);
    setMessage('');
    setErrorMessage('');

    try {
      const { data, error } = await supabase.rpc('cancel_stock_request', {
        p_request_id: request.id,
        p_reason: reasonInput.trim() || null,
      });

      if (error) throw error;

      setMessage(`ยกเลิกใบเบิก ${request.request_no} สำเร็จ`);
      setRequests((current) => current.filter((item) => item.id !== request.id));
      setReloadKey((current) => current + 1);

      if (!data || (Array.isArray(data) && data.length === 0)) {
        await loadRequests();
      }
    } catch (err) {
      console.error('Cancel stock request error:', err);
      setErrorMessage(
        err?.message ||
          'ยกเลิกใบเบิกไม่สำเร็จ กรุณาลองใหม่หรือติดต่อผู้ดูแลระบบ'
      );
    } finally {
      setCancellingId('');
    }
  }

  return (
    <section
      className="parts-panel"
      style={{ marginTop: 24, padding: 20 }}
      aria-labelledby="cancellable-requests-title"
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
          marginBottom: 16,
        }}
      >
        <div>
          <h3 id="cancellable-requests-title" style={{ margin: 0 }}>
            ยกเลิกใบเบิก
          </h3>
          <p className="description" style={{ marginTop: 6 }}>
            {isAdmin
              ? 'แสดงใบเบิกที่ยังยกเลิกได้ทั้งหมด'
              : 'แสดงใบเบิกของคุณที่ยังยกเลิกได้'}
            {' '}การยกเลิกจะเก็บประวัติไว้ในระบบ
          </p>
        </div>
        <button
          type="button"
          className="refresh-button"
          onClick={() => setReloadKey((current) => current + 1)}
          disabled={loading || Boolean(cancellingId)}
        >
          รีเฟรช
        </button>
      </div>

      {message && <p className="success-message">{message}</p>}
      {errorMessage && <p className="error-message">{errorMessage}</p>}

      {loading ? (
        <p className="description">กำลังโหลดรายการใบเบิก...</p>
      ) : requests.length === 0 ? (
        <p className="description">ไม่มีใบเบิกที่สามารถยกเลิกได้</p>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {requests.map((request) => (
            <article
              key={request.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 16,
                flexWrap: 'wrap',
                padding: 14,
                border: '1px solid #dbe3ee',
                borderRadius: 10,
                background: '#fff',
              }}
            >
              <div style={{ minWidth: 220, flex: '1 1 260px' }}>
                <strong>{request.request_no}</strong>
                <p style={{ margin: '5px 0', color: '#334155' }}>
                  {request.purpose || 'ไม่ได้ระบุวัตถุประสงค์'}
                </p>
                <small style={{ color: '#64748b' }}>
                  วันที่สร้าง: {formatDate(request.created_at)}
                  {' · '}
                  สถานะ: {STATUS_LABELS[request.status] || request.status}
                </small>
              </div>
              <button
                type="button"
                onClick={() => handleCancel(request)}
                disabled={Boolean(cancellingId)}
                style={{
                  border: '1px solid #dc2626',
                  borderRadius: 8,
                  padding: '9px 14px',
                  background: '#fff',
                  color: '#b91c1c',
                  fontWeight: 600,
                  cursor: cancellingId ? 'not-allowed' : 'pointer',
                  opacity: cancellingId && cancellingId !== request.id ? 0.55 : 1,
                }}
              >
                {cancellingId === request.id ? 'กำลังยกเลิก...' : 'ยกเลิกใบเบิก'}
              </button>
            </article>
          ))}
        </div>
      )}

      <p className="description" style={{ marginTop: 14, fontSize: 12 }}>
        หมายเหตุ: ใบเบิกที่จ่ายวัสดุแล้วหรือมีการจ่ายบางส่วน จะไม่สามารถยกเลิกทั้งใบผ่านเมนูนี้ได้ เพื่อรักษาความถูกต้องของยอดสต็อกและประวัติการจ่าย
      </p>
    </section>
  );
}
