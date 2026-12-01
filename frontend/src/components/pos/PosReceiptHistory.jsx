import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, FilePdf, X } from '@phosphor-icons/react';
import { Drawer } from '../ui/Drawer';
import PosReceipt from './PosReceipt';

const PAGE_SIZE = 25;
const btn =
  'flex items-center justify-center gap-2 py-2.5 rounded-xl bg-background border border-border text-sm font-bold text-foreground hover:bg-secondary transition-transform duration-150 ease-out active:scale-[0.97]';

export default function PosReceiptHistory({ open, onClose, transactions = [], formatCurrency, onDownloadInvoice }) {
  const [query, setQuery] = useState('');
  const [includeOnline, setIncludeOnline] = useState(false);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [selectedId, setSelectedId] = useState(null);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return transactions
      .filter((t) => includeOnline || (t.salesChannel || 'POS') === 'POS')
      .filter(
        (t) =>
          !q ||
          String(t.invoiceNumber || '').toLowerCase().includes(q) ||
          String(t.customerName || '').toLowerCase().includes(q)
      )
      .sort((a, b) => new Date(b.transactionDate) - new Date(a.transactionDate));
  }, [transactions, query, includeOnline]);

  const selected = transactions.find((t) => t.id === selectedId) || null;

  return (
    <Drawer
      isOpen={open}
      onClose={onClose}
      labelledBy="pos-history-title"
      wrapperClassName="flex justify-end"
      overlayClassName="bg-black/40"
      panelClassName="h-full w-full max-w-md bg-card border-l border-border flex flex-col"
      panelVariants={{ initial: { x: '100%' }, animate: { x: 0 }, exit: { x: '100%' } }}
    >
      <div className="flex items-center justify-between p-4 border-b border-border">
        <h2 id="pos-history-title" className="font-display text-lg font-bold text-foreground">Past Receipts</h2>
        <button type="button" onClick={onClose} aria-label="Close past receipts" className="p-1.5 rounded-lg hover:bg-secondary">
          <X weight="bold" className="w-4 h-4" />
        </button>
      </div>

      <div className="p-4 space-y-3 border-b border-border">
        <div>
          <label htmlFor="pos-history-search" className="sr-only">Search receipts</label>
          <input
            id="pos-history-search"
            type="search"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setVisible(PAGE_SIZE); }}
            placeholder="Invoice # or customer"
            className="w-full px-3 py-2 rounded-xl border border-border bg-background text-sm text-foreground"
          />
        </div>
        <label className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
          <input
            type="checkbox"
            checked={includeOnline}
            onChange={(e) => { setIncludeOnline(e.target.checked); setVisible(PAGE_SIZE); }}
          />
          Include online orders
        </label>
      </div>

      {selected && (
        <div className="p-4 space-y-3 border-b border-border">
          <div className="text-sm text-foreground">
            <p className="font-bold">{selected.invoiceNumber}</p>
            <p className="text-muted-foreground">{selected.customerName || 'Walk-in Customer'} · {selected.paymentMethod || '—'}</p>
            <p className="font-bold">{formatCurrency(selected.total)}</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" aria-label="Print receipt" onClick={() => window.print()} className={btn}>
              <Printer weight="bold" className="w-4 h-4" /> Print Receipt
            </button>
            <button type="button" aria-label="Download invoice PDF" onClick={() => onDownloadInvoice(selected)} className={btn}>
              <FilePdf weight="bold" className="w-4 h-4" /> Invoice PDF
            </button>
          </div>
          {/* Portal to body: the drawer panel is transformed, which would re-anchor the receipt's print:fixed/absolute positioning. */}
          {createPortal(<PosReceipt tx={selected} formatCurrency={formatCurrency} />, document.body)}
        </div>
      )}

      <div className="flex-1 overflow-y-auto">
        {matches.length === 0 ? (
          <p className="p-6 text-sm text-center text-muted-foreground">No receipts found.</p>
        ) : (
          <ul className="divide-y divide-border">
            {matches.slice(0, visible).map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  aria-label={`View receipt ${t.invoiceNumber}`}
                  onClick={() => setSelectedId(t.id)}
                  className={`w-full text-left px-4 py-3 hover:bg-secondary ${t.id === selectedId ? 'bg-secondary' : ''}`}
                >
                  <div className="flex justify-between text-sm font-bold text-foreground">
                    <span>{t.invoiceNumber}</span>
                    <span>{formatCurrency(t.total)}</span>
                  </div>
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>{new Date(t.transactionDate).toLocaleString()}</span>
                    <span>{t.paymentMethod || '—'}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
        {matches.length > visible && (
          <div className="p-4">
            <button type="button" aria-label="Load more receipts" onClick={() => setVisible((v) => v + PAGE_SIZE)} className={`${btn} w-full`}>
              Load more
            </button>
          </div>
        )}
      </div>
    </Drawer>
  );
}
