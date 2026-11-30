import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useSettings } from '../context/SettingsContext';
import { ChartBar, Download, FileText, CurrencyDollar, TrendUp, TrendDown, Stack, ChartPieSlice, MagnifyingGlass, ShoppingCart, ArrowsOut, X, Package, CaretDown, Clock, Truck, CheckCircle, Receipt, Eye, WarningCircle, ArrowClockwise } from '@phosphor-icons/react';
import PeriodSelector from './analytics/PeriodSelector';
import ChannelSelector from './analytics/ChannelSelector';
import KpiTile from './analytics/KpiTile';
import OnlineMixCard from './analytics/OnlineMixCard';
import { getStatusTone, normalizeOrderStatus } from '../utils/orderStatusTone';
import ChartRenderer from './analytics/ChartRenderer';
import BestSellingPartsReport from './analytics/BestSellingPartsReport';
import SlowMovingStockReport from './analytics/SlowMovingStockReport';
import PeakSalesPeriodReport from './analytics/PeakSalesPeriodReport';
import DailySalesSummary from './analytics/DailySalesSummary';
import PartDetailDrawer from './PartDetailDrawer';
import { dayPaymentMix, resolvePeriod, inRange, computeKpis, trendSeries, buildCategoryTree, categoryRevenue, topMovers, paymentMix, orderStatusBreakdown, byChannel, slowMovingParts, PERIODS } from '../utils/salesAnalytics';
import { fetchCategoriesList } from '../authStore';
import { buildInvoicePdf } from '../utils/invoicePdf';
import { motion, AnimatePresence } from 'framer-motion';
import { supabase } from '../supabaseClient';

const ZOOM_TITLES = {
  trend: 'Revenue Trend',
  movers: 'Top Movers',
  donut: 'Category Revenue Allocation',
  payments: 'Payment Method Mix',
  status: 'Order Status Breakdown'
};

const ZOOM_ICONS = {
  trend: TrendUp,
  movers: ChartBar,
  donut: Stack,
  payments: CurrencyDollar,
  status: Package
};

const ORDER_STATUSES = ['Order Placed', 'Ready for Pickup', 'Completed', 'Cancelled'];

const normalizeStatus = normalizeOrderStatus;

const LEDGER_PAGE_SIZES = [10, 25, 50];
const DEFAULT_LEDGER_PAGE_SIZE = 10;

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'daily-sales', label: 'Daily Sales' },
  { key: 'best-selling', label: 'Best-Selling Parts' },
  { key: 'slow-moving', label: 'Slow-Moving Stock' },
  { key: 'peak-sales', label: 'Busy Periods' }
];

const CHANNEL_SCOPE_LABELS = { all: 'In-store + Online', store: 'In-store only', online: 'Online only' };

const renderPortal = (node) => {
  if (typeof document === 'undefined') return node;
  return createPortal(node, document.body);
};

// Removed inline chart components, moved to ChartRenderer

export default function Analytics({ parts = [], transactions = [], isLoading = false, showToast }) {
  const { displayCurrency, formatBaseCurrency, formatPdfBaseCurrency } = useSettings();
  const [searchInvoice, setSearchInvoice] = useState('');
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerPageSize, setLedgerPageSize] = useState(DEFAULT_LEDGER_PAGE_SIZE);
  const [zoomedChart, setZoomedChart] = useState(null); // 'trend' | 'movers' | 'donut' | 'payments' | null
  const [localTransactions, setLocalTransactions] = useState(transactions);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [period, setPeriod] = useState('30d');
  const [categories, setCategories] = useState([]);
  const [drilledCategory, setDrilledCategory] = useState(null);
  const [detailedPart, setDetailedPart] = useState(null);
  const [activeTab, setActiveTab] = useState('overview');
  const [channel, setChannel] = useState('all');
  const [statusDraft, setStatusDraft] = useState('Order Placed');
  const [isStatusPending, setIsStatusPending] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const tabRefs = useRef({});
  const zoomTriggerRef = useRef(null);
  const zoomCloseRef = useRef(null);

  // Close modals on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setZoomedChart(null);
        setSelectedInvoice(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Move focus into the zoom dialog on open and give it back to the trigger on close.
  const isZoomOpen = Boolean(zoomedChart);
  useEffect(() => {
    if (!isZoomOpen) return undefined;
    zoomTriggerRef.current = document.activeElement;
    zoomCloseRef.current?.focus();
    return () => {
      const trigger = zoomTriggerRef.current;
      zoomTriggerRef.current = null;
      if (trigger?.isConnected) trigger.focus();
    };
  }, [isZoomOpen]);

  useEffect(() => {
    if (!selectedInvoice && !zoomedChart) return undefined;
    if (typeof document === 'undefined') return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [selectedInvoice, zoomedChart]);

  useEffect(() => {
    if (selectedInvoice?.id) {
      setStatusDraft(normalizeStatus(selectedInvoice.status));
      setStatusMessage(null);
      setConfirmCancel(false);
    }
  }, [selectedInvoice?.id]);

  // Sync with props if transactions change from App.jsx
  useEffect(() => {
    setLocalTransactions(transactions);
  }, [transactions]);

  // Reset ledger pagination when filters change
  useEffect(() => {
    setLedgerPage(1);
  }, [channel, period]);

  useEffect(() => {
    if (!selectedInvoice) return;
    setStatusDraft(normalizeStatus(selectedInvoice.status));
    setConfirmCancel(false);
  }, [selectedInvoice?.status]);

  useEffect(() => {
    if (!selectedInvoice) return;
    setStatusMessage(null);
  }, [selectedInvoice?.id]);

  // Fetch category hierarchy for category drill-down
  useEffect(() => {
    fetchCategoriesList()
      .then(data => setCategories(data || []))
      .catch(err => {
        console.error('Failed to fetch categories list:', err);
        setCategories([]);
      });
  }, []);

  const handleStatusUpdate = async (id, newStatus) => {
    setIsStatusPending(true);
    setStatusMessage(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';

      const response = await fetch(`/api/transactions/${id}/status`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ status: newStatus })
      });
      if (response.ok) {
        setLocalTransactions(prev => prev.map(tx => tx.id === id ? { ...tx, status: newStatus } : tx));
        if (selectedInvoice?.id === id) {
          setSelectedInvoice(prev => ({ ...prev, status: newStatus }));
        }
        setStatusMessage({ type: 'success', text: `Status updated to ${newStatus}.` });
        setConfirmCancel(false);
        return true;
      } else {
        console.error('Failed to update status');
        setStatusMessage({ type: 'error', text: 'Status update failed. Check the connection and try again.' });
        return false;
      }
    } catch (err) {
      console.error(err);
      setStatusMessage({ type: 'error', text: 'Status update failed. Check the connection and try again.' });
      return false;
    } finally {
      setIsStatusPending(false);
    }
  };

  const getStatusIcon = (status) => {
    switch(normalizeStatus(status)) {
      case 'Completed': return CheckCircle;
      case 'Ready for Pickup': return Truck;
      case 'Cancelled': return X;
      default: return Clock;
    }
  };

  const getStatusColor = getStatusTone;

  // Computations
  const range = useMemo(() => resolvePeriod(period), [period]);
  const channelTx = useMemo(() => byChannel(localTransactions, channel), [localTransactions, channel]);
  const currentTx = useMemo(() => inRange(channelTx, range.start, range.end), [channelTx, range]);
  const previousTx = useMemo(() => inRange(channelTx, range.prevStart, range.prevEnd), [channelTx, range]);
  const kpis = useMemo(() => computeKpis(currentTx, previousTx), [currentTx, previousTx]);
  const trend = useMemo(() => trendSeries(currentTx, previousTx, range), [currentTx, previousTx, range]);

  const categoryTree = useMemo(() => buildCategoryTree(categories), [categories]);
  const catRevenue = useMemo(() => categoryRevenue(currentTx, parts, categoryTree, drilledCategory), [currentTx, parts, categoryTree, drilledCategory]);
  const maxCatRevenue = useMemo(() => {
    if (!catRevenue.length) return 1;
    return Math.max(...catRevenue.map(c => c.revenue || 0), 1);
  }, [catRevenue]);

  // ponytail: top movers ranking by period with rank-change indicators
  const movers = useMemo(() => topMovers(currentTx, previousTx, 5), [currentTx, previousTx]);
  const payments = useMemo(() => paymentMix(currentTx, range), [currentTx, range]);
  const onlineMix = useMemo(() => dayPaymentMix(currentTx, range), [currentTx, range]);
  const orderStatuses = useMemo(() => orderStatusBreakdown(currentTx, range), [currentTx, range]);
  const slowMovingAttention = useMemo(
    () => slowMovingParts(parts, channelTx, { start: range.start, end: range.end }, 0),
    [parts, channelTx, range.start, range.end]
  );
  const openOrderCount = useMemo(
    () => currentTx.filter(tx => !['Completed', 'Cancelled'].includes(normalizeStatus(tx.status))).length,
    [currentTx]
  );
  const attentionItems = useMemo(() => {
    const items = [
      {
        key: 'orders',
        label: `${openOrderCount} pickup/order pending`,
        detail: openOrderCount === 0 ? 'No active fulfillment follow-up in this period.' : 'Review open invoices before closing the day.',
        tone: openOrderCount > 0 ? 'attention' : 'neutral'
      },
      {
        key: 'slow',
        label: `${slowMovingAttention.length} stocked ${slowMovingAttention.length === 1 ? 'part has' : 'parts have'} no sales`,
        detail: slowMovingAttention.length === 0 ? 'Stocked parts are moving in the selected period.' : 'Check reorder, display, or fitment visibility.',
        tone: slowMovingAttention.length > 0 ? 'risk' : 'neutral'
      },
      {
        key: 'movers',
        label: movers[0] ? `${movers[0].name} leads movement` : 'No top mover yet',
        detail: movers[0] ? `${movers[0].quantity} units sold in the selected period.` : 'Sales movement will appear after invoices are logged.',
        tone: 'neutral'
      }
    ];
    return items;
  }, [movers, openOrderCount, slowMovingAttention.length]);

  // Filtered transactions for the log
  const filteredTransactions = useMemo(() => {
    return currentTx.filter(tx => 
      tx.invoiceNumber.toLowerCase().includes(searchInvoice.toLowerCase()) ||
      tx.customerName.toLowerCase().includes(searchInvoice.toLowerCase())
    ).sort((a, b) => new Date(b.transactionDate) - new Date(a.transactionDate));
  }, [currentTx, searchInvoice]);

  const ledgerPageCount = Math.max(1, Math.ceil(filteredTransactions.length / ledgerPageSize));
  // Data can shrink on refresh; never show a page past the last one.
  const currentLedgerPage = Math.min(ledgerPage, ledgerPageCount);
  const channelScopeLabel = CHANNEL_SCOPE_LABELS[channel] || CHANNEL_SCOPE_LABELS.all;
  const activePeriod = PERIODS.find(p => p.key === period) || PERIODS[1];
  const periodLabel = activePeriod.label;
  const baseline = activePeriod.baseline;
  const cancelledCount = orderStatuses.find(s => s.name === 'Cancelled')?.count || 0;
  const orderStatusTotal = orderStatuses.reduce((sum, s) => sum + s.count, 0);
  const tabScope = activeTab === 'peak-sales'
    ? `${channelScopeLabel} · uses its own date range`
    : channelScopeLabel;

  const handleTabKeyDown = (e, index) => {
    let next = null;
    if (e.key === 'ArrowRight') next = (index + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TABS.length - 1;
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    setActiveTab(TABS[next].key);
    tabRefs.current[TABS[next].key]?.focus();
  };

  const scopeLine = activeTab !== 'overview' && (
    <p data-testid="tab-scope" className="text-xs font-semibold text-muted-foreground">
      Scope: {tabScope}
    </p>
  );

  return (
    <div className="space-y-5 animate-fadeIn">
      {/* Persistent filters (page title is rendered by the app shell) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <ChannelSelector selectedChannel={channel} onSelectChannel={setChannel} />
        {activeTab === 'overview' && <PeriodSelector selectedPeriod={period} onSelectPeriod={setPeriod} />}
      </div>

      {/* Tab Navigation */}
      <div role="tablist" aria-label="Sales analytics sections" className="flex overflow-x-auto border-b border-border hide-scrollbar">
        {TABS.map((tab, index) => (
          <button
            key={tab.key}
            ref={(el) => { tabRefs.current[tab.key] = el; }}
            type="button"
            role="tab"
            id={`analytics-tab-${tab.key}`}
            aria-selected={activeTab === tab.key}
            aria-controls={`analytics-panel-${tab.key}`}
            tabIndex={activeTab === tab.key ? 0 : -1}
            onClick={() => setActiveTab(tab.key)}
            onKeyDown={(e) => handleTabKeyDown(e, index)}
            className={`whitespace-nowrap px-5 py-3 font-semibold text-sm border-b-2 transition-colors ${
              activeTab === tab.key
                ? 'border-brandBlue-500 text-brandBlue-600 dark:text-brandBlue-400'
                : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && (
        <div role="tabpanel" id="analytics-panel-overview" aria-labelledby="analytics-tab-overview" className="space-y-5">
          {/* KPI Stats Row */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-xl font-bold text-foreground font-display">Sales health</h2>
              <p className="text-sm text-muted-foreground max-w-2xl">
                Monitor revenue, spot order follow-up, and connect parts movement to inventory decisions.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiTile label="Total Revenue" value={formatBaseCurrency(kpis.revenue)} delta={kpis.deltas?.revenue} baseline={baseline} icon={CurrencyDollar} />
            <KpiTile label="Total Invoices" value={kpis.invoices} delta={kpis.deltas?.invoices} baseline={baseline} icon={FileText} />
            <KpiTile label="Average Invoice" value={formatBaseCurrency(kpis.avgInvoice)} delta={kpis.deltas?.avgInvoice} baseline={baseline} icon={TrendUp} />
            <KpiTile label="Units per Invoice" value={kpis.unitsPerInvoice.toFixed(1)} delta={kpis.deltas?.unitsPerInvoice} baseline={baseline} icon={ShoppingCart} />
          </div>

          <section className="bg-card border border-border rounded-xl p-4" aria-labelledby="attention-heading">
            <div className="flex items-center justify-between gap-3 mb-3">
              <div className="flex items-center gap-2">
                <WarningCircle weight="duotone" className="w-5 h-5 text-brandBlue-600 dark:text-brandBlue-400" />
                <h3 id="attention-heading" className="text-base font-bold text-foreground font-display">Needs attention</h3>
              </div>
              <span className="text-xs font-semibold text-muted-foreground">
                {channel === 'all' ? 'All channels' : channel === 'store' ? 'In-store' : 'Online'} · {periodLabel}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {attentionItems.map(item => (
                <div key={item.key} className="rounded-lg border border-border bg-secondary/50 p-3">
                  <p className={`text-sm font-bold ${item.tone === 'risk' ? 'text-brandRed-700 dark:text-brandRed-300' : item.tone === 'attention' ? 'text-brandBlue-700 dark:text-brandBlue-300' : 'text-foreground'}`}>
                    {item.label}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{item.detail}</p>
                </div>
              ))}
            </div>
          </section>

      {/* Analytics Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Revenue Trend (Full Width) */}
        <div className="bg-card border border-border rounded-xl p-4 space-y-4 flex flex-col col-span-1 lg:col-span-2">
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <div className="flex items-center gap-2">
              <TrendUp weight="duotone" className="w-5 h-5 text-brandBlue-600 dark:text-brandBlue-400" />
              <h3 className="text-base font-bold text-foreground font-display">Revenue Trend</h3>
              {(() => {
                const delta = kpis.deltas?.revenue;
                const hasDelta = delta !== null && delta !== undefined;
                const isPositive = hasDelta && delta >= 0;
                return hasDelta ? (
                  <span className={`ml-2 text-xs flex items-center gap-1 font-medium px-1.5 py-0.5 rounded border ${isPositive ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/30' : 'text-brandRed-700 dark:text-brandRed-300 bg-brandRed-500/10 border-brandRed-500/30'}`}>
                    {isPositive ? <TrendUp weight="bold" className="w-3 h-3" /> : <TrendDown weight="bold" className="w-3 h-3" />}
                    {isPositive ? '+' : '-'}{Math.abs(delta).toFixed(1)}% vs {baseline || 'prior period'}
                  </span>
                ) : baseline ? (
                  <span className="ml-2 text-xs text-muted-foreground flex items-center gap-1 font-medium px-1.5 py-0.5 rounded border border-border/50 bg-secondary/50">
                    No data for {baseline}
                  </span>
                ) : null;
              })()}
            </div>
            <button title="Expand Chart" aria-label="Zoom Revenue Trend" onClick={() => setZoomedChart('trend')} className="p-1.5 hover:bg-secondary rounded-lg text-muted-foreground hover:text-foreground transition-colors">
              <ArrowsOut weight="duotone" className="w-4 h-4" />
            </button>
          </div>
          
          <div className="w-full min-h-[320px] h-80 pt-2 flex flex-col">
            {isLoading ? (
              <div className="h-full w-full flex items-center justify-center p-4">
                <div className="w-full h-full bg-secondary animate-pulse rounded-lg border border-border"></div>
              </div>
            ) : kpis.invoices === 0 ? (
              <div className="h-full flex items-center justify-center text-muted-foreground text-sm">No data for selected period.</div>
            ) : (
              <ChartRenderer type="trend" data={trend} formatCurrency={formatBaseCurrency} />
            )}
          </div>
        </div>

        {/* Category Revenue Donut */}
        <div className="bg-card border border-border rounded-xl p-4 space-y-4 flex flex-col">
          <div className="flex items-start justify-between pb-3 border-b border-border">
            <div className="flex flex-col">
              <div className="flex items-center gap-2">
                <ChartPieSlice weight="duotone" className="w-5 h-5 text-brandBlue-600 dark:text-brandBlue-400" />
                <h3 className="text-base font-bold text-foreground font-display">
                  {drilledCategory ? `Category Revenue: ${drilledCategory}` : 'Category Revenue Allocation'}
                </h3>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {drilledCategory && (
                <button
                  onClick={() => setDrilledCategory(null)}
                  className="text-xs font-semibold text-brandBlue-600 dark:text-brandBlue-400 hover:text-foreground flex items-center gap-1 bg-secondary px-2.5 py-1 rounded-lg border border-border transition-colors"
                >
                  ← Back
                </button>
              )}
              <button title="Expand Chart" aria-label="Zoom Category Revenue" onClick={() => setZoomedChart('donut')} className="p-1.5 hover:bg-secondary rounded-lg text-muted-foreground hover:text-foreground transition-colors">
                <ArrowsOut weight="duotone" className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="w-full min-h-[320px] h-80">
            {isLoading ? (
              <div className="h-full w-full flex items-center justify-center p-4">
                <div className="w-full h-full bg-secondary animate-pulse rounded-lg border border-border"></div>
              </div>
            ) : kpis.invoices === 0 ? (
              <div className="h-full flex items-center justify-center text-muted-foreground text-sm">No data for selected period.</div>
            ) : catRevenue.length === 0 ? (
              <div className="h-full flex items-center justify-center text-muted-foreground text-sm">No revenue data for categories.</div>
            ) : (
              <ChartRenderer 
                type="donut" 
                data={catRevenue} 
                formatCurrency={formatBaseCurrency}
                extraProps={{ maxCatRevenue, onDrill: setDrilledCategory }}
              />
            )}
          </div>
        </div>

        {/* Top Movers Panel */}
        <div className="bg-card border border-border rounded-xl p-4 space-y-4 flex flex-col">
          <div className="flex items-start justify-between pb-3 border-b border-border">
            <div className="flex flex-col">
              <div className="flex items-center gap-2">
                <ChartBar weight="duotone" className="w-5 h-5 text-brandBlue-600 dark:text-brandBlue-400" />
                <h3 className="text-base font-bold text-foreground font-display">Top Movers</h3>
              </div>
              <span className="text-xs text-muted-foreground ml-7 leading-tight mt-0.5">Rank change by volume{baseline ? ` vs ${baseline}` : ''}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setActiveTab('best-selling')}
                className="text-xs font-semibold text-brandBlue-600 dark:text-brandBlue-400 hover:text-foreground flex items-center gap-1 bg-secondary px-2.5 py-1 rounded-lg border border-border transition-colors"
              >
                View full report →
              </button>
              <button title="Expand Chart" aria-label="Zoom Top Movers" onClick={() => setZoomedChart('movers')} className="p-1.5 hover:bg-secondary rounded-lg text-muted-foreground hover:text-foreground transition-colors">
                <ArrowsOut weight="duotone" className="w-4 h-4" />
              </button>
            </div>
          </div>
          
          <div className="w-full min-h-[320px] h-80 pt-2 flex flex-col">
            {isLoading ? (
              <div className="h-full w-full flex items-center justify-center p-4">
                <div className="w-full h-full bg-secondary animate-pulse rounded-lg border border-border"></div>
              </div>
            ) : kpis.invoices === 0 ? (
              <div className="h-full flex items-center justify-center text-muted-foreground text-sm">No data for selected period.</div>
            ) : movers.length === 0 ? (
              <div className="h-full flex items-center justify-center text-muted-foreground text-sm">No products sold yet.</div>
            ) : (
              <ChartRenderer 
                type="movers" 
                data={movers} 
                formatCurrency={formatBaseCurrency}
                extraProps={{
                  onMoverClick: (partName) => {
                    const found = parts.find(p => p.name === partName);
                    if (found) setDetailedPart(found);
                  }
                }}
              />
            )}
          </div>
        </div>

        {/* Payment Method Mix (1 Column) */}
        <div className="bg-card border border-border rounded-xl p-4 space-y-4 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <div className="flex items-center gap-2">
              <CurrencyDollar weight="duotone" className="w-5 h-5 text-brandBlue-600 dark:text-brandBlue-400" />
              <h3 className="text-base font-bold text-foreground font-display">Payment Method Mix</h3>
            </div>
            <button title="Expand Chart" aria-label="Zoom Payment Method Mix" onClick={() => setZoomedChart('payments')} className="p-1.5 hover:bg-secondary rounded-lg text-muted-foreground hover:text-foreground transition-colors">
              <ArrowsOut weight="duotone" className="w-4 h-4" />
            </button>
          </div>
          
          <div className="w-full min-h-[320px] h-80 pt-2 flex flex-col">
            {isLoading ? (
              <div className="h-full w-full flex items-center justify-center p-4">
                <div className="w-full h-full bg-secondary animate-pulse rounded-lg border border-border"></div>
              </div>
            ) : kpis.invoices === 0 ? (
              <div className="h-full flex items-center justify-center text-muted-foreground text-sm">No data for selected period.</div>
            ) : channel === 'online' && onlineMix.length > 0 ? (
              <OnlineMixCard mix={onlineMix} orders={kpis.invoices} revenueLabel={formatBaseCurrency(kpis.revenue)} />
            ) : (
              <ChartRenderer type="payments" data={payments} formatCurrency={formatBaseCurrency} />
            )}
          </div>
        </div>

        {/* Order Status Breakdown (1 Column) */}
        <div className="bg-card border border-border rounded-xl p-4 space-y-4 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <div className="flex items-center gap-2">
              <Package weight="duotone" className="w-5 h-5 text-brandBlue-600 dark:text-brandBlue-400" />
              <h3 className="text-base font-bold text-foreground font-display">Order Status</h3>
              {cancelledCount > 0 && (
                <span className="text-xs text-muted-foreground">
                  {orderStatusTotal} orders · incl. {cancelledCount} cancelled
                </span>
              )}
            </div>
            <button title="Expand Chart" aria-label="Zoom Order Status" onClick={() => setZoomedChart('status')} className="p-1.5 hover:bg-secondary rounded-lg text-muted-foreground hover:text-foreground transition-colors">
              <ArrowsOut weight="duotone" className="w-4 h-4" />
            </button>
          </div>
          
          <div className="w-full min-h-[320px] h-80 pt-2 flex flex-col">
            {isLoading ? (
              <div className="h-full w-full flex items-center justify-center p-4">
                <div className="w-full h-full bg-secondary animate-pulse rounded-lg border border-border"></div>
              </div>
            ) : kpis.invoices === 0 ? (
              <div className="h-full flex items-center justify-center text-muted-foreground text-sm">No data for selected period.</div>
            ) : (
              <ChartRenderer type="status" data={orderStatuses} formatCurrency={formatBaseCurrency} />
            )}
          </div>
        </div>
      </div>

      {/* Invoice Ledger History */}
      <div className="bg-card border border-border rounded-xl p-4 space-y-4">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pb-3 border-b border-border">
          <div className="space-y-1 w-full sm:w-auto">
            <h3 className="text-base font-bold text-foreground font-display">Sales Invoice Ledger</h3>
            <p className="text-xs text-muted-foreground">Reconcile invoices, inspect line items, and download duplicate receipts.</p>
          </div>
          
          <div className="relative w-full sm:w-64">
            <MagnifyingGlass weight="duotone" className="absolute left-3.5 top-2.5 w-3.5 h-3.5 text-muted-foreground" />
            <input 
              type="text" 
              placeholder="Search invoice or customer..."
              value={searchInvoice}
              onChange={(e) => {
                setSearchInvoice(e.target.value);
                setLedgerPage(1);
              }}
              className="w-full bg-background border border-border rounded-lg pl-9 pr-4 py-2 text-xs focus:outline-none focus:border-brandBlue-500 transition-colors text-foreground"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          {filteredTransactions.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground text-sm">No matching transactions logged.</div>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="text-muted-foreground font-semibold uppercase border-b border-border">
                  <th className="py-3 px-3">Invoice Number</th>
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3">Customer</th>
                  <th className="py-3 px-3 text-center">Items Count</th>
                  <th className="py-3 px-3 text-right">Invoiced Amount</th>
                  <th className="py-3 px-3 text-center">Status</th>
                  <th className="py-3 px-3 text-center">View</th>
                  <th className="py-3 px-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(() => {
                  const itemsPerPage = ledgerPageSize;
                  const paginatedTransactions = filteredTransactions.slice(
                    (currentLedgerPage - 1) * itemsPerPage,
                    currentLedgerPage * itemsPerPage
                  );
                  return (
                    <>
                      {paginatedTransactions.map((tx) => {
                        const status = normalizeStatus(tx.status);
                        const StatusIcon = getStatusIcon(status);
                        return (
                        <tr 
                          key={tx.id} 
                          className="hover:bg-secondary transition-colors"
                        >
                          <td className="py-3 px-3 font-semibold text-brandBlue-600 dark:text-brandBlue-400">{tx.invoiceNumber}</td>
                          <td className="py-3 px-3 text-muted-foreground">
                            {new Date(tx.transactionDate).toLocaleDateString(undefined, { 
                              year: 'numeric', 
                              month: 'short', 
                              day: 'numeric' 
                            })}
                          </td>
                          <td className="py-3 px-3 font-medium text-foreground">{tx.customerName}</td>
                          <td className="py-3 px-3 text-center text-muted-foreground">
                            {tx.items.reduce((s, i) => s + i.quantity, 0)} items
                          </td>
                          <td className="py-3 px-3 text-right font-bold text-foreground">
                            {formatBaseCurrency(tx.total)}
                          </td>
                          <td className="py-3 px-3 text-center">
                            <span className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-bold ${getStatusColor(status)}`}>
                              <StatusIcon weight="bold" className="w-3.5 h-3.5" />
                              {status}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-center">
                            <button 
                              aria-label="View Invoice Details"
                              onClick={() => setSelectedInvoice(tx)}
                              className="p-1.5 hover:bg-secondary rounded-lg text-muted-foreground hover:text-foreground transition-colors mx-auto"
                              title="View Invoice Details"
                            >
                              <Eye weight="duotone" className="w-4 h-4" />
                            </button>
                          </td>
                          <td className="py-3 px-3 text-center">
                            <button 
                              aria-label="Download Invoice PDF"
                              onClick={() => buildInvoicePdf(tx, { formatCurrency: formatPdfBaseCurrency, displayCurrency, duplicate: true })}
                              className="p-1.5 hover:bg-secondary rounded-lg text-muted-foreground hover:text-foreground transition-colors mx-auto"
                              title="Download Invoice"
                            >
                              <Download weight="duotone" className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );})}
                    </>
                  );
                })()}
              </tbody>
            </table>
          )}
        </div>
        
        {/* Pagination Controls */}
        {filteredTransactions.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <div className="flex items-center gap-3">
              <p className="text-xs text-muted-foreground">
                Showing {((currentLedgerPage - 1) * ledgerPageSize) + 1} to {Math.min(currentLedgerPage * ledgerPageSize, filteredTransactions.length)} of {filteredTransactions.length} entries
              </p>
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                Rows per page
                <select
                  value={ledgerPageSize}
                  onChange={(e) => {
                    setLedgerPageSize(Number(e.target.value));
                    setLedgerPage(1);
                  }}
                  className="bg-background border border-border rounded-md px-1.5 py-1 text-xs text-foreground"
                >
                  {LEDGER_PAGE_SIZES.map(size => <option key={size} value={size}>{size}</option>)}
                </select>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setLedgerPage(Math.max(1, currentLedgerPage - 1))}
                disabled={currentLedgerPage === 1}
                className="px-3 py-1 text-xs rounded-md border border-border hover:bg-secondary disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-foreground"
              >
                Previous
              </button>
              <span className="text-xs font-semibold text-foreground">Page {currentLedgerPage} of {ledgerPageCount}</span>
              <button
                onClick={() => setLedgerPage(Math.min(ledgerPageCount, currentLedgerPage + 1))}
                disabled={currentLedgerPage >= ledgerPageCount}
                className="px-3 py-1 text-xs rounded-md border border-border hover:bg-secondary disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-foreground"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
      </div>
      )}

      {activeTab === 'daily-sales' && (
        <div role="tabpanel" id="analytics-panel-daily-sales" aria-labelledby="analytics-tab-daily-sales" className="space-y-5">
          {scopeLine}
          <DailySalesSummary transactions={channelTx} showToast={showToast} />
        </div>
      )}
      {activeTab === 'best-selling' && (
        <div role="tabpanel" id="analytics-panel-best-selling" aria-labelledby="analytics-tab-best-selling" className="space-y-5">
          {scopeLine}
          <BestSellingPartsReport transactions={channelTx} parts={parts} showToast={showToast} />
        </div>
      )}
      {activeTab === 'slow-moving' && (
        <div role="tabpanel" id="analytics-panel-slow-moving" aria-labelledby="analytics-tab-slow-moving" className="space-y-5">
          {scopeLine}
          <SlowMovingStockReport transactions={channelTx} allTransactions={localTransactions} parts={parts} showToast={showToast} />
        </div>
      )}
      {activeTab === 'peak-sales' && (
        <div role="tabpanel" id="analytics-panel-peak-sales" aria-labelledby="analytics-tab-peak-sales" className="space-y-5">
          {scopeLine}
          <PeakSalesPeriodReport transactions={channelTx} />
        </div>
      )}

      {/* ZOOM MODAL */}
      {renderPortal(<AnimatePresence>
        {zoomedChart && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[320] flex items-center justify-center p-4 sm:p-8 bg-foreground/55 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              role="dialog"
              aria-modal="true"
              aria-labelledby="zoom-dialog-title"
              className="w-full max-w-5xl h-[80dvh] bg-card border border-border rounded-lg overflow-hidden flex flex-col relative shadow-2xl shadow-black/10 dark:shadow-black/40"
            >
              <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-background shrink-0">
                <div className="flex items-center gap-2">
                  {React.createElement(ZOOM_ICONS[zoomedChart] || ChartBar, { weight: 'duotone', className: 'w-6 h-6 text-brandBlue-600 dark:text-brandBlue-400' })}
                  <h3 id="zoom-dialog-title" className="text-xl font-bold text-foreground font-display">
                    {ZOOM_TITLES[zoomedChart] || 'Chart View'}
                  </h3>
                </div>
                <button ref={zoomCloseRef} aria-label="Close modal" onClick={() => setZoomedChart(null)} className="p-2 hover:bg-secondary text-muted-foreground hover:text-foreground rounded-lg transition-colors">
                  <X weight="bold" className="w-6 h-6" />
                </button>
              </div>
              
              <div className="flex-1 bg-background p-8 min-h-[400px]">
                {zoomedChart === 'trend' && <ChartRenderer type="trend" data={trend} formatCurrency={formatBaseCurrency} />}
                {zoomedChart === 'movers' && (
                  <ChartRenderer 
                    type="movers" 
                    data={movers} 
                    formatCurrency={formatBaseCurrency} 
                    extraProps={{
                      onMoverClick: (partName) => {
                        const found = parts.find(p => p.name === partName);
                        if (found) {
                          setZoomedChart(null);
                          setDetailedPart(found);
                        }
                      }
                    }}
                  />
                )}
                {zoomedChart === 'donut' && (
                  <ChartRenderer 
                    type="donut" 
                    data={catRevenue} 
                    formatCurrency={formatBaseCurrency} 
                    extraProps={{ maxCatRevenue, onDrill: setDrilledCategory }} 
                  />
                )}
                {zoomedChart === 'payments' && (
                  channel === 'online' && onlineMix.length > 0 ? (
                    <OnlineMixCard mix={onlineMix} orders={kpis.invoices} revenueLabel={formatBaseCurrency(kpis.revenue)} />
                  ) : (
                    <ChartRenderer type="payments" data={payments} formatCurrency={formatBaseCurrency} />
                  )
                )}
                {zoomedChart === 'status' && <ChartRenderer type="status" data={orderStatuses} formatCurrency={formatBaseCurrency} />}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>)}

      {/* SELECTED INVOICE SIDE-DRAWER */}
      {renderPortal(<AnimatePresence>
        {selectedInvoice && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={`Invoice ${selectedInvoice.invoiceNumber} details`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[320] flex justify-end bg-foreground/55 backdrop-blur-sm"
          >
            {/* Backdrop click to close */}
            <div className="absolute inset-0" onClick={() => setSelectedInvoice(null)} />
            
            {/* Drawer */}
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="w-full max-w-2xl bg-card h-dvh border-l border-border flex flex-col relative z-10 shadow-2xl shadow-black/10 dark:shadow-black/40"
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-4 px-5 sm:px-6 py-5 border-b border-border bg-background shrink-0">
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">Invoice detail</p>
                  <h3 className="text-lg sm:text-xl font-bold text-foreground font-display flex items-center gap-2 min-w-0">
                    <Receipt className="w-5 h-5 text-brandBlue-600 dark:text-brandBlue-400 shrink-0" />
                    <span className="truncate">
                      Invoice {selectedInvoice.invoiceNumber}
                    </span>
                  </h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    {new Date(selectedInvoice.transactionDate).toLocaleString(undefined, { 
                      year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit'
                    })}
                  </p>
                </div>
                <button 
                  aria-label="Close invoice details"
                  onClick={() => setSelectedInvoice(null)} 
                  className="p-2 hover:bg-secondary text-muted-foreground hover:text-foreground rounded-lg transition-colors bg-background border border-border hover:border-muted-foreground/30"
                >
                  <X weight="bold" className="w-5 h-5" />
                </button>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6 bg-background custom-scrollbar">
                
                {/* Status & Customer Info */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Customer Card */}
                  <div className="bg-secondary/50 rounded-lg p-5 border border-border">
                    <p className="text-xs uppercase tracking-wider text-muted-foreground font-semibold mb-2">Customer Details</p>
                    <p className="font-bold text-foreground text-lg">{selectedInvoice.customerName}</p>
                    <p className="text-sm text-muted-foreground">ID: {selectedInvoice.userId}</p>
                  </div>

                  {/* Status Card */}
                  <div className="rounded-lg p-5 border border-border bg-secondary/50 space-y-4">
                    {(() => {
                      const currentStatus = normalizeStatus(selectedInvoice.status);
                      const StatusIcon = getStatusIcon(currentStatus);
                      const statusChanged = statusDraft !== currentStatus;
                      const needsCancelConfirm = statusDraft === 'Cancelled' && currentStatus !== 'Cancelled';
                      const canUpdate = statusChanged && !isStatusPending && (!needsCancelConfirm || confirmCancel);
                      return (
                        <>
                          <div className="space-y-2">
                            <p className="text-xs uppercase text-muted-foreground font-semibold">Order Status</p>
                            <div className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm font-bold ${getStatusColor(currentStatus)}`}>
                              <StatusIcon weight="bold" className="w-4 h-4" />
                              {currentStatus}
                            </div>
                          </div>

                          <div className="space-y-2">
                            <label htmlFor="invoice-status" className="text-xs font-semibold text-foreground">
                              New order status
                            </label>
                            <div className="relative">
                              <select
                                id="invoice-status"
                                value={statusDraft}
                                onChange={(e) => {
                                  setStatusDraft(e.target.value);
                                  setStatusMessage(null);
                                  setConfirmCancel(false);
                                }}
                                className="w-full appearance-none bg-background border border-border rounded-lg py-2 pl-3 pr-9 text-sm font-semibold text-foreground outline-none focus:border-brandBlue-500"
                              >
                                {ORDER_STATUSES.map(status => (
                                  <option key={status} value={status} className="bg-background text-foreground">
                                    {status}
                                  </option>
                                ))}
                              </select>
                              <CaretDown weight="bold" className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-muted-foreground" />
                            </div>
                          </div>

                          {needsCancelConfirm && (
                            <label className="flex items-start gap-2 rounded-lg border border-brandRed-500/30 bg-brandRed-500/10 p-3 text-xs text-brandRed-700 dark:text-brandRed-300">
                              <input
                                type="checkbox"
                                checked={confirmCancel}
                                onChange={(e) => setConfirmCancel(e.target.checked)}
                                className="mt-0.5"
                              />
                              Confirm this order should be marked cancelled.
                            </label>
                          )}

                          {statusMessage && (
                            <div
                              role={statusMessage.type === 'error' ? 'alert' : 'status'}
                              className={`rounded-lg border p-3 text-xs font-medium ${
                                statusMessage.type === 'error'
                                  ? 'border-brandRed-500/30 bg-brandRed-500/10 text-brandRed-700 dark:text-brandRed-300'
                                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {statusMessage.text}
                            </div>
                          )}

                          <button
                            type="button"
                            disabled={!canUpdate}
                            onClick={() => handleStatusUpdate(selectedInvoice.id, statusDraft)}
                            className="w-full py-2.5 bg-brandBlue-600 hover:bg-brandBlue-500 text-white font-bold rounded-lg flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {isStatusPending ? <ArrowClockwise weight="bold" className="w-4 h-4 animate-spin" /> : <CheckCircle weight="bold" className="w-4 h-4" />}
                            {isStatusPending ? 'Updating status...' : 'Update status'}
                          </button>
                        </>
                      );
                    })()}
                  </div>
                </div>

                {/* Line Items */}
                <div>
                  <h4 className="font-bold text-foreground mb-4 text-lg border-b border-border/50 pb-2">Line Items</h4>
                  <div className="space-y-3">
                    {selectedInvoice.items.map((item, idx) => (
                      <div key={idx} className="flex items-center gap-4 p-4 rounded-lg bg-secondary/30 border border-border hover:bg-secondary/50 transition-colors">
                        <div className="w-12 h-12 rounded-lg bg-background border border-border flex items-center justify-center shrink-0">
                          <Package className="w-6 h-6 text-muted-foreground" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-foreground truncate">{item.name}</p>
                          <p className="text-xs text-muted-foreground">SKU: {item.sku || 'N/A'}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-bold text-foreground">{formatBaseCurrency(item.price * item.quantity)}</p>
                          <p className="text-xs text-muted-foreground">{item.quantity} × {formatBaseCurrency(item.price)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Totals */}
                <div className="bg-secondary/50 rounded-lg p-5 border border-border flex justify-between items-center gap-4">
                  <span className="text-muted-foreground font-semibold uppercase tracking-wider text-sm">Total Amount</span>
                  <span className="text-xl sm:text-2xl font-bold text-foreground text-right">{formatBaseCurrency(selectedInvoice.total)}</span>
                </div>
              </div>
              
              {/* Footer Actions */}
              <div className="p-4 border-t border-border bg-background shrink-0">
                <button 
                  onClick={() => buildInvoicePdf(selectedInvoice, { formatCurrency: formatPdfBaseCurrency, displayCurrency, duplicate: true })}
                  className="w-full py-3 bg-brandBlue-600 hover:bg-brandBlue-500 text-white font-bold rounded-lg flex items-center justify-center gap-2 transition-colors"
                >
                  <Download weight="bold" className="w-5 h-5" />
                  Download PDF Invoice
                </button>
              </div>

            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>)}

      <PartDetailDrawer
        part={detailedPart}
        nestedCategories={categories}
        customerSession={null}
        transactions={localTransactions}
        addToCart={() => {}}
        onClose={() => setDetailedPart(null)}
      />
    </div>
  );
}
