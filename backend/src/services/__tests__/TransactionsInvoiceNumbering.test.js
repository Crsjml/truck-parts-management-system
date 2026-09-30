import { beforeEach, describe, expect, it, vi } from 'vitest';

// In-memory stand-in for the DB: enforces @unique on invoiceNumber like Postgres would.
const invoices = new Map();

vi.mock('../../repositories/TransactionsRepository.js', () => ({
  default: {
    executeTransaction: async (callback) => callback(fakeTx)
  }
}));
vi.mock('../../config/prisma.js', () => ({ prisma: {} }));

const parts = { 'part-1': { id: 'part-1', sku: 'BRK-PAD-00001', name: 'Pad', stock: 100, reservedStock: 0 } };

const fakeTx = {
  transaction: {
    findUnique: vi.fn().mockResolvedValue(null),
    // nextInvoiceNumber() reads the day's latest number inside the transaction.
    findFirst: vi.fn(async () => {
      await Promise.resolve();
      const latest = [...invoices.keys()].sort().at(-1);
      return latest ? { invoiceNumber: latest } : null;
    }),
    create: vi.fn(async ({ data }) => {
      await Promise.resolve();
      if (invoices.has(data.invoiceNumber)) {
        throw Object.assign(new Error('unique'), { code: 'P2002', meta: { target: ['invoiceNumber'] } });
      }
      invoices.set(data.invoiceNumber, data);
      return { id: `tx-${invoices.size}`, ...data };
    })
  },
  part: {
    findUnique: vi.fn(async ({ where }) => parts[where.id] ?? null),
    update: vi.fn()
  },
  customer: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn() }
};

const transactionsService = (await import('../TransactionsService.js')).default;

const sale = (extra = {}) => ({
  status: 'COMPLETED',
  customerName: 'Walk-in',
  subtotal: 100,
  taxAmount: 12,
  total: 112,
  items: [{ partId: 'part-1', name: 'Pad', quantity: 1, price: 112 }],
  ...extra
});

beforeEach(() => {
  invoices.clear();
  vi.clearAllMocks();
  fakeTx.transaction.findUnique.mockResolvedValue(null);
});

describe('TransactionsService invoice numbering', () => {
  it('generates INV-YYYYMMDD-#### server-side and ignores a client-supplied invoiceNumber', async () => {
    const created = await transactionsService.createTransaction(sale({ invoiceNumber: 'TTP-1234-5678' }));
    expect(created.invoiceNumber).toMatch(/^INV-\d{8}-0001$/);
    expect(created.invoiceNumber).not.toBe('TTP-1234-5678');
  });

  it('gives sequential numbers to consecutive sales', async () => {
    const a = await transactionsService.createTransaction(sale());
    const b = await transactionsService.createTransaction(sale());
    expect(a.invoiceNumber).toMatch(/-0001$/);
    expect(b.invoiceNumber).toMatch(/-0002$/);
  });

  it('never duplicates a number under parallel createTransaction calls', async () => {
    const results = await Promise.all(Array.from({ length: 4 }, () => transactionsService.createTransaction(sale())));
    const numbers = results.map((r) => r.invoiceNumber);
    expect(new Set(numbers).size).toBe(4);
    numbers.forEach((n) => expect(n).toMatch(/^INV-\d{8}-\d{4}$/));
  });

  it('stores the clientRef (salesChannel defaults to POS in the schema)', async () => {
    const created = await transactionsService.createTransaction(sale({ clientRef: 'abc' }));
    expect(created.clientRef).toBe('abc');
  });

  it('snapshots each line SKU from the part at time of sale', async () => {
    await transactionsService.createTransaction(sale());
    const items = fakeTx.transaction.create.mock.calls[0][0].data.items.create;
    expect(items[0]).toMatchObject({ partId: 'part-1', sku: 'BRK-PAD-00001' });
  });

  it('rejects an empty sale before generating a number', async () => {
    await expect(transactionsService.createTransaction(sale({ items: [] }))).rejects.toThrow(/at least one item/);
    expect(fakeTx.transaction.findFirst).not.toHaveBeenCalled();
  });

  it('rejects a sale for an unknown part and creates nothing', async () => {
    await expect(transactionsService.createTransaction(sale({ items: [{ partId: 'nope', name: 'X', quantity: 1, price: 1 }] })))
      .rejects.toThrow(/Part not found/);
    expect(invoices.size).toBe(0);
  });

  it('rejects when available stock is insufficient', async () => {
    await expect(transactionsService.createTransaction(sale({ items: [{ partId: 'part-1', name: 'Pad', quantity: 999, price: 1 }] })))
      .rejects.toThrow(/Insufficient available stock/);
  });
});
