// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import TextSize from './TextSize.jsx';

afterEach(() => { cleanup(); localStorage.clear(); });

it('เลือกขนาดแล้วใช้ทันทีและจำไว้', () => {
  render(<TextSize />);
  fireEvent.click(screen.getByRole('button', { name: 'ใหญ่มาก' }));
  expect(document.documentElement.dataset.text).toBe('huge');
  expect(localStorage.getItem('mobile-text-size')).toBe('huge');
  expect(screen.getByRole('button', { name: 'ใหญ่มาก' }).getAttribute('aria-pressed')).toBe('true');
});
