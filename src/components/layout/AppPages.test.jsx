// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AppPages from './AppPages.jsx';

vi.mock('../../pages/admin/AdminUsers.jsx', () => ({ default: () => <div data-testid="page:AdminUsers" /> }));
vi.mock('../../pages/admin/DepartmentsPage.jsx', () => ({ default: () => <div data-testid="page:DepartmentsPage" /> }));
vi.mock('../../pages/admin/InviteEmployeePage.jsx', () => ({ default: () => <div data-testid="page:InviteEmployeePage" /> }));
vi.mock('../../pages/parts/PartsPage.jsx', () => ({ default: () => <div data-testid="page:PartsPage" /> }));
vi.mock('../../pages/request/StockRequestPage.jsx', () => ({ default: () => <div data-testid="page:StockRequestPage" /> }));
vi.mock('../../pages/approval/ApprovalPage.jsx', () => ({ default: () => <div data-testid="page:ApprovalPage" /> }));
vi.mock('../../pages/approval/ReturnApprovalPage.jsx', () => ({ default: () => <div data-testid="page:ReturnApprovalPage" /> }));
vi.mock('../../pages/approval/StoreIssuePage.jsx', () => ({ default: () => <div data-testid="page:StoreIssuePage" /> }));
vi.mock('../../pages/approval/ReturnMaterialPage.jsx', () => ({ default: () => <div data-testid="page:ReturnMaterialPage" /> }));
vi.mock('../../pages/request/CreateStockRequestPage.jsx', () => ({ default: () => <div data-testid="page:CreateStockRequestPage" /> }));
vi.mock('../../pages/request/RequestReturnPage.jsx', () => ({ default: () => <div data-testid="page:RequestReturnPage" /> }));
vi.mock('../../pages/request/BlankReturnPage.jsx', () => ({ default: () => <div data-testid="page:BlankReturnPage" /> }));
vi.mock('../../pages/request/MyDraftsPage.jsx', () => ({ default: () => <div data-testid="page:MyDraftsPage" /> }));
vi.mock('../../components/user/SignatureManager.jsx', () => ({ default: () => <div data-testid="page:SignatureManager" /> }));
vi.mock('../../pages/admin/ChainOfCommandPage.jsx', () => ({ default: () => <div data-testid="page:ChainOfCommandPage" /> }));
vi.mock('../../pages/notify/NotificationHistoryPage.jsx', () => ({ default: () => <div data-testid="page:NotificationHistoryPage" /> }));
vi.mock('../../pages/warehouse/StockCardPage.jsx', () => ({ default: () => <div data-testid="page:StockCardPage" /> }));
vi.mock('../../pages/report/ReportsPage.jsx', () => ({ default: () => <div data-testid="page:ReportsPage" /> }));
vi.mock('../../pages/lowstock/LowStockPage.jsx', () => ({ default: () => <div data-testid="page:LowStockPage" /> }));
vi.mock('../../pages/warehouse/StockAdjustPage.jsx', () => ({ default: () => <div data-testid="page:StockAdjustPage" /> }));
vi.mock('../../pages/lowstock/ForecastPage.jsx', () => ({ default: () => <div data-testid="page:ForecastPage" /> }));
vi.mock('../../pages/warehouse/CycleCountPage.jsx', () => ({ default: () => <div data-testid="page:CycleCountPage" /> }));
vi.mock('../../pages/report/ExcelPage.jsx', () => ({ default: () => <div data-testid="page:ExcelPage" /> }));
vi.mock('../../pages/notify/LineSettingsPage.jsx', () => ({ default: () => <div data-testid="page:LineSettingsPage" /> }));
vi.mock('../../pages/dashboard/DashboardPage.jsx', () => ({ default: () => <div data-testid="page:DashboardPage" /> }));

afterEach(cleanup);

const base = {
  activePage: 'dashboard', createTab: 'create', dashboardError: '', dashboardLoading: false,
  dashboardRequestCounts: {}, dashboardRequests: [], dashboardReturnStatusCounts: {}, dashboardStatusCounts: {},
  departmentError: '', departmentLoading: false, departments: [], focusId: '', handleDepartmentRefresh: vi.fn(),
  hasSpecialApproval: false, hideStoreCards: false, isAdmin: false, isApprover: false, isStoreHead: false,
  liveRefreshKey: 0, openFromCard: vi.fn(), openPage: vi.fn(), returnFocus: null, returnTabKey: 0,
  setCreateTab: vi.fn(), setDepartments: vi.fn(), setHasSignature: vi.fn(), setReloadKey: vi.fn(),
  setReturnFocus: vi.fn(), setReturnTabKey: vi.fn(), sidebarBadges: {}, signatureLocked: false,
  user: { id: 'u1' }, userFullName: 'ทดสอบ',
};

async function open(page, roles = {}) {
  render(<AppPages {...base} activePage={page} {...roles} />);
  // หน้าแบบ lazy: รอให้ข้อความ "กำลังโหลด..." ของ Suspense หายไปก่อน
  // ถ้าหน้านั้นไม่ถูกเรนเดอร์เลย (ไม่มีสิทธิ์) จะผ่านทันที ถ้าถูกเรนเดอร์จะรอจนโหลดเสร็จ
  // เพื่อให้การตรวจว่า "ไม่แสดงหน้า" เชื่อถือได้
  await waitFor(() => expect(screen.queryByText('กำลังโหลด...')).toBeNull());
}
const shown = (name) => screen.queryByTestId(`page:${name}`) !== null;
const denied = (text) => screen.queryByText(new RegExp(text)) !== null;

describe('AppPages — สิทธิ์ของหน้า', () => {
  it('หน้าที่ทุกคนเปิดได้', async () => {
    await open('parts');
    expect(await screen.findByTestId('page:PartsPage')).toBeTruthy();
    cleanup();
    await open('requests');
    expect(await screen.findByTestId('page:StockRequestPage')).toBeTruthy();
    cleanup();
    await open('line-settings');
    expect(await screen.findByTestId('page:LineSettingsPage')).toBeTruthy();
  });

  it('หน้าคลัง/รายงาน เฉพาะ admin และหัวหน้าคลัง', async () => {
    for (const page of ['stock-card', 'low-stock', 'stock-adjust', 'forecast', 'cycle-count', 'excel-tools', 'reports']) {
      await open(page);
      expect(document.querySelector('[data-testid^="page:"]')).toBeNull();
      cleanup();
    }
    await open('stock-card', { isStoreHead: true });
    expect(await screen.findByTestId('page:StockCardPage')).toBeTruthy();
    cleanup();
    await open('reports', { isAdmin: true });
    expect(await screen.findByTestId('page:ReportsPage')).toBeTruthy();
  });

  it('หน้าอนุมัติ: ผู้ไม่มีสิทธิ์เห็นข้อความปฏิเสธ ผู้อนุมัติเปิดได้', async () => {
    await open('approvals');
    expect(denied('อนุญาตเฉพาะผู้อนุมัติใบเบิกและผู้ดูแลระบบ')).toBe(true);
    expect(shown('ApprovalPage')).toBe(false);
    cleanup();
    await open('approvals', { isApprover: true });
    expect(await screen.findByTestId('page:ApprovalPage')).toBeTruthy();
    expect(denied('อนุญาตเฉพาะผู้อนุมัติใบเบิก')).toBe(false);
    cleanup();
    await open('approvals', { hasSpecialApproval: true });
    expect(await screen.findByTestId('page:ApprovalPage')).toBeTruthy();
    cleanup();
    // ผู้อนุมัติพิเศษไม่ได้สิทธิ์อนุมัติใบคืนของ
    await open('return-approvals', { hasSpecialApproval: true });
    expect(denied('อนุญาตเฉพาะผู้อนุมัติใบเบิกและผู้ดูแลระบบ')).toBe(true);
    expect(shown('ReturnApprovalPage')).toBe(false);
  });

  it('หน้าจ่ายของ/รับคืน เฉพาะ admin และหัวหน้าคลัง (ผู้อนุมัติล้วนเปิดไม่ได้)', async () => {
    await open('store-issue', { isApprover: true });
    expect(shown('StoreIssuePage')).toBe(false);
    cleanup();
    await open('store-issue', { isStoreHead: true });
    expect(await screen.findByTestId('page:StoreIssuePage')).toBeTruthy();
    cleanup();
    await open('store-return', { isAdmin: true });
    expect(await screen.findByTestId('page:ReturnMaterialPage')).toBeTruthy();
  });

  it('หน้าผู้ดูแลระบบ: ผู้ใช้ทั่วไปเห็นข้อความปฏิเสธ admin เปิดได้', async () => {
    for (const page of ['departments', 'invite', 'admin-users', 'chain-of-command']) {
      await open(page, { isStoreHead: true, isApprover: true });
      expect(denied('อนุญาตเฉพาะผู้ดูแลระบบ')).toBe(true);
      cleanup();
    }
    await open('admin-users', { isAdmin: true });
    expect(await screen.findByTestId('page:AdminUsers')).toBeTruthy();
    expect(denied('อนุญาตเฉพาะผู้ดูแลระบบ')).toBe(false);
  });

  it('หน้าลายเซ็นแสดงคำเตือนเมื่อถูกล็อก และไม่แสดงเมื่อไม่ถูกล็อก', async () => {
    await open('signature', { signatureLocked: true });
    expect(await screen.findByText('ต้องเพิ่มลายเซ็นก่อนเริ่มใช้งาน')).toBeTruthy();
    cleanup();
    await open('signature');
    expect(await screen.findByTestId('page:SignatureManager')).toBeTruthy();
    expect(denied('ต้องเพิ่มลายเซ็นก่อนเริ่มใช้งาน')).toBe(false);
  });

  it('หน้าแรกแสดง Dashboard', async () => {
    await open('dashboard');
    expect(await screen.findByTestId('page:DashboardPage')).toBeTruthy();
  });
});
