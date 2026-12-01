import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import PosReceiptHistory from '../pos/PosReceiptHistory';

const fmt = (v) => `P${v}`;
const mk = (n, extra = {}) => ({
  id: `t${n}`,
  invoiceNumber: `INV-${n}`,
  transactionDate: `2026-01-${String(n).padStart(2, '0')}T10:00:00.000Z`,
  customerName: `Cust ${n}`,
  total: n * 100,
  subtotal: n * 100,
  taxAmount: 0,
  paymentMethod: 'CASH',
  salesChannel: 'POS',
  items: [],
  ...extra
});

const setup = (transactions, props = {}) => {
  const onDownloadInvoice = vi.fn();
  render(
    <PosReceiptHistory
      open
      onClose={() => {}}
      transactions={transactions}
      formatCurrency={fmt}
      onDownloadInvoice={onDownloadInvoice}
      {...props}
    />
  );
  return { onDownloadInvoice };
};

const rowNames = () => screen.getAllByRole('button', { name: /^View receipt / }).map((b) => b.getAttribute('aria-label'));

afterEach(() => vi.restoreAllMocks());

describe('PosReceiptHistory', () => {
  it('lists newest first', () => {
    setup([mk(1), mk(3), mk(2)]);
    expect(rowNames()).toEqual(['View receipt INV-3', 'View receipt INV-2', 'View receipt INV-1']);
  });

  it('filters by invoice number or customer name, case-insensitive', () => {
    setup([mk(1), mk(2, { customerName: 'Juan Dela Cruz' })]);
    fireEvent.change(screen.getByLabelText('Search receipts'), { target: { value: 'juan' } });
    expect(rowNames()).toEqual(['View receipt INV-2']);
    fireEvent.change(screen.getByLabelText('Search receipts'), { target: { value: 'inv-1' } });
    expect(rowNames()).toEqual(['View receipt INV-1']);
  });

  it('hides online orders by default and shows them with the toggle', () => {
    setup([mk(1), mk(2, { salesChannel: 'WEB' }), mk(3, { salesChannel: undefined })]);
    expect(rowNames()).toEqual(['View receipt INV-3', 'View receipt INV-1']);
    fireEvent.click(screen.getByLabelText('Include online orders'));
    expect(rowNames()).toHaveLength(3);
  });

  it('shows empty state when nothing matches', () => {
    setup([mk(1)]);
    fireEvent.change(screen.getByLabelText('Search receipts'), { target: { value: 'zzz' } });
    expect(screen.getByText('No receipts found.')).toBeTruthy();
  });

  it('pages in 25s with Load more', () => {
    setup(Array.from({ length: 30 }, (_, i) => mk(i + 1)));
    expect(rowNames()).toHaveLength(25);
    fireEvent.click(screen.getByRole('button', { name: 'Load more receipts' }));
    expect(rowNames()).toHaveLength(30);
    expect(screen.queryByRole('button', { name: 'Load more receipts' })).toBeNull();
  });

  it('prints only after selecting a row, with a single receipt in the DOM', () => {
    const print = vi.fn();
    window.print = print; // jsdom doesn't implement print
    setup([mk(1), mk(2)]);
    expect(screen.queryByRole('button', { name: 'Print receipt' })).toBeNull();
    expect(document.querySelectorAll('#pos-thermal-receipt')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'View receipt INV-2' }));
    expect(document.querySelectorAll('#pos-thermal-receipt')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Print receipt' }));
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('calls onDownloadInvoice with the selected tx', () => {
    const txs = [mk(1), mk(2)];
    const { onDownloadInvoice } = setup(txs);
    fireEvent.click(screen.getByRole('button', { name: 'View receipt INV-1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download invoice PDF' }));
    expect(onDownloadInvoice).toHaveBeenCalledWith(txs[0]);
  });
});
