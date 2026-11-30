// frontend/src/utils/slowMovingStockPdf.js
// Report 06 — Slow-Moving Stock (docs/reports/06-slow-moving-stock.md), open
// style with a CONTROL BREAK on category: the category prints once per group,
// each group ends with a subtotal line, and the report footer carries the
// grand total. Renders the same `slowMovingParts()` rows shown on screen by
// SlowMovingStockReport.jsx so the PDF numbers always match the dashboard.
import {
  jsPDF, safe, masthead, paginate, openTable, totalCell, qty, formatDate, formatDateTime, formatMoney, INK, INK_2, MARGIN
} from './pdf/reportPdfKit';
import { toLocalDateKey } from './localDate';
import { lastSaleText, stockValueOf, EM_DASH } from './slowMovingLabels';

const UNCATEGORIZED = 'Uncategorized';

// Parts may carry the category as a string, a related { name } object, or
// a flattened `categoryName` — accept all three.
function categoryName(item) {
  const c = item.category;
  if (c && typeof c === 'object') return c.name;
  return c || item.categoryName;
}

// Group rows by category (alphabetical), keeping the on-screen order inside each group.
export function groupByCategory(items) {
  const groups = new Map();
  items.forEach((item) => {
    const key = safe(categoryName(item), 18) || UNCATEGORIZED;
    groups.set(key, [...(groups.get(key) || []), item]);
  });
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([category, rows]) => ({
      category,
      rows,
      stock: rows.reduce((s, r) => s + (r.stock || 0), 0),
      value: rows.reduce((s, r) => s + (stockValueOf(r) ?? 0), 0)
    }));
}

function stockValueCell(item, formatCurrency) {
  const value = stockValueOf(item);
  return value === null ? EM_DASH : formatCurrency(value);
}

// Quantities with thousands separators; qty() keeps the zero-suppression.
const fmtQty = (n) => {
  const v = qty(n);
  return typeof v === 'number' ? v.toLocaleString('en-US') : v;
};

// Rows after the first carry the category as `repeatLabel` (blank on screen);
// repeatCategory() prints it when such a row opens a continuation page.
function buildBody(groups, formatCurrency) {
  return groups.flatMap(({ category, rows, stock, value }) => {
    const detail = rows.map((item, i) => [
      i === 0 ? { content: category, bold: true } : { content: '', repeatLabel: category },
      safe(item.sku, 40) || EM_DASH,
      safe(item.name, 120),
      safe(item.oem, 40) || EM_DASH,
      fmtQty(item.stock),
      stockValueCell(item, formatCurrency),
      lastSaleText(item.daysSinceLastSale)
    ]);
    const subtotal = [
      { content: `${category} SUBTOTAL  (${rows.length} parts)`, colSpan: 4, styles: { halign: 'right', fontStyle: 'italic' } },
      totalCell(fmtQty(stock), 'single'),
      totalCell(formatCurrency(value), 'single'),
      { content: '' }
    ];
    return [...detail, subtotal];
  });
}

// willDrawCell hook: the first body row drawn on each page re-prints its
// category, so a continuation page never opens with a blank category cell.
function repeatCategory(doc) {
  let lastPage = 0;
  return ({ section, column, cell, pageNumber }) => {
    if (section !== 'body' || column.index !== 0) return;
    if (pageNumber !== lastPage && cell.raw?.repeatLabel) {
      cell.text = [cell.raw.repeatLabel];
      doc.setFont(undefined, 'bold');
    }
    lastPage = pageNumber;
  };
}

export function buildSlowMovingStockPdf(items, { dateRange, formatCurrency = formatMoney }) {
  const doc = new jsPDF();
  const dateLine = `Period : ${formatDate(dateRange.start)} to ${formatDate(dateRange.end)}`;

  masthead(doc, { title: 'SLOW-MOVING STOCK REPORT', meta: [dateLine, `Generated : ${formatDateTime(new Date())}`] });

  doc.setFontSize(8);
  doc.setTextColor(INK_2);
  doc.text('Criteria: parts with stock on hand and 0 units sold during the period. Grouped by category.', MARGIN, 42);
  doc.setTextColor(INK);

  const groups = groupByCategory(items);
  const totalStock = groups.reduce((sum, g) => sum + g.stock, 0);
  const capital = groups.reduce((sum, g) => sum + g.value, 0);
  const missingCost = items.filter((item) => stockValueOf(item) === null).length;
  const partsLabel = `${items.length} ${items.length === 1 ? 'part' : 'parts'}`;
  const summaryLine = `${partsLabel} · ${formatCurrency(capital)} capital tied up`
    + (missingCost > 0 ? ` (${missingCost} without cost, not counted)` : '');
  doc.setFontSize(9);
  doc.text(safe(summaryLine), MARGIN, 47);

  const columns = [
    { head: 'CATEGORY', width: 24 },
    { head: 'SKU', mono: true, width: 28 },
    { head: 'PART NAME' },
    { head: 'OEM/MPN', mono: true, width: 26 },
    { head: 'STOCK\nON HAND', align: 'right', mono: true, width: 19 },
    // 'PHP 99,999,999.99' = 17 mono chars at ~1.8mm + 4mm padding
    { head: 'STOCK\nVALUE', align: 'right', mono: true, width: 36 },
    // '120 days ago' on one line
    { head: 'LAST\nSALE', align: 'right', width: 25 }
  ];
  const foot = [[
    { content: `GRAND TOTAL  (${items.length} idle parts)`, colSpan: 4, styles: { halign: 'right' }, bold: true },
    totalCell(fmtQty(totalStock), 'double', true),
    totalCell(formatCurrency(capital), 'double', true),
    { content: '' }
  ]];
  openTable(doc, {
    startY: 51,
    columns,
    body: groups.length ? buildBody(groups, formatCurrency) : [[{ content: 'No slow-moving parts for this period.', colSpan: 7 }]],
    foot,
    willDrawCell: repeatCategory(doc)
  });

  paginate(doc, {
    title: 'SLOW-MOVING STOCK REPORT', dateLine, abbrev: ['OEM'],
    notes: 'STOCK VALUE = stock on hand x unit cost. Parts without a cost show a dash and are not counted in totals.'
  });

  const filenameDate = toLocalDateKey(new Date());
  doc.save(`Slow_Moving_Stock_Report_${filenameDate}.pdf`);
}
