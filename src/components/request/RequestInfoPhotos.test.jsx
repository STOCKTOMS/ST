// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const flag = vi.hoisted(() => ({ on: false }));
vi.mock('../../lib/core/features.js', () => ({
  get PHOTO_ATTACH_ENABLED() { return flag.on; },
}));
vi.mock('../../lib/core/supabase.js', () => ({ supabase: {} }));
vi.mock('./PhotoAttach.jsx', () => ({
  PhotoGallery: ({ refType, refId }) => <div data-testid="gallery">{refType}:{refId}</div>,
}));

import { RequestInfo } from './RequestDocument.jsx';

afterEach(cleanup);
const request = { id: 'r1', request_no: 'REQ-1', job_name: 'งาน A', department: { name: 'ซ่อม' } };

describe('RequestInfo + รูปแนบ', () => {
  it('ปิดสวิตช์ = ไม่แสดงรูป (ไม่ยิงคิวรี request_photos)', () => {
    flag.on = false;
    render(<RequestInfo request={request} />);
    expect(screen.getByText('REQ-1')).toBeTruthy();
    expect(screen.queryByTestId('gallery')).toBeNull();
  });
  it('เปิดสวิตช์ = แสดงรูปของใบเบิกนั้น', () => {
    flag.on = true;
    render(<RequestInfo request={request} />);
    expect(screen.getByTestId('gallery').textContent).toBe('stock_request:r1');
  });
  it('เปิดสวิตช์แต่ไม่มี id = ไม่แสดง', () => {
    flag.on = true;
    render(<RequestInfo request={{ ...request, id: undefined }} />);
    expect(screen.queryByTestId('gallery')).toBeNull();
  });
});
