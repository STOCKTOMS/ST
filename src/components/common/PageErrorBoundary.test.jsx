// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PageErrorBoundary from './PageErrorBoundary.jsx';

let shouldThrow = true;
function Bomb() {
  if (shouldThrow) throw new Error('boom');
  return <p>เนื้อหาปกติ</p>;
}

beforeEach(() => {
  shouldThrow = true;
  vi.spyOn(console, 'error').mockImplementation(() => {}); // React/boundary log error ตอนเทสต์ ไม่ต้องรก
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('PageErrorBoundary (เรนเดอร์จริง)', () => {
  it('หน้าพัง → แสดงข้อความแจ้งแทนหน้าขาว', () => {
    render(
      <PageErrorBoundary resetKey="parts">
        <Bomb />
      </PageErrorBoundary>
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('หน้านี้แสดงผลไม่สำเร็จ')).toBeTruthy();
  });

  it('กด "ลองใหม่" หลังแก้เหตุ → กลับมาแสดงเนื้อหา', () => {
    render(
      <PageErrorBoundary resetKey="parts">
        <Bomb />
      </PageErrorBoundary>
    );
    shouldThrow = false;
    fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
    expect(screen.getByText('เนื้อหาปกติ')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('เปลี่ยนหน้า (resetKey) → ล้าง error และแสดงหน้าใหม่', () => {
    const { rerender } = render(
      <PageErrorBoundary resetKey="parts">
        <Bomb />
      </PageErrorBoundary>
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    rerender(
      <PageErrorBoundary resetKey="requests">
        <p>หน้าใหม่</p>
      </PageErrorBoundary>
    );
    expect(screen.getByText('หน้าใหม่')).toBeTruthy();
  });

  it('ไม่มี error → แสดงลูกตามปกติ', () => {
    shouldThrow = false;
    render(
      <PageErrorBoundary resetKey="x">
        <Bomb />
      </PageErrorBoundary>
    );
    expect(screen.getByText('เนื้อหาปกติ')).toBeTruthy();
  });
});
