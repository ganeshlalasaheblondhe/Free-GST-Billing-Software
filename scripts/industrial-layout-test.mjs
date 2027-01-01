import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
try {
  const { default: InvoiceGridLayout } = await server.ssrLoadModule('/components/InvoiceGridLayout.jsx');
  const item = { id: '1', name: 'Steel tube', hsn: '3917', quantity: 2, unit: 'MTR', rate: 100 };
  const ctx = {
    style: 'industrial', invoiceTitle: 'CUSTOM PROFORMA', invoiceType: 'proforma', docLabel: 'Proforma',
    profile: { businessName: 'Example Engineering', state: 'Maharashtra', gstin: 'GST123' },
    client: { name: 'Example Client' }, details: { invoiceNumber: 'PF-001', invoiceDate: '2026-12-07' },
    items: [item], totals: { subtotal: 200, total: 236, cgst: 18, sgst: 18 },
    options: {}, t: { businessName: true, gstin: true, invoiceNumber: true, invoiceDate: true, hsn: true, itemQty: true, itemUnit: true, rate: true },
    fmt: (n) => Number(n).toFixed(2), shortDate: (d) => d, words: () => 'Two hundred thirty six',
    lineCalc: () => ({ taxable: 200, tax: 36, rate: 18, shownRate: 100, discount: 0 }),
    hsnRows: [{ hsn: '3917', rate: 18, taxable: 200, tax: 36, cgst: 18, sgst: 18 }],
    isIndia: true, isInterstate: false, showGST: true, showAmountWords: true,
    sellerCC: {}, sig: { show: false }, signatureOn: false,
  };
  const intra = renderToStaticMarkup(createElement(InvoiceGridLayout, { ctx }));
  for (const text of ['CUSTOM PROFORMA', 'Example Engineering', 'Example Client', 'Steel tube', '3917', 'CGST', 'SGST', 'GRAND TOTAL', '236.00']) assert.ok(intra.includes(text), text);
  const inter = renderToStaticMarkup(createElement(InvoiceGridLayout, { ctx: { ...ctx, isInterstate: true, totals: { ...ctx.totals, cgst: 0, sgst: 0, igst: 36 } } }));
  assert.ok(inter.includes('IGST'));
  assert.ok(!inter.includes('CGST'));
  for (const style of ['industrial', 'estimate', 'boxed', 'tally']) {
    const markup = renderToStaticMarkup(createElement(InvoiceGridLayout, {
      ctx: { ...ctx, style, details: { ...ctx.details, buyerOrderNo: 'PO-TEST-123' } },
    }));
    assert.equal(markup.split('PO-TEST-123').length - 1, 1, `${style}: PO rendered once`);
    assert.ok(markup.indexOf('PO-TEST-123') > markup.indexOf('PF-001'), `${style}: PO follows invoice number`);
    const empty = renderToStaticMarkup(createElement(InvoiceGridLayout, { ctx: { ...ctx, style } }));
    assert.ok(!empty.includes('PO-TEST-123'));
  }
  console.log('Industrial invoice layout tests passed');
} finally {
  await server.close();
}
