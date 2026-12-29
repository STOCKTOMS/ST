import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * แผงกรอกเหตุผลสำหรับมือถือ (ใช้แทน window.prompt + window.confirm)
 * วางชิดขอบบนของจอ แป้นพิมพ์จะได้ไม่บังช่องกรอกและปุ่มยืนยัน
 */
export default function ReasonSheet({ title, message, suggestions = [], required = false, initialReason = '', confirmLabel, onConfirm, onClose }) {
  const [reason, setReason] = useState(initialReason);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  // ปุ่มย้อนกลับของ Android หรือ Esc = ปิดโดยไม่ทำรายการ
  useEffect(() => {
    const watcher = window.CloseWatcher ? new window.CloseWatcher() : null;
    if (watcher) watcher.onclose = () => closeRef.current();
    const onKey = (e) => { if (!watcher && e.key === 'Escape') closeRef.current(); };
    document.addEventListener('keydown', onKey);
    return () => {
      watcher?.destroy();
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  return createPortal(
    // เหตุการณ์ใน portal ยังไหลขึ้นตามลำดับ React จึงกันไม่ให้ไปถึงการ์ดที่เปิดแผงนี้
    <div className="reason-overlay" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }}>
      <style>{`
        .reason-overlay { position: fixed; inset: 0; z-index: 9998; background: rgba(8,15,28,.6); overflow-y: auto; padding: calc(12px + env(safe-area-inset-top, 0px)) 12px 12px; }
        .reason-sheet { display: grid; gap: 10px; max-width: 480px; margin: 0 auto; padding: 16px; border-radius: 16px; background: #fff; color: #172033; }
        .reason-sheet h3 { margin: 0; font-size: 18px; }
        .reason-sheet p { margin: 0; font-size: 14px; color: #52607a; }
        .reason-sheet label { display: grid; gap: 6px; font-weight: 700; }
        .reason-sheet textarea { box-sizing: border-box; width: 100%; padding: 10px 12px; font: inherit; font-size: 16px; border: 1.5px solid #c9d7e8; border-radius: 12px; }
        .reason-chips { display: flex; flex-wrap: wrap; gap: 8px; }
        .reason-chips button { min-height: 44px; padding: 0 14px; border: 1.5px solid #c9d7e8; border-radius: 22px; background: #fff; color: #14508c; font: inherit; font-size: 14px; }
        .reason-actions { display: grid; grid-template-columns: 1fr 2fr; gap: 8px; }
        .reason-actions button { min-height: 50px; border-radius: 12px; border: 1.5px solid #c9d7e8; background: #fff; color: #172033; font: inherit; font-weight: 700; }
        .reason-actions button.reason-confirm { border-color: #b91c1c; background: #b91c1c; color: #fff; }
        .reason-actions button:disabled { opacity: .5; }
      `}</style>
      <div className="reason-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        {message && <p>{message}</p>}
        {suggestions.length > 0 && (
          <div className="reason-chips">
            {suggestions.map((text) => <button key={text} type="button" onClick={() => setReason(text)}>{text}</button>)}
          </div>
        )}
        <label>
          {required ? 'เหตุผล (ต้องระบุ)' : 'เหตุผล (ไม่บังคับ)'}
          <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <div className="reason-actions">
          <button type="button" onClick={onClose}>กลับ</button>
          <button type="button" className="reason-confirm" disabled={required && !reason.trim()} onClick={() => onConfirm(reason.trim())}>{confirmLabel}</button>
        </div>
      </div>
    </div>,
    document.body
  );
}
