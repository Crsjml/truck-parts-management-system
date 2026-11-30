import { beforeEach, describe, expect, it, vi } from 'vitest';

const repo = {
  findLatestByDate: vi.fn(),
  findMany: vi.fn(),
  findById: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  executeTransaction: vi.fn()
};

vi.mock('../../repositories/PurchaseOrdersRepository.js', () => ({ default: repo }));

const service = (await import('../PurchaseOrdersService.js')).default;

const makeTx = (po) => ({
  purchaseOrder: {
    findUnique: vi.fn().mockResolvedValue(po),
    update: vi.fn(async ({ data }) => ({ ...po, ...data }))
  },
  part: { update: vi.fn() }
});

beforeEach(() => {
  vi.clearAllMocks();
  repo.executeTransaction.mockImplementation(async (cb) => cb(repo.__tx));
});

describe('PurchaseOrdersService.updatePOStatus (regression)', () => {
  const po = { id: 'po-1', status: 'Draft', confirmationDate: null, items: [{ partId: 'p1', quantity: 3, unitPrice: 50 }] };

  it('adds stock and updates the base cost when an order is Received', async () => {
    repo.__tx = makeTx({ ...po, status: 'Confirmed' });
    await service.updatePOStatus('po-1', 'Received');
    expect(repo.__tx.part.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { stock: { increment: 3 }, price: 50 }
    });
  });

  it('stamps confirmationDate once when an order is Confirmed', async () => {
    repo.__tx = makeTx({ ...po, status: 'RFQ Sent' });
    const result = await service.updatePOStatus('po-1', 'Confirmed');
    expect(result.confirmationDate).toBeInstanceOf(Date);
    expect(repo.__tx.part.update).not.toHaveBeenCalled();
  });

  it('refuses to change a terminal order', async () => {
    repo.__tx = makeTx({ ...po, status: 'Received' });
    await expect(service.updatePOStatus('po-1', 'Cancelled')).rejects.toThrow(/Cannot change status of a Received order/);
  });

  it.each([
    ['Draft', 'Received'],
    ['Draft', 'Confirmed'],
    ['RFQ Sent', 'Received'],
    ['Problem Reported', 'Received'],
    ['Confirmed', 'Draft'],
    ['Draft', 'Bogus']
  ])('rejects the %s -> %s transition without touching stock', async (from, to) => {
    repo.__tx = makeTx({ ...po, status: from });
    await expect(service.updatePOStatus('po-1', to)).rejects.toThrow(/Cannot move/);
    expect(repo.__tx.part.update).not.toHaveBeenCalled();
    expect(repo.__tx.purchaseOrder.update).not.toHaveBeenCalled();
  });

  it.each([
    ['Draft', 'RFQ Sent'], ['Draft', 'Cancelled'],
    ['RFQ Sent', 'Confirmed'], ['RFQ Sent', 'Cancelled'],
    ['Confirmed', 'Received'], ['Confirmed', 'Cancelled']
  ])('allows %s -> %s', async (from, to) => {
    repo.__tx = makeTx({ ...po, status: from });
    await expect(service.updatePOStatus('po-1', to)).resolves.toMatchObject({ status: to });
  });

  it('reports a missing order', async () => {
    repo.__tx = makeTx(null);
    await expect(service.updatePOStatus('nope', 'Confirmed')).rejects.toThrow(/not found/i);
  });
});

describe('PurchaseOrdersService billing and listing (regression)', () => {
  it('rejects an unknown billing status', async () => {
    await expect(service.updateBillingStatus('po-1', 'Nope')).rejects.toThrow(/Invalid billing status/);
  });

  it('404s billing updates for a missing order and updates an existing one', async () => {
    repo.findById.mockResolvedValueOnce(null);
    await expect(service.updateBillingStatus('nope', 'Bills Received')).rejects.toMatchObject({ status: 404 });

    repo.findById.mockResolvedValueOnce({ id: 'po-1' });
    repo.update.mockResolvedValueOnce({ id: 'po-1', billingStatus: 'Bills Received' });
    await expect(service.updateBillingStatus('po-1', 'Bills Received')).resolves.toMatchObject({ billingStatus: 'Bills Received' });
  });

  it('lists purchase orders with a payment status', async () => {
    repo.findMany.mockResolvedValue([{ id: 'po-1', totalAmount: 10, paidAt: new Date() }]);
    const list = await service.getPurchaseOrders();
    expect(list[0]).toMatchObject({ amountDue: 10, paymentStatus: 'Paid' });
  });
});
