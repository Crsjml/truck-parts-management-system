// frontend/src/utils/salesSummaryPdf.js
// Report 04 — Sales Summary (docs/reports/04-sales-summary.md), open style.
// Recomputes through the SAME salesAnalytics.js helpers DailySalesSummary.jsx
// uses on screen (computeKpis, dayPaymentMix, orderStatusBreakdown) so the
// exported figures can never drift from what's displayed for the selected day.
import {
  jsPDF, safe, masthead, paginate, sectionLabel, openTable, ensureSpace, totalCell, fmtQty,
  formatMoney, formatDate, formatDateTime, INK, INK_2, RULE, MARGIN
} from './pdf/reportPdfKit';
import { inRange, isRevenueTransaction, computeKpis, orderStatusBreakdown, dayPaymentMix } from './salesAnalytics';

const HALF_SPLIT = 110; // x where the right-hand table column starts

function dayBounds(selectedDate) {
  const start = new Date(selectedDate);
  start.setHours(0, 0, 0, 0);
  const end = new Date(selectedDate);
  end.setHours(23, 59, 59, 999);
  const prevStart = new Date(start.getTime() - 864e5);
  const prevEnd = new Date(end.getTime() - 864e5);
  return { start, end, prevStart, prevEnd };
}

// normalizeOrderStatus labels known enums; others arrive raw (PENDING,
// PARTIALLY_RECEIVED) and are title-cased to match.
function statusLabel(name) {
  const s = safe(name, 40);
  return s === s.toUpperCase() ? s.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : s;
}

function sumUnits(transactions) {
  return transactions.reduce((sum, t) => sum + (t.items || []).reduce((s, i) => s + (i.quantity || 0), 0), 0);
}

function deltaText(delta) {
  if (delta === null || delta === undefined) return 'N/A vs prev';
  return `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}% vs prev`;
}

// KPI strip — open figures, no boxes, closed by one rule.
function kpiStrip(doc, kpis, y) {
  const width = doc.internal.pageSize.getWidth() - MARGIN * 2;
  const colW = width / kpis.length;
  kpis.forEach(([name, value, delta], i) => {
    const x = MARGIN + i * colW;
    doc.setFont('Helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(INK_2);
    doc.text(name, x, y);
    doc.setFont('Courier', 'bold'); doc.setFontSize(12); doc.setTextColor(INK);
    doc.text(safe(value), x, y + 7);
    doc.setFont('Helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(INK_2);
    doc.text(delta, x, y + 12);
  });
  doc.setDrawColor(RULE);
  doc.line(MARGIN, y + 16, MARGIN + width, y + 16);
  doc.setTextColor(INK);
  doc.setFontSize(9);
}

function summarize(transactions, selectedDate) {
  const { start, end, prevStart, prevEnd } = dayBounds(selectedDate);
  const salesTx = transactions.filter(isRevenueTransaction);
  const dayTx = inRange(salesTx, start, end);
  const prevDayTx = inRange(salesTx, prevStart, prevEnd);
  const kpis = computeKpis(dayTx, prevDayTx);
  const curUnits = sumUnits(dayTx);
  const prevUnits = sumUnits(prevDayTx);
  const discounts = dayTx.reduce((sum, t) => sum + (t.discount || 0), 0);
  return {
    start,
    kpis,
    curUnits,
    unitsDelta: prevUnits === 0 ? null : ((curUnits - prevUnits) / prevUnits) * 100,
    discounts,
    netSales: kpis.revenue - discounts,
    vatableSales: dayTx.reduce((sum, t) => sum + (t.subtotal || 0), 0),
    vatAmount: dayTx.reduce((sum, t) => sum + (t.taxAmount || 0), 0),
    paymentMix: dayPaymentMix(transactions, { start, end }),
    orderStatuses: orderStatusBreakdown(transactions, { start, end })
  };
}

function financialTable(doc, s, formatCurrency) {
  const lines = [
    ['Gross Sales', formatCurrency(s.kpis.revenue)],
    ['Less: Discounts', `-${formatCurrency(s.discounts)}`],
    [{ content: 'Net Sales', bold: true }, totalCell(formatCurrency(s.netSales), 'single', true)],
    ['VATable (net of VAT)', formatCurrency(s.vatableSales)],
    ['Output VAT (12%)', formatCurrency(s.vatAmount)]
  ];
  sectionLabel(doc, 'Financial Breakdown', MARGIN, 70);
  return openTable(doc, {
    startY: 72, rowRules: false, margin: { right: HALF_SPLIT },
    columns: [{ head: 'ITEM' }, { head: 'AMOUNT', align: 'right', mono: true }],
    body: lines
  });
}

function mixTables(doc, s, startY, formatCurrency) {
  sectionLabel(doc, 'Payment Mix', MARGIN, startY - 2);
  const payY = openTable(doc, {
    startY, margin: { right: HALF_SPLIT },
    columns: [{ head: 'PAYMENT\nMETHOD' }, { head: 'AMOUNT', align: 'right', mono: true }, { head: 'SHARE', align: 'right', mono: true, width: 18 }],
    body: s.paymentMix.length
      ? s.paymentMix.map((m) => [safe(m.label, 40), formatCurrency(m.amount), `${m.percentage.toFixed(1)}%`])
      : [['No payment data', '', '']],
    // no payments: 100.0% over nothing would mislead, so the TOTAL row is omitted
    foot: s.paymentMix.length
      ? [[{ content: 'TOTAL', bold: true }, totalCell(formatCurrency(s.kpis.revenue), 'double', true), totalCell('100.0%', 'double', true)]]
      : []
  });
  sectionLabel(doc, 'Order Status', HALF_SPLIT, startY - 2);
  const statusTotal = s.orderStatuses.reduce((sum, o) => sum + (o.count || 0), 0);
  openTable(doc, {
    startY, margin: { left: HALF_SPLIT },
    columns: [{ head: 'ORDER\nSTATUS' }, { head: 'COUNT', align: 'right', mono: true, width: 20 }],
    body: s.orderStatuses.length ? s.orderStatuses.map((o) => [statusLabel(o.name), fmtQty(o.count)]) : [['No orders', '']],
    foot: [[{ content: 'TOTAL', bold: true }, totalCell(statusTotal.toLocaleString('en-US'), 'double', true)]]
  });
  return Math.max(payY, doc.lastAutoTable.finalY);
}

export function buildSalesSummaryPdf(transactions, { selectedDate, formatCurrency = formatMoney }) {
  const s = summarize(transactions, selectedDate);
  const dateLine = `Date : ${formatDate(s.start)}`;
  const doc = new jsPDF();

  masthead(doc, { title: 'SALES SUMMARY', meta: [dateLine, `Generated : ${formatDateTime(new Date())}`] });
  kpiStrip(doc, [
    ['GROSS SALES', formatCurrency(s.kpis.revenue), deltaText(s.kpis.deltas?.revenue)],
    ['TRANSACTIONS', s.kpis.invoices.toLocaleString('en-US'), deltaText(s.kpis.deltas?.invoices)],
    ['UNITS SOLD', s.curUnits.toLocaleString('en-US'), deltaText(s.unitsDelta)]
  ], 44);

  const finY = financialTable(doc, s, formatCurrency);
  const endY = mixTables(doc, s, finY + 10, formatCurrency);
  doc.setFont('Helvetica', 'italic'); doc.setFontSize(7.5); doc.setTextColor(INK_2);
  doc.text('Deltas compare against the previous day.', MARGIN, ensureSpace(doc, endY + 10, 4));
  doc.setTextColor(INK);

  paginate(doc, { title: 'SALES SUMMARY', dateLine });
  doc.save(`Sales_Summary_${formatDate(s.start).replace(/\//g, '-')}.pdf`);
}
