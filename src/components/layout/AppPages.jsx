// ส่วนเนื้อหาหลักของแอป: เลือกหน้าตาม activePage และสิทธิ์ (ย้ายมาจาก App.jsx ไม่เปลี่ยนตรรกะ)
// หมายเหตุ: การซ่อนหน้าตามสิทธิ์เป็นแค่ฝั่งหน้าเว็บ สิทธิ์จริงต้องตรวจที่ RLS/RPC (ดู docs/known-gaps.md)
import { Suspense } from 'react';
import Icon from '../common/Icon.jsx';
import PageErrorBoundary from '../common/PageErrorBoundary.jsx';
import { PageHeading } from '../common/PageHeading.jsx';
import { PAGE_TITLES } from '../../lib/core/pageMeta.js';
import lazyPage from '../../lib/core/lazyPage.js';
import DashboardPage from '../../pages/dashboard/DashboardPage.jsx';

import AdminTabs from './AdminTabs.jsx';
import { MobileHome } from './MobileMenu.jsx';
const AdminUsers = lazyPage(() => import('../../pages/admin/AdminUsers.jsx'));
const DepartmentsPage = lazyPage(() => import('../../pages/admin/DepartmentsPage.jsx'));
const InviteEmployeePage = lazyPage(() => import('../../pages/admin/InviteEmployeePage.jsx'));
const PartsPage = lazyPage(() => import('../../pages/parts/PartsPage.jsx'));
const StockRequestPage = lazyPage(() => import('../../pages/request/StockRequestPage.jsx'));
const ApprovalPage = lazyPage(() => import('../../pages/approval/ApprovalPage.jsx'));
const ReturnApprovalPage = lazyPage(() => import('../../pages/approval/ReturnApprovalPage.jsx'));
const StoreIssuePage = lazyPage(() => import('../../pages/approval/StoreIssuePage.jsx'));
const ReturnMaterialPage = lazyPage(() => import('../../pages/approval/ReturnMaterialPage.jsx'));
const CreateStockRequestPage = lazyPage(() => import('../../pages/request/CreateStockRequestPage.jsx'));
const RequestReturnPage = lazyPage(() => import('../../pages/request/RequestReturnPage.jsx'));
const BlankReturnPage = lazyPage(() => import('../../pages/request/BlankReturnPage.jsx'));
const MyDraftsPage = lazyPage(() => import('../../pages/request/MyDraftsPage.jsx'));
const SignatureManager = lazyPage(() => import('../../components/user/SignatureManager.jsx'));
const ChainOfCommandPage = lazyPage(() => import('../../pages/admin/ChainOfCommandPage.jsx'));
const NotificationHistoryPage = lazyPage(() => import('../../pages/notify/NotificationHistoryPage.jsx'));
const StockCardPage = lazyPage(() => import('../../pages/warehouse/StockCardPage.jsx'));
const ReportsPage = lazyPage(() => import('../../pages/report/ReportsPage.jsx'));
const LowStockPage = lazyPage(() => import('../../pages/lowstock/LowStockPage.jsx'));
const StockAdjustPage = lazyPage(() => import('../../pages/warehouse/StockAdjustPage.jsx'));
const ForecastPage = lazyPage(() => import('../../pages/lowstock/ForecastPage.jsx'));
const CycleCountPage = lazyPage(() => import('../../pages/warehouse/CycleCountPage.jsx'));
const ExcelPage = lazyPage(() => import('../../pages/report/ExcelPage.jsx'));
const LineSettingsPage = lazyPage(() => import('../../pages/notify/LineSettingsPage.jsx'));

export default function AppPages({
  activePage,
  createTab,
  dashboardError,
  dashboardLoading,
  dashboardRequestCounts,
  dashboardRequests,
  dashboardReturnStatusCounts,
  dashboardStatusCounts,
  departmentError,
  accessReady = true,
  specialReady = true,
  departmentLoading,
  departments,
  focusId,
  handleDepartmentRefresh,
  hasSpecialApproval,
  hideStoreCards,
  isAdmin,
  isApprover,
  isStoreHead,
  liveRefreshKey,
  openFromCard,
  openPage,
  returnFocus,
  returnTabKey,
  setCreateTab,
  setDepartments,
  setHasSignature,
  setReloadKey,
  setReturnFocus,
  setReturnTabKey,
  sidebarBadges,
  signatureLocked,
  user,
  userFullName,
}) {
  return (
    <PageErrorBoundary resetKey={`${activePage}/${focusId || ''}`}>
    <Suspense fallback={<div style={{ padding: 24, color: '#667487' }}>กำลังโหลด...</div>}>
    {/* Dashboard (แยกไปอยู่ใน pages/DashboardPage.jsx) */}
    {activePage === 'dashboard' && (
      <MobileHome
        isAdmin={isAdmin}
        isApprover={isApprover}
        isStoreHead={isStoreHead}
        hasSpecialApproval={hasSpecialApproval}
        openPage={openPage}
        userName={userFullName}
        badges={sidebarBadges}
        onRefresh={() => setReloadKey((current) => current + 1)}
      />
    )}
    {activePage === 'dashboard' && (
      <DashboardPage
        dashboardRequestCounts={dashboardRequestCounts}
        dashboardStatusCounts={dashboardStatusCounts}
        dashboardReturnStatusCounts={dashboardReturnStatusCounts}
        dashboardRequests={dashboardRequests}
        dashboardLoading={dashboardLoading}
        dashboardError={dashboardError}
        hideStoreCards={hideStoreCards}
        isAdmin={isAdmin}
        isApprover={isApprover}
        isStoreHead={isStoreHead}
        userName={userFullName}
        currentUserId={user?.id || ''}
        openPage={openPage}
        openFromCard={openFromCard}
        onRefresh={() => setReloadKey((current) => current + 1)}
      />
    )}

    {/* รายการสินค้า */}
    {activePage === 'parts' && <PartsPage onNavigate={openPage} />}

    {isAdmin && <AdminTabs activePage={activePage} openPage={openPage} />}

    {/* จัดการแผนก */}
    {activePage === 'departments' && isAdmin && (
      <DepartmentsPage
        departments={departments}
        loading={departmentLoading}
        loadError={departmentError}
        isAdmin={isAdmin}
        onRefresh={handleDepartmentRefresh}
        onNavigate={openPage}
      />
    )}

    {/* เชิญพนักงาน */}
    {activePage === 'invite' && isAdmin && (
      <InviteEmployeePage
        isAdmin={isAdmin}
        departments={departments}
        departmentLoading={departmentLoading}
        onDepartmentsChange={setDepartments}
        onNavigate={openPage}
      />
    )}

    {/* ประวัติการแจ้งเตือน */}
    {activePage === 'notifications' && (
      <>
        <PageHeading page="notifications" title={PAGE_TITLES.notifications} onNavigate={openPage} />
        <NotificationHistoryPage userId={user?.id} isAdmin={isAdmin} />
      </>
    )}

    {/* จัดการสายบังคับบัญชา */}
    {activePage === 'chain-of-command' && isAdmin && (
      <>
        <PageHeading page="chain-of-command" title={PAGE_TITLES['chain-of-command']} onNavigate={openPage} />
        <ChainOfCommandPage />
      </>
    )}

    {/* ข้อมูลผู้ใช้งาน */}
    {activePage === 'admin-users' && isAdmin && (
      <>
        <PageHeading page="admin-users" title={PAGE_TITLES['admin-users']} onNavigate={openPage} />
        <AdminUsers />
      </>
    )}

    {/* รายการเบิกจริง */}
    {activePage === 'requests' && (
      <>
        <PageHeading page="requests" title={PAGE_TITLES.requests} onNavigate={openPage} />
        <StockRequestPage
          focusId={focusId}
          showReturnHistory // ผู้อนุมัติใบเบิกก็ดูประวัติใบคืนของได้ (ข้อมูลที่เห็นขึ้นกับสิทธิ์ RLS)
          currentUserId={user?.id || ''}
          canGrantSpecial={isAdmin || isStoreHead}
          restrictReturnsToMine={hideStoreCards} // ผู้อนุมัติล้วน เห็นเฉพาะใบคืนของที่เกี่ยวข้องกับตัวเอง
          onCopyRequest={(requestId) => openPage('request-create', undefined, `copy=${requestId}`)}
        />
      </>
    )}

    {activePage === 'my-drafts' && (
      <>
        <PageHeading page="my-drafts" title={PAGE_TITLES['my-drafts']} onNavigate={openPage} />
        <MyDraftsPage
          onOpenRequest={(requestId) => openPage('requests', requestId)}
          onEditReturnDraft={(requestId, draftId) => {
            setReturnFocus({ requestId, draftId });
            openPage('request-return');
          }}
        />
      </>
    )}

    {activePage === 'request-create' && (
      <>
        <PageHeading page="request-create" title={PAGE_TITLES['request-create']} onNavigate={openPage} />

        <div className="page-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={createTab === 'create'}
            className={`page-tab ${createTab === 'create' ? 'active' : ''}`}
            onClick={() => setCreateTab('create')}
          >
            <Icon name="plus" size={16} /> สร้างใบเบิก
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={createTab === 'return'}
            className={`page-tab ${createTab === 'return' ? 'active' : ''}`}
            onClick={() => {
              setCreateTab('return');
              setReturnTabKey((key) => key + 1);
            }}
          >
            ⇄ คืนของ (อ้างอิงใบเบิก)
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={createTab === 'blank'}
            className={`page-tab ${createTab === 'blank' ? 'active' : ''}`}
            onClick={() => setCreateTab('blank')}
          >
            <Icon name="plus" size={16} /> สร้างใบคืนของเปล่า
          </button>
        </div>

        {/* แสดงทั้งสองแท็บไว้ เพื่อไม่ให้ข้อมูลที่กรอกในฟอร์มสร้างใบเบิกหายตอนสลับแท็บ */}
        <div style={{ display: createTab === 'create' ? 'block' : 'none' }}>
          <CreateStockRequestPage onViewRequests={() => openPage('requests')} />
        </div>

        {createTab === 'blank' && <BlankReturnPage />}

        {createTab === 'return' && (
          <RequestReturnPage
            key={returnTabKey}
            canReturnForOthers={isAdmin || isStoreHead}
            focus={returnFocus}
            onFocusHandled={() => setReturnFocus(null)}
          />
        )}
      </>
    )}

    {(isAdmin || isStoreHead) && activePage === 'stock-card' && (
      <>
        <PageHeading page="stock-card" title={PAGE_TITLES['stock-card']} onNavigate={openPage} />
        <StockCardPage openPage={openPage} focusId={focusId} />
      </>
    )}

    {(isAdmin || isStoreHead) && activePage === 'low-stock' && (
      <>
        <PageHeading page="low-stock" title={PAGE_TITLES['low-stock']} onNavigate={openPage} />
        <LowStockPage openPage={openPage} />
      </>
    )}

    {(isAdmin || isStoreHead) && activePage === 'stock-adjust' && (
      <>
        <PageHeading page="stock-adjust" title={PAGE_TITLES['stock-adjust']} onNavigate={openPage} />
        <StockAdjustPage openPage={openPage} />
      </>
    )}

    {(isAdmin || isStoreHead) && activePage === 'forecast' && (
      <>
        <PageHeading page="forecast" title={PAGE_TITLES['forecast']} onNavigate={openPage} />
        <ForecastPage openPage={openPage} />
      </>
    )}

    {(isAdmin || isStoreHead) && activePage === 'cycle-count' && (
      <>
        <PageHeading page="cycle-count" title={PAGE_TITLES['cycle-count']} onNavigate={openPage} />
        <CycleCountPage openPage={openPage} />
      </>
    )}

    {(isAdmin || isStoreHead) && activePage === 'excel-tools' && (
      <>
        <PageHeading page="excel-tools" title={PAGE_TITLES['excel-tools']} onNavigate={openPage} />
        <ExcelPage canReset={isAdmin} />
      </>
    )}

    {(isAdmin || isStoreHead) && activePage === 'reports' && (
      <>
        <PageHeading page="reports" title={PAGE_TITLES.reports} onNavigate={openPage} />
        <ReportsPage />
      </>
    )}

    {activePage === 'line-settings' && (
      <>
        <PageHeading page="line-settings" title={PAGE_TITLES['line-settings']} onNavigate={openPage} />
        <LineSettingsPage userId={user?.id} isAdmin={isAdmin} />
      </>
    )}

    {activePage === 'signature' && (
      <>
        <PageHeading page="signature" title={PAGE_TITLES.signature} onNavigate={openPage} />
        {signatureLocked && (
          <div
            role="alert"
            style={{
              margin: '0 0 16px',
              padding: '14px 18px',
              borderRadius: 12,
              border: '1px solid #f59e0b',
              background: '#fffbeb',
              color: '#92400e',
              lineHeight: 1.7,
            }}
          >
            <strong>ต้องเพิ่มลายเซ็นก่อนเริ่มใช้งาน</strong>
            <div>
              บัญชีนี้ยังไม่มีลายเซ็น ระบบจะเปิดให้ใช้งานส่วนอื่นได้หลังจากบันทึกลายเซ็นเรียบร้อยแล้ว
            </div>
          </div>
        )}
        <SignatureManager isAdmin={isAdmin} onSignatureChange={setHasSignature} />
      </>
    )}

    {/* อนุมัติรายการจริง */}
    {(isAdmin || isApprover || hasSpecialApproval) && activePage === 'approvals' && (
      <>
        <PageHeading
          page="approvals"
          title={PAGE_TITLES.approvals}
          subtitle={sidebarBadges.approval ? `มี ${sidebarBadges.approval} ใบเบิกรอพิจารณา เรียงจากค้างนานสุด` : 'ไม่มีใบเบิกรอพิจารณา'}
          onNavigate={openPage}
        />
        <ApprovalPage
          onOpenSignature={() => openPage('signature')}
          focusId={focusId}
          refreshKey={liveRefreshKey}
        />
      </>
    )}

    {(isAdmin || isApprover) && activePage === 'return-approvals' && (
      <>
        <PageHeading
          page="return-approvals"
          title={PAGE_TITLES['return-approvals']}
          subtitle={sidebarBadges.returnApproval ? `มี ${sidebarBadges.returnApproval} ใบคืนของรอพิจารณา เรียงจากค้างนานสุด` : 'ไม่มีใบคืนของรอพิจารณา'}
          onNavigate={openPage}
        />
        <ReturnApprovalPage refreshKey={liveRefreshKey} />
      </>
    )}

    {(isAdmin || isStoreHead) && activePage === 'store-issue' && (
      <>
        <PageHeading page="store-issue" title={PAGE_TITLES['store-issue']} onNavigate={openPage} />
        <StoreIssuePage
          onOpenSignature={() => openPage('signature')}
          showSignatureSection={false}
          focusId={focusId}
          refreshKey={liveRefreshKey}
        />
      </>
    )}

    {(isAdmin || isStoreHead) && activePage === 'store-return' && (
      <>
        <PageHeading page="store-return" title={PAGE_TITLES['store-return']} onNavigate={openPage} />
        <ReturnMaterialPage focusId={focusId} refreshKey={liveRefreshKey} />
      </>
    )}

    {/* ยังโหลดสิทธิ์ไม่เสร็จ: บอกว่ากำลังตรวจ ไม่ใช่ปฏิเสธ */}
    {(!accessReady || (!specialReady && activePage === 'approvals')) && !isAdmin && !isApprover && !hasSpecialApproval &&
      ['approvals', 'return-approvals', 'store-issue', 'store-return', 'departments', 'invite', 'admin-users', 'chain-of-command'].includes(activePage) && !isStoreHead && (
        <p className="empty-state">กำลังตรวจสอบสิทธิ์...</p>
      )}

    {accessReady && (specialReady || activePage !== 'approvals') && !isAdmin && !isApprover && !(hasSpecialApproval && activePage === 'approvals') && (activePage === 'approvals' || activePage === 'return-approvals') && (
      <section className="parts-panel">
        <p className="error-message">
          หน้านี้อนุญาตเฉพาะผู้อนุมัติใบเบิกและผู้ดูแลระบบ
        </p>
      </section>
    )}

    {/* จำกัดหน้าผู้ดูแลระบบ */}
    {accessReady && !isAdmin &&
      [
        'departments',
        'invite',
        'admin-users',
        'chain-of-command',
      ].includes(activePage) && (
        <section className="parts-panel">
          <p className="error-message">
            หน้านี้อนุญาตเฉพาะผู้ดูแลระบบ
          </p>
        </section>
      )}
    </Suspense>
    </PageErrorBoundary>
  );
}
