import { useEffect, useRef, useState } from 'react';
import { guessType, notify, subscribe } from '../../lib/core/toast.js';

const MAX_VISIBLE = 4;
const MESSAGE_SELECTOR = '.message, .success-message, .error-message';
// ข้อความเหล่านี้เป็นป้ายสถานะ ไม่ใช่ผลการทำงาน จึงไม่ต้องแจ้งเตือน
const IGNORE_SELECTOR = 'td, th, .sidebar, [data-no-toast], .toast-host';

const ICONS = { success: '✓', error: '!', info: 'i' };

const css = `
.toast-host {
  position: fixed;
  top: calc(env(safe-area-inset-top, 0px) + 16px);
  right: 16px;
  z-index: 10000;
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: min(380px, calc(100vw - 32px));
  pointer-events: none;
  font-family: inherit;
}
.toast {
  pointer-events: auto;
  display: grid;
  grid-template-columns: 26px 1fr auto;
  align-items: start;
  gap: 10px;
  padding: 12px 12px 12px 14px;
  border-radius: 10px;
  border: 1px solid var(--toast-border);
  border-left: 5px solid var(--toast-accent);
  background: var(--toast-bg);
  color: var(--toast-text);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.16);
  font-size: 14px;
  line-height: 1.5;
  animation: toast-in 180ms ease-out;
}
.toast-success { --toast-bg: #ecfdf5; --toast-border: #a7f3d0; --toast-accent: #059669; --toast-text: #064e3b; }
.toast-error   { --toast-bg: #fff1f0; --toast-border: #fecaca; --toast-accent: #dc2626; --toast-text: #7f1d1d; }
.toast-info    { --toast-bg: #edf3f9; --toast-border: #bfdbfe; --toast-accent: #3f72a8; --toast-text: #1e3a8a; }
.toast-icon {
  width: 24px; height: 24px; border-radius: 50%;
  display: grid; place-items: center;
  background: var(--toast-accent); color: #fff;
  font-weight: 700; font-size: 13px;
}
.toast-text {
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 6;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.toast-close {
  border: 0; background: transparent; color: inherit;
  font-size: 20px; line-height: 1; padding: 0 6px; cursor: pointer; opacity: 0.6;
}
.toast-close:hover, .toast-close:focus-visible { opacity: 1; }
.toast-close:focus-visible { outline: 2px solid var(--toast-accent); border-radius: 4px; }
@keyframes toast-in { from { opacity: 0; transform: translateY(-8px); } to { opacity: 1; transform: none; } }
@media (max-width: 640px) {
  .toast-host { top: auto; bottom: calc(env(safe-area-inset-bottom, 0px) + 16px); right: 16px; left: 16px; width: auto; flex-direction: column-reverse; }
}
@media (prefers-reduced-motion: reduce) { .toast { animation: none; } }
`;

function Toast({ toast, onClose }) {
  const timer = useRef(null);

  const start = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onClose(toast.id), toast.duration);
  };
  const stop = () => clearTimeout(timer.current);

  useEffect(() => {
    start();
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className={`toast toast-${toast.type}`}
      role={toast.type === 'error' ? 'alert' : 'status'}
      onMouseEnter={stop}
      onMouseLeave={start}
      onFocus={stop}
      onBlur={start}
    >
      <span className="toast-icon" aria-hidden="true">{ICONS[toast.type]}</span>
      <span className="toast-text" title={toast.message}>{toast.message}</span>
      <button
        type="button"
        className="toast-close"
        aria-label="ปิดการแจ้งเตือน"
        onClick={() => onClose(toast.id)}
      >
        ×
      </button>
    </div>
  );
}

export default function ToastHost() {
  const [toasts, setToasts] = useState([]);

  // รับการแจ้งเตือนจาก notify.*
  useEffect(() => {
    return subscribe((toast) => {
      setToasts((current) => [...current, toast].slice(-MAX_VISIBLE));
    });
  }, []);

  // แจ้งเตือนอัตโนมัติเมื่อหน้าใดแสดงข้อความผลการทำงาน (.message / .error-message)
  useEffect(() => {
    const lastText = new WeakMap();

    function handle(element) {
      if (!(element instanceof Element) || element.closest(IGNORE_SELECTOR)) return;
      const text = (element.textContent || '').trim();
      if (!text || lastText.get(element) === text) return;
      lastText.set(element, text);
      notify[guessType(text, element)](text);
    }

    function scan(node) {
      const element = node.nodeType === 1 ? node : node.parentElement;
      if (!element) return;
      const owner = element.closest(MESSAGE_SELECTOR);
      if (owner) {
        handle(owner);
        return;
      }
      if (node.nodeType === 1) node.querySelectorAll(MESSAGE_SELECTOR).forEach(handle);
    }

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === 'characterData') scan(mutation.target);
        mutation.addedNodes.forEach(scan);
      }
    });

    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);

  const close = (id) => setToasts((current) => current.filter((t) => t.id !== id));

  return (
    <>
      <style>{css}</style>
      <div className="toast-host" aria-live="polite" aria-label="การแจ้งเตือน">
        {toasts.map((toast) => (
          <Toast key={toast.id} toast={toast} onClose={close} />
        ))}
      </div>
    </>
  );
}
