// frontend/src/utils/invoicePdf.js
// Report 01 — Sales Invoice (docs/reports/01-sales-invoice.md), open style.
import {
  jsPDF, safe, emptyRow, masthead, paginate, sectionLabel, formatDateTime, openTable, totalRow, qty, ensureSpace, MARGIN
} from './pdf/reportPdfKit';

function paymentLines(tx, formatCurrency) {
  const lines = [];
  if (tx.paymentMethod) lines.push(`Payment Method : ${safe(String(tx.paymentMethod).replace(/_/g, ' '), 30)}`);
  if (tx.paymentMethod === 'CASH' && tx.amountTendered != null) {
    lines.push(`Tendered : ${formatCurrency(tx.amountTendered)}   Change : ${formatCurrency(tx.changeGiven || 0)}`);
  }
  if (tx.paymentMethod === 'CHEQUE' && tx.chequeNumber) {
    const bank = safe(tx.chequeBank, 60);
    lines.push(`Cheque No : ${safe(tx.chequeNumber, 30)}${bank ? ` — ${bank}` : ''}`);
  }
  if (tx.paymentMethod === 'GCASH' && safe(tx.gcashReference, 30)) lines.push(`GCash Ref : ${safe(tx.gcashReference, 30)}`);
  return lines.map((l) => safe(l));
}

export function buildInvoicePdf(tx, { formatCurrency, duplicate = false }) {
  const doc = new jsPDF();
  const title = duplicate ? 'SALES INVOICE (DUPLICATE)' : 'SALES INVOICE';
  const dateLine = `Date : ${formatDateTime(tx.transactionDate) || '—'}`;

  masthead(doc, {
    title,
    // Never invent a number: the server assigns every invoice number.
    meta: [`Invoice No : ${safe(tx.invoiceNumber, 40) || '—'}`, dateLine]
  });

  // A blank field is skipped, never printed as a dangling "Label :".
  const billTo = [['Customer Name', safe(tx.customerName, 80)], ['Contact Phone', safe(tx.customerContact, 30)]]
    .filter(([, v]) => v);
  if (billTo.length) sectionLabel(doc, 'Bill To', MARGIN, 44);
  billTo.forEach(([label, v], i) => doc.text(`${label} : ${v}`, MARGIN, 50 + i * 5));

  const items = tx.items || [];
  const lineSum = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const finalY = openTable(doc, {
    startY: billTo.length ? 56 + billTo.length * 5 : 44,
    columns: [
      { head: '#', align: 'right', mono: true, width: 11 },
      { head: 'SKU', mono: true, width: 28 },
      { head: 'PART DESCRIPTION' },
      // money widths fit "-PHP 99,999,999.99" on one line (courier 8.5pt)
      { head: 'UNIT\nPRICE', align: 'right', mono: true, width: 35 },
      { head: 'QTY', align: 'right', mono: true, width: 13 },
      { head: 'AMOUNT', align: 'right', mono: true, width: 37 }
    ],
    body: items.length ? items.map((item, i) => [
      i + 1,
      safe(item.sku, 40) || '—',
      safe(item.name, 120),
      formatCurrency(item.price),
      qty(item.quantity),
      formatCurrency(item.price * item.quantity)
    ]) : [emptyRow(6, 'No items on this invoice.')],
    // an invoice with no lines has no meaningful totals (discount alone would print a negative net)
    // Missing (null) totals fall back to the line sum, like the PO; a saved 0 is kept.
    // VAT has no fallback: its basis differs by sales channel, so it prints a dash.
    foot: !items.length ? [] : [
      totalRow(5, 'Subtotal (VATable)', formatCurrency(tx.subtotal ?? lineSum), 'single'),
      totalRow(5, 'Less: Discount', `-${formatCurrency(tx.discount || 0)}`),
      totalRow(5, 'VAT (12%)', tx.taxAmount == null ? '—' : formatCurrency(tx.taxAmount)),
      totalRow(5, 'NET TOTAL', formatCurrency(tx.total ?? lineSum - (tx.discount || 0)), 'double', true)
    ]
  });

  const lines = paymentLines(tx, formatCurrency);
  if (lines.length) {
    const y = ensureSpace(doc, finalY + 10, 8 + lines.length * 5);
    sectionLabel(doc, 'Payment', MARGIN, y);
    lines.forEach((line, i) => doc.text(line, MARGIN, y + 6 + i * 5));
  }

  paginate(doc, {
    title, dateLine, abbrev: ['QTY'],
    notes: 'Thank you for your business! Exchange is only valid within 7 days with this sales invoice.'
  });
  doc.save(`Invoice_${safe(tx.invoiceNumber, 50)}.pdf`);
}
