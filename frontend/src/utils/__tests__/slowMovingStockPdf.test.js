import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Captures the saved document and its filename so the real content stream and
// file name can be asserted without touching the filesystem.
const saved = [];
vi.mock('jspdf', async (importOriginal) => {
  const mod = await importOriginal();
  class CapturingPdf extends mod.jsPDF {
    constructor(...args) {
      super(...args);
      this.save = (filename) => { saved.push({ doc: this, filename }); };
    }
  }
  return { ...mod, jsPDF: CapturingPdf };
});

const { buildSlowMovingStockPdf } = await import('../slowMovingStockPdf');
const { lastSaleText, lastSaleSeverity, oldSaleThreshold, OLD_SALE_DAYS, NEVER_SOLD_LABEL } = await import('../slowMovingLabels');

const range = { start: '2026-10-11', end: '2026-11-10' };
const items = [
  { name: 'Radiator Cap', sku: 'COO-CAP-00001', category: 'Cooling', stock: 10, price: 100, unitsSold: 0, daysSinceLastSale: null },
  { name: 'Radiator Hose', sku: 'COO-HOS-00002', category: 'Cooling', stock: 2, price: 250.5, unitsSold: 0, daysSinceLastSale: 40 },
  { name: 'Mystery Part', sku: 'ACC-MYS-00003', category: 'Accessories', stock: 5, unitsSold: 0, daysSinceLastSale: 0 }
];

const contentOf = () => saved[0].doc.output();

describe('buildSlowMovingStockPdf', () => {
  beforeEach(() => { saved.length = 0; });
  afterEach(() => { vi.useRealTimers(); });

  it('dates the filename with the local (Manila) calendar day, not the UTC day', () => {
    vi.useFakeTimers();
    // 07:30 in Manila is still the previous day in UTC.
    vi.setSystemTime(new Date('2026-11-27T07:30:00+08:00'));
    buildSlowMovingStockPdf(items, { dateRange: range });
    expect(saved[0].filename).toBe('Slow_Moving_Stock_Report_2026-11-27.pdf');
  });

  it('replaces the always-zero Units Sold column with Stock Value', () => {
    buildSlowMovingStockPdf(items, { dateRange: range });
    const out = contentOf();
    expect(out).not.toMatch(/UNITS/);
    expect(out).toMatch(/STOCK/);
    expect(out).toMatch(/VALUE/);
  });

  it('prints per-part stock value and group subtotals', () => {
    buildSlowMovingStockPdf(items, { dateRange: range });
    const out = contentOf();
    expect(out).toContain('PHP 1,000.00'); // 10 x 100
    expect(out).toContain('PHP 501.00');   // 2 x 250.50
    expect(out).toContain('PHP 1,501.00'); // Cooling subtotal
  });

  it('prints the capital-tied-up total and counts parts without a cost', () => {
    buildSlowMovingStockPdf(items, { dateRange: range });
    const out = contentOf();
    expect(out).toMatch(/capital tied up/i);
    expect(out).toMatch(/1 without cost, not counted/);
  });

  it('formats money with the supplied formatter so totals match the display currency', () => {
    buildSlowMovingStockPdf(items, { dateRange: range, formatCurrency: (v) => `USD ${v}` });
    const out = contentOf();
    expect(out).toContain('USD 1000');
    expect(out).toContain('USD 1501');
    expect(out).not.toContain('PHP');
  });

  it('shows the same em dash as the screen for a missing cost or SKU, not N/A', () => {
    buildSlowMovingStockPdf(
      [{ name: 'Bare Part', category: 'Misc', stock: 2, daysSinceLastSale: 10 }],
      { dateRange: range }
    );
    const out = contentOf();
    expect(out).toContain('(\u0097) Tj'); // WinAnsi em dash
    expect(out).not.toContain('(N/A) Tj');
  });

  it('uses the same last-sale wording as the screen', () => {
    buildSlowMovingStockPdf(items, { dateRange: range });
    const out = contentOf();
    expect(NEVER_SOLD_LABEL).toBe('Never sold');
    expect(out).toContain(`(${NEVER_SOLD_LABEL}) Tj`);
    expect(out).toContain(`(${lastSaleText(40)}) Tj`);
    expect(out).toContain(`(${lastSaleText(0)}) Tj`);
  });
});

describe('buildSlowMovingStockPdf layout', () => {
  beforeEach(() => { saved.length = 0; });
  const bodyRows = () => saved[0].doc.lastAutoTable.body;
  const lines = (row, col) => row.cells[col].text.filter(Boolean);

  it('keeps LAST SALE on one line for aged rows', () => {
    buildSlowMovingStockPdf(
      [{ name: 'Old Part', sku: 'A-1', category: 'Misc', stock: 1, price: 1, daysSinceLastSale: 120 }],
      { dateRange: range }
    );
    const row = bodyRows()[0];
    expect(row.cells[6].text).toEqual(['120 days ago']);
  });

  it('keeps PHP 99,999,999.99 on one line in the money columns', () => {
    buildSlowMovingStockPdf(
      [{ name: 'Gold Part', sku: 'A-1', category: 'Misc', stock: 1, price: 99999999.99, daysSinceLastSale: 5 }],
      { dateRange: range }
    );
    const { body, foot } = saved[0].doc.lastAutoTable;
    [body[0], body[1], foot[0]].forEach((row) => {
      const cell = row.cells[5];
      expect(cell.text).toEqual(['PHP 99,999,999.99']);
    });
    expect(foot[0].cells[5].text).toHaveLength(1);
  });

  it('formats quantities with thousands separators in rows and totals', () => {
    buildSlowMovingStockPdf(
      [
        { name: 'A', sku: 'A-1', category: 'Misc', stock: 1000, price: 1, daysSinceLastSale: 5 },
        { name: 'B', sku: 'A-2', category: 'Misc', stock: 38996, price: 1, daysSinceLastSale: 5 }
      ],
      { dateRange: range }
    );
    const { body, foot } = saved[0].doc.lastAutoTable;
    expect(body[0].cells[4].text).toEqual(['1,000']);
    expect(body[1].cells[4].text).toEqual(['38,996']);
    expect(body[2].cells[4].text).toEqual(['39,996']); // subtotal
    expect(foot[0].cells[4].text).toEqual(['39,996']);
  });

  it('repeats the category on the first row of every continuation page', () => {
    const many = Array.from({ length: 120 }, (_, i) => ({
      name: `Part ${i}`, sku: `S-${i}`, category: 'Cooling', stock: 3, price: 10, daysSinceLastSale: 40
    }));
    buildSlowMovingStockPdf(many, { dateRange: range });
    const rows = bodyRows();
    expect(saved[0].doc.getNumberOfPages()).toBeGreaterThan(1);
    const starts = rows.filter((r, i) => i > 0 && r.cells[0].y < rows[i - 1].cells[0].y && !r.cells[0].text.join('').includes('SUBTOTAL'));
    expect(starts.length).toBeGreaterThan(0);
    starts.forEach((r) => expect(lines(r, 0)).toEqual(['Cooling']));
    // mid-page rows of the same group stay blank
    expect(lines(rows[1], 0)).toEqual([]);
  });
});

describe('lastSaleText', () => {
  it('reads Never sold, Today, and N days ago', () => {
    expect(lastSaleText(null)).toBe('Never sold');
    expect(lastSaleText(undefined)).toBe('Never sold');
    expect(lastSaleText(0)).toBe('Today');
    expect(lastSaleText(40)).toBe('40 days ago');
  });
});

describe('lastSaleSeverity', () => {
  it('flags never-sold, very old and recent stock', () => {
    expect(lastSaleSeverity(null)).toBe('never');
    expect(lastSaleSeverity(undefined)).toBe('never');
    expect(lastSaleSeverity(OLD_SALE_DAYS)).toBe('old');
    expect(lastSaleSeverity(OLD_SALE_DAYS - 1)).toBe('recent');
    expect(lastSaleSeverity(0)).toBe('recent');
  });

  it('takes a threshold so long look-back windows are not all flagged', () => {
    expect(lastSaleSeverity(120, 180)).toBe('recent');
    expect(lastSaleSeverity(180, 180)).toBe('old');
    expect(lastSaleSeverity(null, 180)).toBe('never');
  });
});

describe('oldSaleThreshold', () => {
  it('is at least OLD_SALE_DAYS and at least twice the look-back window', () => {
    expect(oldSaleThreshold(30)).toBe(OLD_SALE_DAYS);
    expect(oldSaleThreshold(60)).toBe(120);
    expect(oldSaleThreshold(90)).toBe(180);
    expect(oldSaleThreshold(182)).toBe(364);
    expect(oldSaleThreshold(undefined)).toBe(OLD_SALE_DAYS);
  });
});
