// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import QtyStep from './QtyStep.jsx';

afterEach(cleanup);

describe('QtyStep', () => {
  it('เพิ่มและลดทีละ 1 โดยไม่ติดลบ', () => {
    const onChange = vi.fn();
    const { rerender } = render(<QtyStep value="1.5" onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('เพิ่มจำนวน'));
    expect(onChange).toHaveBeenLastCalledWith('2.5');
    rerender(<QtyStep value="0.5" onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('ลดจำนวน'));
    expect(onChange).toHaveBeenLastCalledWith('');
    rerender(<QtyStep value="" onChange={onChange} />);
    expect(screen.getByLabelText('ลดจำนวน').disabled).toBe(true);
  });
  it('ไม่เกินค่าสูงสุด', () => {
    const onChange = vi.fn();
    const { rerender } = render(<QtyStep value="2" max={2.5} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('เพิ่มจำนวน'));
    expect(onChange).toHaveBeenLastCalledWith('2.5');
    rerender(<QtyStep value="2.5" max={2.5} onChange={onChange} />);
    expect(screen.getByLabelText('เพิ่มจำนวน').disabled).toBe(true);
  });
});
