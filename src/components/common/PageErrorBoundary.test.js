import { describe, expect, it } from 'vitest';
import PageErrorBoundary from './PageErrorBoundary.jsx';

describe('PageErrorBoundary', () => {
  it('จับ error เข้า state', () => {
    const err = new Error('boom');
    expect(PageErrorBoundary.getDerivedStateFromError(err)).toEqual({ error: err });
  });

  it('เปลี่ยน resetKey (เปลี่ยนหน้า) แล้วล้าง error', () => {
    const state = { error: new Error('boom'), resetKey: 'parts' };
    expect(PageErrorBoundary.getDerivedStateFromProps({ resetKey: 'requests' }, state)).toEqual({
      error: null,
      resetKey: 'requests',
    });
  });

  it('resetKey เดิม ไม่ล้าง error (ไม่วนซ้ำ)', () => {
    const state = { error: new Error('boom'), resetKey: 'parts' };
    expect(PageErrorBoundary.getDerivedStateFromProps({ resetKey: 'parts' }, state)).toBeNull();
  });
});
