import { useMemo, useState } from 'react';
import { supabase } from '../../lib/core/supabase.js';
import { getSpecialDay, readPreviewDate } from '../../lib/theme/specialDays.js';

// --------------------------------------------------
// สไตล์ของหน้าเข้าสู่ระบบ (ใช้ตัวแปรสีจาก index.css)
// --------------------------------------------------
const styles = `
.lg-page { min-height: 100svh; display: flex; flex-direction: column;
  background:
    radial-gradient(1000px 420px at 85% -10%, var(--lg-tint, var(--primary-soft, #edf3f9)) 0%, transparent 70%),
    radial-gradient(800px 380px at -10% 110%, var(--lg-tint, var(--primary-soft, #edf3f9)) 0%, transparent 70%),
    var(--bg, #f6f8fa);
  color: var(--text, #2c3a4b); }
.lg-topbar { display: flex; align-items: center; gap: 12px; padding: 20px clamp(16px, 4vw, 40px); }
.lg-brand-icon { width: 46px; height: 46px; display: grid; place-items: center; border-radius: 12px;
  background: var(--lg-accent, var(--primary-dark, #2f5d8f)); color: #fff; font-size: 26px; font-weight: 700; }
.lg-brand-name { margin: 0; font-size: 21px; letter-spacing: 1px; line-height: 1.2; }
.lg-brand-sub { margin: 2px 0 0; font-size: 10px; letter-spacing: 1.5px; color: var(--muted, #667487); }

.lg-main { flex: 1; width: min(1100px, 92%); margin: 0 auto; padding: 24px 0 48px;
  display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(340px, 0.9fr); align-items: center; gap: clamp(32px, 6vw, 72px); }

.lg-eyebrow { color: var(--lg-accent, var(--primary-dark, #2f5d8f)); font-size: 11px; font-weight: 700; letter-spacing: 1.8px; }
.lg-hero h2 { margin: 12px 0 14px; font-size: clamp(28px, 4vw, 40px); line-height: 1.45; }
.lg-hero-desc { color: var(--muted, #667487); font-size: 15px; line-height: 1.9; max-width: 460px; }
.lg-features { list-style: none; margin: 30px 0 0; padding: 0; display: grid; gap: 14px; }
.lg-features li { display: flex; align-items: center; gap: 12px; font-size: 14px; color: #3e4d60; }
.lg-feat-icon { flex: none; width: 38px; height: 38px; display: grid; place-items: center; border-radius: 10px;
  background: var(--surface, #fff); border: 1px solid var(--primary-line, #dbe6f1); color: var(--lg-accent, var(--primary-dark, #2f5d8f)); }
.lg-feat-icon svg { width: 20px; height: 20px; }

.lg-card { width: 100%; max-width: 460px; justify-self: end; background: var(--surface, #fff);
  border: 1px solid var(--border-soft, #ebeff4); border-radius: 20px;
  padding: clamp(24px, 5vw, 40px); box-shadow: 0 15px 50px #193c6812; }
.lg-card-icon { width: 52px; height: 52px; display: grid; place-items: center; border-radius: 14px;
  background: var(--lg-tint, var(--primary-soft, #edf3f9)); color: var(--lg-accent, var(--primary-dark, #2f5d8f)); }
.lg-card-icon svg { width: 26px; height: 26px; }
.lg-card h2 { margin: 18px 0 4px; font-size: 25px; line-height: 1.4; }
.lg-card-desc { color: var(--muted-2, #7d8a9b); font-size: 14px; line-height: 1.8; }

.lg-form { margin-top: 22px; display: grid; gap: 6px; }
.lg-label { margin-top: 10px; font-size: 13px; font-weight: 600; color: var(--text-strong, #26384d); }
.lg-field { position: relative; }
.lg-field > svg.lg-lead { position: absolute; left: 14px; top: 50%; transform: translateY(-50%);
  width: 19px; height: 19px; color: var(--muted-2, #7d8a9b); pointer-events: none; }
.lg-input { width: 100%; padding: 13px 46px 13px 44px; border: 1px solid var(--border, #e3e8ee); border-radius: 10px;
  background: #fff; font-size: 15px; color: var(--text, #2c3a4b); outline: none; transition: border-color .15s, box-shadow .15s; }
.lg-input:focus { border-color: var(--lg-accent, var(--primary-dark, #2f5d8f)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--lg-accent, #2f5d8f) 18%, transparent); }
.lg-eye { position: absolute; top: 50%; right: 6px; transform: translateY(-50%); width: 36px; height: 36px;
  display: grid; place-items: center; border: 0; border-radius: 8px; background: transparent;
  color: var(--muted-2, #7d8a9b); cursor: pointer; }
.lg-eye:hover { background: var(--lg-tint, var(--primary-soft, #edf3f9)); color: var(--lg-accent, var(--primary-dark, #2f5d8f)); }
.lg-eye svg { width: 20px; height: 20px; }

.lg-btn { width: 100%; margin-top: 18px; padding: 14px; border: 0; border-radius: 10px;
  background: var(--lg-accent, var(--primary-dark, #2f5d8f)); color: #fff; font-size: 15px; font-weight: 700; cursor: pointer;
  transition: background .15s, transform .05s; }
.lg-btn:hover:not(:disabled) { filter: brightness(.9); }
.lg-btn:active:not(:disabled) { transform: translateY(1px); }
.lg-btn:disabled { background: #a3b1c2; cursor: wait; }
.lg-link { display: block; width: 100%; margin-top: 10px; padding: 10px; border: 0; background: transparent;
  color: var(--lg-accent, var(--primary, #3f72a8)); font-size: 14px; cursor: pointer; border-radius: 8px; }
.lg-link:hover:not(:disabled) { background: var(--lg-tint, var(--primary-soft, #edf3f9)); color: var(--lg-accent, var(--primary-dark, #2f5d8f)); }
.lg-link:disabled { cursor: wait; opacity: .7; }

.lg-alert { margin-top: 16px; display: flex; gap: 10px; align-items: flex-start; padding: 12px 14px;
  border-radius: 10px; font-size: 14px; line-height: 1.7; overflow-wrap: anywhere; border: 1px solid transparent; }
.lg-alert svg { flex: none; width: 20px; height: 20px; margin-top: 2px; }
.lg-alert.is-success { background: #e5f6ec; color: #1b6b3c; border-color: #bde5cc; }
.lg-alert.is-error { background: #fdeaea; color: #9b1c1c; border-color: #f4c3c3; }

.lg-footer { text-align: center; padding: 16px; color: #8190a5; font-size: 11px; }

@media (max-width: 860px) {
  .lg-main { grid-template-columns: 1fr; gap: 28px; padding-top: 8px; }
  .lg-hero { display: none; }
  .lg-card { justify-self: stretch; max-width: none; margin: 0 auto; }
}

/* ---------- ธีมวันสำคัญ ---------- */
.lg-hero.is-themed { position: relative; overflow: hidden; border-radius: 24px; min-height: 380px;
  padding: clamp(28px, 4vw, 48px); color: #fff;
  background: linear-gradient(135deg, var(--th-from), var(--th-to));
  box-shadow: 0 20px 50px color-mix(in srgb, var(--th-from) 30%, transparent); }
.lg-hero.is-themed .lg-eyebrow, .lg-hero.is-themed h2, .lg-hero.is-themed .lg-hero-desc { color: #fff; position: relative; }
.lg-hero.is-themed .lg-eyebrow { opacity: .85; }
.lg-hero.is-themed .lg-hero-desc { opacity: .9; }
.lg-big-emoji { font-size: 68px; line-height: 1; margin-bottom: 18px; position: relative; }
.lg-deco { position: absolute; pointer-events: none; opacity: .92; animation: lg-float 5.5s ease-in-out infinite; }
.lg-hero.is-calm .lg-deco { display: none; }
@keyframes lg-float { 0%, 100% { transform: translateY(0) rotate(-4deg); } 50% { transform: translateY(-14px) rotate(4deg); } }
.lg-chip { display: inline-flex; align-items: center; gap: 6px; margin-bottom: 14px; padding: 6px 12px; border-radius: 99px;
  font-size: 13px; font-weight: 600; color: var(--lg-accent);
  background: color-mix(in srgb, var(--lg-accent) 10%, #fff); border: 1px solid color-mix(in srgb, var(--lg-accent) 25%, #fff); }
.lg-banner { display: none; align-items: center; gap: 12px; padding: 14px 16px; border-radius: 16px; color: #fff;
  background: linear-gradient(135deg, var(--th-from), var(--th-to)); }
.lg-banner .lg-banner-emoji { font-size: 34px; line-height: 1; }
.lg-banner strong { display: block; font-size: 15px; color: #fff; }
.lg-banner span { font-size: 13px; opacity: .9; }
@media (prefers-reduced-motion: reduce) { .lg-deco { animation: none; } }
@media (max-width: 860px) { .lg-banner { display: flex; } .lg-hero.is-themed { display: none; } }
`;

// ---------- ไอคอน SVG ----------
const sp = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2,
  strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const LockIcon = (p) => (<svg {...sp} {...p}><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>);
const UserIcon = (p) => (<svg {...sp} {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" /></svg>);
const BoxIcon = (p) => (<svg {...sp} {...p}><path d="M21 8 12 3 3 8v8l9 5 9-5V8Z" /><path d="m3 8 9 5 9-5M12 13v8" /></svg>);
const CheckListIcon = (p) => (<svg {...sp} {...p}><path d="M9 11l3 3 8-8" /><path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9" /></svg>);
const BellIcon = (p) => (<svg {...sp} {...p}><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10 21a2 2 0 0 0 4 0" /></svg>);
const EyeIcon = (p) => (<svg {...sp} {...p}><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>);
const EyeOffIcon = (p) => (<svg {...sp} {...p}><path d="M17.9 17.9A10.1 10.1 0 0 1 12 19c-6.4 0-10-7-10-7a17.7 17.7 0 0 1 4.1-4.9M9.9 5.2A9.7 9.7 0 0 1 12 5c6.4 0 10 7 10 7a17.8 17.8 0 0 1-2.2 3.2M1 1l22 22" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></svg>);
const AlertIcon = (p) => (<svg {...sp} {...p}><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>);
const CheckCircleIcon = (p) => (<svg {...sp} {...p}><circle cx="12" cy="12" r="10" /><path d="m8 12 3 3 5-6" /></svg>);

// --------------------------------------------------
// แบบฟอร์มเข้าสู่ระบบด้วย Username + Password
// --------------------------------------------------
export default function LoginForm() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState('error');
  const [submitting, setSubmitting] = useState(false);
  

  async function handleLogin(event) {
    event.preventDefault();
    setMessage('');
    setSubmitting(true);

    try {
      const normalizedUsername = username.trim().toLowerCase();
      const { data, error } = await supabase.functions.invoke('login-with-username', {
        body: { username: normalizedUsername, password },
      });
      if (error) {
        let detail = '';
        try { detail = (await error.context?.json?.())?.error || ''; } catch { /* ignore */ }
        throw new Error(detail || 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
      }
      if (!data?.access_token || !data?.refresh_token) {
        throw new Error(data?.error || 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
      }
      const { error: sessionError } = await supabase.auth.setSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
      });
      if (sessionError) throw sessionError;
      if (data.must_change_password === true) {
        window.location.assign('/set-password?force=1');
      }
    } catch (err) {
      console.error('Login error:', err);
      setMessage(err?.message || 'เข้าสู่ระบบไม่สำเร็จ กรุณาตรวจสอบ Username และ Password');
      setMessageType('error');
    } finally {
      setSubmitting(false);
    }
  }

  function handleForgotPassword() {
    setMessage('หากลืมรหัสผ่าน กรุณาติดต่อผู้ดูแลระบบเพื่อกำหนดรหัสผ่านใหม่');
    setMessageType('success');
  }

  const busy = submitting;

  return (
    <form className="lg-form" onSubmit={handleLogin}>
      <label className="lg-label" htmlFor="username">Username</label>
      <div className="lg-field">
        <UserIcon className="lg-lead" />
        <input
          id="username"
          className="lg-input"
          type="text"
          autoComplete="username"
          placeholder="กรอกชื่อผู้ใช้"
          value={username}
          onChange={(event) => {
            setUsername(event.target.value);
            setMessage('');
          }}
          required
        />
      </div>

      <label className="lg-label" htmlFor="password">รหัสผ่าน</label>
      <div className="lg-field">
        <LockIcon className="lg-lead" />
        <input
          id="password"
          className="lg-input"
          type={showPassword ? 'text' : 'password'}
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        <button
          type="button"
          className="lg-eye"
          onClick={() => setShowPassword((v) => !v)}
          aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
          tabIndex={-1}
        >
          {showPassword ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </div>

      <button type="submit" className="lg-btn" disabled={busy}>
        {submitting ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
      </button>

      <button
        type="button"
        className="lg-link"
        onClick={handleForgotPassword}
        disabled={busy}
      >
        ลืมรหัสผ่าน? ติดต่อผู้ดูแลระบบ
      </button>

      {message && (
        <div
          role="status"
          aria-live="polite"
          className={`lg-alert ${messageType === 'success' ? 'is-success' : 'is-error'}`}
        >
          {messageType === 'success' ? <CheckCircleIcon /> : <AlertIcon />}
          <span>{message}</span>
        </div>
      )}
    </form>
  );
}

// --------------------------------------------------
// ทั้งหน้าเข้าสู่ระบบ (หัวเว็บ + ข้อความต้อนรับ + การ์ดฟอร์ม)
// ธีมเปลี่ยนตามวันสำคัญจาก specialDays.js (ทดสอบด้วย /?previewDate=2026-12-25)
// prop date ใช้กำหนดวันเอง (ไม่ใส่ = วันนี้)
// --------------------------------------------------
const DECO_SPOTS = [
  { top: '8%', right: '8%', size: 46, delay: '0s' },
  { top: '46%', right: '14%', size: 38, delay: '1.2s' },
  { bottom: '9%', right: '30%', size: 42, delay: '2.4s' },
];

export function LoginPage({ error, date }) {
  const special = useMemo(
    () => getSpecialDay(date || readPreviewDate() || new Date()),
    [date]
  );

  const themed = special.kind === 'today';
  const soon = special.kind === 'soon';
  const day = themed || soon ? special.day : null;
  const calm = Boolean(day?.mood === 'calm');

  const pageStyle = day
    ? {
        '--th-from': day.from,
        '--th-to': day.to,
        '--lg-accent': day.from,
        '--lg-tint': `color-mix(in srgb, ${day.from} 9%, #fff)`,
      }
    : undefined;

  return (
    <div className="lg-page" style={pageStyle}>
      <style>{styles}</style>

      <header className="lg-topbar">
        <div className="lg-brand-icon">T</div>
        <div>
          <h1 className="lg-brand-name">TOMS STOCK</h1>
          <p className="lg-brand-sub">SMART INVENTORY MANAGEMENT</p>
        </div>
      </header>

      <main className="lg-main">
        {themed && (
          <div className="lg-banner" aria-hidden="true">
            <div className="lg-banner-emoji">{day.emoji[0]}</div>
            <div>
              <strong>{day.line}</strong>
              <span>{day.name}</span>
            </div>
          </div>
        )}

        {themed ? (
          <section className={`lg-hero is-themed${calm ? ' is-calm' : ''}`}>
            {day.emoji.slice(1).map((e, n) => (
              <span
                key={n}
                className="lg-deco"
                aria-hidden="true"
                style={{
                  ...DECO_SPOTS[n],
                  fontSize: DECO_SPOTS[n].size,
                  animationDelay: DECO_SPOTS[n].delay,
                }}
              >
                {e}
              </span>
            ))}
            <div className="lg-big-emoji" aria-hidden="true">{day.emoji[0]}</div>
            <p className="lg-eyebrow">{day.name}</p>
            <h2>{day.line}</h2>
            <p className="lg-hero-desc">
              ยินดีต้อนรับสู่ TOMS STOCK ระบบบริหารจัดการรายการสินค้าและการเบิกจ่าย
            </p>
          </section>
        ) : (
          <section className="lg-hero">
            {soon && (
              <span className="lg-chip">
                <span aria-hidden="true">{day.emoji[0]}</span>
                อีก {special.daysLeft} วันถึง{day.name}
              </span>
            )}
            <p className="lg-eyebrow">TOMS INVENTORY PLATFORM</p>
            <h2>ระบบบริหารจัดการรายการสินค้า</h2>
            <p className="lg-hero-desc">
              จัดการรายการสินค้าและติดตามการเบิกจ่ายในระบบเดียว
            </p>
            <ul className="lg-features">
              <li><span className="lg-feat-icon"><BoxIcon /></span>ติดตามสต็อกและการเบิกจ่ายแบบเรียลไทม์</li>
              <li><span className="lg-feat-icon"><CheckListIcon /></span>ขออนุมัติและติดตามสถานะใบเบิกได้ทันที</li>
              <li><span className="lg-feat-icon"><BellIcon /></span>แจ้งเตือนเมื่อสินค้าใกล้หมด</li>
            </ul>
          </section>
        )}

        <section className="lg-card">
          <div className="lg-card-icon">
            {themed ? (
              <span style={{ fontSize: 26, lineHeight: 1 }} aria-hidden="true">{day.emoji[0]}</span>
            ) : (
              <UserIcon />
            )}
          </div>
          <h2>เข้าสู่ระบบ</h2>
          <p className="lg-card-desc">กรุณาเข้าสู่ระบบด้วยบัญชีบริษัท</p>

          {error && (
            <div role="alert" className="lg-alert is-error">
              <AlertIcon />
              <span>{error}</span>
            </div>
          )}

          <LoginForm />
        </section>
      </main>

      <footer className="lg-footer">© TOMS STOCK</footer>
    </div>
  );
}
