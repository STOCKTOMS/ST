import html2pdf from 'html2pdf.js';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { SIGNATURE_FONT } from '../../components/request/RequestDocument.jsx';
import { requestFormHtml, stockCardFormHtml, stockCardCss, stockCardBlocksHtml, loadRequestModelByRef, loadReturnDocument, returnModel, loadBlankReturnDocument, blankReturnModel } from './exportForms.js';
import { loadStockCards } from '../stock/stockCards.js';
import { STATUS_LABELS as BASE_STATUS_LABELS, STATUS_COLORS } from '../core/constants.js';
import { formatWait } from '../stock/reportStats.js';

/**
 * สร้างไฟล์ PDF และดาวน์โหลดโดยตรง ไม่เปิดหน้าต่างพิมพ์ของเบราว์เซอร์
 * ใช้ html2pdf/html2canvas เพื่อเรนเดอร์เอกสารพร้อมฟอนต์ภาษาไทย
 */

const esc = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const dash = (value) => (value === null || value === undefined || value === '' ? '—' : esc(value));

function fmtDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('th-TH');
}

function fmtNumber(value) {
  return new Intl.NumberFormat('th-TH', { maximumFractionDigits: 3 }).format(Number(value || 0));
}

/** ป้ายสถานะ [พื้นหลัง, ตัวอักษร] เหมือนที่หน้าจอใช้ */
function chip(text, colors = ['#f1f5f9', '#475569']) {
  const [bg, fg] = colors;
  return `<span class="chip" style="background:${bg};color:${fg};border-color:${fg}33">${esc(text)}</span>`;
}

/**
 * หน้าเอกสารของเมนูอื่นๆ (ใบคืน/สต็อคการ์ด/สินค้าใกล้หมด/รายงาน)
 * ใช้โครงและหน้าตาเดียวกับใบเบิก (classicPageHtml)
 * field: [label, htmlValue, 'w2' | 'w4' (optional: เต็มแถว)]
 */
function pageHtml({ title, docNo, docLabel, subtitle, fields = [], bodyHtml = '', sigsHtml = '', footNo }) {
  return classicPageHtml({ title, docNo, docLabel, subtitle, fields, bodyHtml, sigsHtml, footNo });
}

/* ---------- แบบคลาสสิกเป็นทางการ: ใช้กับ PDF ทุกเมนู (ใบเบิก/ใบคืน/สต็อคการ์ด/สินค้าใกล้หมด/รายงาน) ---------- */
const CLASSIC_STYLE = () => `
  @font-face { font-family: 'Noto Sans Thai'; font-weight: 100 900; font-style: normal; font-display: block;
    src: url('${typeof window !== 'undefined' ? window.location.origin : ''}/fonts/NotoSansThai.ttf') format('truetype'); }
  @page { size: A4; margin: 12mm 12mm 16mm; @bottom-right { content: "หน้า " counter(page) " / " counter(pages); font-size: 9px; color: #64748b; } }
  :root { --navy: #14365d; --line: #94a3b8; --soft: #eef2f7; --muted: #64748b; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: 'Noto Sans Thai', 'Sarabun', 'Tahoma', sans-serif; color: #1e293b; font-size: 12px; line-height: 1.6; border-top: 6px solid var(--navy); padding-top: 14px; }
  .hd { display: flex; align-items: center; gap: 14px; padding-bottom: 12px; border-bottom: 2px solid var(--navy); }
  .lg { width: 46px; height: 46px; background: var(--navy); color: #fff; font-weight: 700; font-size: 24px; display: flex; align-items: center; justify-content: center; }
  .ttl { flex: 1; text-align: center; color: var(--muted); font-size: 11px; }
  .ttl b { display: block; font-size: 24px; line-height: 1.3; color: var(--navy); }
  .dno { border: 1.5px solid var(--navy); padding: 5px 14px; text-align: center; min-width: 120px; }
  .dno small { display: block; font-size: 10px; color: var(--muted); }
  .dno b { font-size: 14px; }
  .printed { text-align: right; font-size: 10px; color: var(--muted); margin: 4px 0 8px; }
  table { border-collapse: collapse; width: 100%; }
  table.info td { border: 1px solid var(--line); padding: 6px 10px; overflow-wrap: anywhere; }
  table.info td.k { background: var(--soft); font-weight: 600; color: var(--navy); width: 17%; white-space: nowrap; }
  table.info td.v { width: 33%; }
  h2.sec { font-size: 14px; color: var(--navy); margin: 16px 0 6px; }
  table.items th { background: var(--navy); color: #fff; padding: 8px; font-weight: 600; border: 1px solid var(--navy); text-align: center; }
  table.items td { border: 1px solid var(--line); padding: 8px; vertical-align: top; overflow-wrap: anywhere; }
  table.items thead { display: table-header-group; }
  table.items tr { break-inside: avoid; }
  table.items td.c { text-align: center; } table.items td.n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  table.items td.empty { text-align: center; color: var(--muted); padding: 16px; }
  .sgs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-top: 18px; break-inside: avoid; }
  .cs { border: 1px solid var(--line); padding: 8px 8px 6px; text-align: center; break-inside: avoid; display: flex; flex-direction: column; }
  .cs .area { height: 58px; display: flex; align-items: center; justify-content: center; border-bottom: 1px dotted var(--muted); margin-bottom: 6px; }
  .cs .area img { max-width: 100%; max-height: 54px; object-fit: contain; }
  .cs .sig-text { font-family: ${SIGNATURE_FONT}; font-size: 20px; color: #1e3a8a; }
  .cs .pending { color: #94a3b8; font-size: 11px; } .cs .rejected { color: #b91c1c; font-weight: 700; }
  .cs b { display: block; font-size: 11.5px; } .cs .role { color: var(--muted); font-size: 10px; }
  .cs .nm { font-size: 11px; margin-top: 2px; } .cs .nm div, .cs .dt { color: var(--muted); font-size: 10px; }
  .cs .note { margin-top: 3px; font-size: 10px; color: var(--muted); } .cs .note.bad { color: #b91c1c; }
  .foot { margin-top: 16px; padding-top: 6px; border-top: 1px solid #cbd5e1; display: flex; justify-content: space-between; font-size: 10px; color: var(--muted); }

  /* ---------- ส่วนประกอบของเมนูอื่นๆ (โทนกรมท่าเหมือนใบเบิก) ---------- */
  :root { --grp: var(--navy); --grp-dark: var(--navy); --grp-soft: var(--soft); --grp-line: var(--line); }
  h3.sub-sec { font-size: 12.5px; font-weight: 700; color: var(--navy); margin: 12px 0 6px; }
  .table-wrap { background: #fff; }
  table.items td.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  table.items td.ctr { text-align: center; }
  table.items td.empty-row, div.empty-row { text-align: center; color: var(--muted); padding: 16px; }
  table.items tr.open td { background: var(--soft); font-weight: 600; }
  .in { color: #15803d; font-weight: 600; } .out { color: #b91c1c; font-weight: 600; } .bal { font-weight: 700; }

  .chip { display: inline-flex; align-items: center; gap: 5px; padding: 0 8px; border-radius: 3px; border: 1px solid transparent; font-size: 11px; font-weight: 600; line-height: 1.6; white-space: nowrap; }
  .chip::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .pill { display: inline-block; padding: 0 8px; border-radius: 3px; font-size: 11px; font-weight: 700; white-space: nowrap; }
  .pill.out { background: #fee2e2; color: #991b1b; } .pill.low { background: #fef3c7; color: #92400e; }

  .cards { display: grid; gap: 10px; margin: 12px 0; }
  .cards.c2 { grid-template-columns: repeat(2, 1fr); } .cards.c3 { grid-template-columns: repeat(3, 1fr); } .cards.c5 { grid-template-columns: repeat(5, 1fr); }
  .card { border: 1px solid var(--line); padding: 8px 10px; background: #fff; break-inside: avoid; }
  .card.top { border-top: 3px solid var(--navy); }
  .card span { display: block; font-size: 10.5px; color: var(--muted); line-height: 1.4; }
  .card strong, .card b { display: block; font-size: 20px; margin-top: 2px; line-height: 1.3; }
  .card.in strong { color: #15803d; } .card.out strong { color: #b91c1c; } .card.low { border-color: #fca5a5; background: #fef2f2; }
  .card small { display: block; color: #b91c1c; font-size: 10px; }

  .part-banner { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; align-items: center; background: var(--navy); color: #fff; padding: 10px 14px; margin: 10px 0; }
  .part-banner h4 { margin: 0; font-size: 15px; color: #fff; } .part-banner small { opacity: .92; font-size: 11px; }
  .pending-list { display: grid; gap: 6px; }
  .pending-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 6px 10px; border: 1px solid var(--line); background: #fff; break-inside: avoid; }
  .pending-row .no { color: var(--navy); font-weight: 700; }

  .rp-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
  .rp-card { padding: 10px 12px; border: 1px solid var(--line); background: #fff; break-inside: avoid; }
  .rp-card.wide { grid-column: 1 / -1; }
  .rp-card h4 { margin: 0 0 8px; font-size: 12.5px; color: var(--navy); }
  .rp-row { margin-bottom: 8px; font-size: 11.5px; }
  .rp-row > div:first-child { display: flex; justify-content: space-between; gap: 8px; }
  .rp-track { height: 8px; background: #e2e8f0; overflow: hidden; margin-top: 3px; }
  .rp-fill { height: 100%; background: var(--navy); }
  .rp-bars { display: flex; align-items: flex-end; gap: 12px; height: 170px; padding: 0 8px; border-bottom: 1px solid var(--line); }
  .rp-col { display: grid; justify-items: center; align-content: end; gap: 3px; min-width: 40px; height: 100%; font-size: 10.5px; }
  .rp-col i { display: block; width: 32px; background: var(--navy); }
  .rp-labels { display: flex; gap: 12px; padding: 5px 8px 0; font-size: 10px; color: #475569; }
  .rp-labels span { min-width: 40px; text-align: center; }
`;

/** field: [label, htmlValue, 'wide' (optional: เต็มแถว)] */
function classicPageHtml({ title, docNo, docLabel = 'เลขที่ใบเบิก', subtitle = 'TOMS STOCK · ระบบเบิก–จ่าย–รับคืนวัสดุ', fields = [], bodyHtml = '', sigsHtml = '', footNo }) {
  const rows = [];
  let pending = null;
  fields.forEach(([k, v, w]) => {
    const cell = `<td class="k">${esc(k)}</td>`;
    const val = v === '' || v == null ? '—' : v;
    if (w === 'wide' || w === 'w2' || w === 'w4') {
      if (pending) { rows.push(`<tr>${pending}<td class="k"></td><td class="v"></td></tr>`); pending = null; }
      rows.push(`<tr>${cell}<td colspan="3">${val}</td></tr>`);
    } else if (pending) {
      rows.push(`<tr>${pending}${cell}<td class="v">${val}</td></tr>`);
      pending = null;
    } else {
      pending = `${cell}<td class="v">${val}</td>`;
    }
  });
  if (pending) rows.push(`<tr>${pending}<td class="k"></td><td class="v"></td></tr>`);
  return `<!doctype html>
<html lang="th"><head><meta charset="utf-8" /><title>${esc(title)}</title><style>${CLASSIC_STYLE()}</style></head>
<body>
  <div class="hd">
    <div class="lg">T</div>
    <div class="ttl"><b>${esc(title)}</b>${esc(subtitle)}</div>
    <div class="dno"><small>${esc(docLabel)}</small><b>${esc(docNo || '—')}</b></div>
  </div>
  <div class="printed">พิมพ์เมื่อ ${esc(fmtDateTime(new Date()))}</div>
  ${rows.length ? `<table class="info"><tbody>${rows.join('')}</tbody></table>` : ''}
  ${bodyHtml}
  ${sigsHtml ? `<h2 class="sec">ลายมือชื่อ</h2><div class="sgs">${sigsHtml}</div>` : ''}
  <div class="foot"><span>เอกสารนี้ออกจากระบบ TOMS STOCK</span><span>${esc(footNo || docNo || '')}</span></div>
</body></html>`;
}

/** ตารางแบบหน้าจอ: ห่อด้วยกรอบมุมโค้ง */
const tableWrap = (inner) => `<div class="table-wrap">${inner}</div>`;


/* ---------- สร้างและดาวน์โหลด PDF โดยตรง (ไม่เปิดหน้าต่าง Print) ---------- */
// plain: true = เอกสารแบบฟอร์ม (ใบเบิก/ใบคืน/สต็อคการ์ด) ไม่มีแถบสีน้ำเงินด้านบน และตัวอักษรเริ่มต้นเป็นสีดำ
async function printHtml(html, fileTitle, { orientation = 'portrait', renderWidth = 794, plain = false } = {}) {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  Object.assign(host.style, {
    // Keep the render target inside the viewport. html2canvas may capture
    // an empty canvas when the target is positioned far off-screen.
    position: 'absolute',
    left: '0',
    top: '0',
    width: `${renderWidth}px`,
    background: '#ffffff',
    zIndex: '-1',
    pointerEvents: 'none',
  });

  // นำ CSS จากเอกสารต้นฉบับมาใช้กับพื้นที่เรนเดอร์ PDF
  parsed.head.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => {
    host.appendChild(node.cloneNode(true));
  });
  const content = document.createElement('div');
  content.className = 'pdf-export-content';
  content.style.cssText = plain
    ? "font-family: 'Noto Sans Thai', 'Sarabun', Tahoma, sans-serif; color: #000; font-size: 12px; line-height: 1.6; padding: 0; background: #fff; width: 100%;"
    : "font-family: 'Noto Sans Thai', 'Sarabun', Tahoma, sans-serif; color: #1e293b; font-size: 12px; line-height: 1.6; border-top: 6px solid #14365d; padding: 14px 0 0; background: #fff; width: 100%;";
  content.innerHTML = parsed.body.innerHTML;
  host.appendChild(content);
  document.body.appendChild(host);

  try {
    if (document.fonts?.ready) {
      await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
    const images = [...host.querySelectorAll('img')];
    await Promise.race([
      Promise.all(images.map((img) => img.complete ? Promise.resolve() : new Promise((resolve) => {
        img.onload = resolve;
        img.onerror = resolve;
      }))),
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);

    await html2pdf().set({
      margin: [12, 12, 16, 12],
      filename: `${fileTitle || 'TOMS-STOCK'}.pdf`,
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: '#ffffff',
        logging: false,
        windowWidth: renderWidth,
      },
      jsPDF: { unit: 'mm', format: 'a4', orientation, compress: true },
      pagebreak: { mode: ['css', 'legacy'], avoid: ['tr', '.cs', '.card', '.rp-card'] },
    }).from(content).save();
  } finally {
    host.remove();
  }
}

/* ================= ใบเบิก / ใบคืน / สต็อคการ์ด =================
 * ใช้หน้าตาเดียวกับแบบฟอร์มของบริษัท (TOMS-F-ST-03 / TOMS-F-ST-02)
 * ตัวสร้าง HTML อยู่ใน exportForms.js (ใช้ร่วมกับการส่งออก Excel)
 */
const formFontCss = () => `
  @font-face { font-family: 'Noto Sans Thai'; font-weight: 100 900; font-style: normal; font-display: block;
    src: url('${typeof window !== 'undefined' ? window.location.origin : ''}/fonts/NotoSansThai.ttf') format('truetype'); }`;

export async function exportStockRequestPdf(ref) {
  const model = await loadRequestModelByRef(ref);
  await printHtml(requestFormHtml(model, formFontCss()), `ใบเบิก-${model.docNo || 'request'}`, { plain: true });
}

export async function exportReturnRequestPdf(ref) {
  const model = returnModel(await loadReturnDocument(ref));
  await printHtml(requestFormHtml(model, formFontCss()), `ใบคืนวัสดุ-${model.docNo}`, { plain: true });
}

export async function exportBlankReturnPdf(ref) {
  const model = blankReturnModel(await loadBlankReturnDocument(ref));
  await printHtml(requestFormHtml(model, formFontCss()), `ใบคืนของเปล่า-${model.docNo}`, { plain: true });
}

export async function exportStockCardPdf(args) {
  await printHtml(stockCardFormHtml(args, formFontCss()), `สต็อคการ์ด-${args.part.part_code}`, { plain: true });
}

const ALL_PDF_PAGES_PER_FILE = 500; // เกินนี้จะแบ่งเป็นหลายไฟล์ เพื่อกันเบราว์เซอร์ใช้หน่วยความจำมากเกินไป
const CARD_ROWS_PER_PAGE = 15;

/** จำนวนหน้าของสต็อคการ์ด 1 สินค้า (แถวยอดยกมา + รายการเคลื่อนไหว แถวละ 15 ต่อหน้า) */
const cardPageCount = (card) => Math.max(1, Math.ceil(((card.rows?.length || 0) + 1) / CARD_ROWS_PER_PAGE));

/** แบ่งสินค้าเป็นกลุ่มตามจำนวนหน้า โดยไม่ตัดสต็อคการ์ดของสินค้าเดียวกันข้ามไฟล์ */
function groupCardsByPages(cards, maxPages) {
  const groups = [];
  let current = [];
  let pages = 0;
  for (const card of cards) {
    const n = cardPageCount(card);
    if (current.length && pages + n > maxPages) {
      groups.push(current);
      current = [];
      pages = 0;
    }
    current.push(card);
    pages += n;
  }
  if (current.length) groups.push(current);
  return groups;
}

/**
 * ส่งออกรายการสินค้าทั้งหมด = สต็อคการ์ดของทุกสินค้าต่อกันเป็น PDF
 * (1 สินค้า = 1 หน้าขึ้นไป ถ้ามีรายการเคลื่อนไหวเกิน 14 แถวจะต่อหน้าถัดไปของสินค้านั้น)
 * ถ้ารวมแล้วเกิน 500 หน้า จะแบ่งเป็นหลายไฟล์อัตโนมัติ (ไฟล์ที่ 1 จาก N ...)
 * args: { parts, stockMap, onProgress }  onProgress({ stage, done, total, pages })
 */
export async function exportAllProductsPdf(args) {
  const parts = Array.isArray(args?.parts) ? args.parts : [];
  const onProgress = args?.onProgress;
  if (!parts.length) throw new Error('ไม่พบรายการสินค้า');

  const cards = await loadStockCards(parts, args.stockMap, onProgress);
  const groups = groupCardsByPages(cards, ALL_PDF_PAGES_PER_FILE);
  const stamp = new Date().toISOString().slice(0, 10);

  const renderWidth = 794; // A4 แนวตั้งที่ 96 dpi
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 6;
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  Object.assign(host.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: `${renderWidth}px`,
    background: '#ffffff',
    zIndex: '-1',
    pointerEvents: 'none',
    overflow: 'visible',
  });
  // CSS ของสต็อคการ์ดใส่ครั้งเดียว แล้วเปลี่ยนเฉพาะเนื้อหาของแต่ละสินค้า
  const style = document.createElement('style');
  style.textContent = stockCardCss(formFontCss());
  host.appendChild(style);
  const content = document.createElement('div');
  content.style.cssText = `width: ${renderWidth}px; box-sizing: border-box; padding: 0; margin: 0; background: #fff; color: #000;`;
  host.appendChild(content);
  document.body.appendChild(host);

  try {
    if (document.fonts?.ready) {
      await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
    let cardsDone = 0;
    let pagesDone = 0;

    for (let g = 0; g < groups.length; g += 1) {
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
      let firstPage = true;

      for (const card of groups[g]) {
        content.innerHTML = stockCardBlocksHtml(card);
        if (cardsDone === 0 && document.fonts?.ready) {
          await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 3000))]);
        }
        for (const sheet of content.querySelectorAll('.pg')) {
          const canvas = await html2canvas(sheet, {
            scale: 1.5, // 1.5 เพื่อให้ไฟล์หลายร้อยหน้าไม่ใหญ่เกินไป แต่ตัวหนังสือยังคม
            useCORS: true,
            allowTaint: false,
            backgroundColor: '#ffffff',
            logging: false,
            width: renderWidth,
            windowWidth: renderWidth,
            scrollX: 0,
            scrollY: 0,
          });
          if (!canvas.width || !canvas.height) throw new Error(`ไม่สามารถสร้างภาพ PDF ของสินค้า ${card.part.part_code} ได้`);
          const ratio = Math.min((pageWidth - margin * 2) / canvas.width, (pageHeight - margin * 2) / canvas.height);
          if (!firstPage) pdf.addPage('a4', 'portrait');
          firstPage = false;
          pdf.addImage(canvas.toDataURL('image/jpeg', 0.85), 'JPEG', margin, margin, canvas.width * ratio, canvas.height * ratio, undefined, 'FAST');
          canvas.width = 1;
          canvas.height = 1;
          pagesDone += 1;
        }
        cardsDone += 1;
        onProgress?.({ stage: 'render', done: cardsDone, total: cards.length, pages: pagesDone });
      }

      onProgress?.({ stage: 'save', done: g + 1, total: groups.length, pages: pagesDone });
      const suffix = groups.length > 1 ? `-ไฟล์ที่ ${g + 1} จาก ${groups.length}` : '';
      pdf.save(`สต็อคการ์ด-รายการสินค้าทั้งหมด-${stamp}${suffix}.pdf`);
      // เว้นระยะระหว่างไฟล์ ให้เบราว์เซอร์รับการดาวน์โหลดหลายไฟล์ได้ครบ
      if (g < groups.length - 1) await new Promise((resolve) => setTimeout(resolve, 600));
    }
  } finally {
    host.remove();
  }
}

/* ================= สินค้าใกล้หมด ================= */

export async function exportLowStockPdf({ rows = [], filters = {} }) {
  const outCount = rows.filter((r) => r.status === 'out').length;
  const statusText = { all: 'สินค้าที่หมดสต็อก', out: 'เฉพาะหมดสต็อก', low: 'เฉพาะหมดสต็อก' }[filters.status || 'all'];
  const stamp = new Date().toISOString().slice(0, 10);

  const cardsHtml = `
    <div class="cards c2">
      <div class="card top"><span>ทั้งหมด</span><b>${rows.length}</b></div>
      <div class="card top" style="border-top-color:#dc2626"><span>หมดสต็อก</span><b style="color:#b91c1c">${outCount}</b></div>
    </div>`;

  // คอลัมน์ตรงกับตารางบนหน้าจอ (ไม่รวมปุ่ม "ดู" ของสต็อคการ์ด)
  const itemsHtml = tableWrap(`
    <table class="items">
      <thead><tr>
        <th>สถานะ</th><th>รหัส</th><th>ชื่อสินค้า</th><th>ประเภท</th><th>หน่วย</th>
        <th class="num">คงเหลือ</th><th class="num">จอง</th>
      </tr></thead>
      <tbody>
        ${
          rows.length
            ? rows
                .map(
                  (r) => `<tr>
          <td><span class="pill ${r.status === 'out' ? 'out' : 'low'}">${r.status === 'out' ? 'หมด' : 'ใกล้หมด'}</span></td>
          <td>${dash(r.part_code)}</td>
          <td>${dash(r.part_name)}</td>
          <td>${dash(r.category || '-')}</td>
          <td>${dash(r.unit || '-')}</td>
          <td class="num"><b>${fmtNumber(r.onHand)}</b></td>
          <td class="num">${fmtNumber(r.reserved)}</td>
        </tr>`
                )
                .join('')
            : '<tr><td colspan="7" class="empty-row">ไม่พบสินค้าตามเงื่อนไข</td></tr>'
        }
      </tbody>
    </table>`);

  const html = pageHtml({
    title: 'สินค้าใกล้หมด',
    docNo: `LOW-${stamp.replaceAll('-', '')}`,
    docLabel: 'เลขที่รายงาน',
    subtitle: 'TOMS STOCK · สินค้าที่คงเหลือ 0 (รวมทุกคลัง)',
    fields: [
      ['ประเภทหลัก', filters.category ? esc(filters.category) : 'ทุกประเภท'],
      ['สถานะ', esc(statusText)],
      ['สินค้า', filters.productLabel ? esc(filters.productLabel) : 'ทั้งหมดในประเภทที่เลือก', 'w2'],
      ['คำค้นหา', filters.search ? esc(filters.search) : '—', 'w2'],
    ],
    bodyHtml: `${cardsHtml}${itemsHtml}`,
  });

  await printHtml(html, `สินค้าใกล้หมด-${stamp}`);
}

/* ================= รายงานและสถิติ ================= */
export async function exportReportPdf({ range = {}, departmentName = 'ทุกแผนก', kpis = {}, weeks = [], topParts = [], depts = [], statuses = [], requesters = [], stalled = null, stallLimits = {}, requests = [] }) {
  const fmtDay = (v) =>
    v ? new Date(`${v}T00:00:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const rangeText = `${range.from ? fmtDay(range.from) : 'เริ่มต้น'} – ${range.to ? fmtDay(range.to) : 'ปัจจุบัน'}`;
  const fmt1 = (v) => Number(v || 0).toLocaleString('th-TH', { maximumFractionDigits: 1 });

  // แถบแนวนอน: เหมือน rp-row / rp-track บนหน้าจอ (แถบเดียวกันกับที่แสดงในหน้ารายงาน)
  const bars = (list, labelFn, valueFn, unitFn = () => '', maxOverride) => {
    if (!list.length) return '<p style="color:#7d8a9b">ไม่มีข้อมูล</p>';
    const max = maxOverride || Math.max(1, ...list.map((x) => valueFn(x)));
    return list
      .map(
        (x) => `<div class="rp-row">
          <div><span>${esc(labelFn(x))}</span><b>${esc(fmt1(valueFn(x)))} ${esc(unitFn(x))}</b></div>
          <div class="rp-track"><div class="rp-fill" style="width:${(valueFn(x) / max) * 100}%"></div></div>
        </div>`
      )
      .join('');
  };

  const kpiCols = [
    ['ใบเบิกทั้งหมด', kpis.total, 'var(--grp)'],
    ['ผ่านการอนุมัติ', kpis.approved, '#0f766e'],
    ['ไม่อนุมัติ', kpis.rejected, '#d97706'],
    ['เวลาอนุมัติเฉลี่ย', kpis.avg == null ? '-' : `${fmt1(kpis.avg)} ชม.`, 'var(--grp)'],
    ['ใบคืนของ (ทุกแผนก)', kpis.returns, 'var(--grp)'],
  ];
  const kpiHtml = `<div class="cards c5">${kpiCols
    .map(([k, v, c]) => `<div class="card top" style="border-top-color:${c}"><span>${esc(k)}</span><b>${esc(String(v ?? 0))}</b></div>`)
    .join('')}</div>`;

  const weekLabel = (key) =>
    new Date(`${key}T00:00:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
  const maxWeek = Math.max(1, ...weeks.map(([, n]) => n));
  const totalForStatus = Math.max(1, kpis.total || statuses.reduce((sum, [, n]) => sum + n, 0));

  // การ์ดกราฟ: เหมือน rp-grid / rp-card บนหน้าจอ
  const gridHtml = `
    <div class="rp-grid">
      <div class="rp-card wide">
        <h4>จำนวนใบเบิกรายสัปดาห์ (เริ่มวันจันทร์)</h4>
        ${
          weeks.length
            ? `<div class="rp-bars">${weeks
                .map(([, n]) => `<div class="rp-col"><small>${n}</small><i style="height:${Math.max(4, (n / maxWeek) * 130)}px"></i></div>`)
                .join('')}</div>
               <div class="rp-labels">${weeks.map(([key]) => `<span>${esc(weekLabel(key))}</span>`).join('')}</div>`
            : '<p style="color:#7d8a9b">ไม่มีข้อมูล</p>'
        }
      </div>
      <div class="rp-card"><h4>สินค้าถูกเบิกมากสุด</h4>${bars(topParts, (p) => p.name, (p) => p.qty, (p) => p.unit || '')}</div>
      <div class="rp-card"><h4>แยกตามแผนก</h4>${bars(depts, ([name]) => name, ([, n]) => n)}</div>
      <div class="rp-card"><h4>ผู้เบิกมากสุด</h4>${bars(requesters, (r) => r.name, (r) => r.count, () => 'ใบ')}</div>
      <div class="rp-card"><h4>แยกตามสถานะ</h4>${bars(statuses, ([status]) => BASE_STATUS_LABELS[status] || status, ([, n]) => n, () => '', totalForStatus)}</div>
    </div>`;

  // ภาคผนวก: รายการใบเบิกในช่วงที่เลือก (หน้าจอไม่มีตารางนี้ แต่เก็บไว้เป็นข้อมูลอ้างอิง)
  const listHtml = tableWrap(`
    <table class="items">
      <thead><tr><th>เลขที่</th><th>วันที่สร้าง</th><th>ผู้เบิก</th><th>แผนก</th><th>สถานะ</th></tr></thead>
      <tbody>
        ${
          requests.length
            ? requests
                .map(
                  (r) => `<tr>
          <td>${dash(r.request_no)}</td>
          <td>${esc(fmtDateTime(r.created_at))}</td>
          <td>${dash(r.requester?.full_name)}</td>
          <td>${dash(r.department?.name)}</td>
          <td>${chip(BASE_STATUS_LABELS[r.status] || r.status || '-', STATUS_COLORS[r.status])}</td>
        </tr>`
                )
                .join('')
            : '<tr><td colspan="5" class="empty-row">ไม่มีใบเบิกในช่วงที่เลือก</td></tr>'
        }
      </tbody>
    </table>`);

  // ใบเบิกที่ค้างนาน: แสดงเมื่อหน้ารายงานส่งรายการมา (null = ไม่แสดงหัวข้อนี้)
  const stalledHtml = Array.isArray(stalled)
    ? `<h2 class="sec">ใบเบิกที่ค้างนาน (รออนุมัติเกิน ${esc(stallLimits.approvalHours ?? 48)} ชม. หรือรอจ่ายของเกิน ${esc(stallLimits.issueHours ?? 72)} ชม.)</h2>${tableWrap(`
    <table class="items">
      <thead><tr><th>เลขที่</th><th>ผู้เบิก</th><th>แผนก</th><th>สถานะ</th><th>ค้างมาแล้ว</th></tr></thead>
      <tbody>
        ${
          stalled.length
            ? stalled
                .map(
                  (r) => `<tr>
          <td>${dash(r.request_no)}</td>
          <td>${dash(r.requester)}</td>
          <td>${dash(r.department)}</td>
          <td>${chip(BASE_STATUS_LABELS[r.status] || r.status || '-', STATUS_COLORS[r.status])}</td>
          <td>${esc(formatWait(r.waitHours))}</td>
        </tr>`
                )
                .join('')
            : '<tr><td colspan="5" class="empty-row">ไม่มีใบเบิกค้างนานในช่วงที่เลือก</td></tr>'
        }
      </tbody>
    </table>`)}`
    : '';

  const html = pageHtml({
    title: 'รายงานและสถิติ',
    docNo: `${range.from || ''} – ${range.to || ''}`,
    docLabel: 'ช่วงเวลา',
    subtitle: 'TOMS STOCK · สรุปการเบิก–จ่าย–รับคืนตามช่วงเวลาและแผนก (ไม่นับฉบับร่าง)',
    fields: [
      ['ช่วงเวลา', esc(rangeText), 'w2'],
      ['แผนก', esc(departmentName), 'w2'],
    ],
    bodyHtml: `${kpiHtml}${gridHtml}${stalledHtml}<h2 class="sec">รายการใบเบิกในช่วงที่เลือก (${requests.length} ใบ)</h2>${listHtml}`,
  });

  await printHtml(html, `รายงานใบเบิก-${range.from || ''}_${range.to || ''}`);
}
