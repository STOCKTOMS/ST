import { afterEach, describe, expect, it, vi } from 'vitest';
import { subscribe, trackedFetch } from './toast.js';

async function run(ok) {
  vi.useFakeTimers();
  vi.stubGlobal('window', { location: { origin: 'https://x.co' } });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok, status: ok ? 201 : 500 }));
  const seen = vi.fn();
  const off = subscribe(seen);
  await trackedFetch('https://x.co/rest/v1/user_notifications', { method: 'POST' });
  vi.advanceTimersByTime(1000);
  off();
  return seen;
}

describe('toast ของประวัติแจ้งเตือน', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('บันทึกสำเร็จไม่ขึ้นป้าย', async () => {
    expect(await run(true)).not.toHaveBeenCalled();
  });

  it('บันทึกพลาดยังแจ้ง', async () => {
    expect(await run(false)).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }));
  });
});
