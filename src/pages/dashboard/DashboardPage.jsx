import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../components/common/Icon.jsx';
import {
  RECENT_RETURN_COLORS,
  RECENT_RETURN_LABELS,
  STATUS_COLORS,
  STATUS_LABELS,
} from '../../lib/core/constants.js';
import { lastModifiedValue } from '../../lib/stock/dashboardData.js';
import useDashboardExtras, { STALE_DAYS, ageInDays } from '../../hooks/useDashboardExtras.js';
import { getSpecialDay, readPreviewDate } from '../../lib/theme/specialDays.js';
import { playBoo, playHalloweenIntro, stopHalloweenIntro } from '../../lib/theme/sounds/halloweenSound.js';
import { playChristmasIntro, playSleighBells, stopChristmasIntro } from '../../lib/theme/sounds/christmasSound.js';
import { playFireworkPop, playNewYearIntro, stopNewYearIntro } from '../../lib/theme/sounds/newYearSound.js';

// ข้อความของผีน้อยฮาโลวีน (กดที่ 👻 มุมขวาล่าง)
const GHOST_LINES = [
  'บู! 👻 ตกใจไหมเอ่ย',
  'ใบเบิกค้างนาน ๆ น่ากลัวกว่าผีอีกนะ',
  'Trick or Treat! ขอขนมหน่อย 🍬',
  'อย่าลืมเช็กสินค้าใกล้หมดด้วยนะ… ฮิฮิ',
  'เห็นแล้วนะ ว่ากำลังทำงานอยู่ 👀',
  'สุขสันต์วันฮาโลวีน 🎃',
];

const SANTA_LINES = [
  'Ho ho ho! สุขสันต์วันคริสต์มาส 🎄',
  'ขอให้ปีหน้าสต็อกไม่หมด ใบเบิกไม่ค้าง 🎁',
  'ซานต้าแวะมาเช็กสต็อกให้แล้วนะ',
  'ใครเรียบร้อยปีนี้ รับของขวัญไปเลย!',
  'อย่าลืมปิดใบเบิกก่อนปีใหม่นะ ⭐',
  'ขอให้ทุกคนมีความสุขมาก ๆ ❄️',
];

const NEWYEAR_LINES = [
  'สวัสดีปีใหม่! 🎉',
  'ปีใหม่นี้ ตั้งเป้าเคลียร์ใบเบิกค้างให้หมด ✨',
  'ขอให้สต็อกครบ ไม่มีของหมดตลอดปี 🎆',
  'ขออั่งเปา… ยังไม่มีนะ 🤭',
  'Happy New Year! ขอให้ทุกคนสุขภาพแข็งแรง',
  'ปีใหม่แล้ว อย่าลืมเช็กสินค้าใกล้หมดด้วยนะ ⭐',
];

// ตัวการ์ตูนประจำธีม (มุมขวาล่าง) และข้อความบนปุ่มเพลง
const MASCOTS = {
  halloween: { emoji: '👻', label: 'ผีน้อยฮาโลวีน กดเพื่อทักทาย', lines: GHOST_LINES, music: '🎵 เล่นเพลงฮาโลวีน' },
  newyear: { emoji: '🥳', label: 'ขอพรปีใหม่ กดเพื่อฟังคำอวยพร', lines: NEWYEAR_LINES, music: '🎵 เล่นเพลงปีใหม่' },
  christmas: { emoji: '🎅', label: 'ซานตาครอส กดเพื่อรับพร', lines: SANTA_LINES, music: '🎵 เล่นเพลงคริสต์มาส' },
};

const fmt = (v) => Number(v || 0).toLocaleString('th-TH', { maximumFractionDigits: 3 });

/** พลุในแถบต้อนรับ (วาดด้วย canvas ยิงเองเป็นระยะ และกดที่แถบเพื่อยิงพลุได้) */
function Fireworks() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;

    const g = canvas.getContext('2d');
    if (!g) return undefined; // เบราว์เซอร์ไม่รองรับ canvas: ข้ามพลุ ไม่ให้ทั้งหน้า Dashboard พัง
    let w = 0;
    let h = 0;
    const resize = () => {
      const rect = parent.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      w = rect.width;
      h = rect.height;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(parent);

    const COLORS = ['#fde047', '#fb7185', '#60a5fa', '#4ade80', '#f0abfc', '#ffffff'];
    let particles = [];
    const burst = (x, y) => {
      const color = COLORS[Math.floor(Math.random() * COLORS.length)];
      const offset = Math.random() * Math.PI;
      for (let i = 0; i < 36; i += 1) {
        const angle = (i / 36) * Math.PI * 2 + offset;
        const speed = 1.2 + Math.random() * 2.2;
        particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1, color });
      }
    };

    let last = performance.now();
    let nextLaunch = 0;
    let raf = 0;
    const frame = (now) => {
      const dt = Math.min((now - last) / 16.7, 3);
      last = now;
      g.clearRect(0, 0, w, h);
      if (now > nextLaunch) {
        burst(w * (0.15 + Math.random() * 0.7), h * (0.2 + Math.random() * 0.4));
        nextLaunch = now + 900 + Math.random() * 1200;
      }
      particles = particles.filter((p) => p.life > 0);
      particles.forEach((p) => {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 0.04 * dt;
        p.vx *= 0.99;
        p.life -= 0.014 * dt;
        g.globalAlpha = Math.max(p.life, 0);
        g.fillStyle = p.color;
        g.beginPath();
        g.arc(p.x, p.y, 2, 0, Math.PI * 2);
        g.fill();
      });
      g.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    const onClick = (event) => {
      if (event.target.closest?.('button')) return;
      const rect = canvas.getBoundingClientRect();
      burst(event.clientX - rect.left, event.clientY - rect.top);
    };
    parent.addEventListener('click', onClick);

    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      parent.removeEventListener('click', onClick);
    };
  }, []);

  return <canvas ref={canvasRef} className="hero-fireworks" aria-hidden="true" />;
}

/** ข้อความปีใหม่: วันที่ 31 ธ.ค. นับถอยหลังถึงเที่ยงคืนแบบเดินทุกวินาที วันอื่นขึ้นคำอวยพร */
function NewYearLine({ viewDate }) {
  const isEve = viewDate.getMonth() === 11;
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!isEve) return undefined;
    const id = setInterval(() => setTick((value) => value + 1), 1000);
    return () => clearInterval(id);
  }, [isEve]);

  const year = (isEve ? viewDate.getFullYear() + 1 : viewDate.getFullYear()) + 543;

  if (!isEve) {
    return (
      <span className="hero-soon">
        {viewDate.getDate() === 1 ? `สุขสันต์วันปีใหม่ ${year} 🎉` : `ขอให้ปี ${year} เป็นปีที่ดีของทุกคน ✨`}
      </span>
    );
  }

  // ถ้าเปิดดูด้วย previewDate จะใช้เวลาปัจจุบันของเครื่องบนวันที่ที่เลือก
  const real = new Date();
  const current = new Date(
    viewDate.getFullYear(),
    viewDate.getMonth(),
    viewDate.getDate(),
    real.getHours(),
    real.getMinutes(),
    real.getSeconds()
  );
  const secs = Math.max(0, Math.floor((new Date(viewDate.getFullYear() + 1, 0, 1) - current) / 1000));
  const pad = (n) => String(n).padStart(2, '0');

  return (
    <span className="hero-soon">
      อีก {pad(Math.floor(secs / 3600))}:{pad(Math.floor((secs % 3600) / 60))}:{pad(secs % 60)} ถึงปีใหม่ {year} 🎆
    </span>
  );
}

/** ป้ายอายุงานค้าง: วันนี้ = เขียว, ไม่เกินเกณฑ์ = เหลือง, เกินเกณฑ์ = แดง */
function AgeBadge({ row }) {
  const days = ageInDays(row);
  const tone = days === 0 ? 'ok' : days <= STALE_DAYS ? 'warn' : 'late';
  return <span className={`dash-age ${tone}`}>{days === 0 ? 'วันนี้' : `${days} วัน`}</span>;
}

/** หน้าหลัก (Dashboard) แยกมุมมองตามบทบาท: ผู้เบิก / ผู้อนุมัติ / หัวหน้าคลัง / admin */
export default function DashboardPage({
  dashboardRequestCounts,
  dashboardRequests = [],
  dashboardLoading,
  dashboardError,
  isAdmin,
  isApprover,
  isStoreHead,
  openPage,
  onRefresh = () => {},
  userName,
  currentUserId = '',
}) {
  const counts = dashboardRequestCounts || {};
  const isRequesterOnly = !isAdmin && !isApprover && !isStoreHead;
  const canApprove = isAdmin || isApprover;
  const canStore = isAdmin || isStoreHead;

  const extras = useDashboardExtras({
    isAdmin,
    isApprover,
    isStoreHead,
    currentUserId,
    // dashboardRequestCounts เป็น object ใหม่ทุกครั้งที่โหลด Dashboard เสร็จ ใช้เป็นตัวสั่งโหลดซ้ำเมื่อกดรีเฟรช
    refreshToken: dashboardRequestCounts,
  });

  // ธีมวันสำคัญของแถบต้อนรับ (ทดสอบวันอื่นด้วย /?previewDate=2026-12-25)
  const special = useMemo(() => getSpecialDay(readPreviewDate() || new Date()), []);
  const theme = special.kind === 'today' ? special.day : null;
  const calm = theme?.mood === 'calm';
  const [bigEmoji, ...decorEmoji] = theme?.emoji ?? [];
  const isHalloween = theme?.key === 'halloween';
  const isChristmas = theme?.key === 'christmas';
  const isNewYear = theme?.key === 'newyear';
  const viewDate = useMemo(() => readPreviewDate() || new Date(), []);
  const mascot = MASCOTS[theme?.key];
  // นับถอยหลังถึงวันที่ 25 ธ.ค.
  const xmasLeft = useMemo(() => {
    const now = readPreviewDate() || new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((new Date(now.getFullYear(), 11, 25) - today) / 86400000);
  }, []);
  const xmasLine =
    xmasLeft > 0 ? `อีก ${xmasLeft} วันถึงวันคริสต์มาส 🎄` : xmasLeft === 0 ? 'วันนี้วันคริสต์มาส! 🎁' : '';
  const [ghostMsg, setGhostMsg] = useState('');
  const ghostTimer = useRef(null);
  const [introOn, setIntroOn] = useState(false);
  const toggleIntro = () => {
    if (introOn) {
      stopHalloweenIntro();
      stopChristmasIntro();
      stopNewYearIntro();
      setIntroOn(false);
      return;
    }
    const started = isChristmas
      ? playChristmasIntro(() => setIntroOn(false))
      : isNewYear
        ? playNewYearIntro(() => setIntroOn(false))
        : playHalloweenIntro(() => setIntroOn(false));
    if (started) setIntroOn(true);
  };
  // หยุดเพลงเมื่อออกจากหน้านี้
  useEffect(
    () => () => {
      clearTimeout(ghostTimer.current);
      stopHalloweenIntro();
      stopChristmasIntro();
      stopNewYearIntro();
    },
    []
  );
  const pokeGhost = () => {
    if (isHalloween) playBoo();
    else if (isChristmas) playSleighBells();
    else if (isNewYear) playFireworkPop();
    const lines = mascot?.lines ?? GHOST_LINES;
    setGhostMsg(lines[Math.floor(Math.random() * lines.length)]);
    clearTimeout(ghostTimer.current);
    ghostTimer.current = setTimeout(() => setGhostMsg(''), 3500);
  };
  // อีโมจิโปรยทั้งหน้า (วันสงบ/ไว้อาลัยไม่โปรย)
  const rainPool = isChristmas
    ? ['❄️', '❄️', '❄️', '🎁', '⭐']
    : isNewYear
      ? ['🎉', '✨', '⭐', '🎊', '✨']
      : decorEmoji.length > 0
      ? decorEmoji
      : bigEmoji
        ? [bigEmoji]
        : [];
  const rain =
    theme && !calm && rainPool.length > 0
      ? Array.from({ length: 12 }, (_, i) => ({
          emoji: rainPool[i % rainPool.length],
          x: (i * 83 + 7) % 96,
          size: 18 + (i % 3) * 6,
          duration: 9 + (i % 4) * 2,
          delay: -(i * 1.3),
        }))
      : [];

  const todayText = new Date().toLocaleDateString('th-TH', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const greeting = userName ? `สวัสดี คุณ${userName}` : 'สวัสดี';

  const show = (loading, value) => (loading ? '…' : Number(value || 0).toLocaleString('th-TH'));

  // งานที่ต้องทำ แยกเป็น 2 หัวข้อ: ใบเบิก / ใบคืนของ (ปุ่มที่เห็นขึ้นกับบทบาท)
  // - ผู้เบิก: เห็นครบ 4 ปุ่ม (นับเฉพาะใบของตัวเอง) กดแล้วไปหน้ารายการของฉัน
  // - ผู้อนุมัติ: เห็นปุ่ม "รออนุมัติ" / หัวหน้าคลัง: เห็นปุ่ม "รอคลัง..." / admin เห็นครบ
  const own = isRequesterOnly;
  const stageLink = (stage) => () => openPage('requests', '', `stage=${stage}`);
  const returnsLink = () => openPage('requests', '', 'tab=returns');

  const requestButtons = [
    (own || canApprove) && {
      key: 'req-approval',
      icon: 'check-circle',
      tone: 'amber',
      title: 'รออนุมัติ',
      note: own ? 'รอผู้อนุมัติพิจารณา' : 'ใบเบิกที่รอการอนุมัติ',
      value: show(dashboardLoading, counts.approval),
      go: own ? stageLink('approval') : () => openPage('approvals'),
    },
    (own || canStore) && {
      key: 'req-issue',
      icon: 'download',
      tone: 'violet',
      title: 'รอคลังจ่าย',
      note: own ? 'อนุมัติแล้ว รอรับของ' : 'ใบเบิกที่รอคลังจ่ายของ',
      value: show(dashboardLoading, counts.issue),
      go: own ? stageLink('issue') : () => openPage('store-issue'),
    },
  ].filter(Boolean);

  const returnButtons = [
    (own || canApprove) && {
      key: 'ret-approval',
      icon: 'rotate-ccw',
      tone: 'blue',
      title: 'รออนุมัติ',
      note: own ? 'รอผู้อนุมัติพิจารณา' : isAdmin ? 'ใบคืนของที่รออนุมัติ (ทุกแผนก)' : 'ใบคืนของที่รออนุมัติ (แผนกของคุณ)',
      value: own ? show(dashboardLoading, counts.returnApproval) : show(extras.loading, extras.returnApprovalCount),
      go: own ? returnsLink : () => openPage('return-approvals'),
    },
    (own || canStore) && {
      key: 'ret-receive',
      icon: 'repeat',
      tone: 'green',
      title: 'รอคลังรับ',
      note: own ? 'อนุมัติแล้ว รอคลังตรวจรับ' : 'ใบคืนของที่รอคลังตรวจรับ',
      value: show(dashboardLoading, counts.returning),
      go: own ? returnsLink : () => openPage('store-return'),
    },
  ].filter(Boolean);

  const sections = [
    {
      key: 'request',
      icon: 'file-text',
      title: 'ใบเบิก',
      buttons: requestButtons,
      total: show(dashboardLoading, counts.total),
      allLabel: own ? 'ใบเบิกของฉันทั้งหมด' : 'ใบเบิกทั้งหมด',
      goAll: () => openPage('requests'),
    },
    {
      key: 'return',
      icon: 'rotate-ccw',
      title: 'ใบคืนของ',
      buttons: returnButtons,
      total: show(dashboardLoading, counts.returnSlips),
      allLabel: own ? 'ใบคืนของของฉันทั้งหมด' : 'ใบคืนของทั้งหมด',
      goAll: own ? returnsLink : () => openPage('requests', '', 'tab=returns'),
    },
  ];

  // การ์ดเสริมตามบทบาท (ค้างนาน / สินค้าหมด)
  const cards = [
    canApprove && {
      key: 'overdue',
      icon: 'alert-triangle',
      tone: 'red',
      title: `ค้างเกิน ${STALE_DAYS} วัน`,
      value: show(extras.loading, extras.overdueApproval),
      note: 'ใบเบิกที่รออนุมัติค้างนาน',
      go: () => openPage('approvals'),
    },
    canStore && {
      key: 'stock-out',
      icon: 'package',
      tone: 'red',
      title: 'สินค้าหมด',
      value: show(extras.loading, extras.stock.outCount),
      note: 'คงเหลือ 0 ต้องสั่งซื้อด่วน',
      go: () => openPage('low-stock'),
    },
    canStore && {
      key: 'stock-runout',
      icon: 'package',
      tone: 'amber',
      title: `จะหมดใน ${extras.horizonDays} วัน`,
      value: extras.runoutError ? '–' : show(extras.runoutLoading, extras.runout.total),
      note: extras.runoutError ? 'โหลดพยากรณ์ไม่สำเร็จ' : 'ตามอัตราการเบิกจริง ควรสั่งไว้ก่อน',
      go: () => openPage('forecast'),
    },
  ].filter(Boolean);

  const queueTitle = isRequesterOnly ? 'ใบของฉันที่ยังรอดำเนินการ' : 'งานค้างนานสุด';
  const goRequest = (id) => openPage('requests', id);

  return (
    <div
      className={`dash-themed-wrap${theme ? ' is-themed' : ''}${isHalloween ? ' theme-halloween' : ''}${isChristmas ? ' theme-christmas' : ''}${isNewYear ? ' theme-newyear' : ''}`}
      style={
        theme
          ? {
              '--theme-from': theme.from,
              '--theme-to': isNewYear ? '#f5c542' : theme.to, // ปีใหม่ใช้สีทองเป็นสีเน้น
              '--theme-tint': `${theme.from}1f`,
            }
          : undefined
      }
    >
      {rain.length > 0 && (
        <div className="dash-rain" aria-hidden="true">
          {rain.map((item, index) => (
            <span
              key={index}
              style={{
                '--x': `${item.x}%`,
                '--s': `${item.size}px`,
                '--d': `${item.duration}s`,
                '--delay': `${item.delay}s`,
              }}
            >
              {item.emoji}
            </span>
          ))}
        </div>
      )}
      <style>{`
        /* ===== ปีใหม่: ของเล่นพิเศษ ===== */
        .hero-fireworks { position: absolute; left: 0; top: 0; pointer-events: none; }
        .dashboard-hero.is-newyear h2 { text-shadow: 0 0 16px rgba(245, 197, 66, 0.55); }
        .dashboard-hero.is-newyear .hero-emoji { display: inline-block; animation: nySparkle 1.8s ease-in-out infinite; }
        @keyframes nySparkle {
          0%, 100% { transform: scale(1); filter: drop-shadow(0 0 3px rgba(245, 197, 66, 0.6)); }
          50% { transform: scale(1.15); filter: drop-shadow(0 0 12px rgba(245, 197, 66, 1)); }
        }
        .theme-newyear .ghost-bubble { background: #1f2a44; }
        .theme-newyear .sound-btn { background: #1f2a44; }
        .theme-newyear .sound-btn:hover { background: #b8860b; }
        @media (prefers-reduced-motion: reduce) {
          .dashboard-hero.is-newyear .hero-emoji { animation: none; }
        }

        /* ===== คริสต์มาส: ของเล่นพิเศษ ===== */
        .hero-lights { position: absolute; top: 0; left: 0; right: 0; display: flex; justify-content: space-around; padding: 0 6px; pointer-events: none; border-top: 2px solid rgba(255, 255, 255, 0.3); }
        .hero-lights i { display: block; width: 8px; height: 13px; margin-top: 2px; border-radius: 50% 50% 50% 50% / 60% 60% 40% 40%; background: #ef4444; color: #ef4444; animation: lightBlink 1.6s ease-in-out infinite; animation-delay: calc(var(--i) * 0.15s); }
        .hero-lights i:nth-child(4n+2) { background: #facc15; color: #facc15; }
        .hero-lights i:nth-child(4n+3) { background: #4ade80; color: #4ade80; }
        .hero-lights i:nth-child(4n+4) { background: #60a5fa; color: #60a5fa; }
        @keyframes lightBlink {
          0%, 100% { opacity: 0.4; box-shadow: none; }
          50% { opacity: 1; box-shadow: 0 0 10px 2px currentColor; }
        }
        .hero-santa { position: absolute; top: 58%; left: -60px; font-size: 26px; pointer-events: none; animation: santaFly 22s linear infinite; }
        @keyframes santaFly {
          0% { left: -60px; transform: translateY(0); }
          50% { transform: translateY(-10px); }
          100% { left: 105%; transform: translateY(0); }
        }
        .dashboard-hero.is-christmas .hero-emoji { display: inline-block; animation: treeTwinkle 2s ease-in-out infinite; }
        @keyframes treeTwinkle {
          0%, 100% { filter: drop-shadow(0 0 3px rgba(250, 204, 21, 0.5)); }
          50% { filter: drop-shadow(0 0 12px rgba(250, 204, 21, 1)); }
        }
        .theme-christmas .ghost-bubble { background: #14532d; }
        .theme-christmas .sound-btn { background: #14532d; }
        .theme-christmas .sound-btn:hover { background: #b91c1c; }
        .theme-christmas .ghost-btn { filter: drop-shadow(0 4px 8px rgba(20, 83, 45, 0.45)); }
        @media (prefers-reduced-motion: reduce) {
          .hero-santa { display: none; }
          .hero-lights i, .dashboard-hero.is-christmas .hero-emoji { animation: none; opacity: 0.9; }
        }

        /* ===== ฮาโลวีน: ของเล่นพิเศษ ===== */
        .hero-web { position: absolute; left: 0; top: 0; width: 120px; height: 120px; opacity: 0.35; pointer-events: none; }
        .hero-bat { position: absolute; top: 14%; left: -40px; font-size: 22px; opacity: 0.85; pointer-events: none; animation: batFly 14s linear infinite; }
        .hero-bat-2 { top: 62%; font-size: 16px; animation-duration: 19s; animation-delay: -7s; }
        @keyframes batFly {
          0% { left: -40px; transform: translateY(0) rotate(-10deg); }
          25% { transform: translateY(-8px) rotate(10deg); }
          50% { transform: translateY(6px) rotate(-10deg); }
          75% { transform: translateY(-6px) rotate(10deg); }
          100% { left: 105%; transform: translateY(0) rotate(-10deg); }
        }
        .dashboard-hero.is-halloween h2 { text-shadow: 0 0 14px rgba(249, 115, 22, 0.55); }
        .dashboard-hero.is-halloween .hero-emoji { display: inline-block; animation: pumpkinGlow 2.4s ease-in-out infinite; }
        @keyframes pumpkinGlow {
          0%, 100% { filter: drop-shadow(0 0 3px rgba(251, 146, 60, 0.6)); }
          50% { filter: drop-shadow(0 0 12px rgba(249, 115, 22, 1)); }
        }
        .theme-halloween .summary-card:hover { animation: cardWiggle 0.4s ease; }
        @keyframes cardWiggle { 0%, 100% { rotate: 0deg; } 25% { rotate: -1deg; } 75% { rotate: 1deg; } }
        .halloween-ghost { position: fixed; right: 18px; bottom: 18px; z-index: 40; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }
        .sound-btn { all: unset; cursor: pointer; padding: 6px 12px; border-radius: 999px; background: #2b1b3d; color: #fff; font-size: 12px; box-shadow: 0 4px 12px rgba(43, 27, 61, 0.35); }
        .sound-btn:hover { background: #9a3412; }
        .sound-btn:focus-visible { outline: 2px solid #fb923c; outline-offset: 2px; }
        .ghost-btn { all: unset; cursor: pointer; font-size: 38px; line-height: 1; animation: ghostBob 3s ease-in-out infinite; filter: drop-shadow(0 4px 8px rgba(43, 27, 61, 0.45)); }
        .ghost-btn:hover { scale: 1.15; }
        .ghost-btn:focus-visible { outline: 2px solid #fb923c; outline-offset: 4px; border-radius: 50%; }
        .ghost-bubble { max-width: 220px; padding: 8px 12px; border-radius: 14px 14px 2px 14px; background: #2b1b3d; color: #fff; font-size: 13px; line-height: 1.5; box-shadow: 0 6px 16px rgba(43, 27, 61, 0.35); }
        @keyframes ghostBob { 0%, 100% { translate: 0 0; } 50% { translate: 0 -8px; } }
        @media (prefers-reduced-motion: reduce) {
          .hero-bat, .ghost-btn, .dashboard-hero.is-halloween .hero-emoji { animation: none; }
          .hero-bat { display: none; }
          .theme-halloween .summary-card:hover { animation: none; }
        }

        /* ===== ธีมทั้งหน้าในวันสำคัญ ===== */
        .dash-themed-wrap { position: relative; }
        .dash-themed-wrap.is-themed { background: linear-gradient(180deg, var(--theme-tint) 0, transparent 560px); border-radius: 24px; }
        .dash-themed-wrap.is-themed .dashboard-widget,
        .dash-themed-wrap.is-themed .summary-card { border-top: 3px solid var(--theme-to); }
        .dash-themed-wrap.is-themed .dash-head h3,
        .dash-themed-wrap.is-themed .widget-heading h3 { color: var(--theme-from); }
        .dash-themed-wrap.is-themed .dash-row .no,
        .dash-themed-wrap.is-themed .recent-requests-clickable .rr-no,
        .dash-themed-wrap.is-themed .dash-link,
        .dash-themed-wrap.is-themed .recent-requests-clickable .widget-link,
        .dash-themed-wrap.is-themed .dash-stage .dash-stage-main:hover .name { color: var(--theme-from); }
        .dash-themed-wrap.is-themed .dash-row:hover,
        .dash-themed-wrap.is-themed .recent-requests-clickable .recent-request-row.recent-request-single:hover { background: var(--theme-tint); }
        .dash-rain { position: absolute; left: 0; right: 0; top: 0; height: 560px; overflow: hidden; pointer-events: none; z-index: 0; border-radius: 24px; }
        .dash-rain span { position: absolute; top: -40px; left: var(--x); font-size: var(--s); opacity: 0.35; animation: dashFall var(--d) linear infinite; animation-delay: var(--delay); }
        @keyframes dashFall { from { transform: translateY(0) rotate(0deg); } to { transform: translateY(620px) rotate(40deg); } }
        @media (max-width: 768px), (max-width: 1024px) and (max-height: 500px) and (pointer: coarse) { .dash-rain span:nth-child(n+7) { display: none; } }
        @media (prefers-reduced-motion: reduce) { .dash-rain { display: none; } }

        .summary-icon.red { background: #fee2e2; color: #b91c1c; }
        .dash-sec-title { display: flex; align-items: center; gap: 8px; font-size: 18px; }
        .dash-btns { display: flex; flex-direction: column; gap: 10px; }
        .dash-btn { all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; gap: 14px; width: 100%; padding: 14px 16px; border: 1px solid #e2e8f0; border-radius: 12px; background: #fff; transition: background 0.15s ease, border-color 0.15s ease; }
        .dash-btn:hover { background: #f6f9fc; border-color: #cbd5e1; }
        .dash-btn:focus-visible { outline: 2px solid #3f72a8; outline-offset: 2px; }
        .dash-btn .summary-icon { flex: none; }
        .dash-btn-text { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
        .dash-btn-title { font-size: 15px; font-weight: 700; color: #2c3a4b; }
        .dash-btn-text small { color: #667487; font-size: 12px; }
        .dash-btn-count { margin-left: auto; font-size: 28px; line-height: 1; color: #2c3a4b; font-variant-numeric: tabular-nums; }
        .dash-stack { display: flex; flex-direction: column; gap: 24px; }
        .dash-split { display: grid; grid-template-columns: minmax(0, 1fr); gap: 24px; }
        @media (min-width: 1151px) { .dash-split.two { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
        .dash-widget { padding: 22px 24px; min-width: 0; }
        .dash-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
        .dash-head h3 { margin: 0; }
        .dash-head small { color: #667487; font-size: 12px; }
        .dash-link { all: unset; cursor: pointer; color: #2f5d8f; font-size: 13px; font-weight: 600; white-space: nowrap; }
        .dash-link:focus-visible { outline: 2px solid #3f72a8; outline-offset: 2px; border-radius: 4px; }
        .dash-stage-bar { display: flex; height: 12px; border-radius: 99px; overflow: hidden; background: #eef2f6; }
        .dash-stage-bar span { min-width: 6px; }
        .dash-stage-bar .s-request { background: #94a3b8; } .dash-stage-bar .s-approve { background: #f59e0b; }
        .dash-stage-bar .s-issue { background: #3b82f6; } .dash-stage-bar .s-return { background: #0d9488; }
        .dash-stages { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-top: 14px; }
        .dash-stage b { display: block; font-size: 22px; color: #2c3a4b; }
        .dash-stage .name { font-size: 13px; font-weight: 600; color: #2c3a4b; }
        .dash-stage small { display: block; color: #667487; font-size: 12px; line-height: 1.6; }
        .dash-stage button, .dash-closed button { all: unset; box-sizing: border-box; cursor: pointer; display: block; }
        .dash-stage button:focus-visible, .dash-closed button:focus-visible { outline: 2px solid #3f72a8; outline-offset: 2px; border-radius: 4px; }
        .dash-stage .dash-stage-part, .dash-closed .dash-stage-part { color: #667487; font-size: 12px; line-height: 1.6; }
        .dash-stage .dash-stage-part:hover, .dash-closed .dash-stage-part:hover { color: #2f5d8f; text-decoration: underline; }
        .dash-stage .dash-stage-main:hover .name { color: #2f5d8f; }
        .dash-stage .dot { display: inline-block; width: 8px; height: 8px; border-radius: 99px; margin-right: 6px; }
        .dash-closed { margin: 12px 0 0; color: #667487; font-size: 12px; }
        .dash-rows { display: flex; flex-direction: column; }
        .dash-row { all: unset; box-sizing: border-box; cursor: pointer; display: grid; grid-template-columns: 130px minmax(0, 1fr) auto auto; align-items: center; gap: 12px; padding: 12px 10px; border-top: 1px solid #ebeff4; border-radius: 10px; font-size: 14px; color: #2c3a4b; }
        .dash-row:hover { background: #f6f9fc; }
        .dash-row:focus-visible { outline: 2px solid #3f72a8; outline-offset: -2px; }
        .dash-row .no { color: #2f5d8f; font-weight: 700; }
        .dash-row .desc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #566579; }
        .dash-age { display: inline-block; padding: 2px 10px; border-radius: 99px; font-size: 12px; font-weight: 700; white-space: nowrap; }
        .dash-age.ok { background: #ecfdf5; color: #047857; } .dash-age.warn { background: #fef3c7; color: #92400e; } .dash-age.late { background: #fee2e2; color: #991b1b; }
        .dash-stock-row { grid-template-columns: minmax(0, 1fr) 150px 110px; }
        .dash-stock-row .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .dash-stock-row .name small { display: block; color: #667487; font-size: 12px; }
        .dash-meter { height: 8px; border-radius: 99px; background: #eef2f6; overflow: hidden; }
        .dash-meter i { display: block; height: 100%; border-radius: 99px; }
        .dash-meter i.out { background: #dc2626; } .dash-meter i.low { background: #f59e0b; }
        .dash-qty { text-align: right; font-variant-numeric: tabular-nums; font-size: 13px; white-space: nowrap; }
        @media (max-width: 760px) {
          .dash-stages { grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .dash-row { grid-template-columns: 96px minmax(0, 1fr) auto; }
          .dash-row .status-col { display: none; }
          .dash-stock-row { grid-template-columns: minmax(0, 1fr) 90px; }
          .dash-stock-row .dash-meter { display: none; }
        }

        /* ===== ธีมวันสำคัญของแถบต้อนรับ ===== */
        .dashboard-hero .hero-emoji { margin-right: 8px; }
        .hero-decor { position: absolute; right: 200px; top: 50%; transform: translateY(-50%); display: flex; gap: 12px; font-size: 30px; pointer-events: none; user-select: none; }
        .hero-decor span { opacity: 0.9; animation: heroFloat 3s ease-in-out infinite; animation-delay: calc(var(--i, 0) * 0.35s); }
        .hero-soon { display: inline-block; margin-top: 8px; padding: 3px 12px; border-radius: 999px; background: rgba(255, 255, 255, 0.2); font-size: 13px; }
        .dashboard-hero.is-calm .hero-circle { display: none; }
        @keyframes heroFloat { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-6px); } }
        @media (max-width: 768px), (max-width: 1024px) and (max-height: 500px) and (pointer: coarse) {
          .hero-decor { right: 14px; top: 12px; transform: none; gap: 8px; font-size: 22px; }
          .dashboard-hero .hero-emoji { margin-right: 6px; }
        }
        @media (prefers-reduced-motion: reduce) { .hero-decor span { animation: none; } }
      `}</style>

      {/* แถบต้อนรับ: ทักทาย + วันที่ (ผู้เบิกมีปุ่มสร้างใบเบิก) / เปลี่ยนสีและอีโมจิตามวันสำคัญ */}
      <section
        className={`dashboard-hero${theme ? ' is-themed' : ''}${calm ? ' is-calm' : ''}${isHalloween ? ' is-halloween' : ''}${isChristmas ? ' is-christmas' : ''}${isNewYear ? ' is-newyear' : ''}`}
        style={
          theme
            ? { background: `linear-gradient(120deg, ${theme.from} 0%, ${theme.to} 100%)` }
            : undefined
        }
      >
        <span className="hero-circle hero-circle-1" aria-hidden="true" />
        <span className="hero-circle hero-circle-2" aria-hidden="true" />

        {isNewYear && <Fireworks />}

        {isChristmas && (
          <>
            <div className="hero-lights" aria-hidden="true">
              {Array.from({ length: 18 }, (_, i) => (
                <i key={i} style={{ '--i': i }} />
              ))}
            </div>
            <span className="hero-santa" aria-hidden="true">🎅</span>
          </>
        )}

        {isHalloween && (
          <>
            <svg className="hero-web" viewBox="0 0 120 120" aria-hidden="true">
              <g fill="none" stroke="#fff" strokeWidth="1" strokeLinecap="round">
                <path d="M0 0 L120 0 M0 0 L0 120 M0 0 L105 60 M0 0 L60 105 M0 0 L90 90" />
                <path d="M30 0 Q22 22 0 30 M60 0 Q42 42 0 60 M90 0 Q62 62 0 90 M120 0 Q82 82 0 120" />
              </g>
            </svg>
            <span className="hero-bat" aria-hidden="true">🦇</span>
            <span className="hero-bat hero-bat-2" aria-hidden="true">🦇</span>
          </>
        )}

        {theme && !calm && decorEmoji.length > 0 && (
          <div className="hero-decor" aria-hidden="true">
            {decorEmoji.map((emoji, index) => (
              <span key={index} style={{ '--i': index }}>
                {emoji}
              </span>
            ))}
          </div>
        )}

        <div className="hero-copy">
          <div className="hero-date">{todayText}</div>
          <h2>
            {bigEmoji && <span className="hero-emoji">{bigEmoji}</span>}
            {greeting}
          </h2>
          {theme && (
            <div className="hero-summary">
              {theme.name} · {theme.line}
            </div>
          )}
          {isChristmas && xmasLine && <span className="hero-soon">{xmasLine}</span>}
          {isNewYear && <NewYearLine viewDate={viewDate} />}
          {special.kind === 'soon' && (
            <span className="hero-soon">
              อีก {special.daysLeft} วัน {special.day.name}
            </span>
          )}
        </div>

        <div className="hero-actions">
          {isRequesterOnly && (
            <button
              type="button"
              className="hero-btn hero-btn-primary"
              onClick={() => openPage('request-create')}
            >
              <Icon name="plus" size={16} />
              สร้างใบเบิก
            </button>
          )}
          <button type="button" className="hero-btn hero-btn-ghost" onClick={() => onRefresh()}>
            <Icon name="refresh-cw" size={16} />
            รีเฟรชข้อมูล
          </button>
        </div>
      </section>

      <div className="dash-stack">
        {/* งานที่ต้องทำ แยก 2 หัวข้อใหญ่: ใบเบิก / ใบคืนของ */}
        <div className={`dash-split two dash-sections${sections.every((s) => s.buttons.length === 1) ? ' dash-compact' : ''}`}>
          {sections.map((section) => (
            <section className={`dashboard-widget dash-widget dash-sec dash-sec-${section.key}`} key={section.key}>
              <div className="dash-head">
                <h3 className="dash-sec-title">
                  <Icon name={section.icon} size={20} />
                  {section.title}
                </h3>
                <button type="button" className="dash-link" onClick={section.goAll}>
                  {section.allLabel}{' '}<span className="dash-total">{section.total} ใบ</span>
                </button>
              </div>
              <div className="dash-btns">
                {section.buttons.map((btn) => (
                  <button type="button" className="dash-btn" key={btn.key} onClick={btn.go}>
                    <span className={`summary-icon ${btn.tone}`}>
                      <Icon name={btn.icon} size={20} />
                    </span>
                    <span className="dash-btn-text">
                      <span className="dash-btn-title">{btn.title}</span>
                      <small>{btn.note}</small>
                    </span>
                    <strong className="dash-btn-count">{btn.value}</strong>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>

        {cards.length > 0 && (
          <div
            className="summary-grid"
            style={{ '--summary-cols': cards.length, margin: 0 }}
          >
            {cards.map((card) => (
              <article
                key={card.key}
                className="summary-card summary-card-link"
                role="link"
                tabIndex={0}
                onClick={card.go}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    card.go();
                  }
                }}
              >
                <div className={`summary-icon ${card.tone}`}>
                  <Icon name={card.icon} size={20} />
                </div>
                <div>
                  <p>{card.title}</p>
                  <strong>{card.value}</strong>
                  <small>{card.note}</small>
                </div>
              </article>
            ))}
          </div>
        )}

        {(dashboardError || extras.error) && (
          <p className="error-message">{dashboardError || extras.error}</p>
        )}

        <div className={`dash-split ${canStore ? 'two' : ''}`}>
          {/* งานค้างนานสุด: กดแถวเข้าใบนั้นตรง ๆ */}
          <section className="dashboard-widget dash-widget">
            <div className="dash-head">
              <div>
                <h3>{queueTitle}</h3>
                <small>เรียงจากค้างนานสุด</small>
              </div>
            </div>

            {canStore && extras.stalled.ready && extras.stalled.approval + extras.stalled.issue > 0 && (
              <button
                type="button"
                className="dash-link"
                style={{ display: 'block', margin: '0 0 8px', textAlign: 'left' }}
                onClick={() => openPage('reports')}
              >
                ⚠️ ค้างเกินเกณฑ์ {extras.stalled.approval + extras.stalled.issue} ใบ
                {' '}(รออนุมัติเกิน {extras.stalled.approvalHours} ชม. {extras.stalled.approval} · รอจ่ายของเกิน {extras.stalled.issueHours} ชม. {extras.stalled.issue}) — ดูในหน้ารายงาน
              </button>
            )}

            {extras.loading ? (
              <p className="empty-state">กำลังโหลดรายการ...</p>
            ) : extras.queue.length === 0 ? (
              <p className="empty-state">ไม่มีงานค้างในตอนนี้</p>
            ) : (
              <div className="dash-rows">
                {extras.queue.map((request) => {
                  const isReturn = request._kind === 'return';
                  const [bg, fg] = isReturn
                    ? RECENT_RETURN_COLORS.pending_approval
                    : STATUS_COLORS[request.status] || ['#f1f5f9', '#475569'];
                  return (
                    <button
                      type="button"
                      className="dash-row"
                      key={`${isReturn ? 'return' : 'request'}-${request.id}`}
                      onClick={() => (isReturn ? openPage('return-approvals') : goRequest(request.id))}
                    >
                      <span className="no">
                        {isReturn
                          ? `ใบคืนของ ${request.return_request_no || String(request.id).slice(0, 8)}`
                          : request.request_no || `ใบเบิก ${String(request.id).slice(0, 8)}`}
                      </span>
                      <span className="desc">
                        {isReturn
                          ? `อ้างอิงใบเบิก ${request.request?.request_no || '—'}${request.reason ? ` · ${request.reason}` : ''}`
                          : request.description || request.purpose || request.job_name || 'ไม่มีรายละเอียด'}
                      </span>
                      <span
                        className="request-status-pill status-col"
                        style={{ background: bg, color: fg }}
                      >
                        {isReturn
                          ? RECENT_RETURN_LABELS.pending_approval
                          : STATUS_LABELS[request.status] || request.status}
                      </span>
                      <AgeBadge row={request} />
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* คอลัมน์ขวา (เฉพาะ admin / หัวหน้าคลัง): สินค้าหมดแล้ว + สินค้าที่คาดว่าจะหมด วางซ้อนกันเพื่อไม่ให้ตารางเว้นช่องว่าง */}
          {canStore && (
            <div style={{ display: 'grid', gap: 24, minWidth: 0, alignContent: 'start' }}>
            <section className="dashboard-widget dash-widget">
              <div className="dash-head">
                <div>
                  <h3>สินค้าต้องสั่งซื้อ</h3>
                  <small>สินค้าที่คงเหลือ 0 (แสดง 5 รายการแรก)</small>
                </div>
              </div>

              {extras.loading ? (
                <p className="empty-state">กำลังโหลดข้อมูลสต็อก...</p>
              ) : extras.stock.top.length === 0 ? (
                <p className="empty-state">ไม่มีสินค้าที่หมดสต็อก</p>
              ) : (
                <div className="dash-rows">
                  {extras.stock.top.map((item) => {
                    const pct = 100;
                    return (
                      <button
                        type="button"
                        className="dash-row dash-stock-row"
                        key={item.id}
                        onClick={() => openPage('stock-card', item.id)}
                        title="ดูสต็อคการ์ดของสินค้านี้"
                      >
                        <span className="name">
                          {item.part_name}
                          <small>{item.part_code}</small>
                        </span>
                        <span className="dash-meter" aria-hidden="true">
                          <i className={item.status} style={{ width: `${Math.max(pct, 3)}%` }} />
                        </span>
                        <span className="dash-qty">
                          {fmt(item.onHand)} {item.unit || ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* สินค้าที่คาดว่าจะหมดเร็ว ๆ นี้ (เตือนล่วงหน้าก่อนของหมดจริง) */}
            <section className="dashboard-widget dash-widget">
              <div className="dash-head">
                <div>
                  <h3>คาดว่าจะหมดเร็ว ๆ นี้</h3>
                  <small>
                    ภายใน {extras.horizonDays} วัน ตามอัตราการเบิกย้อนหลัง
                    {extras.runout.critical > 0 ? ` · วิกฤต ${extras.runout.critical} รายการ (หมดก่อนของใหม่มาถึง)` : ''}
                  </small>
                </div>
                <button type="button" className="refresh-button" onClick={() => openPage('forecast')}>
                  ดูพยากรณ์ทั้งหมด
                </button>
              </div>

              {extras.runoutLoading ? (
                <p className="empty-state">กำลังวิเคราะห์การเบิก...</p>
              ) : extras.runoutError ? (
                <p className="empty-state">โหลดพยากรณ์ไม่สำเร็จ ลองกดรีเฟรชอีกครั้ง</p>
              ) : extras.runout.items.length === 0 ? (
                <p className="empty-state">ยังไม่พบสินค้าที่คาดว่าจะหมดภายใน {extras.horizonDays} วัน</p>
              ) : (
                <div className="dash-rows">
                  {extras.runout.items.map((item) => {
                    const pct = Math.round((item.left / extras.horizonDays) * 100);
                    return (
                      <button
                        type="button"
                        className="dash-row dash-stock-row"
                        key={item.id}
                        onClick={() => openPage('stock-card', item.id)}
                        title={`ใช้เฉลี่ยวันละ ${fmt(item.avgDaily)} ${item.unit || ''} · แนะนำสั่งเพิ่ม ${fmt(item.qty)} ${item.unit || ''}`}
                      >
                        <span className="name">
                          {item.part_name}
                          <small>
                            {item.part_code} · แนะนำสั่ง {fmt(item.qty)} {item.unit || ''}
                          </small>
                        </span>
                        <span className="dash-meter" aria-hidden="true">
                          <i className={item.severity === 'critical' ? 'out' : 'low'} style={{ width: `${Math.max(pct, 3)}%` }} />
                        </span>
                        <span className="dash-qty">
                          {item.left === 0 ? 'หมดวันนี้' : `อีก ${item.left} วัน`}
                          {item.severity === 'critical' ? ' ⚠️' : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
            </div>
          )}
        </div>

        <div className="dashboard-analytics-grid dashboard-analytics-two" style={{ margin: 0 }}>
                <section className="dashboard-widget recent-requests-widget recent-requests-clickable">
                  <style>{`
                    .recent-requests-clickable button.recent-request-row {
                      all: unset;
                      box-sizing: border-box;
                      width: 100%;
                      cursor: pointer;
                    }
                    .recent-requests-clickable button.recent-request-row:focus-visible {
                      outline: 2px solid #3f72a8;
                      outline-offset: -2px;
                    }
                    .recent-requests-clickable .recent-request-row.recent-request-single:hover .rr-no {
                      text-decoration: underline;
                    }
                    .recent-requests-clickable .rr-head,
                    .recent-requests-clickable .recent-request-row.recent-request-single {
                      display: grid;
                      grid-template-columns: 150px 92px minmax(0, 1fr) 150px 96px;
                      align-items: center;
                      gap: 12px;
                    }
                    .recent-requests-clickable .rr-head {
                      padding: 8px 10px;
                      border-bottom: 0;
                      color: #566579;
                      font-size: 12px;
                      font-weight: 600;
                    }
                    .recent-requests-clickable .recent-request-row.recent-request-single {
                      padding: 13px 10px;
                      border-bottom: 0;
                      border-top: 1px solid #ebeff4;
                      border-radius: 10px;
                      font-size: 14px;
                      transition: background 0.15s ease;
                    }
                    .recent-requests-clickable .recent-request-row.recent-request-single:hover {
                      background: #f6f9fc;
                    }
                    .recent-requests-clickable .rr-no {
                      color: #2f5d8f;
                    }
                    .recent-requests-clickable .request-status-pill {
                      padding: 3px 10px;
                      font-size: 12px;
                      font-weight: 600;
                    }
                    .recent-requests-clickable .widget-link {
                      color: #2f5d8f;
                      font-size: 13px;
                      font-weight: 600;
                    }
                    .recent-requests-clickable .recent-request-single .request-status-pill {
                      justify-self: start;
                    }
                    @media (max-width: 760px) {
                      .recent-requests-clickable .rr-head,
                      .recent-requests-clickable .recent-request-row.recent-request-single {
                        grid-template-columns: 96px 70px minmax(0, 1fr) auto;
                        gap: 8px;
                      }
                      .recent-requests-clickable .rr-head .rr-date-head,
                      .recent-requests-clickable .recent-request-row .rr-date {
                        display: none;
                      }
                    }
                  `}</style>

                  <div className="widget-heading">
                    <div>
                      <h3>ใบเบิกและคืนของล่าสุด</h3>
                    </div>
                  </div>

                  {dashboardLoading ? (
                    <p className="empty-state">กำลังโหลดใบเบิก...</p>
                  ) : dashboardRequests.length === 0 ? (
                    <p className="empty-state">
                      ยังไม่มีข้อมูลใบเบิก หรือบัญชีนี้ไม่มีสิทธิ์อ่านข้อมูล
                    </p>
                  ) : (
                    <div className="recent-request-list">
                      <div className="rr-head" aria-hidden="true">
                        <span>เลขที่</span>
                        <span>ประเภท</span>
                        <span>รายละเอียด</span>
                        <span>สถานะ</span>
                        <span className="rr-date-head">วันที่</span>
                      </div>
                      {dashboardRequests.map((request) => {
                        const isReturnRow = request._kind === 'return';
                        const [bg, fg] = isReturnRow
                          ? RECENT_RETURN_COLORS[request.status] || ['#f1f5f9', '#475569']
                          : STATUS_COLORS[request.status] || ['#f1f5f9', '#475569'];
                        const statusText = isReturnRow
                          ? RECENT_RETURN_LABELS[request.status] || request.status
                          : STATUS_LABELS[request.status] || request.status;

                        return (
                          <button
                            type="button"
                            className="recent-request-row recent-request-single"
                            key={`${request._kind}-${request.id}`}
                            onClick={() =>
                              isReturnRow
                                ? canStore && request.status === 'pending'
                                  ? openPage('store-return', request.id)
                                  : openPage('requests', request.request_id || undefined)
                                : goRequest(request.id)
                            }
                          >
                            <strong className="rr-no">
                              {isReturnRow
                                ? request.return_request_no ||
                                  request.return_no ||
                                  request.document_no ||
                                  `ใบคืน ${String(request.id).slice(0, 8)}`
                                : request.request_no ||
                                  `ใบเบิก ${String(request.id).slice(0, 8)}`}
                            </strong>

                            <span
                              className="request-status-pill"
                              style={
                                isReturnRow
                                  ? { background: '#e0f7f7', color: '#0b6f66', justifySelf: 'start' }
                                  : { background: '#edf3f9', color: '#2f5d8f', justifySelf: 'start' }
                              }
                            >
                              {isReturnRow ? 'ใบคืนของ' : 'ใบเบิก'}
                            </span>

                            <span className="rr-desc">
                              {isReturnRow
                                ? request.reason ||
                                  request.note ||
                                  request.notes ||
                                  'ไม่มีรายละเอียด'
                                : request.description ||
                                  request.purpose ||
                                  request.job_name ||
                                  'ไม่มีรายละเอียด'}
                            </span>

                            <span
                              className="request-status-pill"
                              style={{ background: bg, color: fg }}
                            >
                              {statusText || 'ไม่ระบุสถานะ'}
                            </span>

                            <span className="rr-date">
                              {lastModifiedValue(request)
                                ? new Date(lastModifiedValue(request)).toLocaleDateString(
                                    'th-TH',
                                    {
                                      day: '2-digit',
                                      month: 'short',
                                      year: '2-digit',
                                    }
                                  )
                                : '—'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
        </div>
      </div>

      {mascot && (
        <div className="halloween-ghost">
          {ghostMsg && (
            <div className="ghost-bubble" role="status">
              {ghostMsg}
            </div>
          )}
          <button type="button" className="sound-btn" onClick={toggleIntro}>
            {introOn ? '⏹ ปิดเพลง' : mascot.music}
          </button>
          <button type="button" className="ghost-btn" aria-label={mascot.label} onClick={pokeGhost}>
            {mascot.emoji}
          </button>
        </div>
      )}
    </div>
  );
}
