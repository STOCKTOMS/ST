// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  pdf: { exportStockRequestPdf: vi.fn(), exportReturnRequestPdf: vi.fn(), exportBlankReturnPdf: vi.fn() },
  xlsx: { exportStockRequestXlsx: vi.fn(), exportReturnRequestXlsx: vi.fn(), exportBlankReturnXlsx: vi.fn() },
}));

vi.mock('../lib/export/exportPdfLazy.js', () => mocks.pdf);
vi.mock('../lib/export/exportForms.js', () => mocks.xlsx);

import { useRequestExports } from './useRequestExports.js';

const all = () => [...Object.values(mocks.pdf), ...Object.values(mocks.xlsx)];

let setPageError;
const setup = () => renderHook(() => useRequestExports({ setPageError }));

// ทำให้ฟังก์ชันส่งออกค้างไว้จนกว่าจะสั่งปล่อย เพื่อทดสอบตัวกันกดซ้ำ
const hold = (fn) => {
  let release;
  fn.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
  return () => release();
};

beforeEach(() => {
  setPageError = vi.fn();
  all().forEach((fn) => fn.mockReset().mockResolvedValue(undefined));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useRequestExports — เรียกตัวส่งออกถูกตัว', () => {
  it('ใบเบิก: PDF และ Excel ส่ง id ของใบเบิก', async () => {
    const { result } = setup();
    await act(() => result.current.exportSelectedPdf('req-1'));
    await act(() => result.current.exportSelectedXlsx('req-1'));
    expect(mocks.pdf.exportStockRequestPdf).toHaveBeenCalledWith({ id: 'req-1' });
    expect(mocks.xlsx.exportStockRequestXlsx).toHaveBeenCalledWith({ id: 'req-1' });
  });

  it('ใบคืนของปกติ: ส่ง id ใบคืนและ id ใบเบิก', async () => {
    const { result } = setup();
    const header = { id: 'ret-1', request_id: 'req-9' };
    await act(() => result.current.exportReturnPdf(header));
    await act(() => result.current.exportReturnXlsx(header));
    expect(mocks.pdf.exportReturnRequestPdf).toHaveBeenCalledWith({ returnRequestId: 'ret-1', requestId: 'req-9' });
    expect(mocks.xlsx.exportReturnRequestXlsx).toHaveBeenCalledWith({ returnRequestId: 'ret-1', requestId: 'req-9' });
    expect(mocks.pdf.exportBlankReturnPdf).not.toHaveBeenCalled();
    expect(mocks.xlsx.exportBlankReturnXlsx).not.toHaveBeenCalled();
  });

  it('ใบคืนเปล่า (_blank): ใช้ตัวส่งออกของใบเปล่า ส่ง slipId', async () => {
    const { result } = setup();
    const header = { id: 'blank-1', _blank: true };
    await act(() => result.current.exportReturnPdf(header));
    await act(() => result.current.exportReturnXlsx(header));
    expect(mocks.pdf.exportBlankReturnPdf).toHaveBeenCalledWith({ slipId: 'blank-1' });
    expect(mocks.xlsx.exportBlankReturnXlsx).toHaveBeenCalledWith({ slipId: 'blank-1' });
    expect(mocks.pdf.exportReturnRequestPdf).not.toHaveBeenCalled();
    expect(mocks.xlsx.exportReturnRequestXlsx).not.toHaveBeenCalled();
  });

  it('สำเร็จ: ล้างข้อความผิดพลาดก่อนเริ่ม และไม่แจ้งผิดพลาดอีก', async () => {
    const { result } = setup();
    await act(() => result.current.exportSelectedPdf('req-1'));
    expect(setPageError).toHaveBeenCalledTimes(1);
    expect(setPageError).toHaveBeenCalledWith('');
  });
});

describe('useRequestExports — ตัวกันกดซ้ำและสถานะกำลังสร้าง', () => {
  it('ระหว่างส่งออกใบเบิก exportingPdf = true และกดซ้ำ (PDF/Excel) ไม่เรียกตัวส่งออกเพิ่ม; เสร็จแล้วกดได้อีก', async () => {
    const release = hold(mocks.pdf.exportStockRequestPdf);
    const { result } = setup();

    let first;
    act(() => { first = result.current.exportSelectedPdf('req-1'); });
    expect(result.current.exportingPdf).toBe(true);
    expect(result.current.exportingReturnPdf).toBe(false);

    await act(() => result.current.exportSelectedPdf('req-1'));
    await act(() => result.current.exportSelectedXlsx('req-1'));
    expect(mocks.pdf.exportStockRequestPdf).toHaveBeenCalledTimes(1);
    expect(mocks.xlsx.exportStockRequestXlsx).not.toHaveBeenCalled();

    await act(async () => { release(); await first; });
    expect(result.current.exportingPdf).toBe(false);

    await act(() => result.current.exportSelectedXlsx('req-1'));
    expect(mocks.xlsx.exportStockRequestXlsx).toHaveBeenCalledTimes(1);
  });

  it('ระหว่างส่งออกใบคืนของ exportingReturnPdf = true และกดซ้ำไม่ได้ แต่ไม่กระทบการส่งออกใบเบิก', async () => {
    const release = hold(mocks.pdf.exportReturnRequestPdf);
    const { result } = setup();

    let first;
    act(() => { first = result.current.exportReturnPdf({ id: 'ret-1', request_id: 'req-1' }); });
    expect(result.current.exportingReturnPdf).toBe(true);
    expect(result.current.exportingPdf).toBe(false);

    await act(() => result.current.exportReturnXlsx({ id: 'ret-1', request_id: 'req-1' }));
    expect(mocks.xlsx.exportReturnRequestXlsx).not.toHaveBeenCalled();

    await act(() => result.current.exportSelectedPdf('req-2'));
    expect(mocks.pdf.exportStockRequestPdf).toHaveBeenCalledWith({ id: 'req-2' });

    await act(async () => { release(); await first; });
    expect(result.current.exportingReturnPdf).toBe(false);
  });
});

describe('useRequestExports — ส่งออกพลาด', () => {
  const cases = [
    ['PDF ใบเบิก', 'exportStockRequestPdf', 'pdf', (r) => r.exportSelectedPdf('req-1'), 'PDF', 'exportingPdf'],
    ['Excel ใบเบิก', 'exportStockRequestXlsx', 'xlsx', (r) => r.exportSelectedXlsx('req-1'), 'Excel', 'exportingPdf'],
    ['PDF ใบคืนของ', 'exportReturnRequestPdf', 'pdf', (r) => r.exportReturnPdf({ id: 'r', request_id: 'q' }), 'PDF', 'exportingReturnPdf'],
    ['Excel ใบคืนของ', 'exportReturnRequestXlsx', 'xlsx', (r) => r.exportReturnXlsx({ id: 'r', request_id: 'q' }), 'Excel', 'exportingReturnPdf'],
    ['PDF ใบคืนเปล่า', 'exportBlankReturnPdf', 'pdf', (r) => r.exportReturnPdf({ id: 'b', _blank: true }), 'PDF', 'exportingReturnPdf'],
    ['Excel ใบคืนเปล่า', 'exportBlankReturnXlsx', 'xlsx', (r) => r.exportReturnXlsx({ id: 'b', _blank: true }), 'Excel', 'exportingReturnPdf'],
  ];

  it.each(cases)('%s พลาด → แจ้งข้อความที่ถูกชนิดไฟล์ และปิดสถานะกำลังสร้าง (กดลองใหม่ได้)', async (_name, fn, group, run, label, flag) => {
    mocks[group][fn].mockRejectedValueOnce(new Error('render failed'));
    const { result } = setup();

    await act(() => run(result.current));
    const messages = setPageError.mock.calls.map(([text]) => text);
    expect(messages[0]).toBe('');
    expect(messages[1]).toContain(`ดาวน์โหลด ${label} ไม่สำเร็จ`);
    expect(messages[1]).toContain('render failed');
    expect(result.current[flag]).toBe(false);

    await act(() => run(result.current));
    expect(mocks[group][fn]).toHaveBeenCalledTimes(2);
  });
});
