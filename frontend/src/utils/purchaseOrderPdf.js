// frontend/src/utils/purchaseOrderPdf.js
// Report 02 — Purchase Order (docs/reports/02-purchase-order.md), open style.
import {
  jsPDF, safe, emptyRow, masthead, paginate, sectionLabel, formatMoney, formatDate, openTable, totalRow, qty, ensureSpace, MARGIN
} from './pdf/reportPdfKit';

const LINE_H = 5;      // one text line + gap
const WRAP_H = 4.2;    // each extra wrapped line

// Draw lines top-down from y=50, wrapping each to maxW; returns the y after the last line.
function flow(doc, lines, x, maxW) {
  let y = 50;
  lines.forEach((line) => {
    const parts = doc.splitTextToSize(line, maxW);
    if (line) doc.text(parts, x, y);
    y += LINE_H + (parts.length - 1) * WRAP_H;
  });
  return y;
}

function partyBlocks(doc, po) {
  const sup = po.supplier;
  sectionLabel(doc, 'Supplier (Vendor)', MARGIN, 44);
  sectionLabel(doc, 'Deliver To', 120, 44);
  const left = flow(doc, [
    safe(sup?.name, 120) || 'N/A',
    `Attn : ${safe(sup?.contactPerson, 80)}`,
    safe(sup?.address, 150),
    `Tel : ${safe(sup?.phone, 40)}`,
    `Email : ${safe(sup?.email, 80)}`,
    `Payment Terms : ${safe(sup?.paymentTerms, 80)}`
  ], MARGIN, 100);
  const right = flow(doc, [
    'Tarlac Truck Parts', 'Tarlac City, Philippines', '', '',
    `Expected Delivery : ${formatDate(po.expectedDeliveryDate)}`,
    `Source RFQ : ${safe(po.sourceRfq, 40)}`
  ], 120, 76);
  return Math.max(left, right);
}

export function buildPurchaseOrderPdf(po) {
  const doc = new jsPDF();
  const dateLine = `Date : ${formatDate(po.createdAt)}`;
  const items = po.items || [];

  masthead(doc, {
    title: 'PURCHASE ORDER',
    // status is an enum: shown in full, underscores read as spaces
    meta: [`PO No : ${safe(po.poNumber, 40)}`, dateLine, `Status : ${safe(String(po.status ?? '').replace(/_/g, ' '), 40)}`]
  });
  const partiesEnd = partyBlocks(doc, po);

  const finalY = openTable(doc, {
    startY: Math.max(84, partiesEnd + 4),
    columns: [
      { head: '#', align: 'right', mono: true, width: 11 },
      { head: 'SKU', mono: true, width: 28 },
      { head: 'OEM/MPN', mono: true, width: 30 },
      { head: 'DESCRIPTION' },
      { head: 'QTY', align: 'right', mono: true, width: 12 },
      // money widths fit "PHP 99,999,999.99" on one line (courier 8.5pt)
      { head: 'UNIT\nPRICE', align: 'right', mono: true, width: 35 },
      { head: 'AMOUNT', align: 'right', mono: true, width: 35 }
    ],
    body: items.length ? items.map((i, idx) => [
      idx + 1,
      safe(i.sku, 40) || 'N/A',
      safe(i.part?.oem, 40) || 'N/A',
      safe(i.name, 120),
      qty(i.quantity),
      formatMoney(i.unitPrice),
      formatMoney(i.subtotal)
    ]) : [emptyRow(7, 'No line items.')],
    foot: [totalRow(6, 'GRAND TOTAL', formatMoney(po.totalAmount), 'double', true)]
  });

  const w = doc.internal.pageSize.getWidth() - MARGIN * 2;
  const noteLines = doc.splitTextToSize(`Notes : ${safe(po.notes, 300)}`, w);
  const noteH = noteLines.length * WRAP_H;
  const y = ensureSpace(doc, finalY + 10, noteH + 14);
  doc.text(noteLines, MARGIN, y);
  const y2 = y + noteH + 8;
  doc.text(doc.splitTextToSize(`Prepared by : ${safe(po.createdBy, 60)}`, 100), MARGIN, y2);
  doc.text('Authorized Signature : ____________________', 120, y2);

  paginate(doc, {
    title: 'PURCHASE ORDER', dateLine, abbrev: ['QTY', 'OEM'],
    notes: 'This purchase order is subject to our standard terms and conditions.'
  });
  doc.save(`${safe(po.poNumber, 50)}.pdf`);
}
