// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/core/supabase.js', () => ({ supabase: {} }));
vi.mock('../../lib/stock/dashboardData.js', () => ({
  loadPendingReturnApprovals: async () => [{ id: 'r1', return_request_no: 'RET-001', requesterName: 'สมชาย' }],
}));
vi.mock('../../lib/stock/blankReturn.js', () => ({
  BLANK_RETURN_STATUS: { pending_approval: { label: 'รออนุมัติ', colors: {} } },
  loadPendingBlankReturnApprovals: async () => [{ id: 'b1', slip_no: 'BLK-001', requesterName: 'สมหญิง', items: [] }],
}));

import ReturnApprovalPage from './ReturnApprovalPage.jsx';

afterEach(cleanup);

describe('ReturnApprovalPage — ค้นหา', () => {
  it('กรองได้ทั้งใบคืนปกติและใบคืนของเปล่า', async () => {
    render(<ReturnApprovalPage />);
    await screen.findByText('RET-001');
    await screen.findByText('BLK-001');
    fireEvent.change(screen.getByLabelText('ค้นหาใบคืนของ'), { target: { value: 'สมหญิง' } });
    expect(screen.queryByText('RET-001')).toBeNull();
    expect(screen.getByText('BLK-001')).toBeTruthy();
  });
});
