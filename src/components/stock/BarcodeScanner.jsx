import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * สแกนบาร์โค้ด/QR ด้วยกล้องมือถือ
 * - ใช้ BarcodeDetector ของเบราว์เซอร์ (Android Chrome) ถ้ามี
 * - ถ้าไม่มี (เช่น iOS Safari) จะ fallback ไปใช้ @zxing/browser (โหลดเมื่อเปิดสแกนเท่านั้น)
 * props: open, onClose, onDetected(code), continuous=false (สแกนต่อเนื่อง เช่น ตอนนับสต็อก), note (ผลของการสแกนล่าสุด), children (ส่วนกรอกข้อมูลในจอสแกน)
 */
const FORMATS = ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf', 'codabar', 'data_matrix'];

function feedback() {
  try { navigator.vibrate?.(60); } catch { /* ignore */ }
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    osc.frequency.value = 1100;
    osc.connect(ctx.destination);
    osc.start();
    setTimeout(() => { osc.stop(); ctx.close(); }, 90);
  } catch { /* ignore */ }
}

export default function BarcodeScanner({ open, onClose, onDetected, continuous = false, note = '', children }) {
  const videoRef = useRef(null);
  const [error, setError] = useState('');
  const [manual, setManual] = useState('');
  const [last, setLast] = useState('');
  const [torch, setTorch] = useState({ track: null, on: false });
  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onDetectedRef.current = onDetected; onCloseRef.current = onClose; }, [onDetected, onClose]);

  useEffect(() => {
    if (!open) return undefined;
    let stopped = false;
    let stream = null;
    let rafId = 0;
    let zxingControls = null;
    let lastCode = '';
    let lastAt = 0;

    // แสดงปุ่มไฟฉายเฉพาะเครื่องที่กล้องรองรับ
    const findTorch = () => {
      const track = videoRef.current?.srcObject?.getVideoTracks?.()[0];
      if (!stopped && track?.getCapabilities?.().torch) setTorch({ track, on: false });
    };

    const handle = (raw) => {
      const code = String(raw || '').trim();
      if (!code) return;
      const now = Date.now();
      if (code === lastCode && now - lastAt < 2000) return; // กันอ่านซ้ำรัว ๆ
      lastCode = code;
      lastAt = now;
      feedback();
      setLast(code);
      onDetectedRef.current?.(code);
      if (!continuous) onCloseRef.current?.();
    };

    async function start() {
      setError('');
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('เบราว์เซอร์นี้ไม่รองรับกล้อง (ต้องเปิดผ่าน https) — พิมพ์รหัสด้านล่างแทนได้');
        return;
      }
      try {
        if ('BarcodeDetector' in window) {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
          if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
          const video = videoRef.current;
          video.srcObject = stream;
          await video.play();
          findTorch();
          let detector;
          try {
            const supported = await window.BarcodeDetector.getSupportedFormats();
            detector = new window.BarcodeDetector({ formats: FORMATS.filter((f) => supported.includes(f)) });
          } catch {
            detector = new window.BarcodeDetector();
          }
          const tick = async () => {
            if (stopped) return;
            try {
              if (video.readyState >= 2) {
                const codes = await detector.detect(video);
                if (codes.length) handle(codes[0].rawValue);
              }
            } catch { /* frame ผิดพลาดเป็นครั้งคราว ข้ามได้ */ }
            rafId = requestAnimationFrame(tick);
          };
          tick();
        } else {
          const { BrowserMultiFormatReader } = await import('@zxing/browser');
          const reader = new BrowserMultiFormatReader();
          zxingControls = await reader.decodeFromConstraints(
            { video: { facingMode: { ideal: 'environment' } }, audio: false },
            videoRef.current,
            (result) => { if (result) handle(result.getText()); }
          );
          // ปิดหน้าสแกนระหว่างรอกล้อง: ต้องสั่งหยุดตรงนี้ ไม่อย่างนั้นกล้องค้าง
          if (stopped) zxingControls.stop();
          else findTorch();
        }
      } catch (err) {
        console.error('Scanner error:', err);
        setError(
          err?.name === 'NotAllowedError'
            ? 'ไม่ได้รับอนุญาตใช้กล้อง — เปิดสิทธิ์กล้องในเบราว์เซอร์แล้วลองใหม่ หรือพิมพ์รหัสด้านล่างแทน'
            : `เปิดกล้องไม่สำเร็จ: ${err?.message || err}`
        );
      }
    }
    start();

    return () => {
      stopped = true;
      setTorch({ track: null, on: false });
      cancelAnimationFrame(rafId);
      try { zxingControls?.stop(); } catch { /* ignore */ }
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open, continuous]);

  // ปุ่ม/ท่าย้อนกลับของ Android หรือ Esc ปิดหน้าสแกน
  useEffect(() => {
    if (!open) return undefined;
    const watcher = window.CloseWatcher ? new window.CloseWatcher() : null;
    if (watcher) watcher.onclose = () => onCloseRef.current?.();
    const onKey = (e) => { if (!watcher && e.key === 'Escape') onCloseRef.current?.(); };
    document.addEventListener('keydown', onKey);
    return () => {
      watcher?.destroy();
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function toggleTorch() {
    const on = !torch.on;
    try {
      await torch.track.applyConstraints({ advanced: [{ torch: on }] });
      setTorch({ track: torch.track, on });
    } catch {
      setError('เปิดไฟฉายไม่สำเร็จ');
    }
  }

  if (!open) return null;

  // วางที่ body: จอสแกนมีฟอร์มของตัวเอง ถ้าซ้อนอยู่ในฟอร์มของหน้า การกด "ตกลง" จะทำให้ฟอร์มหน้าถูกส่ง/หน้าโหลดใหม่
  return createPortal(
    <div className="scan-overlay" role="dialog" aria-modal="true" aria-label="สแกนบาร์โค้ด">
      <style>{`
        .scan-overlay { position: fixed; inset: 0; z-index: 9999; background: rgba(8,15,28,.92); display: grid; grid-template-rows: auto 1fr auto; padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom); }
        .scan-top { display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; color: #fff; font-weight: 700; }
        .scan-top button { all: unset; cursor: pointer; padding: 8px 14px; border-radius: 12px; background: rgba(255,255,255,.16); }
        .scan-stage { position: relative; display: grid; place-items: center; overflow: hidden; min-height: 0; container-type: size; }
        .scan-top button.scan-torch { margin-left: auto; margin-right: 8px; }
        .scan-top button.scan-torch[aria-pressed='true'] { background: #facc15; color: #111827; }
        .scan-stage video { width: 100%; height: 100%; object-fit: cover; }
        .scan-frame { position: absolute; width: min(72vw, 320px); aspect-ratio: 1; border: 3px solid #4ade80; border-radius: 20px; box-shadow: 0 0 0 9999px rgba(0,0,0,.35); pointer-events: none; }
        .scan-bottom { padding: 14px 16px 18px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; color: #fff; min-width: 0; }
        .scan-bottom form { display: flex; gap: 8px; }
        .scan-bottom input { flex: 1; min-width: 0; min-height: 44px; border-radius: 12px; border: 0; padding: 0 12px; font: inherit; }
        .scan-bottom form button { flex: none; min-height: 44px; padding: 0 16px; border: 0; border-radius: 12px; background: #1d4ed8; color: #fff; font: inherit; font-weight: 700; }
        .scan-error { color: #fecaca; font-size: 14px; }
        .scan-last { font-size: 13px; color: #bbf7d0; }
        .scan-note { font-size: 16px; font-weight: 700; }
        /* กรอบเล็งไม่สูงเกินพื้นที่กล้อง (เบราว์เซอร์เก่าที่ไม่รู้จัก cqh ใช้ค่าเดิมด้านบน) */
        .scan-frame { width: min(72vw, 320px, 88cqh); }
        /* แนวนอน: กล้องซ้าย แผงพิมพ์รหัส/ผลสแกนขวา จะได้เหลือพื้นที่กล้องพอ */
        @media (orientation: landscape) and (max-height: 500px) {
          .scan-overlay { grid-template-columns: minmax(0, 1fr) minmax(240px, 40%); grid-template-rows: auto minmax(0, 1fr); }
          .scan-top { grid-column: 1 / -1; padding-block: 8px; }
          .scan-bottom { align-content: end; overflow-y: auto; min-height: 0; }
        }
      `}</style>
      <div className="scan-top">
        <span>สแกนบาร์โค้ด / QR</span>
        {torch.track && (
          <button type="button" className="scan-torch" aria-pressed={torch.on} onClick={toggleTorch}>🔦 ไฟฉาย</button>
        )}
        <button type="button" onClick={onClose}>ปิด</button>
      </div>
      <div className="scan-stage">
        <video ref={videoRef} playsInline muted />
        <div className="scan-frame" />
      </div>
      <div className="scan-bottom">
        {error && <div className="scan-error" role="alert">{error}</div>}
        {continuous && last && <div className="scan-last">สแกนล่าสุด: {last}</div>}
        {note && <div className="scan-note" role="status">{note}</div>}
        {children}
        <form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (manual.trim()) { onDetectedRef.current?.(manual.trim()); setManual(''); if (!continuous) onClose?.(); } }}>
          <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="หรือพิมพ์รหัสสินค้า" inputMode="text" autoCapitalize="characters" />
          <button type="submit">ตกลง</button>
        </form>
      </div>
    </div>,
    document.body
  );
}

/** ปุ่มเปิดสแกน วางข้างช่องค้นหาได้เลย */
export function ScanButton({ onDetected, onOpen, continuous = false, label = 'สแกน', style, note, children }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="refresh-button" style={{ minHeight: 44, ...style }} onClick={() => { onOpen?.(); setOpen(true); }}>
        📷 {label}
      </button>
      <BarcodeScanner open={open} continuous={continuous} note={note} onClose={() => setOpen(false)} onDetected={onDetected}>{children}</BarcodeScanner>
    </>
  );
}
