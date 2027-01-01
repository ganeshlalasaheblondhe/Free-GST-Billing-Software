// v1.10.86 - one invoice as a PDF Blob, made from its saved data (moved out
// of Dashboard.jsx, where it was made for the WhatsApp button, so the Clients
// account's WhatsApp button sends the same PDF). The A4 page helpers moved
// with it; Dashboard's Bulk PDF imports them from here.
import { INVOICE_TYPES, getPaperSize } from '../utils';
import { singleTableLines } from './invoiceFit';

// v1.10.79 - put a captured invoice on A4 pages. It used to be drawn into one
// page whatever its height (`Math.min(h, 297)`), so a long invoice shared on
// WhatsApp or in Bulk PDF came out squashed into a single page. Now each
// 297 mm slice is its own page.
// `breaks` are canvas heights where a page may end (row and block bottoms,
// see safeBreaks): a page ends at the last one that fits, so rows and the
// signature are not cut in half.
// `paper`: another page size (v1.10.89).
export function repeatHeaderForPdf(el, canvas) {
  const header = el?.querySelector?.("[data-pdf-repeat-header]");
  if (!header || !canvas) return null;
  const rootRect = el.getBoundingClientRect();
  const rect = header.getBoundingClientRect();
  const scaleX = canvas.width / Math.max(1, rootRect.width);
  const scaleY = canvas.height / Math.max(1, rootRect.height);
  return {
    x: Math.max(0, Math.round((rect.left - rootRect.left) * scaleX)),
    y: Math.max(0, Math.round((rect.top - rootRect.top) * scaleY)),
    width: Math.min(canvas.width, Math.round(rect.width * scaleX)),
    height: Math.max(0, Math.round(rect.height * scaleY)),
  };
}

export function addCanvasAsA4Pages(doc, canvas, startOnNewPage, breaks = [], { pageW = 210, pageH = 297, repeatHeader = null } = {}) {
  const slicePx = Math.floor((canvas.width * pageH) / pageW);
  const repeatHeight = repeatHeader
    ? Math.min(repeatHeader.height, Math.floor(slicePx * 0.35))
    : 0;
  for (let y = 0, page = 0; y < canvas.height; page++) {
    const pageHeaderHeight = page > 0 ? repeatHeight : 0;
    const contentSlicePx = Math.max(1, slicePx - pageHeaderHeight);
    let h = Math.min(contentSlicePx, canvas.height - y);
    // v1.10.89 - a sheet exactly one page tall is a pixel or two over after
    // rounding: it goes on this page whole, not onto a blank second one.
    if (canvas.height - y <= contentSlicePx * 1.01) h = canvas.height - y;
    if (y + h < canvas.height) {
      const cut = breaks.filter((b) => b > y + contentSlicePx * 0.5 && b <= y + contentSlicePx).pop();
      if (cut) h = cut - y;
    }
    if (page > 0 && h < 4) break; // a sliver of white margin is not worth a page
    const slice = document.createElement('canvas');
    slice.width = canvas.width;
    slice.height = h + pageHeaderHeight;
    const ctx = slice.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, slice.width, slice.height);
    if (pageHeaderHeight > 0 && repeatHeader) {
      ctx.drawImage(
        canvas,
        repeatHeader.x,
        repeatHeader.y,
        repeatHeader.width,
        repeatHeader.height,
        0,
        0,
        canvas.width,
        pageHeaderHeight,
      );
    }
    ctx.drawImage(canvas, 0, y, canvas.width, h, 0, pageHeaderHeight, canvas.width, h);
    if (page > 0 || startOnNewPage) doc.addPage();
    doc.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, pageW, Math.min(pageH, (h * pageW) / canvas.width), undefined, 'FAST');
    y += h;
  }
}

// Heights (in canvas pixels) where a page may end: the bottom of each table
// row and of each block the editor's own PDF also keeps whole.
export function safeBreaks(el, canvas) {
  const top = el.getBoundingClientRect().top;
  const scale = canvas.height / Math.max(1, el.getBoundingClientRect().height);
  return [...el.querySelectorAll('tr, .inv-footer-block, [data-pdf-page-boundary], .inv-signature')]
    .map((n) => Math.round((n.getBoundingClientRect().bottom - top) * scale))
    .filter((b) => b > 0 && b < canvas.height)
    .sort((a, b) => a - b);
}

export async function billPdfBlob(bill) {
  const data = bill.data || {};
  const { jsPDF } = await import('jspdf');
  const html2canvas = (await import('./invoiceCanvas')).default;
  const InvoicePreviewMod = await import('../components/InvoicePreview');
  const { createRoot } = await import('react-dom/client');
  const { createElement } = await import('react');
  // v1.10.89 - on the invoice's own paper: an A5 or thermal one used to be
  // blown up to A4. A thermal receipt is one page as long as the receipt.
  const paper = getPaperSize(data.invoiceOptions?.paperSize, data.invoiceOptions || {});
  const container = document.createElement('div');
  container.style.cssText = `position:fixed;left:-99999px;top:0;width:${Math.ceil((paper.widthMm * 96) / 25.4)}px;background:#fff;`;
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await new Promise((resolve) => {
      root.render(createElement(InvoicePreviewMod.default, {
        profile: data.profile, client: data.client, details: data.details, items: data.items,
        totals: data.totals, invoiceType: data.invoiceType, customTerms: data.customTerms,
        customNotes: data.customNotes, extraSections: data.extraSections, options: data.invoiceOptions,
        cancelled: bill.status === 'cancelled', einvoice: bill.einvoice,
        // v1.10.87 (review) - the Date & time line (#230) prints here too.
        madeAt: bill.createdAt || null, payments: bill.payments,
      }));
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 100)));
    });
    // v1.10.90 (#313) - as Download PDF and Bulk PDF do: drawn before the
    // invoice font arrived, the words were laid out in another font's widths.
    try { await document.fonts?.ready; } catch { /* drawn with what there is */ }
    const capScale = Math.min(4, Math.max(2, Math.round((window.devicePixelRatio || 1) * 1.2)));
    const captureElement = container.firstElementChild || container;
    const canvas = await html2canvas(captureElement, {
      scale: capScale, backgroundColor: '#ffffff', useCORS: false, logging: false,
      onclone: (_doc, el) => singleTableLines(el),
    });
    const pageW = paper.widthMm;
    const pageH = paper.kind === 'thermal' ? Math.ceil((canvas.height * pageW) / canvas.width) + 1 : paper.heightMm;
    const doc = new jsPDF({ orientation: pageW > pageH ? 'landscape' : 'portrait', unit: 'mm', format: [pageW, pageH], compress: true });
    addCanvasAsA4Pages(doc, canvas, false, safeBreaks(captureElement, canvas), {
      pageW,
      pageH,
      repeatHeader: repeatHeaderForPdf(captureElement, canvas),
    });
    return doc.output('blob');
  } finally {
    root.unmount();
    document.body.removeChild(container);
  }
}

// "Tax Invoice INV-2026-27-0012.pdf": the name the client sees in the chat.
export function billPdfName(bill) {
  const label = INVOICE_TYPES[bill.invoiceType || 'tax-invoice']?.label || 'Invoice';
  return `${label} ${String(bill.invoiceNumber || '').replace(/[\\/:*?"<>|]+/g, '-')}.pdf`;
}
