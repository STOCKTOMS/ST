import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { applyRequestRefs } from '../../lib/stock/requestRefs.js';

export const TYPE_LABELS = {
  issue: 'จ่ายวัสดุ (ตัดสต็อก)',
  return: 'รับคืน (เพิ่มสต็อก)',
  receive: 'รับเข้า (เพิ่มสต็อก)',
  adjust: 'ปรับปรุงยอด',
  adjustment: 'ปรับปรุงยอด',
};

function numberText(value) {
  const n = Number(value || 0);
  return n.toLocaleString('th-TH', { maximumFractionDigits: 2 });
}

function dateText(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * โหลดยอดคงเหลือจริง (stock_balances) ของสินค้าที่แสดงในหน้า
 * คืนค่า { stockMap: { [part_id]: { onHand, reserved } }, stockLoading, stockError }
 */
export function usePartStock(parts) {
  const [stockMap, setStockMap] = useState({});
  const [stockLoading, setStockLoading] = useState(false);
  const [stockError, setStockError] = useState('');

  const idKey = useMemo(() => parts.map((part) => part.id).join(','), [parts]);

  useEffect(() => {
    const ids = idKey ? idKey.split(',') : [];
    if (ids.length === 0) {
      setStockMap({});
      return undefined;
    }

    let active = true;

    async function load() {
      setStockLoading(true);
      setStockError('');
      try {
        const { data, error } = await supabase
          .from('stock_balances')
          .select('part_id, quantity_on_hand, quantity_reserved')
          .in('part_id', ids);
        if (error) throw error;

        const map = {};
        for (const row of data ?? []) {
          const entry = (map[row.part_id] ||= { onHand: 0, reserved: 0 });
          entry.onHand += Number(row.quantity_on_hand || 0);
          entry.reserved += Number(row.quantity_reserved || 0);
        }
        if (active) setStockMap(map);
      } catch (err) {
        console.error('Load part stock error:', err);
        if (active) {
          setStockMap({});
          setStockError(`โหลดยอดคงเหลือไม่สำเร็จ: ${err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS ของ stock_balances'}`);
        }
      } finally {
        if (active) setStockLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [idKey, parts]);

  return { stockMap, stockLoading, stockError };
}

/** ประวัติการตัดสต็อก / เพิ่มสต็อก ของสินค้าหนึ่งรายการ */
export function StockHistoryPanel({ part, onClose }) {
  const [rows, setRows] = useState([]);
  const [names, setNames] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError('');
      try {
        let result = await supabase
          .from('stock_transactions')
          .select('*')
          .eq('part_id', part.id)
          .order('created_at', { ascending: false })
          .limit(200);

        // เผื่อตารางไม่มีคอลัมน์ created_at
        if (result.error) {
          result = await supabase.from('stock_transactions').select('*').eq('part_id', part.id).limit(200);
        }
        if (result.error) throw result.error;

        const list = result.data ?? [];
        const userIds = [...new Set(list.map((row) => row.performed_by).filter(Boolean))];
        const nameMap = {};
        if (userIds.length) {
          const profileResult = await supabase
            .from('profiles')
            .select('user_id, full_name')
            .in('user_id', userIds);
          for (const p of profileResult.data ?? []) {
            nameMap[p.user_id] = p.full_name || '';
          }
        }

        if (!active) return;
        const linked = await applyRequestRefs(list);
        if (!active) return;
        setRows(linked);
        setNames(nameMap);
      } catch (err) {
        console.error('Load stock history error:', err);
        if (active) setError(`โหลดประวัติสต็อกไม่สำเร็จ: ${err?.message || 'กรุณาตรวจสอบสิทธิ์ RLS ของ stock_transactions'}`);
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [part.id]);

  return (
    <section className="parts-panel" style={{ marginTop: 16 }}>
      <div className="parts-heading">
        <div>
          <h3>ประวัติสต็อก · {part.part_code} {part.part_name}</h3>
          <p className="description">รายการตัดสต็อกตอนจ่ายวัสดุ และเพิ่มสต็อกตอนรับคืน (ใหม่สุดอยู่บน)</p>
        </div>
        <button type="button" className="refresh-button" onClick={onClose}>
          ปิด
        </button>
      </div>

      {error && <p className="error-message">{error}</p>}

      <div className="table-wrap">
        <table className="parts-table stack-table">
          <thead>
            <tr>
              <th>วันที่เวลา</th>
              <th>ประเภท</th>
              <th>จำนวน</th>
              <th>เลขที่อ้างอิง</th>
              <th>ผู้ทำรายการ</th>
              <th>หมายเหตุ</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan="6" className="empty-state">กำลังโหลดประวัติ...</td>
              </tr>
            )}
            {!loading && !error && rows.length === 0 && (
              <tr>
                <td colSpan="6" className="empty-state">ยังไม่มีประวัติการตัดหรือเพิ่มสต็อกของสินค้านี้</td>
              </tr>
            )}
            {rows.map((row) => {
              const delta = Number(row.quantity_delta || 0);
              const label = TYPE_LABELS[row.transaction_type] || (delta < 0 ? 'ตัดสต็อก' : 'เพิ่มสต็อก');
              return (
                <tr key={row.id || row.idempotency_key}>
                  <td data-label="วันที่เวลา">{dateText(row.created_at || row.performed_at || row.transaction_at)}</td>
                  <td data-label="ประเภท">{label}</td>
                  <td data-label="จำนวน" style={{ fontWeight: 700, color: delta < 0 ? '#b91c1c' : '#15803d' }}>
                    {delta > 0 ? '+' : ''}
                    {numberText(delta)} {part.unit || ''}
                  </td>
                  <td data-label="เลขที่อ้างอิง">{row.reference_no || '-'}</td>
                  <td data-label="ผู้ทำรายการ">{names[row.performed_by] || '-'}</td>
                  <td data-label="หมายเหตุ">{row.note || '-'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
