// backend/src/services/PurchaseOrdersService.js
import purchaseOrdersRepository from '../repositories/PurchaseOrdersRepository.js';
import { dateKey, nextDocNumber } from '../utils/recordFormats.js';
import { retryOnUniqueViolation } from '../utils/invoiceNumbers.js';

export const PAYMENT_DUE_SOON_DAYS = 7;

const MS_PER_DAY = 1000 * 60 * 60 * 24;

const roundCents = (value) => Math.round(Number(value) * 100);
const centsToMoney = (cents) => cents / 100;

const parseMoneyCents = (value, label) => {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error(`${label} must be a non-negative number.`);
  }
  return roundCents(amount);
};

const parseQuantity = (value) => {
  const quantity = Number(value);
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new Error('Item quantity must be a positive whole number.');
  }
  return quantity;
};

const parseOptionalDate = (value, label) => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`${label} must be a valid date.`);
  }
  return date;
};

const normalizeDay = (value) => {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
};

// ponytail: 1-day leniency so a UTC server doesn't reject a PH-local "today"
const assertNotBefore = (date, floor, message) => {
  if (!date || !floor) return;
  const limit = normalizeDay(floor);
  limit.setDate(limit.getDate() - 1);
  if (normalizeDay(date) < limit) throw new Error(message);
};

const EXPECTED_PAST_MSG = "Expected arrival can't be in the past.";
const PAYMENT_BEFORE_ORDER_MSG = 'Payment deadline must be on or after the order date.';

const calculatePurchaseItems = (items) => {
  let totalCents = 0;
  const calculatedItems = items.map((item) => {
    const quantity = parseQuantity(item.quantity);
    const unitPriceCents = parseMoneyCents(item.unitPrice, 'Item price');
    const subtotalCents = quantity * unitPriceCents;
    totalCents += subtotalCents;

    return {
      partId: item.partId,
      name: item.name,
      sku: item.sku || '',
      quantity,
      unitPrice: centsToMoney(unitPriceCents),
      subtotal: centsToMoney(subtotalCents)
    };
  });

  return {
    items: calculatedItems,
    totalAmount: centsToMoney(totalCents)
  };
};

const getPaymentStatus = (po, today = new Date()) => {
  if (po.paidAt) return 'Paid';
  if (!po.paymentDueDate) return 'Pending';

  const dueDate = normalizeDay(po.paymentDueDate);
  const currentDate = normalizeDay(today);
  const daysUntilDue = Math.ceil((dueDate - currentDate) / MS_PER_DAY);

  if (daysUntilDue < 0) return 'Overdue';
  if (daysUntilDue <= PAYMENT_DUE_SOON_DAYS) return 'Due Soon';
  return 'Pending';
};

const withPaymentStatus = (po, today) => ({
  ...po,
  amountDue: Number(po.totalAmount) || 0,
  paymentStatus: getPaymentStatus(po, today)
});

// Draft -> RFQ Sent -> Confirmed -> Received; no skipping. Problem Reported / Returned to Supplier
// are set by reportItemProblem / resolve / return flows, so only Cancelled is manual from there.
const PO_TRANSITIONS = {
  Draft: ['RFQ Sent', 'Confirmed', 'Cancelled'],
  'RFQ Sent': ['Confirmed', 'Cancelled'],
  Confirmed: ['Received', 'Cancelled'],
  'Problem Reported': ['Cancelled'],
  'Returned to Supplier': ['Cancelled']
};

class PurchaseOrdersService {
  async generatePONumber() {
    const date = new Date();
    const lastPO = await purchaseOrdersRepository.findLatestByDate(dateKey(date));
    return nextDocNumber('PO', date, lastPO?.poNumber);
  }

  async getPurchaseOrders(today = new Date()) {
    const purchaseOrders = await purchaseOrdersRepository.findMany();
    return purchaseOrders.map(po => withPaymentStatus(po, today));
  }

  async createPurchaseOrder(data) {
    const { supplier, items, expectedDeliveryDate, paymentDueDate, notes, sourceRfq, createdBy } = data;
    
    if (!supplier || !items || items.length === 0) {
      throw new Error('Supplier and items are required.');
    }
    if (!expectedDeliveryDate) {
      throw new Error('Expected delivery date is required.');
    }

    const calculated = calculatePurchaseItems(items);
    const expectedDate = parseOptionalDate(expectedDeliveryDate, 'Expected delivery date');
    const paymentDate = parseOptionalDate(paymentDueDate, 'Payment deadline');
    assertNotBefore(expectedDate, new Date(), EXPECTED_PAST_MSG);
    assertNotBefore(paymentDate, new Date(), PAYMENT_BEFORE_ORDER_MSG);

    return retryOnUniqueViolation('poNumber', async () => {
      const poNumber = await this.generatePONumber();
      return purchaseOrdersRepository.create({
        poNumber,
        supplierId: supplier,
        totalAmount: calculated.totalAmount,
        expectedDeliveryDate: expectedDate,
        paymentDueDate: paymentDate,
        notes: notes?.trim() || '',
        sourceRfq: sourceRfq?.trim() || '',
        createdBy: createdBy?.trim() || 'Admin',
        items: {
          create: calculated.items
        }
      });
    });
  }

  async updatePOStatus(id, status) {
    return await purchaseOrdersRepository.executeTransaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({
        where: { id },
        include: { items: true }
      });

      if (!po) throw new Error('Purchase Order not found.');

      // Prevent moving backwards from terminal states
      if (po.status === 'Received' || po.status === 'Cancelled') {
        throw new Error(`Cannot change status of a ${po.status} order.`);
      }

      if (!PO_TRANSITIONS[po.status]?.includes(status)) {
        throw new Error(`Cannot move a ${po.status} order to ${status}.`);
      }

      // Stock increment and base price (procurement cost) update on Received
      if (status === 'Received' && po.status !== 'Received') {
        if (po.items.some(item => item.inspectionStatus === 'Problem')) {
          throw new Error('Cannot mark this order Received while an inspection problem is still open. Resolve or return the flagged item(s) first.');
        }
        for (const item of po.items) {
          await tx.part.update({
            where: { id: item.partId },
            data: { 
              stock: { increment: item.quantity },
              price: item.unitPrice // Update base cost to newest quoted price
            }
          });
        }
      }

      const confirmationDate = (status === 'Confirmed' && po.status !== 'Confirmed') 
        ? new Date() 
        : po.confirmationDate;

      return await tx.purchaseOrder.update({
        where: { id },
        data: {
          status,
          confirmationDate
        },
        include: {
          supplier: true,
          items: { include: { part: true } }
        }
      });
    });
  }

  // Inspection found a defect on one delivered item: flag it and move the
  // whole PO to 'Problem Reported' so Received is blocked until resolved.
  async reportItemProblem(poId, itemId, note) {
    if (!note || !note.trim()) {
      throw new Error('A description of the problem is required.');
    }

    return await purchaseOrdersRepository.executeTransaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({ where: { id: poId }, include: { items: true } });
      if (!po) throw new Error('Purchase Order not found.');
      if (po.status === 'Received' || po.status === 'Cancelled') {
        throw new Error(`Cannot report an inspection problem on a ${po.status} order.`);
      }

      const item = po.items.find(i => i.id === itemId);
      if (!item) throw new Error('Purchase order item not found.');

      await tx.purchaseOrderItem.update({
        where: { id: itemId },
        data: { inspectionStatus: 'Problem', issueNote: note.trim() }
      });

      return await tx.purchaseOrder.update({
        where: { id: poId },
        data: { status: 'Problem Reported' },
        include: { supplier: true, items: { include: { part: true } } }
      });
    });
  }

  // Clears a reported problem on an item, returning PO status to Confirmed if no other problems remain
  async resolveItemProblem(poId, itemId) {
    return await purchaseOrdersRepository.executeTransaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({ where: { id: poId }, include: { items: true } });
      if (!po) throw new Error('Purchase Order not found.');

      const item = po.items.find(i => i.id === itemId);
      if (!item) throw new Error('Purchase order item not found.');

      await tx.purchaseOrderItem.update({
        where: { id: itemId },
        data: { inspectionStatus: 'Pending', issueNote: null }
      });

      const remainingProblems = po.items.some(i => i.id !== itemId && i.inspectionStatus === 'Problem');
      const newStatus = remainingProblems ? 'Problem Reported' : 'Confirmed';

      return await tx.purchaseOrder.update({
        where: { id: poId },
        data: { status: newStatus },
        include: { supplier: true, items: { include: { part: true } } }
      });
    });
  }

  // Sends a PO with an open inspection problem back to the supplier.
  async returnToSupplier(poId) {
    const po = await purchaseOrdersRepository.findById(poId);
    if (!po) {
      const err = new Error('Purchase Order not found.');
      err.status = 404;
      throw err;
    }
    if (po.status !== 'Problem Reported') {
      throw new Error('Only orders with a reported inspection problem can be returned to the supplier.');
    }

    return await purchaseOrdersRepository.update(poId, { status: 'Returned to Supplier' });
  }

  async updateBillingStatus(id, billingStatus) {
    const allowed = ['Waiting Bills', 'Bills Received'];
    if (!allowed.includes(billingStatus)) {
      throw new Error('Invalid billing status.');
    }

    const po = await purchaseOrdersRepository.findById(id);
    if (!po) {
      const err = new Error('Purchase Order not found.');
      err.status = 404;
      throw err;
    }

    return await purchaseOrdersRepository.update(id, { billingStatus });
  }

  async updatePurchaseOrderDetails(id, data) {
    const po = await purchaseOrdersRepository.findById(id);
    if (!po) {
      const err = new Error('Purchase Order not found.');
      err.status = 404;
      throw err;
    }
    if (!['Draft', 'RFQ Sent'].includes(po.status)) {
      throw new Error(`Cannot edit details on a ${po.status} order.`);
    }

    const updateData = {};
    if (Object.prototype.hasOwnProperty.call(data, 'expectedDeliveryDate')) {
      if (!data.expectedDeliveryDate) throw new Error('Expected delivery date is required.');
      updateData.expectedDeliveryDate = parseOptionalDate(data.expectedDeliveryDate, 'Expected delivery date');
      const changed = !po.expectedDeliveryDate
        || normalizeDay(po.expectedDeliveryDate).getTime() !== normalizeDay(updateData.expectedDeliveryDate).getTime();
      if (changed) assertNotBefore(updateData.expectedDeliveryDate, new Date(), EXPECTED_PAST_MSG);
    }
    if (Object.prototype.hasOwnProperty.call(data, 'paymentDueDate')) {
      updateData.paymentDueDate = parseOptionalDate(data.paymentDueDate, 'Payment deadline');
      assertNotBefore(updateData.paymentDueDate, po.createdAt, PAYMENT_BEFORE_ORDER_MSG);
    }
    if (Object.prototype.hasOwnProperty.call(data, 'notes')) {
      updateData.notes = data.notes?.trim() || '';
    }
    if (Object.prototype.hasOwnProperty.call(data, 'sourceRfq')) {
      updateData.sourceRfq = data.sourceRfq?.trim() || '';
    }

    const updatedPo = await purchaseOrdersRepository.update(id, updateData);
    return withPaymentStatus(updatedPo, new Date());
  }

  async updatePayment(id, paymentData) {
    const data = {};

    if (Object.prototype.hasOwnProperty.call(paymentData, 'paidAt')) {
      data.paidAt = paymentData.paidAt === null
        ? null
        : parseOptionalDate(paymentData.paidAt, 'Payment date');
    } else {
      data.paidAt = new Date();
    }

    if (Object.prototype.hasOwnProperty.call(paymentData, 'paymentReference')) {
      data.paymentReference = paymentData.paymentReference?.trim() || '';
    }
    if (Object.prototype.hasOwnProperty.call(paymentData, 'paymentNotes')) {
      data.paymentNotes = paymentData.paymentNotes?.trim() || '';
    }

    const updatedPo = await purchaseOrdersRepository.update(id, data);
    return withPaymentStatus(updatedPo, new Date());
  }

  // Update quoted prices on PO items (after supplier reply).
  // items: [{ id, unitPrice }]
  async updateItemPrices(id, items) {
    return await purchaseOrdersRepository.executeTransaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { items: true } });
      if (!po) throw new Error('Purchase Order not found.');
      if (po.status === 'Received' || po.status === 'Cancelled') {
        throw new Error(`Cannot edit prices on a ${po.status} order.`);
      }

      // Patch each item
      for (const { id: itemId, unitPrice } of items) {
        const qty = po.items.find(i => i.id === itemId)?.quantity;
        if (!qty) throw new Error('Purchase order item not found.');
        const unitPriceCents = parseMoneyCents(unitPrice, 'Quoted price');
        await tx.purchaseOrderItem.update({
          where: { id: itemId },
          data: {
            unitPrice: centsToMoney(unitPriceCents),
            subtotal: centsToMoney(qty * unitPriceCents)
          }
        });
      }

      // Recalculate PO total
      const updatedItems = await tx.purchaseOrderItem.findMany({ where: { purchaseOrderId: id } });
      const totalAmount = centsToMoney(updatedItems.reduce((s, i) => s + roundCents(i.subtotal), 0));

      return await tx.purchaseOrder.update({
        where: { id },
        data: { totalAmount },
        include: { supplier: true, items: { include: { part: true } } }
      });
    });
  }
}

export default new PurchaseOrdersService();
