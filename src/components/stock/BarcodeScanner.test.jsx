// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import BarcodeScanner from './BarcodeScanner.jsx';

afterEach(() => { cleanup(); delete window.BarcodeDetector; vi.restoreAllMocks(); });

test('กล้องที่มีไฟฉาย: แสดงปุ่มและสั่งเปิดไฟได้', async () => {
  const track = { getCapabilities: () => ({ torch: true }), applyConstraints: vi.fn().mockResolvedValue(), stop: vi.fn() };
  const stream = { getVideoTracks: () => [track], getTracks: () => [track] };
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue(stream) } });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  window.BarcodeDetector = class { static getSupportedFormats() { return Promise.resolve([]); } detect() { return Promise.resolve([]); } };
  const view = render(<BarcodeScanner open onClose={() => {}} onDetected={() => {}} />);

  fireEvent.click(await screen.findByRole('button', { name: /ไฟฉาย/ }));
  await vi.waitFor(() => expect(screen.getByRole('button', { name: /ไฟฉาย/ }).getAttribute('aria-pressed')).toBe('true'));
  expect(track.applyConstraints).toHaveBeenCalledWith({ advanced: [{ torch: true }] });
  view.unmount();
  expect(track.stop).toHaveBeenCalled();
});
