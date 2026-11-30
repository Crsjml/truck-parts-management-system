import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const apiGet = vi.fn(async (url) => {
  if (url === '/api/parts/adjustments/all') {
    return { ok: true, data: [{ id: 'a1', adjustmentNumber: 'SA-20260101-0001', oldStock: 5, newStock: 2, reason: 'Damaged goods', createdAt: '2026-01-01T09:00:00Z', part: { name: 'Brake Pad', sku: 'BRK-PRT-00001' } }] };
  }
  if (url === '/api/purchase-orders') {
    return { ok: true, data: [
      { id: 'po1', poNumber: 'PO-20260101-0001', status: 'Received', updatedAt: '2026-01-01T10:00:00Z', supplier: { name: 'Acme' } },
      { id: 'po2', poNumber: 'PO-20260101-0002', status: 'Draft', updatedAt: '2026-01-01T11:00:00Z', supplier: { name: 'Acme' } }
    ] };
  }
  return { ok: true, data: [] };
});
vi.mock('../../api/apiClient', () => ({ apiGet }));
vi.mock('../../supabaseClient', () => ({
  supabase: { channel: () => ({ on: () => ({ subscribe: () => ({}) }) }), removeChannel: vi.fn() }
}));
vi.mock('../../context/SettingsContext', () => ({
  useSettings: () => {
    const f = (v) => `P${v}`;
    return { formatCurrency: f, formatCompactCurrency: f, displayCurrency: 'PHP', formatBaseCurrency: f, formatCompactBaseCurrency: f };
  }
}));

const Dashboard = (await import('../Dashboard')).default;

const tx = { id: 't1', customerName: 'Juan', items: [{}], total: 100, paymentMethod: 'CASH', invoiceNumber: 'INV-1', transactionDate: '2026-01-01T08:00:00Z', processedBy: 'Maria Staff' };

describe('Dashboard Recent Activities audit trail', () => {
  it('shows who processed a sale', () => {
    render(<Dashboard parts={[]} transactions={[tx]} logs={[]} setPage={vi.fn()} setSelectedCategory={vi.fn()} />);
    expect(screen.getByText(/Sale completed for Juan.*by Maria Staff/)).toBeInTheDocument();
  });

  it('rebuilds stock adjustments and PO receipts from persisted records after reload', async () => {
    render(<Dashboard parts={[]} transactions={[]} logs={[]} setPage={vi.fn()} setSelectedCategory={vi.fn()} />);
    expect(await screen.findByText(/Stock adjusted for 'Brake Pad'.*5 → 2.*Damaged goods.*SA-20260101-0001/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/PO-20260101-0001.*received/i)).toBeInTheDocument());
    expect(screen.queryByText(/PO-20260101-0002/)).not.toBeInTheDocument();
  });
});
