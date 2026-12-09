import { useEffect, useMemo, useState } from "react";

// --------------------------------------------------
// หน้าตั้งรหัสผ่านใหม่ (TOMS STOCK)
// - ตรวจลิงก์/เซสชันเหมือนเดิมทุกประการ
// - แสดงอีเมลของบัญชีที่กำลังตั้งรหัสผ่าน
// - ดีไซน์ให้เข้ากับหน้าเข้าสู่ระบบ (ใช้ตัวแปรสีจาก index.css)
// --------------------------------------------------

const styles = `
.sp-page {
  min-height: 100svh;
  display: flex;
  flex-direction: column;
  background:
    radial-gradient(1000px 420px at 85% -10%, var(--primary-soft, #edf3f9) 0%, transparent 70%),
    radial-gradient(800px 380px at -10% 110%, var(--primary-soft, #edf3f9) 0%, transparent 70%),
    var(--bg, #f6f8fa);
  color: var(--text, #2c3a4b);
}

.sp-topbar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 20px clamp(16px, 4vw, 40px);
}

.sp-brand-icon {
  width: 46px;
  height: 46px;
  display: grid;
  place-items: center;
  border-radius: 12px;
  background: var(--primary-dark, #2f5d8f);
  color: #fff;
  font-size: 26px;
  font-weight: 700;
}

.sp-brand-name {
  margin: 0;
  font-size: 21px;
  letter-spacing: 1px;
  line-height: 1.2;
}

.sp-brand-sub {
  margin: 2px 0 0;
  font-size: 10px;
  letter-spacing: 1.5px;
  color: var(--muted, #667487);
}

.sp-main {
  flex: 1;
  display: grid;
  place-items: center;
  padding: 16px 16px 48px;
}

.sp-card {
  width: 100%;
  max-width: 480px;
  background: var(--surface, #fff);
  border: 1px solid var(--border-soft, #ebeff4);
  border-radius: 20px;
  padding: clamp(24px, 5vw, 40px);
  box-shadow: 0 15px 50px #193c6812;
}

.sp-icon {
  width: 52px;
  height: 52px;
  display: grid;
  place-items: center;
  border-radius: 14px;
  background: var(--primary-soft, #edf3f9);
  color: var(--primary-dark, #2f5d8f);
}

.sp-icon svg { width: 26px; height: 26px; }
.sp-icon.is-success { background: #e5f6ec; color: #1b6b3c; }
.sp-icon.is-error { background: #fdeaea; color: #9b1c1c; }

.sp-title {
  margin: 18px 0 4px;
  font-size: 25px;
  line-height: 1.4;
}

.sp-desc {
  color: var(--muted-2, #7d8a9b);
  font-size: 14px;
  line-height: 1.8;
}

/* ---------- กล่องแสดงอีเมลบัญชี ---------- */
.sp-account {
  margin-top: 22px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--primary-line, #dbe6f1);
  background: var(--primary-soft, #edf3f9);
  border-radius: 12px;
}

.sp-avatar {
  flex: none;
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--primary, #3f72a8);
  color: #fff;
  font-weight: 700;
  font-size: 16px;
  text-transform: uppercase;
}

.sp-account-text { min-width: 0; }

.sp-account-label {
  font-size: 12px;
  color: var(--muted, #667487);
  line-height: 1.4;
}

.sp-account-email {
  font-weight: 600;
  font-size: 15px;
  color: var(--text-strong, #26384d);
  overflow-wrap: anywhere;
  line-height: 1.5;
}

/* ---------- ฟอร์ม ---------- */
.sp-form {
  margin-top: 22px;
  display: grid;
  gap: 6px;
}

.sp-label {
  margin-top: 10px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-strong, #26384d);
}

.sp-field { position: relative; }

.sp-input {
  width: 100%;
  padding: 13px 48px 13px 14px;
  border: 1px solid var(--border, #e3e8ee);
  border-radius: 10px;
  background: #fff;
  font-size: 15px;
  color: var(--text, #2c3a4b);
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
}

.sp-input:focus {
  border-color: var(--primary-dark, #2f5d8f);
  box-shadow: 0 0 0 3px #2f5d8f1c;
}

.sp-input.is-bad { border-color: #d64545; }
.sp-input.is-bad:focus { box-shadow: 0 0 0 3px #d6454520; }
.sp-input.is-ok { border-color: #2fa660; }
.sp-input.is-ok:focus { box-shadow: 0 0 0 3px #2fa66020; }

.sp-eye {
  position: absolute;
  top: 50%;
  right: 6px;
  transform: translateY(-50%);
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--muted-2, #7d8a9b);
  cursor: pointer;
}

.sp-eye:hover { background: var(--primary-soft, #edf3f9); color: var(--primary-dark, #2f5d8f); }
.sp-eye svg { width: 20px; height: 20px; }

/* ---------- ความแข็งแรงของรหัสผ่าน ---------- */
.sp-meter {
  margin-top: 8px;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
}

.sp-meter span {
  height: 5px;
  border-radius: 99px;
  background: var(--border, #e3e8ee);
  transition: background 0.2s;
}

.sp-meter-text {
  margin-top: 4px;
  font-size: 12px;
  color: var(--muted, #667487);
}

.sp-rules {
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 4px;
  font-size: 13px;
  color: var(--muted, #667487);
}

.sp-rules li { display: flex; align-items: center; gap: 8px; }
.sp-rules li.is-met { color: #1b6b3c; }

.sp-dot {
  flex: none;
  width: 16px;
  height: 16px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 1.5px solid #c5cedb;
  color: #fff;
}

.sp-rules li.is-met .sp-dot { background: #2fa660; border-color: #2fa660; }
.sp-dot svg { width: 10px; height: 10px; }

.sp-hint {
  font-size: 12px;
  margin-top: 2px;
}
.sp-hint.is-bad { color: #9b1c1c; }
.sp-hint.is-ok { color: #1b6b3c; }

/* ---------- ปุ่ม ---------- */
.sp-btn {
  width: 100%;
  margin-top: 18px;
  padding: 14px;
  border: 0;
  border-radius: 10px;
  background: var(--primary-dark, #2f5d8f);
  color: #fff;
  font-size: 15px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s, transform 0.05s;
}

.sp-btn:hover:not(:disabled) { background: #0d4385; }
.sp-btn:active:not(:disabled) { transform: translateY(1px); }
.sp-btn:disabled { background: #a3b1c2; cursor: not-allowed; }
.sp-btn.is-loading { cursor: wait; }

/* ---------- ข้อความแจ้งผล ---------- */
.sp-alert {
  margin-top: 18px;
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 12px 14px;
  border-radius: 10px;
  font-size: 14px;
  line-height: 1.7;
  overflow-wrap: anywhere;
  border: 1px solid transparent;
}

.sp-alert svg { flex: none; width: 20px; height: 20px; margin-top: 2px; }
.sp-alert.is-info { background: #f1f5f9; color: #334155; border-color: #e2e8f0; }
.sp-alert.is-success { background: #e5f6ec; color: #1b6b3c; border-color: #bde5cc; }
.sp-alert.is-error { background: #fdeaea; color: #9b1c1c; border-color: #f4c3c3; }

/* ---------- สถานะกำลังตรวจสอบ ---------- */
.sp-checking {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 22px;
  color: var(--muted, #667487);
  font-size: 14px;
}

.sp-spinner {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 3px solid var(--primary-line, #dbe6f1);
  border-top-color: var(--primary, #3f72a8);
  animation: sp-spin 0.8s linear infinite;
}

@keyframes sp-spin { to { transform: rotate(360deg); } }

.sp-footer {
  text-align: center;
  padding: 16px;
  color: #8190a5;
  font-size: 11px;
}

@media (prefers-reduced-motion: reduce) {
  .sp-spinner { animation-duration: 2s; }
}
`;

// ---------- ไอคอน (SVG ในไฟล์ ไม่ต้องพึ่งไลบรารี) ----------
const svgProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
};

const LockIcon = () => (
  <svg {...svgProps}>
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);

const CheckCircleIcon = () => (
  <svg {...svgProps}>
    <circle cx="12" cy="12" r="10" />
    <path d="m8 12 3 3 5-6" />
  </svg>
);

const AlertIcon = () => (
  <svg {...svgProps}>
    <circle cx="12" cy="12" r="10" />
    <path d="M12 8v4M12 16h.01" />
  </svg>
);

const InfoIcon = () => (
  <svg {...svgProps}>
    <circle cx="12" cy="12" r="10" />
    <path d="M12 16v-4M12 8h.01" />
  </svg>
);

const TickIcon = () => (
  <svg {...svgProps} strokeWidth={3.5}>
    <path d="m5 12 5 5 9-10" />
  </svg>
);

const EyeIcon = () => (
  <svg {...svgProps}>
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const EyeOffIcon = () => (
  <svg {...svgProps}>
    <path d="M17.9 17.9A10.1 10.1 0 0 1 12 19c-6.4 0-10-7-10-7a17.7 17.7 0 0 1 4.1-4.9M9.9 5.2A9.7 9.7 0 0 1 12 5c6.4 0 10 7 10 7a17.8 17.8 0 0 1-2.2 3.2M1 1l22 22" />
    <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
  </svg>
);

// ---------- ช่องรหัสผ่านพร้อมปุ่มแสดง/ซ่อน ----------
function PasswordField({ id, value, onChange, visible, onToggle, className, autoFocus, describedBy }) {
  return (
    <div className="sp-field">
      <input
        id={id}
        className={`sp-input ${className || ""}`}
        type={visible ? "text" : "password"}
        value={value}
        onChange={onChange}
        minLength={8}
        autoComplete="new-password"
        autoFocus={autoFocus}
        aria-describedby={describedBy}
        required
      />
      <button
        type="button"
        className="sp-eye"
        onClick={onToggle}
        aria-label={visible ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
        tabIndex={-1}
      >
        {visible ? <EyeOffIcon /> : <EyeIcon />}
      </button>
    </div>
  );
}

// ---------- คำนวณความแข็งแรงของรหัสผ่าน ----------
function evaluatePassword(pw) {
  const rules = [
    { key: "len", label: "อย่างน้อย 8 ตัวอักษร", met: pw.length >= 8 },
    { key: "case", label: "มีทั้งตัวพิมพ์เล็กและตัวพิมพ์ใหญ่", met: /[a-z]/.test(pw) && /[A-Z]/.test(pw) },
    { key: "num", label: "มีตัวเลข", met: /\d/.test(pw) },
    { key: "sym", label: "มีสัญลักษณ์พิเศษ เช่น ! @ # $", met: /[^A-Za-z0-9]/.test(pw) },
  ];

  // ต้องยาว 8 ตัวขึ้นไปก่อนจึงเริ่มนับคะแนน (1-4)
  const score = pw.length >= 8 ? rules.filter((r) => r.met).length : 0;

  const levels = [
    { text: "", color: "" },
    { text: "ความปลอดภัย: อ่อน", color: "#d64545" },
    { text: "ความปลอดภัย: พอใช้", color: "#d9a300" },
    { text: "ความปลอดภัย: ดี", color: "#4f9f3a" },
    { text: "ความปลอดภัย: แข็งแรงมาก", color: "#2fa660" },
  ];

  return { rules, score, level: levels[score] };
}

export default function SetPassword({ supabase }) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState("info");
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [sessionReady, setSessionReady] = useState(false);
  const [done, setDone] = useState(false);
  const [accountEmail, setAccountEmail] = useState("");
  const [accountUsername, setAccountUsername] = useState("");

  // บัญชีที่ล็อกอินด้วย Username มีอีเมลภายในของระบบ (xxx@noemail.local) ซึ่งใช้ล็อกอินไม่ได้
  // จึงดึง Username จริงมาแสดงแทน เพื่อไม่ให้ผู้ใช้เอาอีเมลภายในไปกรอกในช่อง Username
  const isInternalEmail = /@noemail\.local$/i.test(accountEmail);
  useEffect(() => {
    if (!accountEmail) return undefined;
    let active = true;
    (async () => {
      try {
        const { data: userData } = await supabase.auth.getUser();
        const userId = userData?.user?.id;
        if (!userId) return;
        const { data: profile } = await supabase
          .from("profiles")
          .select("username")
          .eq("user_id", userId)
          .maybeSingle();
        if (active && profile?.username) setAccountUsername(profile.username);
      } catch {
        // ดึงไม่ได้ก็แสดงเท่าที่มี ไม่กระทบการตั้งรหัสผ่าน
      }
    })();
    return () => {
      active = false;
    };
  }, [accountEmail, supabase]);

  useEffect(() => {
    let active = true;

    const showMessage = (text, type = "info") => {
      if (!active) return;
      setMessage(text);
      setMessageType(type);
    };

    async function initializePasswordPage() {
      try {
        const url = new URL(window.location.href);
        const tokenHash = url.searchParams.get("token_hash");
        const otpType = url.searchParams.get("type");
        const code = url.searchParams.get("code");
        const hashParams = new URLSearchParams(
          url.hash.replace(/^#/, "")
        );

        const accessToken = hashParams.get("access_token");
        const refreshToken = hashParams.get("refresh_token");
        const hashType = hashParams.get("type");

        let session = null;

        // 1. รองรับลิงก์แบบ token_hash
        if (tokenHash && otpType) {
          const allowedTypes = [
            "invite",
            "recovery",
            "signup",
            "magiclink",
            "email_change",
          ];

          if (!allowedTypes.includes(otpType)) {
            throw new Error("ประเภทลิงก์ยืนยันไม่ถูกต้อง");
          }

          const { data, error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: otpType,
          });

          if (error) throw error;
          session = data?.session ?? null;
        }

        // 2. รองรับลิงก์แบบ authorization code
        if (!session && code) {
          const { data, error } =
            await supabase.auth.exchangeCodeForSession(code);

          if (error) throw error;
          session = data?.session ?? null;
        }

        // 3. รองรับลิงก์ที่มี access_token และ refresh_token
        if (!session && accessToken && refreshToken) {
          if (hashType && !["recovery", "invite", "signup"].includes(hashType)) {
            throw new Error("ประเภทลิงก์ใน URL ไม่ถูกต้อง");
          }

          const { data, error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });

          if (error) throw error;
          session = data?.session ?? null;
        }

        // 4. ตรวจสอบ Session ที่มีอยู่แล้ว
        if (!session) {
          const { data, error } = await supabase.auth.getSession();

          if (error) throw error;
          session = data?.session ?? null;
        }

        if (!active) return;

        if (session) {
          setSessionReady(true);
          setAccountEmail(session.user?.email || "");
          showMessage(
            "ยืนยันลิงก์สำเร็จ กรุณากำหนดรหัสผ่านใหม่",
            "success"
          );

          // ลบ token และ code ออกจากแถบที่อยู่
          window.history.replaceState(
            {},
            document.title,
            window.location.pathname
          );
        } else {
          setSessionReady(false);
          showMessage(
            "ไม่พบเซสชันสำหรับตั้งรหัสผ่าน กรุณาเปิดลิงก์รีเซ็ตรหัสผ่านฉบับล่าสุดจากอีเมลอีกครั้ง",
            "error"
          );
        }
      } catch (error) {
        console.error("Set password initialization failed:", error);

        if (active) {
          setSessionReady(false);
          showMessage(
            "ตรวจสอบลิงก์ไม่สำเร็จ ลิงก์อาจหมดอายุ ถูกใช้ไปแล้ว หรือการตั้งค่า Redirect URL ไม่ถูกต้อง กรุณาขอลิงก์ใหม่เมื่อระบบอนุญาตให้ส่งอีเมล",
            "error"
          );
        }
      } finally {
        if (active) setCheckingSession(false);
      }
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;

      if (
        event === "SIGNED_IN" ||
        event === "INITIAL_SESSION" ||
        event === "TOKEN_REFRESHED" ||
        event === "PASSWORD_RECOVERY" ||
        event === "USER_UPDATED"
      ) {
        setSessionReady(Boolean(session));
        if (session?.user?.email) setAccountEmail(session.user.email);
      }
    });

    initializePasswordPage();

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [supabase]);

  const strength = useMemo(() => evaluatePassword(password), [password]);
  const mismatch = confirmPassword.length > 0 && password !== confirmPassword;
  const matched = confirmPassword.length > 0 && password === confirmPassword;
  const canSubmit =
    password.length >= 8 && password === confirmPassword && !loading;

  async function handleSubmit(event) {
    event.preventDefault();
    setMessage("");
    setMessageType("info");

    if (password.length < 8) {
      setMessage("รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร");
      setMessageType("error");
      return;
    }

    if (password !== confirmPassword) {
      setMessage("รหัสผ่านทั้งสองช่องไม่ตรงกัน");
      setMessageType("error");
      return;
    }

    setLoading(true);

    try {
      const { data, error: sessionError } =
        await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      if (!data?.session) {
        setSessionReady(false);
        throw new Error(
          "ไม่พบเซสชัน กรุณาเปิดลิงก์รีเซ็ตรหัสผ่านฉบับล่าสุดอีกครั้ง"
        );
      }

      if (data.session.user?.email) {
        setAccountEmail(data.session.user.email);
      }

      const { error } = await supabase.auth.updateUser({
        password,
      });

      if (error) throw error;

      try { sessionStorage.setItem("toms_pw_changed", "1"); } catch { /* ใช้ sessionStorage ไม่ได้ */ }

      setPassword("");
      setConfirmPassword("");
      setMessage(
        "ตั้งรหัสผ่านสำเร็จแล้ว ครั้งต่อไปให้เข้าสู่ระบบ TOMS STOCK ด้วย Username และรหัสผ่านใหม่นี้"
      );
      setMessageType("success");
      setDone(true);
    } catch (error) {
      console.error("Update password failed:", error);

      setMessage(
        error?.message ||
          "ตั้งรหัสผ่านไม่สำเร็จ กรุณาลองใหม่อีกครั้ง"
      );
      setMessageType("error");
    } finally {
      setLoading(false);
    }
  }

  // ---------- ส่วนประกอบย่อย ----------
  const accountLabel = accountUsername
    ? `Username: ${accountUsername}`
    : isInternalEmail
      ? ""
      : accountEmail;
  const accountBox = accountLabel ? (
    <div className="sp-account">
      <div className="sp-avatar" aria-hidden="true">
        {(accountUsername || accountEmail).charAt(0).toUpperCase()}
      </div>
      <div className="sp-account-text">
        <div className="sp-account-label">
          {done ? "บัญชีที่ตั้งรหัสผ่านแล้ว" : "ตั้งรหัสผ่านใหม่ให้บัญชี"}
        </div>
        <div className="sp-account-email">{accountLabel}</div>
      </div>
    </div>
  ) : null;

  const alertIcon =
    messageType === "error" ? (
      <AlertIcon />
    ) : messageType === "success" ? (
      <CheckCircleIcon />
    ) : (
      <InfoIcon />
    );

  const alertBox = message ? (
    <div
      role="status"
      aria-live="polite"
      className={`sp-alert is-${messageType}`}
    >
      {alertIcon}
      <span>{message}</span>
    </div>
  ) : null;

  let headerIcon = <LockIcon />;
  let headerClass = "";
  let title = "ตั้งรหัสผ่านใหม่";
  let desc = "กำหนดรหัสผ่านสำหรับบัญชีพนักงานของคุณ";

  if (done) {
    headerIcon = <CheckCircleIcon />;
    headerClass = "is-success";
    title = "ตั้งรหัสผ่านสำเร็จ";
    desc = "รหัสผ่านใหม่พร้อมใช้งานแล้ว";
  } else if (!checkingSession && !sessionReady) {
    headerIcon = <AlertIcon />;
    headerClass = "is-error";
    title = "ยืนยันลิงก์ไม่สำเร็จ";
    desc = "ลิงก์นี้ไม่สามารถใช้ตั้งรหัสผ่านได้";
  }

  return (
    <div className="sp-page">
      <style>{styles}</style>

      <header className="sp-topbar">
        <img src="/toms-logo.png" alt="TOMS" width="56" height="74" style={{ width: 56, height: 'auto', flex: 'none' }} />
        <div>
          <h1 className="sp-brand-name">TOMS STOCK</h1>
          <p className="sp-brand-sub">SMART INVENTORY MANAGEMENT</p>
          <p className="sp-brand-company" style={{ margin: '3px 0 0', fontSize: 12, fontWeight: 600 }}>Thai Oil Tool Machinery Services Co., Ltd.</p>
        </div>
      </header>

      <main className="sp-main">
        <section className="sp-card">
          <div className={`sp-icon ${headerClass}`}>{headerIcon}</div>
          <h2 className="sp-title">{title}</h2>
          <p className="sp-desc">{desc}</p>

          {checkingSession ? (
            <div className="sp-checking" role="status">
              <div className="sp-spinner" />
              กำลังตรวจสอบลิงก์ กรุณารอสักครู่...
            </div>
          ) : done ? (
            <>
              {accountBox}
              {alertBox}
              <button
                type="button"
                className="sp-btn"
                onClick={() => window.location.assign("/")}
              >
                เข้าสู่ระบบ TOMS STOCK
              </button>
            </>
          ) : sessionReady ? (
            <>
              {accountBox}

              <form className="sp-form" onSubmit={handleSubmit}>
                <label className="sp-label" htmlFor="password">
                  รหัสผ่านใหม่
                </label>
                <PasswordField
                  id="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  visible={showPassword}
                  onToggle={() => setShowPassword((v) => !v)}
                  autoFocus
                  describedBy="sp-rules"
                />

                {password && (
                  <>
                    <div className="sp-meter" aria-hidden="true">
                      {[1, 2, 3, 4].map((n) => (
                        <span
                          key={n}
                          style={
                            strength.score >= n
                              ? { background: strength.level.color }
                              : undefined
                          }
                        />
                      ))}
                    </div>
                    <div className="sp-meter-text">
                      {strength.level.text || "ความปลอดภัย: ยังสั้นเกินไป"}
                    </div>
                  </>
                )}

                <ul className="sp-rules" id="sp-rules">
                  {strength.rules.map((rule) => (
                    <li key={rule.key} className={rule.met ? "is-met" : ""}>
                      <span className="sp-dot">
                        {rule.met && <TickIcon />}
                      </span>
                      {rule.label}
                    </li>
                  ))}
                </ul>

                <label className="sp-label" htmlFor="confirmPassword">
                  ยืนยันรหัสผ่านใหม่
                </label>
                <PasswordField
                  id="confirmPassword"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  visible={showConfirm}
                  onToggle={() => setShowConfirm((v) => !v)}
                  className={mismatch ? "is-bad" : matched ? "is-ok" : ""}
                />
                {mismatch && (
                  <div className="sp-hint is-bad">รหัสผ่านทั้งสองช่องไม่ตรงกัน</div>
                )}
                {matched && (
                  <div className="sp-hint is-ok">รหัสผ่านตรงกัน</div>
                )}

                <button
                  type="submit"
                  className={`sp-btn ${loading ? "is-loading" : ""}`}
                  disabled={!canSubmit}
                >
                  {loading ? "กำลังบันทึกรหัสผ่าน..." : "บันทึกรหัสผ่านใหม่"}
                </button>
              </form>

              {alertBox}
            </>
          ) : (
            <>
              {alertBox}
              <p className="sp-desc" style={{ marginTop: 16 }}>
                ยังไม่สามารถยืนยันลิงก์ได้ กรุณาตรวจสอบลิงก์ในอีเมล
                หรือติดต่อผู้ดูแลระบบเพื่อขอลิงก์ใหม่
              </p>
              <button
                type="button"
                className="sp-btn"
                onClick={() => window.location.assign("/")}
              >
                กลับไปหน้าเข้าสู่ระบบ
              </button>
            </>
          )}
        </section>
      </main>

      <footer className="sp-footer">© Thai Oil Tool Machinery Services Co., Ltd.</footer>
    </div>
  );
}
