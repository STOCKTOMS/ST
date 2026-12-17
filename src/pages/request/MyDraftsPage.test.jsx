// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ tables: {}, photos: true, calls: [] }));

vi.mock('../../lib/core/features.js', () => ({
  get PHOTO_ATTACH_ENABLED() {
    return mocks.photos;
  },
}));
vi.mock('../../lib/core/supabase.js', async () => {
  const { queryBuilder } = await import('../../test/supabaseMock.js');
  return {
    supabase: {
      storage: {
        from: () => ({
          createSignedUrls: async (paths) => ({ data: paths.map((path) => ({ path, signedUrl: `https://u/${path}` })), error: null }),
        }),
      },
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
      rpc: async () => ({ data: null, error: null }),
      from: (table) =>
        queryBuilder((state) => {
          mocks.calls.push({ table, filters: state.filters });
          return mocks.tables[table](state);
        }),
    },
  };
});

import MyDraftsPage from './MyDraftsPage.jsx';

const REQUEST_DRAFTS = [
  { id: 10, request_no: 'REQ-D1', job_name: 'ซ่อมปั๊ม', updated_at: new Date().toISOString(), items: [{ id: 1 }] },
  { id: 11, request_no: 'REQ-D2', job_name: 'เปลี่ยนมอเตอร์', updated_at: new Date().toISOString(), items: [] },
];
const RETURN_DRAFTS = [
  { id: 'rd1', draft_no: 'RD-1', request_id: 10, reason: 'เหลือใช้', updated_at: new Date().toISOString(), request: { request_no: 'REQ-D1' }, items: [] },
];

beforeEach(() => {
  mocks.photos = true;
  mocks.calls = [];
  mocks.tables = {
    stock_requests: () => ({ data: REQUEST_DRAFTS, error: null }),
    stock_return_drafts: () => ({ data: RETURN_DRAFTS, error: null }),
    request_photos: (state) => {
      const type = state.filters.find((f) => f[0] === 'eq' && f[1] === 'ref_type')?.[2];
      if (type === 'stock_request') return { data: [{ ref_id: '10', storage_path: 'u1/a.jpg' }, { ref_id: '10', storage_path: 'u1/b.jpg' }, { ref_id: '10', storage_path: 'u1/c.jpg' }, { ref_id: '10', storage_path: 'u1/d.jpg' }], error: null };
      if (type === 'return_draft') return { data: [{ ref_id: 'rd1', storage_path: 'u1/r.jpg' }], error: null };
      return { data: [], error: null };
    },
  };
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const photoTableCalls = () => mocks.calls.filter((c) => c.table === 'request_photos');

describe('MyDraftsPage รูปแนบ', () => {
  it('แสดงจำนวนรูปของฉบับร่างใบเบิกและใบคืนของ เฉพาะใบที่มีรูป', async () => {
    render(<MyDraftsPage />);
    await screen.findByText('REQ-D1');
    await waitFor(() => expect(screen.getAllByText(/แนบรูป/)).toHaveLength(2));
    expect(screen.getByText(/แนบรูป 4 รูป \(แสดง 3\)/)).toBeTruthy();
    expect(screen.getByText(/แนบรูป 1 รูป$/)).toBeTruthy();
  });

  it('แสดงรูปย่อไม่เกิน 3 รูปต่อใบ', async () => {
    render(<MyDraftsPage />);
    await screen.findByText('REQ-D1');
    await waitFor(() => expect(screen.getAllByAltText('รูปแนบ')).toHaveLength(4));
    expect(screen.getAllByAltText('รูปแนบ').map((img) => img.getAttribute('src'))).toEqual([
      'https://u/u1/a.jpg', 'https://u/u1/b.jpg', 'https://u/u1/c.jpg', 'https://u/u1/r.jpg',
    ]);
  });

  it('คิวรีรูปครั้งเดียวต่อชนิดเอกสาร ไม่คิวรีทีละใบ', async () => {
    render(<MyDraftsPage />);
    await screen.findByText('REQ-D2');
    await waitFor(() => expect(photoTableCalls()).toHaveLength(2));
  });

  it('ปิดฟีเจอร์แนบรูป → ไม่คิวรีและไม่แสดงจำนวนรูป', async () => {
    mocks.photos = false;
    render(<MyDraftsPage />);
    await screen.findByText('REQ-D1');
    expect(photoTableCalls()).toHaveLength(0);
    expect(screen.queryByText(/แนบรูป/)).toBeNull();
    expect(screen.queryByAltText('รูปแนบ')).toBeNull();
  });

  it('คิวรีรูปพลาด → ยังแสดงฉบับร่างตามปกติ ไม่มีข้อความผิดพลาด', async () => {
    mocks.tables.request_photos = () => ({ data: null, error: new Error('relation "request_photos" does not exist') });
    render(<MyDraftsPage />);
    await screen.findByText('REQ-D1');
    await waitFor(() => expect(photoTableCalls().length).toBeGreaterThan(0));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/แนบรูป/)).toBeNull();
    expect(screen.getByText('RD-1')).toBeTruthy();
  });

  it('ไม่มีฉบับร่างใบคืนของ → ไม่คิวรีรูปของใบคืนของ', async () => {
    mocks.tables.stock_return_drafts = () => ({ data: [], error: null });
    render(<MyDraftsPage />);
    await screen.findByText('REQ-D1');
    await waitFor(() => expect(photoTableCalls()).toHaveLength(1));
  });
});
