import { beforeEach, describe, expect, it, vi } from 'vitest';

const executeTransaction = vi.fn();
const findMany = vi.fn();
const prisma = { customer: { findUnique: vi.fn() }, transaction: { findMany: vi.fn() } };

vi.mock('../../repositories/TransactionsRepository.js', () => ({
  default: {
    executeTransaction: (...a) => executeTransaction(...a),
    findMany: (...a) => findMany(...a),
  }
}));
vi.mock('../../config/prisma.js', () => ({ prisma }));

const service = (await import('../TransactionsService.js')).default;

const makeTx = (overrides = {}) => ({
  transaction: { findUnique: vi.fn().mockResolvedValue(null), findFirst: vi.fn().mockResolvedValue(null), create: vi.fn(async ({ data }) => ({ id: 'tx-1', ...data })), update: vi.fn(async ({ data }) => data) },
  part: {
    findUnique: vi.fn().mockResolvedValue({ id: 'p1', sku: 'BRK-PAD-00001', name: 'Pad', stock: 10, reservedStock: 0 }),
    update: vi.fn(),
    updateMany: vi.fn().mockResolvedValue({ count: 1 })
  },
  customer: { findFirst: vi.fn().mockResolvedValue(null), findUnique: vi.fn().mockResolvedValue(null), create: vi.fn(async ({ data }) => data) },
  ...overrides
});

const sale = (extra = {}) => ({
  status: 'COMPLETED',
  customerName: 'Walk-in',
  subtotal: 10,
  taxAmount: 1,
  total: 11,
  items: [{ partId: 'p1', name: 'Pad', quantity: 2, price: 5 }],
  ...extra
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('TransactionsService.createTransaction stock and customers', () => {
  it('deducts stock outright for a completed POS sale and only reserves it otherwise', async () => {
    const tx = makeTx();
    executeTransaction.mockImplementation((cb) => cb(tx));
    await service.createTransaction(sale());
    expect(tx.part.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { stock: { decrement: 2 } } });

    const tx2 = makeTx();
    executeTransaction.mockImplementation((cb) => cb(tx2));
    await service.createTransaction(sale({ status: undefined }));
    expect(tx2.part.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { reservedStock: { increment: 2 } } });
    expect(tx2.transaction.create.mock.calls[0][0].data.status).toBe('ORDER_PLACED');
  });

  it('links the sale to an existing walk-in customer record', async () => {
    const tx = makeTx();
    tx.customer.findFirst.mockResolvedValue({ authId: 'temp-1' });
    executeTransaction.mockImplementation((cb) => cb(tx));
    await service.createTransaction(sale({ customerEmail: 'Buyer@Example.com', customerContact: '555-1234' }));
    expect(tx.transaction.create.mock.calls[0][0].data.userId).toBe('temp-1');
    expect(tx.customer.create).not.toHaveBeenCalled();
  });

  it('creates a walk-in customer, using a placeholder email when the real one is taken by an online account', async () => {
    const tx = makeTx();
    tx.customer.findUnique.mockResolvedValue({ id: 'online' });
    executeTransaction.mockImplementation((cb) => cb(tx));
    await service.createTransaction(sale({ customerEmail: 'buyer@example.com' }));
    const created = tx.customer.create.mock.calls[0][0].data;
    expect(created.authId).toMatch(/^temp-/);
    expect(created.email).toMatch(/@ttp\.local$/);
    expect(tx.transaction.create.mock.calls[0][0].data.customerEmail).toBe('buyer@example.com');
  });

  it('creates a phone-keyed walk-in customer when only a contact number is given', async () => {
    const tx = makeTx();
    executeTransaction.mockImplementation((cb) => cb(tx));
    await service.createTransaction(sale({ customerContact: '+63 917 000 0000' }));
    expect(tx.customer.create.mock.calls[0][0].data.email).toBe('temp-phone-639170000000@ttp.local');
  });

  it('falls back to the authenticated user when no customer details are given', async () => {
    const tx = makeTx();
    executeTransaction.mockImplementation((cb) => cb(tx));
    await service.createTransaction(sale(), 'user-9', 'cashier@example.com');
    expect(tx.transaction.create.mock.calls[0][0].data).toMatchObject({ userId: 'user-9', processedBy: 'cashier@example.com' });
  });
});

describe('TransactionsService reads and status changes', () => {
  it('lists all transactions', async () => {
    findMany.mockResolvedValue([{ id: 't1' }]);
    await expect(service.getTransactions()).resolves.toEqual([{ id: 't1' }]);
  });

  it('returns nothing for an anonymous customer lookup', async () => {
    await expect(service.getTransactionsForCustomer(null)).resolves.toEqual([]);
  });

  it('matches a customer by user id, email and registered phone', async () => {
    prisma.customer.findUnique.mockResolvedValue({ phoneNumber: '555-1234' });
    prisma.transaction.findMany.mockResolvedValue([]);
    await service.getTransactionsForCustomer('u1', 'a@b.com');
    expect(prisma.transaction.findMany.mock.calls[0][0].where.OR).toHaveLength(3);
  });

  const withStatus = (status, items = [{ partId: 'p1', quantity: 2 }]) => {
    const tx = makeTx();
    tx.transaction.findUnique.mockResolvedValue(status ? { id: 't1', status, items } : null);
    executeTransaction.mockImplementation((cb) => cb(tx));
    return tx;
  };

  it('releases reserved stock when an online order is cancelled', async () => {
    const tx = withStatus('ORDER_PLACED');
    await service.updateStatus('t1', 'Cancelled');
    expect(tx.part.updateMany).toHaveBeenCalledWith({
      where: { id: 'p1', reservedStock: { gte: 2 } },
      data: { reservedStock: { decrement: 2 } }
    });
  });

  it('is a no-op when the status is unchanged, and rejects finished or unknown transactions', async () => {
    const same = withStatus('ORDER_PLACED');
    await service.updateStatus('t1', 'Order Placed');
    expect(same.transaction.update).not.toHaveBeenCalled();

    withStatus('COMPLETED');
    await expect(service.updateStatus('t1', 'Cancelled')).rejects.toThrow(/Cannot change status/);

    withStatus(null);
    await expect(service.updateStatus('nope', 'Completed')).rejects.toThrow(/not found/i);
  });
});
