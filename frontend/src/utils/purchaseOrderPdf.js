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
  lines.filter(Boolean).forEach((line) => {
    const parts = doc.splitTextToSize(line, maxW);
    doc.text(parts, x, y);
    y += LINE_H + (parts.length - 1) * WRAP_H;
  });
  return y;
}

// "Label : value", or '' (skipped by flow/callers) when the value is blank.
const labeled = (label, value) => (value?.trim() ? `${label} : ${value.trim()}` : '');

function partyBlocks(doc, po) {
  const sup = po.supplier;
  sectionLabel(doc, 'Supplier (Vendor)', MARGIN, 44);
  sectionLabel(doc, 'Deliver To', 120, 44);
  const left = flow(doc, [
    safe(sup?.name, 120) || 'N/A',
    labeled('Attn', safe(sup?.contactPerson, 80)),
    safe(sup?.address, 150),
    labeled('Tel', safe(sup?.phone, 40)),
    labeled('Email', safe(sup?.email, 80)),
    labeled('Payment Terms', safe(sup?.paymentTerms, 80))
  ], MARGIN, 100);
  const right = flow(doc, [
    'Tarlac Truck Parts', 'Tarlac City, Philippines',
    labeled('Expected Delivery', formatDate(po.expectedDeliveryDate)),
    labeled('Source RFQ', safe(po.sourceRfq, 40))
  ], 120, 76);
  return Math.max(left, right);
}

export function buildPurchaseOrderPdf(po) {
  const doc = new jsPDF();
  const dateLine = labeled('Date', formatDate(po.createdAt));
  const items = po.items || [];
  // trust totalAmount; only when absent fall back to the sum of line amounts
  const lineAmount = (i) => Number(i.subtotal ?? (Number(i.quantity) || 0) * (Number(i.unitPrice) || 0)) || 0;
  const total = po.totalAmount ?? items.reduce((sum, i) => sum + lineAmount(i), 0);

  masthead(doc, {
    title: 'PURCHASE ORDER',
    // status is an enum: shown in full, underscores read as spaces
    meta: [labeled('PO No', safe(po.poNumber, 40)), dateLine, labeled('Status', safe(String(po.status ?? '').replace(/_/g, ' '), 40))].filter(Boolean)
  });
  const partiesEnd = partyBlocks(doc, po);

  const finalY = openTable(doc, {
    startY: Math.max(84, partiesEnd + 4),
    columns: [
      { head: '#', align: 'right', mono: true, width: 11 },
      // SKU on line 1, OEM/MPN on line 2; 32mm fits ~15 chars/line, longer IDs wrap
      { head: 'SKU / OEM', mono: true, width: 32 },
      { head: 'DESCRIPTION' },
      { head: 'QTY', align: 'right', mono: true, width: 12 },
      // money widths fit "PHP 99,999,999.99" on one line (courier 8.5pt)
      { head: 'UNIT\nPRICE', align: 'right', mono: true, width: 35 },
      { head: 'AMOUNT', align: 'right', mono: true, width: 35 }
    ],
    body: items.length ? items.map((i, idx) => [
      idx + 1,
      [safe(i.sku, 40) || 'N/A', safe(i.part?.oem, 40)].filter(Boolean).join('\n'),
      safe(i.name, 120),
      qty(i.quantity),
      formatMoney(i.unitPrice),
      formatMoney(lineAmount(i))
    ]) : [emptyRow(6, 'No line items.')],
    foot: [totalRow(5, 'GRAND TOTAL', formatMoney(total), 'double', true)]
  });

  const w = doc.internal.pageSize.getWidth() - MARGIN * 2;
  const notes = safe(po.notes, 300).trim();
  const noteLines = notes ? doc.splitTextToSize(`Notes : ${notes}`, w) : [];
  const noteH = noteLines.length * WRAP_H;
  let y = ensureSpace(doc, finalY + 10, noteH + 14);
  if (noteLines.length) { doc.text(noteLines, MARGIN, y); y += noteH + 8; }
  const prepared = safe(po.createdBy, 60).trim();
  if (prepared) doc.text(doc.splitTextToSize(`Prepared by : ${prepared}`, 100), MARGIN, y);
  doc.text('Authorized Signature : ____________________', 120, y);

  paginate(doc, {
    title: 'PURCHASE ORDER', dateLine, abbrev: ['QTY', 'OEM'],
    notes: 'This purchase order is subject to our standard terms and conditions.'
  });
  doc.save(`${safe(po.poNumber, 50)}.pdf`);
}
