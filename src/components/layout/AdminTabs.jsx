// แท็บสลับระหว่างหน้าจัดการคนและองค์กร (เฉพาะ admin)
const TABS = [
  ['admin-users', 'ผู้ใช้งาน'],
  ['invite', 'เชิญพนักงานใหม่'],
  ['departments', 'แผนก'],
  ['chain-of-command', 'สายบังคับบัญชา'],
];

export default function AdminTabs({ activePage, openPage }) {
  if (!TABS.some(([key]) => key === activePage)) return null;
  return (
    <nav className="admin-tabs" aria-label="จัดการผู้ใช้และองค์กร">
      {TABS.map(([key, label]) => (
        <button key={key} type="button" aria-current={key === activePage ? 'page' : undefined} onClick={() => openPage(key)}>
          {label}
        </button>
      ))}
    </nav>
  );
}
