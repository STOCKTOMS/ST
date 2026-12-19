import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import Icon from '../../components/common/Icon.jsx';
import PushToggle from '../../components/user/PushToggle.jsx';
import { PUSH_CONFIGURED } from '../../lib/core/features.js';

/**
 * ตั้งค่าแจ้งเตือนเข้า LINE (ผู้ใช้แต่ละคนเชื่อมบัญชีของตัวเอง)
 * ขั้นตอน: กด "สร้างรหัสเชื่อมต่อ" → เพิ่มเพื่อน LINE Official Account → ส่งรหัส 6 หลักในแชท
 * → ระบบ (Edge Function line-webhook) จับคู่ให้อัตโนมัติ แล้วหน้านี้จะเปลี่ยนเป็น "เชื่อมต่อแล้ว"
 */
const OA_ID = import.meta.env.VITE_LINE_OA_ID || '@744zbpfd'; // LINE Official Account ของระบบ
// รูป QR code ฝังอยู่ท้ายไฟล์นี้ (data URI) จึงไม่ต้องวางไฟล์รูปแยก

export default function LineSettingsPage({ userId, isAdmin = false }) {
  const [link, setLink] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState(null); // { code, expires_at }
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const pollRef = useRef(null);
  const [watch, setWatch] = useState({ enabled: true, include_login: false });
  const [copied, setCopied] = useState(false);

  // ข้อความ LINE ที่ส่งไม่สำเร็จใน 7 วันล่าสุด (เฉพาะ admin) — ตาราง line_delivery_failures จาก line-push
  const [failures, setFailures] = useState(null); // null = ยังไม่โหลด/ไม่มีตาราง
  useEffect(() => {
    if (!isAdmin) return;
    const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
    supabase
      .from('line_delivery_failures')
      .select('id, reason, target_page, created_at', { count: 'exact' })
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(5)
      .then(({ data, count, error: failError }) => {
        if (!failError) setFailures({ total: count ?? (data ?? []).length, recent: data ?? [] });
      });
  }, [isAdmin]);

  // ตั้งค่า "ติดตามความเคลื่อนไหวทั้งระบบ" (เฉพาะ admin)
  useEffect(() => {
    if (!isAdmin || !userId) return;
    supabase
      .from('admin_watch_settings')
      .select('enabled, include_login')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setWatch({ enabled: data.enabled, include_login: data.include_login });
      });
  }, [isAdmin, userId]);

  async function saveWatch(patch) {
    const previous = watch;
    const next = { ...watch, ...patch };
    setError('');
    setWatch(next);
    const { error: err } = await supabase
      .from('admin_watch_settings')
      .upsert({ user_id: userId, ...next, updated_at: new Date().toISOString() });
    if (err) {
      // บันทึกไม่สำเร็จ → คืนค่าเดิม ไม่ให้ช่องติ๊กโชว์ค่าที่ไม่ได้ถูกบันทึกจริง
      setWatch(previous);
      setError(`บันทึกการตั้งค่าไม่สำเร็จ: ${err.message}`);
    }
  }

  const loadLink = useCallback(async () => {
    if (!userId) return null;
    const { data, error: err } = await supabase
      .from('line_links')
      .select('line_user_id, display_name, enabled, linked_at')
      .eq('user_id', userId)
      .maybeSingle();
    if (err) {
      setError(`โหลดสถานะ LINE ไม่สำเร็จ: ${err.message}`);
      return null;
    }
    setLink(data);
    return data;
  }, [userId]);

  useEffect(() => {
    let active = true;
     
    loadLink().finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [loadLink]);

  // ระหว่างรอผู้ใช้ส่งรหัสใน LINE ให้เช็กสถานะทุก 3 วินาที
  useEffect(() => {
    if (!code) return undefined;
    pollRef.current = setInterval(async () => {
      const data = await loadLink();
      if (data) setCode(null);
    }, 3000);
    const tick = setInterval(() => setNow(Date.now()), 1000); // นับถอยหลังเดินทุกวินาที
    return () => {
      clearInterval(pollRef.current);
      clearInterval(tick);
    };
  }, [code, loadLink]);

  async function createCode() {
    setBusy(true);
    setError('');
    try {
      const { data, error: err } = await supabase.rpc('create_line_link_code');
      if (err) throw err;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.code) throw new Error('ระบบไม่ได้ส่งรหัสกลับมา');
      setCode(row);
      setNow(Date.now());
    } catch (err) {
      setError(`สร้างรหัสไม่สำเร็จ: ${err?.message || err}`);
    } finally {
      setBusy(false);
    }
  }

  async function toggleEnabled() {
    setBusy(true);
    setError('');
    const { error: err } = await supabase
      .from('line_links')
      .update({ enabled: !link.enabled })
      .eq('user_id', userId);
    if (err) setError(err.message);
    await loadLink();
    setBusy(false);
  }

  async function unlink() {
    if (!window.confirm('ยกเลิกการเชื่อมต่อ LINE ใช่หรือไม่?')) return;
    setBusy(true);
    setError('');
    const { error: err } = await supabase.from('line_links').delete().eq('user_id', userId);
    if (err) setError(`ยกเลิกการเชื่อมต่อไม่สำเร็จ: ${err.message}`); // ยังเชื่อมอยู่จริง จึงไม่ล้างสถานะบนหน้าจอ
    else setLink(null);
    setBusy(false);
  }

  async function copyOaId() {
    try {
      await navigator.clipboard.writeText(OA_ID);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('คัดลอก LINE ID', OA_ID);
    }
  }

  const secondsLeft = code ? Math.max(0, Math.floor((new Date(code.expires_at).getTime() - now) / 1000)) : 0;
  const addUrl = OA_ID ? `https://line.me/R/ti/p/${encodeURIComponent(OA_ID)}` : '';

  return (
    <section className="parts-panel">
      <style>{`
        .line-card { display: grid; gap: 14px; max-width: 640px; }
        .line-status { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-radius: 12px; border: 1px solid #e1e8f1; background: #f8fafc; }
        .line-status.on { background: #ecfdf5; border-color: #a7f3d0; }
        .line-dot { width: 12px; height: 12px; border-radius: 50%; background: #94a3b8; }
        .line-status.on .line-dot { background: #16a34a; }
        .line-code { font-size: 34px; letter-spacing: .3em; font-weight: 700; color: #06c755; text-align: center;
          padding: 14px; border: 2px dashed #06c755; border-radius: 12px; background: #f0fff6; }
        .line-steps { margin: 0; padding-left: 20px; display: grid; gap: 6px; color: #334155; }
        .line-actions { display: flex; flex-wrap: wrap; gap: 8px; }
        .line-oa { display: flex; align-items: center; gap: 16px; padding: 14px 16px; border-radius: 12px; border: 1px solid #bbf7d0; background: #f0fff6; flex-wrap: wrap; }
        .line-oa img { width: 132px; height: 132px; border-radius: 8px; background: #fff; border: 1px solid #e1e8f1; }
        .line-oa-info { display: grid; gap: 6px; }
        .line-oa-id { font-size: 20px; font-weight: 700; color: #06c755; }
        .line-green { background: #06c755 !important; color: #fff !important; border-color: #06c755 !important; }
      `}</style>

      <div className="parts-heading">
        <div>
          <h3>แจ้งเตือนเข้า LINE</h3>
          <p className="description">รับแจ้งเตือนใบเบิก การอนุมัติ การจ่ายของ และการรับคืน ผ่านแชท LINE ของคุณ</p>
        </div>
      </div>

      {error && <p className="error-message">{error}</p>}
      {loading ? (
        <p className="empty-state">กำลังโหลด...</p>
      ) : (
        <div className="line-card">
          <div className={`line-status ${link ? 'on' : ''}`}>
            <span className="line-dot" />
            <div>
              <strong>{link ? 'เชื่อมต่อ LINE แล้ว' : 'ยังไม่ได้เชื่อมต่อ LINE'}</strong>
              {link && (
                <div style={{ fontSize: 13, color: '#475569' }}>
                  {link.display_name ? `${link.display_name} · ` : ''}
                  {link.enabled ? 'เปิดรับแจ้งเตือน' : 'ปิดรับแจ้งเตือนชั่วคราว'}
                </div>
              )}
            </div>
          </div>


          <div className="line-oa">
            <img src={OA_QR_DATA_URI} alt="QR code LINE Official Account" />
            <div className="line-oa-info">
              <strong>LINE Official Account ของระบบ</strong>
              <span className="line-oa-id">{OA_ID}</span>
              <span className="description">สแกน QR code หรือค้นหา LINE ID นี้เพื่อเพิ่มเพื่อน</span>
              <div className="line-actions">
                <button type="button" className="refresh-button" onClick={copyOaId}>
                  {copied ? 'คัดลอกแล้ว' : 'คัดลอก LINE ID'}
                </button>
                {addUrl && (
                  <a className="refresh-button line-green" href={addUrl} target="_blank" rel="noreferrer">
                    เพิ่มเพื่อน
                  </a>
                )}
              </div>
            </div>
          </div>

          {isAdmin && (
            <div className="line-status" style={{ display: 'grid', gap: 8 }}>
              <strong>ติดตามความเคลื่อนไหวทั้งระบบ (สำหรับผู้ดูแลระบบ)</strong>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  checked={watch.enabled}
                  onChange={(e) => saveWatch({ enabled: e.target.checked })}
                />
                รับแจ้งเตือนการกระทำของผู้ใช้ทุกคน (กระดิ่ง + LINE)
              </label>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  checked={watch.include_login}
                  disabled={!watch.enabled}
                  onChange={(e) => saveWatch({ include_login: e.target.checked })}
                />
                รวมการเข้าสู่ระบบด้วย
              </label>
            </div>
          )}

          {isAdmin && failures && (
            <div className={`line-status ${failures.total === 0 ? 'on' : ''}`} style={{ display: 'grid', gap: 6 }}>
              <strong>
                {failures.total === 0
                  ? 'ข้อความ LINE 7 วันล่าสุด: ส่งสำเร็จทั้งหมด'
                  : `ข้อความ LINE ส่งไม่สำเร็จ ${failures.total} รายการใน 7 วันล่าสุด`}
              </strong>
              {failures.recent.map((f) => (
                <span key={f.id} style={{ fontSize: 13, color: '#475569' }}>
                  {new Date(f.created_at).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })} ·{' '}
                  {{ quota_hard_limit: 'โควตาข้อความรายเดือนเต็ม', quota_soft_limit: 'โควตาใกล้เต็ม (ข้ามเรื่องรอง)', push_failed: 'LINE ตอบกลับว่าส่งไม่ได้' }[f.reason] ?? f.reason}
                  {f.target_page ? ` · หน้า ${f.target_page}` : ''}
                </span>
              ))}
            </div>
          )}

          {link ? (
            <div className="line-actions">
              <button type="button" className="refresh-button" onClick={toggleEnabled} disabled={busy}>
                {link.enabled ? 'ปิดแจ้งเตือนชั่วคราว' : 'เปิดแจ้งเตือน'}
              </button>
              <button type="button" className="btn btn-danger" onClick={unlink} disabled={busy}>
                <Icon name="trash" size={15} /> ยกเลิกการเชื่อมต่อ
              </button>
            </div>
          ) : (
            <>
              {!code && (
                <div className="line-actions">
                  <button type="button" className="refresh-button line-green" onClick={createCode} disabled={busy}>
                    <Icon name="message-circle" size={15} /> สร้างรหัสเชื่อมต่อ
                  </button>
                </div>
              )}

              {code && (
                <>
                  <div className="line-code">{code.code}</div>
                  <ol className="line-steps">
                    <li>
                      เพิ่มเพื่อน LINE Official Account ของระบบ
                      {addUrl && (
                        <>
                          {' '}
                          (<a href={addUrl} target="_blank" rel="noreferrer">กดเพื่อเพิ่มเพื่อน {OA_ID}</a>)
                        </>
                      )}
                    </li>
                    <li>พิมพ์รหัส 6 หลักด้านบนส่งในแชทนั้น</li>
                    <li>รอสักครู่ หน้านี้จะเปลี่ยนเป็น “เชื่อมต่อแล้ว” อัตโนมัติ</li>
                  </ol>
                  <p className="description">
                    {secondsLeft > 0
                      ? `รหัสหมดอายุใน ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')} นาที`
                      : 'รหัสหมดอายุแล้ว กรุณาสร้างรหัสใหม่'}
                  </p>
                  <div className="line-actions">
                    <button type="button" className="refresh-button" onClick={createCode} disabled={busy}>
                      สร้างรหัสใหม่
                    </button>
                  </div>
                </>
              )}
            </>
          )}

          {PUSH_CONFIGURED && (
            <div className="line-status" style={{ display: 'grid' }}>
              <PushToggle />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

const OA_QR_DATA_URI =
  'data:image/png;base64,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';
