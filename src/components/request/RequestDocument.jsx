import { supabase } from '../../lib/core/supabase.js';
import { PhotoGallery } from './PhotoAttach.jsx';
import { PHOTO_ATTACH_ENABLED } from '../../lib/core/features.js';

export const SIGNATURE_FONT =
  "'Segoe Script', 'Brush Script MT', 'Lucida Handwriting', 'Bradley Hand', cursive";

const DEPARTMENT_HEAD_ROLES = ['department_approver', 'approver'];

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('th-TH');
}

export function qtyText(value) {
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toLocaleString('th-TH', { maximumFractionDigits: 3 })
    : '—';
}

export function personLabel(person, fallbackId) {
  return (
    person?.full_name?.trim() ||
    (fallbackId ? `ผู้ใช้ ${String(fallbackId).slice(0, 8)}…` : 'ไม่ระบุ')
  );
}

/**
 * ชื่อผู้ลงนามที่ RLS ของตาราง profiles ไม่ให้อ่านตรง ๆ (บางบทบาทอ่านได้แค่ของตัวเอง) → เรียกฟังก์ชัน signer_names
 * (ต้องรัน migration 20261223_signer_names.sql) ถ้ายังไม่มีฟังก์ชันจะคืน Map ว่างโดยไม่ทำให้หน้าล้ม
 */
export const needsName = (person) => !person?.full_name?.trim();

export async function resolveNames(ids) {
  const list = [...new Set((ids || []).filter(Boolean))];
  const map = new Map();
  if (!list.length) return map;
  try {
    const { data, error } = await supabase.rpc('signer_names', { p_ids: list });
    if (error) throw error;
    (data ?? []).forEach((row) => map.set(row.user_id, row));
  } catch (error) {
    console.warn('signer_names failed:', error?.message || error);
  }
  return map;
}

/**
 * หัวหน้าแผนก = ผู้ใช้ในแผนกนั้นที่มีบทบาท department_approver (หรือ approver)
 * ถ้า RLS ไม่อนุญาตให้อ่าน จะคืนค่าว่างโดยไม่ทำให้หน้าล้ม
 */
export async function loadDepartmentApprovers(departmentId) {
  if (!departmentId) return [];
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('user_id, full_name, position, is_active, user_roles(role)')
      .eq('department_id', departmentId);
    if (error) throw error;
    return (data ?? []).filter(
      (row) =>
        row.is_active !== false &&
        (row.user_roles ?? []).some((r) => DEPARTMENT_HEAD_ROLES.includes(r.role))
    );
  } catch (error) {
    console.warn('Load department approvers failed:', error);
    return [];
  }
}

/** ลายเซ็นของผู้ใช้ที่ล็อกอินอยู่ (data URL) หรือ null ถ้ายังไม่มี */
export async function loadMySignature() {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth?.user) return null;
  const { data, error } = await supabase
    .from('user_signatures')
    .select('signature_data')
    .eq('user_id', auth.user.id)
    .maybeSingle();
  if (error) {
    console.warn('Load my signature failed:', error);
    return null;
  }
  return data?.signature_data || null;
}

/** โหลดข้อมูลใบเบิกครบชุดสำหรับแสดงเอกสารและลายเซ็น */
export async function loadRequestDocument(requestId) {
  const [requestResult, itemsResult, actionsResult, issuesResult] = await Promise.all([
    supabase
      .from('stock_requests')
      .select(`
        id, request_no, status, requester_id, department_id, warehouse_id,
        purpose, job_name, job_no, customer_name, other_reason, requester_signature_data,
        submitted_at, created_at, approved_at,
        requester:profiles!stock_requests_requester_id_fkey(user_id, full_name, position),
        department:departments!stock_requests_department_id_fkey(id, name),
        warehouse:warehouses!stock_requests_warehouse_id_fkey(name, code)
      `)
      .eq('id', requestId)
      .maybeSingle(),
    supabase
      .from('stock_request_items')
      .select(`
        id, part_id, location_id, description,
        quantity_requested, quantity_reserved, quantity_issued, note,
        part:parts!stock_request_items_part_id_fkey(part_code, part_name, unit)
      `)
      .eq('request_id', requestId)
      .order('created_at', { ascending: true }),
    supabase
      .from('approval_actions')
      .select(`
        id, approver_id, action, step_no, comment, acted_at, signature_data,
        approver:profiles!approval_actions_approver_id_fkey(user_id, full_name, position)
      `)
      .eq('request_id', requestId)
      .order('step_no', { ascending: true }),
    supabase
      .from('stock_issues')
      .select(`
        id, issue_no, issued_by, issued_at, note, signature_data,
        issuer:profiles!stock_issues_issued_by_fkey(user_id, full_name, position)
      `)
      .eq('request_id', requestId)
      .order('issued_at', { ascending: true }),
  ]);

  if (requestResult.error) throw requestResult.error;
  if (itemsResult.error) throw itemsResult.error;
  if (actionsResult.error) throw actionsResult.error;
  if (issuesResult.error) throw issuesResult.error;
  if (!requestResult.data) throw new Error('ไม่พบใบเบิก หรือไม่มีสิทธิ์เข้าถึง');

  const items = itemsResult.data ?? [];
  let actions = actionsResult.data ?? [];

  // บางบทบาท (เช่น ผู้อนุมัติจ่ายของและรับคืน) อ่านตาราง approval_actions ตรง ๆ ไม่ได้ตามสิทธิ์ RLS → ลายเซ็นผู้อนุมัติหาย
  // ถ้าไม่พบลายเซ็นผู้อนุมัติ ให้ลองเรียกฟังก์ชัน request_signoffs (ต้องรัน migration 20261224_request_signoffs.sql)
  if (!actions.some((a) => a.action === 'approved' && a.signature_data)) {
    try {
      const { data, error } = await supabase.rpc('request_signoffs', { p_request_id: requestId });
      if (error) throw error;
      if (data?.length) {
        actions = data.map((r) => ({
          id: r.id,
          approver_id: r.approver_id,
          action: r.action,
          step_no: r.step_no,
          comment: r.comment,
          acted_at: r.acted_at,
          signature_data: r.signature_data,
          approver: r.approver_id ? { user_id: r.approver_id, full_name: r.full_name, position: r.position } : null,
        }));
      }
    } catch (error) {
      console.warn('request_signoffs failed:', error?.message || error);
    }
  }

  // ยอดที่คลังรับคืนแล้ว ต่อรายการ
  const returnedByItem = {};
  if (items.length) {
    const returned = await supabase
      .from('stock_return_items')
      .select('request_item_id, quantity_returned')
      .in('request_item_id', items.map((item) => item.id));
    if (returned.error) throw returned.error;
    for (const row of returned.data ?? []) {
      returnedByItem[row.request_item_id] =
        (returnedByItem[row.request_item_id] || 0) + Number(row.quantity_returned || 0);
    }
  }

  const hasApproval = actions.some((a) => a.action === 'approved');
  const deptApprovers = hasApproval
    ? []
    : await loadDepartmentApprovers(requestResult.data.department_id);

  // เติมชื่อผู้ลงนามที่ join profiles แล้วอ่านไม่ได้ (ติดสิทธิ์) เพื่อไม่ให้ขึ้นเป็น "ผู้ใช้ xxxx…"
  const request = requestResult.data;
  const issues = issuesResult.data ?? [];
  const wanted = [];
  if (needsName(request.requester)) wanted.push(request.requester_id);
  actions.forEach((a) => needsName(a.approver) && wanted.push(a.approver_id));
  issues.forEach((i) => needsName(i.issuer) && wanted.push(i.issued_by));
  if (wanted.length) {
    const names = await resolveNames(wanted);
    if (needsName(request.requester) && names.get(request.requester_id)) request.requester = names.get(request.requester_id);
    actions.forEach((a) => {
      if (needsName(a.approver) && names.get(a.approver_id)) a.approver = names.get(a.approver_id);
    });
    issues.forEach((i) => {
      if (needsName(i.issuer) && names.get(i.issued_by)) i.issuer = names.get(i.issued_by);
    });
  }

  return {
    request,
    items,
    actions,
    issues,
    returnedByItem,
    deptApprovers,
  };
}

/* ---------------------------------------------------------- */
/* ส่วนข้อมูลหัวเอกสาร                                          */
/* ---------------------------------------------------------- */

function InfoField({ label, value }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8' }}>{label}</div>
      <div style={{ fontSize: 14, color: '#0f172a', overflowWrap: 'anywhere' }}>{value || '—'}</div>
    </div>
  );
}

export function RequestInfo({ request }) {
  const legacyOnly = !request.job_name && !request.job_no && !request.customer_name;
  return (
    <>
    <div
      style={{
        display: 'grid',
        gap: 12,
        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
        padding: 14,
        border: '1px solid #e2e8f0',
        borderRadius: 10,
        background: '#f8fafc',
      }}
    >
      <InfoField label="เลขที่ใบเบิก" value={request.request_no} />
      <InfoField label="ชื่องาน" value={request.job_name} />
      <InfoField label="เลขที่งาน" value={request.job_no} />
      <InfoField label="ชื่อลูกค้า" value={request.customer_name} />
      <InfoField label="เหตุผลอื่นๆ" value={request.other_reason} />
      {legacyOnly && <InfoField label="วัตถุประสงค์" value={request.purpose} />}
      <InfoField label="แผนก" value={request.department?.name} />
      <InfoField label="คลัง" value={request.warehouse?.name || request.warehouse?.code} />
    </div>
    {PHOTO_ATTACH_ENABLED && request.id && (
      <div style={{ marginTop: 10 }}>
        <PhotoGallery refType="stock_request" refId={request.id} />
      </div>
    )}
    </>
  );
}

/* ---------------------------------------------------------- */
/* ตารางรายการ: ลำดับ รหัสวัสดุ รายละเอียด จำนวนเบิก จำนวนคืน หน่วย หมายเหตุ */
/* ---------------------------------------------------------- */

export function ItemsTable({ items, returnedByItem = {}, extraColumns = [] }) {
  if (!items.length) return <p className="empty-state">ไม่พบรายการสินค้าในใบเบิกนี้</p>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="data-table items-table" style={{ width: '100%' }}>
        <thead>
          <tr>
            <th>ลำดับ</th>
            <th>รหัสวัสดุ</th>
            <th>รายละเอียด</th>
            <th>จำนวนเบิก</th>
            <th>จำนวนคืน</th>
            <th>หน่วย</th>
            <th>หมายเหตุ</th>
            {extraColumns.map((col) => (
              <th key={col.header}>{col.header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <tr key={item.id}>
              <td>{index + 1}</td>
              <td>{item.part?.part_code || item.part_id}</td>
              <td>{item.description || item.part?.part_name || '—'}</td>
              <td>{qtyText(item.quantity_requested)}</td>
              <td>{qtyText(returnedByItem[item.id] || 0)}</td>
              <td>{item.part?.unit || '—'}</td>
              <td>{item.note || '—'}</td>
              {extraColumns.map((col) => (
                <td key={col.header}>{col.render(item)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------------------------------------------------- */
/* ลายเซ็น                                                      */
/* ---------------------------------------------------------- */

/**
 * state: 'signed' | 'pending' | 'rejected'
 * ลายเซ็นแสดงจากชื่อผู้ดำเนินการจริงในระบบ พร้อมวันเวลา
 */
export function SignatureCell({
  title,
  role,
  state = 'pending',
  name,
  signatureImage,
  position,
  at,
  atText,
  pendingText,
  note,
}) {
  const color = state === 'rejected' ? '#b91c1c' : state === 'signed' ? '#1e3a8a' : '#94a3b8';
  return (
    <div
      style={{
        border: '1px solid #cbd5e1',
        borderRadius: 10,
        padding: 12,
        background: '#fff',
        display: 'grid',
        gap: 6,
        alignContent: 'start',
        minWidth: 0,
      }}
    >
      <div style={{ fontSize: 13, fontWeight: 700, color: '#334155' }}>
        {title}
        {role ? <small style={{ fontWeight: 400, color: '#64748b' }}> {role}</small> : null}
      </div>

      <div
        style={{
          minHeight: 54,
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'center',
          borderBottom: '1px solid #94a3b8',
          paddingBottom: 4,
          textAlign: 'center',
        }}
      >
        {state === 'signed' && signatureImage ? (
          <img
            src={signatureImage}
            alt={`ลายเซ็น ${name}`}
            style={{ maxWidth: '100%', maxHeight: 70, objectFit: 'contain' }}
          />
        ) : state === 'signed' ? (
          <span style={{ fontFamily: SIGNATURE_FONT, fontSize: 24, color, overflowWrap: 'anywhere' }}>
            {name}
          </span>
        ) : state === 'rejected' ? (
          <span style={{ color, fontWeight: 700 }}>ไม่อนุมัติ</span>
        ) : (
          <span style={{ color, fontSize: 13 }}>{pendingText || 'รอลงนาม'}</span>
        )}
      </div>

      {state !== 'pending' && (
        <div style={{ textAlign: 'center', fontSize: 13, color: '#0f172a' }}>
          {name}{position ? <div style={{ color: '#64748b', fontSize: 12 }}>{position}</div> : null}
        </div>
      )}

      <div style={{ textAlign: 'center', fontSize: 12, color: '#64748b' }}>
        {state === 'pending' ? 'วันที่: —' : at ? `วันที่: ${formatDateTime(at)}` : atText || ''}
      </div>

      {note ? (
        <div style={{ fontSize: 12, color: state === 'rejected' ? '#b91c1c' : '#64748b', textAlign: 'center' }}>
          {note}
        </div>
      ) : null}
    </div>
  );
}

/**
 * ผู้รับของหรือคืนของ (ผู้จัดทำใบเบิก) → ผู้อนุมัติใบเบิก → ผู้อนุมัติจ่ายของและรับคืน
 * ลงนามอัตโนมัติจากข้อมูลจริงของแต่ละขั้นตอน
 */
export function SignatureSection({ doc, approverNote, issuerNote }) {
  const { request, actions, issues, deptApprovers } = doc;
  const cells = [];

  cells.push(
    <SignatureCell
      key="requester"
      title="ผู้รับของหรือคืนของ"
      role=""
      state="signed"
      name={personLabel(request.requester, request.requester_id)}
      signatureImage={request.requester_signature_data}
      position={request.requester?.position}
      at={request.submitted_at || request.created_at}
    />
  );

  const approved = actions.filter((a) => a.action === 'approved');
  const rejected = actions.find((a) => a.action === 'rejected');

  approved.forEach((a) => {
    cells.push(
      <SignatureCell
        key={a.id}
        title={a.step_no === 2 ? 'ผู้อนุมัติขั้นสุดท้าย' : 'ผู้อนุมัติใบเบิก'}
        role={a.step_no === 2 ? '' : '(หัวหน้าแผนก)'}
        state="signed"
        name={personLabel(a.approver, a.approver_id)}
        signatureImage={a.signature_data}
        position={a.approver?.position}
        at={a.acted_at}
        note={a.comment || ''}
      />
    );
  });

  if (rejected) {
    cells.push(
      <SignatureCell
        key={rejected.id}
        title="ผู้อนุมัติใบเบิก"
        state="rejected"
        name={personLabel(rejected.approver, rejected.approver_id)}
        position={rejected.approver?.position}
        at={rejected.acted_at}
        note={rejected.comment ? `เหตุผล: ${rejected.comment}` : ''}
      />
    );
  } else if (approved.length === 0) {
    const names = deptApprovers.map((p) => personLabel(p)).join(', ');
    cells.push(
      <SignatureCell
        key="approver-pending"
        title="ผู้อนุมัติใบเบิก"
        role="(หัวหน้าแผนก)"
        state="pending"
        pendingText={names ? `รอ ${names}` : 'รอการอนุมัติ'}
        note={approverNote}
      />
    );
  } else if (request.status === 'pending_final') {
    cells.push(
      <SignatureCell
        key="final-pending"
        title="ผู้อนุมัติขั้นสุดท้าย"
        state="pending"
        pendingText="รอการอนุมัติขั้นสุดท้าย"
        note={approverNote}
      />
    );
  }

  if (!rejected && request.status !== 'cancelled') {
    if (issues.length === 0) {
      cells.push(
        <SignatureCell
          key="issuer-pending"
          title="ผู้อนุมัติจ่ายของและรับคืน"
          role=""
          state="pending"
          pendingText="รอจ่ายวัสดุ"
          note={issuerNote}
        />
      );
    } else {
      issues.forEach((issue, index) => {
        cells.push(
          <SignatureCell
            key={issue.id}
            title={issues.length > 1 ? `ผู้อนุมัติจ่ายของและรับคืน (ครั้งที่ ${index + 1})` : 'ผู้อนุมัติจ่ายของและรับคืน'}
            role=""
            state="signed"
            name={personLabel(issue.issuer, issue.issued_by)}
            signatureImage={issue.signature_data}
            position={issue.issuer?.position}
            at={issue.issued_at}
            note={issue.issue_no ? `เลขที่จ่าย ${issue.issue_no}` : ''}
          />
        );
      });
    }
  }

  return (
    <div
      style={{
        display: 'grid',
        gap: 12,
        gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
        marginTop: 16,
      }}
    >
      {cells}
    </div>
  );
}
