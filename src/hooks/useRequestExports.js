import { useState } from 'react';
import { exportStockRequestPdf, exportReturnRequestPdf, exportBlankReturnPdf } from '../lib/export/exportPdfLazy.js';
import { exportStockRequestXlsx, exportReturnRequestXlsx, exportBlankReturnXlsx } from '../lib/export/exportForms.js';
import { errorText } from '../lib/stock/requestLabels.js';

/*
 * ส่งออกใบเบิก / ใบคืนของเป็น PDF และ Excel (แยกจาก StockRequestPage ใน REV.26)
 * - ใบเบิกกับใบคืนของมีตัวกันกดซ้ำคนละตัว (exportingPdf / exportingReturnPdf)
 * - พลาดแล้วแจ้งผ่าน setPageError ของหน้า
 * ย้ายโค้ดมาตรง ๆ ไม่เปลี่ยนตรรกะ
 */
export function useRequestExports({ setPageError }) {
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingReturnPdf, setExportingReturnPdf] = useState(false);

  const exportSelectedPdf = async (requestId) => {
    if (exportingPdf) return;
    setExportingPdf(true);
    setPageError('');
    try {
      await exportStockRequestPdf({ id: requestId });
    } catch (error) {
      console.error('Export request PDF error:', error);
      setPageError(`ดาวน์โหลด PDF ไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      setExportingPdf(false);
    }
  };

  const exportSelectedXlsx = async (requestId) => {
    if (exportingPdf) return;
    setExportingPdf(true);
    setPageError('');
    try {
      await exportStockRequestXlsx({ id: requestId });
    } catch (error) {
      console.error('Export request Excel error:', error);
      setPageError(`ดาวน์โหลด Excel ไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      setExportingPdf(false);
    }
  };

  const exportReturnXlsx = async (header) => {
    if (exportingReturnPdf) return;
    setExportingReturnPdf(true);
    setPageError('');
    try {
      if (header._blank) await exportBlankReturnXlsx({ slipId: header.id });
      else await exportReturnRequestXlsx({ returnRequestId: header.id, requestId: header.request_id });
    } catch (error) {
      console.error('Export return Excel error:', error);
      setPageError(`ดาวน์โหลด Excel ไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      setExportingReturnPdf(false);
    }
  };

  const exportReturnPdf = async (header) => {
    if (exportingReturnPdf) return;
    setExportingReturnPdf(true);
    setPageError('');
    try {
      if (header._blank) {
        await exportBlankReturnPdf({ slipId: header.id });
      } else {
        await exportReturnRequestPdf({
          returnRequestId: header.id,
          requestId: header.request_id,
        });
      }
    } catch (error) {
      console.error('Export return PDF error:', error);
      setPageError(`ดาวน์โหลด PDF ไม่สำเร็จ: ${errorText(error)}`);
    } finally {
      setExportingReturnPdf(false);
    }
  };

  return {
    exportingPdf,
    exportingReturnPdf,
    exportSelectedPdf,
    exportSelectedXlsx,
    exportReturnPdf,
    exportReturnXlsx,
  };
}
