import { beforeEach, describe, expect, it, vi } from 'vitest';

const outputs = [];
vi.mock('jspdf', async (importOriginal) => {
  const mod = await importOriginal();
  class CapturingPdf extends mod.jsPDF {
    constructor(...args) {
      super(...args);
      this.save = () => { outputs.push(this); };
      this.texts = [];
      const text = this.text;
      this.text = (t, x, y, ...rest) => {
        this.texts.push({ s: [t].flat().map(String), x, y, page: this.getCurrentPageInfo().pageNumber });
        return text.call(this, t, x, y, ...rest);
      };
    }
  }
  return { ...mod, jsPDF: CapturingPdf };
});

const { buildPurchaseOrderPdf } = await import('../purchaseOrderPdf');

const item = (o = {}) => ({ sku: 'BRK-PAD-00001', name: 'Brake Pad Set', quantity: 2, unitPrice: 850, subtotal: 1700, part: { oem: '8980066870' }, ...o });
const base = (o = {}) => ({ poNumber: 'PO-1', status: 'CONFIRMED', supplier: { name: 'Acme' }, totalAmount: 1700, items: [item()], ...o });
const lines = (doc) => doc.texts.flatMap((t) => t.s);
const build = (po) => { buildPurchaseOrderPdf(po); return outputs[0]; };

describe('purchase order pdf', () => {
  beforeEach(() => { outputs.length = 0; });

  it('stacks SKU and OEM in one cell and gives description >= 50mm', () => {
    const doc = build(base());
    const cols = doc.lastAutoTable.columns;
    expect(cols).toHaveLength(6);
    const cell = doc.lastAutoTable.body[0].cells[1];
    expect(cell.text).toEqual(['BRK-PAD-00001', '8980066870']);
    expect(cols[2].width).toBeGreaterThanOrEqual(50);
    const total = cols.reduce((s, c) => s + c.width, 0);
    expect(total).toBeLessThanOrEqual(210 - 28 + 0.01);
  });

  it('shows only the SKU when OEM is missing', () => {
    const doc = build(base({ items: [item({ part: null })] }));
    expect(doc.lastAutoTable.body[0].cells[1].text).toEqual(['BRK-PAD-00001']);
  });

  it('omits labels whose value is blank', () => {
    const doc = build(base({ notes: '', createdBy: null, supplier: { name: 'Acme', contactPerson: ' ', phone: null, email: '', paymentTerms: null } }));
    const all = lines(doc).join('|');
    ['Attn :', 'Tel :', 'Email :', 'Payment Terms :', 'Notes :', 'Prepared by :', 'Source RFQ :'].forEach((l) => expect(all).not.toContain(l));
  });

  it('prints labels when values are present', () => {
    const doc = build(base({ notes: 'Rush', createdBy: 'Ana', supplier: { name: 'Acme', contactPerson: 'Bo', phone: '1', email: 'a@b.c', paymentTerms: 'Net 30' } }));
    const all = lines(doc).join('|');
    ['Attn : Bo', 'Tel : 1', 'Email : a@b.c', 'Payment Terms : Net 30', 'Notes : Rush', 'Prepared by : Ana'].forEach((l) => expect(all).toContain(l));
  });

  it('falls back to the sum of line amounts when totalAmount is missing, but honours 0', () => {
    const items = [item(), item({ quantity: 3, unitPrice: 100, subtotal: undefined })];
    const doc = build(base({ totalAmount: undefined, items }));
    expect(doc.lastAutoTable.foot[0].cells[5].text.join('')).toContain('2,000.00');
    outputs.length = 0;
    const doc0 = build(base({ totalAmount: 0, items: [] }));
    expect(doc0.lastAutoTable.foot[0].cells[5].text.join('')).toContain('0.00');
  });

  it('wraps long supplier lines within the left half of the page', () => {
    const addr = 'Unit 12 Very Long Industrial Compound Street Barangay Something Far Away Tarlac City Province';
    const doc = build(base({ supplier: { name: 'Acme', address: addr } }));
    const t = doc.texts.find((x) => x.s.join(' ').includes('Unit 12'));
    expect(t.s.length).toBeGreaterThan(1);
    t.s.forEach((l) => expect(doc.getTextWidth(l)).toBeLessThanOrEqual(100));
  });
});
