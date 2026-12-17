// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import OfflineBanner from './OfflineBanner.jsx';

const setOnline = (value) => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);
  act(() => { window.dispatchEvent(new Event(value ? 'online' : 'offline')); });
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('OfflineBanner', () => {
  it('ขึ้นเมื่อเน็ตหลุด และหายเมื่อเน็ตกลับมา', () => {
    render(<OfflineBanner />);
    expect(screen.queryByRole('alert')).toBeNull();
    setOnline(false);
    expect(screen.getByRole('alert').textContent).toContain('ไม่มีการเชื่อมต่อ');
    setOnline(true);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
