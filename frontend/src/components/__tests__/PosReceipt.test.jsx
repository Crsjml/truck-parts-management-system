import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import PosReceipt from '../pos/PosReceipt';

const formatCurrency = (v) => `P${v}`;
const baseTx = {
  invoiceNumber: 'INV-20260929-0001',
  transactionDate: '2026-09-29T01:00:00Z',
  customerName: 'Walk-in',
  subtotal: 100,
  taxAmount: 12,
  total: 112,
  paymentMethod: 'CASH',
  items: [{ name: 'Brake Pad Set', sku: 'BRK-PAD-00001', quantity: 2, price: 56 }]
};

describe('PosReceipt', () => {
  it('prints the server-issued invoice number and each line SKU', () => {
    render(<PosReceipt tx={baseTx} formatCurrency={formatCurrency} />);
    expect(screen.getByText('INV-20260929-0001')).toBeInTheDocument();
    expect(screen.getByText('BRK-PAD-00001')).toBeInTheDocument();
  });

  it('still renders older sales that have no SKU snapshot', () => {
    const legacy = { ...baseTx, items: [{ name: 'Old Filter', quantity: 1, price: 10 }] };
    render(<PosReceipt tx={legacy} formatCurrency={formatCurrency} />);
    expect(screen.getByText('Old Filter')).toBeInTheDocument();
    expect(screen.queryByText(/BRK-PAD/)).not.toBeInTheDocument();
  });

  it('renders nothing without a transaction', () => {
    const { container } = render(<PosReceipt tx={null} formatCurrency={formatCurrency} />);
    expect(container).toBeEmptyDOMElement();
  });
});
