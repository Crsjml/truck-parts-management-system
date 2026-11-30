// Re-run: cd frontend && npx vitest run --config scripts/vitest.pdf-stress.config.js scripts/pdf-stress
// Writes hostile-data PDFs to <repo>/.tmp/pdf-stress/<report>-<case>.pdf (fake data only).
import { describe, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve(__dirname, '../../.tmp/pdf-stress');
let currentName = '';
let pick = 0;
const pages = {};
const failures = [];
vi.mock('jspdf', async (importOriginal) => {
  const mod = await importOriginal();
  class CapturingPdf extends mod.jsPDF {
    constructor(...a) {
      super(...a);
      this.save = () => {
        const n = this.getNumberOfPages();
        if (pick) { // single-page extract (the PDF viewer here only renders page 1)
          for (let p = n; p >= 1; p--) if (p !== pick) this.deletePage(p);
          return fs.writeFileSync(path.join(OUT, `${currentName}-p${pick}.pdf`), Buffer.from(this.output('arraybuffer')));
        }
        pages[currentName] = n;
        fs.writeFileSync(path.join(OUT, `${currentName}.pdf`), Buffer.from(this.output('arraybuffer')));
      };
    }
  }
  return { ...mod, jsPDF: CapturingPdf };
});

const { buildInvoicePdf } = await import('../src/utils/invoicePdf');
const { buildPurchaseOrderPdf } = await import('../src/utils/purchaseOrderPdf');
const { buildRfqPdf } = await import('../src/utils/rfqPdf');
const { buildSalesSummaryPdf } = await import('../src/utils/salesSummaryPdf');
const { buildBestSellingPartsPdf } = await import('../src/utils/bestSellingPartsPdf');
const { buildSlowMovingStockPdf } = await import('../src/utils/slowMovingStockPdf');
const { formatCurrencyCode } = await import('../src/utils/currencyFormat');

// ---- fixtures ----
const LONG = 'Heavy Duty Front Axle Left Hand Outer Wheel Bearing Seal Kit With Extended Mounting Hardware And Fasteners For Isuzu Giga';
const WORD = 'SUPERCALIFRAGILISTICEXPIALIDOCIOUS12345678';
const LONGID = 'SKU-ABCDEFGHIJ-1234567890-XYZ99';
const CHARSET = 'Niño Peña “Quoted” ‘single’ ₱500 \u{1F600} 漢字\tTab\nNewline café';
const NOTE = 'Please deliver to the rear loading dock between 8am and 11am only; call the warehouse supervisor before arrival and bring two copies of the delivery receipt for stamping.';
const money = (v) => formatCurrencyCode(v);
const pesoIntl = (v) => new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 }).format(v);
const range = { start: '2026-10-11', end: '2026-11-10' };
const day = '2026-11-10T10:00:00';

const item = (i, o = {}) => ({
  sku: `BRK-PAD-${String(i).padStart(5, '0')}`, name: `Brake Pad Set ${i}`, price: 1250.5, quantity: 3,
  unitPrice: 1250.5, subtotal: 3751.5, part: { oem: '8980066870' }, ...o
});
const items = (n, o) => Array.from({ length: n }, (_, i) => item(i + 1, o));
const tx = (o = {}) => {
  const its = o.items ?? items(4);
  const subtotal = its.reduce((s, i) => s + i.price * i.quantity, 0);
  return {
    invoiceNumber: 'INV-2026-000123', transactionDate: day, customerName: 'Juan Dela Cruz', customerContact: '0917-000-0000',
    paymentMethod: 'CASH', amountTendered: 20000, changeGiven: 1000, subtotal, discount: 100, taxAmount: subtotal * 0.12,
    total: subtotal * 1.12 - 100, ...o, items: its
  };
};
const po = (o = {}) => {
  const its = o.items ?? items(4);
  return {
    poNumber: 'PO-2026-0001', createdAt: day, status: 'ORDERED', expectedDeliveryDate: '2026-12-01', sourceRfq: 'RFQ-2026-0001',
    notes: 'Rush order', createdBy: 'admin', totalAmount: its.reduce((s, i) => s + i.subtotal, 0),
    supplier: { name: 'Acme Truck Supply', contactPerson: 'Maria Santos', address: '12 Fake St, Tarlac City', phone: '0917-000-0000', email: 'sales@acme.example', paymentTerms: 'Net 30' },
    ...o, items: its
  };
};
const ranked = (n, o = {}) => Array.from({ length: n }, (_, i) => ({
  rank: i + 1, rankDelta: [1, -1, 0, null][i % 4], name: `Brake Pad Set ${i + 1}`, sku: 'BRK-PAD-00001', oem: '8980066870',
  category: 'Brakes', stock: 10, quantity: 50 - (i % 40), revenue: 1000 + i, ...o
}));
const slow = (n, o = {}) => Array.from({ length: n }, (_, i) => ({
  sku: `FLT-${i}`, name: `Oil Filter ${i}`, oem: '15208-65F0A', category: `Cat ${i % 5}`, stock: 5, price: 300, daysSinceLastSale: i % 3 ? 120 : null, ...o
}));
const sales = (n, o = {}) => Array.from({ length: n }, (_, i) => ({
  transactionDate: day, status: ['COMPLETED', 'PENDING', 'CANCELLED'][i % 3], paymentMethod: ['CASH', 'GCASH', 'CARD'][i % 3],
  total: 1000 + i, subtotal: 900, taxAmount: 108, discount: 5, items: [{ quantity: 2 }], ...o
}));

const hostileSupplier = { name: `${LONG} ${WORD}`, contactPerson: LONG, address: LONG, phone: '0917-000-0000-0917-000-0000', email: `${WORD}@${WORD}.example`, paymentTerms: LONG };

const R = []; // [report, case, fn]
const add = (rep, c, fn) => R.push([rep, c, fn]);
const inv = (t, fmt = money) => () => buildInvoicePdf(t, { formatCurrency: fmt });
const bigItems = items(3, { price: 99999999.99, quantity: 9999, unitPrice: 99999999.99, subtotal: 99999999.99 * 9999 });

// invoice
add('invoice', 'baseline', inv(tx()));
add('invoice', 'baseline-realcall-peso', inv(tx(), pesoIntl)); // real call sites pass formatBaseCurrency (Intl, emits the peso sign)
add('invoice', 'long-names', inv(tx({ customerName: `${LONG} ${WORD}`, items: items(3, { name: `${LONG} ${WORD}` }) })));
add('invoice', 'long-ids', inv(tx({ invoiceNumber: 'INV-2026-000123-ABCDEFGHIJKLMNOP', items: items(3, { sku: LONGID }) })));
add('invoice', 'big-money', inv(tx({ items: bigItems, subtotal: 3e12, taxAmount: 3.6e11, discount: 99999999.99, total: 3.36e12 })));
add('invoice', 'many-rows', inv(tx({ items: items(160) })));
add('invoice', 'empty', inv(tx({ items: [] })));
add('invoice', 'minimal-nulls', inv({ items: [item(1)], subtotal: null, taxAmount: null, total: null }));
add('invoice', 'charset', inv(tx({ customerName: CHARSET, paymentMethod: 'CHEQUE', chequeNumber: 'CHQ-1', chequeBank: CHARSET, items: items(2, { name: CHARSET }) }), pesoIntl));
add('invoice', 'cheque-long', inv(tx({ paymentMethod: 'CHEQUE', chequeNumber: LONGID, chequeBank: LONG })));

// purchase order
add('po', 'baseline', () => buildPurchaseOrderPdf(po()));
add('po', 'long-names', () => buildPurchaseOrderPdf(po({ supplier: hostileSupplier, notes: NOTE, createdBy: LONG, items: items(3, { name: `${LONG} ${WORD}` }) })));
add('po', 'long-ids', () => buildPurchaseOrderPdf(po({ poNumber: 'PO-2026-0001-ABCDEFGHIJKLMNOP', sourceRfq: 'RFQ-2026-0001-ABCDEFGHIJKLMNOP', status: 'PARTIALLY_RECEIVED_PENDING', items: items(3, { sku: LONGID, part: { oem: LONGID } }) })));
add('po', 'big-money', () => buildPurchaseOrderPdf(po({ items: bigItems, totalAmount: 3e12 })));
add('po', 'many-rows', () => buildPurchaseOrderPdf(po({ items: items(160) })));
add('po', 'empty', () => buildPurchaseOrderPdf(po({ items: [], totalAmount: 0 })));
add('po', 'minimal-nulls', () => buildPurchaseOrderPdf({ items: [{ quantity: 1, unitPrice: 5, subtotal: 5 }] }));
add('po', 'charset', () => buildPurchaseOrderPdf(po({ supplier: { ...hostileSupplier, name: CHARSET, address: CHARSET }, notes: CHARSET, items: items(2, { name: CHARSET }) })));

// rfq
add('rfq', 'baseline', () => buildRfqPdf(po()));
add('rfq', 'long-names', () => buildRfqPdf(po({ supplier: hostileSupplier, items: items(3, { name: `${LONG} ${WORD}` }) })));
add('rfq', 'long-ids', () => buildRfqPdf(po({ poNumber: 'RFQ-2026-0001-ABCDEFGHIJKLMNOP', items: items(3, { sku: LONGID }) })));
add('rfq', 'many-rows', () => buildRfqPdf(po({ items: items(160) })));
add('rfq', 'empty', () => buildRfqPdf(po({ items: [] })));
add('rfq', 'minimal-nulls', () => buildRfqPdf({ items: [{ quantity: 1 }] }));
add('rfq', 'charset', () => buildRfqPdf(po({ supplier: { name: CHARSET, email: CHARSET }, items: items(2, { name: CHARSET }) })));

// sales summary
const ss = (t, fmt = money) => () => buildSalesSummaryPdf(t, { selectedDate: day, formatCurrency: fmt });
add('sales-summary', 'baseline', ss(sales(12)));
add('sales-summary', 'big-money', ss(sales(5, { total: 99999999.99, subtotal: 99999999.99, taxAmount: 99999999.99, discount: 99999999.99, items: [{ quantity: 9999 }] })));
add('sales-summary', 'many-rows', ss(sales(500)));
add('sales-summary', 'empty', ss([]));
add('sales-summary', 'minimal-nulls', ss([{ transactionDate: day }]));
add('sales-summary', 'charset-status', ss(sales(4, { status: 'Niño “Ready” \u{1F600}', paymentMethod: 'ÑÑ' })));
add('sales-summary', 'peso-formatter', ss(sales(5), pesoIntl));

// best selling
const bs = (r) => () => buildBestSellingPartsPdf(r, { dateRange: range });
add('best-selling', 'baseline', bs(ranked(12)));
add('best-selling', 'long-names', bs(ranked(4, { name: `${LONG} ${WORD}`, category: LONG })));
add('best-selling', 'long-ids', bs(ranked(4, { sku: LONGID, oem: LONGID })));
add('best-selling', 'big-money', bs(ranked(4, { revenue: 99999999.99, quantity: 9999, stock: 9999 })));
add('best-selling', 'many-rows', bs(ranked(200)));
add('best-selling', 'empty', bs([]));
add('best-selling', 'one-row-nulls', bs([{ rank: 1, quantity: 1, revenue: 1 }]));
add('best-selling', 'charset', bs(ranked(3, { name: CHARSET, category: CHARSET })));

// slow moving
const sm = (r, fmt = money) => () => buildSlowMovingStockPdf(r, { dateRange: range, formatCurrency: fmt });
add('slow-moving', 'baseline', sm(slow(12)));
add('slow-moving', 'long-names', sm(slow(4, { name: `${LONG} ${WORD}`, category: LONG })));
add('slow-moving', 'long-ids', sm(slow(4, { sku: LONGID, oem: LONGID })));
add('slow-moving', 'big-money', sm(slow(4, { price: 99999999.99, stock: 9999 })));
add('slow-moving', 'many-rows', sm(slow(200)));
add('slow-moving', 'empty', sm([]));
add('slow-moving', 'one-row-nulls', sm([{ stock: 1 }]));
add('slow-moving', 'charset', sm(slow(3, { name: CHARSET, category: CHARSET })));
add('slow-moving', 'many-categories', sm(Array.from({ length: 60 }, (_, i) => ({ ...slow(1)[0], category: `Category number ${i}`, sku: `S${i}` }))));

describe('pdf stress render', () => {
  it('renders every case', () => {
    fs.mkdirSync(OUT, { recursive: true });
    for (const [rep, c, fn] of R) {
      currentName = `${rep}-${c}`;
      try { fn(); } catch (e) { failures.push(`${currentName}: ${e.message}`); }
    }
    // multi-page cases: also dump page 2, middle, last as <name>-pN.pdf so each can be viewed
    for (const [rep, c, fn] of R) {
      currentName = `${rep}-${c}`;
      const n = pages[currentName] || 1;
      for (const p of new Set([2, Math.ceil(n / 2), n])) if (n > 1 && p > 1) { pick = p; try { fn(); } catch { /* already recorded */ } }
      pick = 0;
    }
    console.log(JSON.stringify(pages));
    fs.writeFileSync(path.join(OUT, 'failures.txt'), failures.join('\n'));
    console.log(`rendered ${R.length - failures.length}/${R.length}; failures:\n${failures.join('\n')}`);
  });
});
