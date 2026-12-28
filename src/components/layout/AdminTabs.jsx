import { useEffect, useRef } from 'react';

// แท็บสลับระหว่างหน้าจัดการคนและองค์กร (เฉพาะ admin)
const TABS = [
  ['admin-users', 'ผู้ใช้งาน'],
  ['invite', 'เชิญพนักงานใหม่'],
  ['departments', 'แผนก'],
  ['chain-of-command', 'สายบังคับบัญชา'],
];

export default function AdminTabs({ activePage, openPage }) {
  const navRef = useRef(null);
  // จอแคบ: เลื่อนแถบให้เห็นแท็บที่เปิดอยู่ (เลื่อนเฉพาะแนวนอน หน้าไม่ขยับ)
  useEffect(() => {
    const nav = navRef.current;
    const current = nav?.querySelector('[aria-current="page"]');
    if (!current) return;
    const box = nav.getBoundingClientRect();
    const tab = current.getBoundingClientRect();
    nav.scrollLeft += tab.left - box.left - (box.width - tab.width) / 2;
  }, [activePage]);
  if (!TABS.some(([key]) => key === activePage)) return null;
  return (
    <nav ref={navRef} className="admin-tabs" aria-label="จัดการผู้ใช้และองค์กร">
      {TABS.map(([key, label]) => (
        <button key={key} type="button" aria-current={key === activePage ? 'page' : undefined} onClick={() => openPage(key)}>
          {label}
        </button>
      ))}
    </nav>
  );
}
