import { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import type { IconName, Role, Screen, Product, Customer } from '../types';
import { Icon } from '../components/Icon';
import { formatMoney } from '../utils/formatters';

interface RecentBillRow {
  id: string;
  invoice_number: string;
  customer_name: string;
  total: number;
  due: number;
  status: string;
}

export function Home({
  setScreen,
  token,
  role = 'employee',
}: {
  setScreen: (s: Screen) => void;
  token: string;
  role?: Role;
}) {
  const { t, lang } = useApp();
  const [summary, setSummary] = useState({
    cash: null as number | null,
    sales: null as number | null,
    date: '',
    profit: null as number | null,
  });
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [recentBills, setRecentBills] = useState<RecentBillRow[]>([]);
  const [setupRequests, setSetupRequests] = useState<
    Array<{ id: string; product_name: string; requested_by_name: string; request_type: string }>
  >([]);
  const [loadingStock, setLoadingStock] = useState(true);
  const [stockError, setStockError] = useState(false);

  const isManagerOrOwner = role === 'owner' || role === 'manager';
  const isTa = lang === 'ta';

  useEffect(() => {
    // 1. Fetch Today's Financial Summary
    api
      .get<{
        date?: string;
        cash?: number;
        cash_inflow?: number;
        collections?: number;
        total_collections_today?: number;
        sales?: number;
        total_sales?: number;
        profit?: number | null;
        gross_profit_today?: number | null;
      }>('/dashboard/today', token)
      .then((data) =>
        setSummary({
          date: data.date || '',
          cash: Number(data.total_collections_today ?? data.collections ?? data.cash_inflow ?? data.cash ?? 0),
          sales: Number(data.total_sales ?? data.sales ?? 0),
          profit:
            isManagerOrOwner && data.profit !== undefined && data.profit !== null
              ? Number(data.profit)
              : null,
        }),
      )
      .catch(() => setSummary({ cash: null, sales: null, profit: null, date: '' }));

    // 2. Fetch Product & Inventory Status
    setLoadingStock(true);
    api
      .get<{ products?: Partial<Product>[] } | Partial<Product>[]>('/products/list', token)
      .then((result) => {
        const rows = Array.isArray(result) ? result : (result.products ?? []);
        const allItems = rows.filter(
          (row): row is Product => Boolean(row.type_id && typeof row.stock === 'number'),
        );
        setProducts(allItems);
        setStockError(false);
      })
      .catch(() => {
        setProducts([]);
        setStockError(true);
      })
      .finally(() => {
        setLoadingStock(false);
      });

    // 3. Fetch Customers for live 19L cans at customers & priority collections
    api
      .get<Customer[]>('/customers/list', token)
      .then((rows) => setCustomers(Array.isArray(rows) ? rows : []))
      .catch(() => setCustomers([]));

    // 4. Fetch Today's Recent Invoices
    api
      .get<RecentBillRow[]>('/invoices/list?date_filter=today&limit=5', token)
      .then((rows) => setRecentBills(Array.isArray(rows) ? rows : []))
      .catch(() => setRecentBills([]));

    // 5. Fetch Pending Staff Setup Requests (Manager / Owner)
    if (isManagerOrOwner) {
      api
        .get<Array<{ id: string; product_name: string; requested_by_name: string; request_type: string }>>(
          '/setup-requests',
          token,
        )
        .then((rows) => setSetupRequests(Array.isArray(rows) ? rows : []))
        .catch(() => setSetupRequests([]));
    }
  }, [token, isManagerOrOwner]);

  const openStockForProduct = (typeId?: string) => {
    if (typeId) {
      try {
        sessionStorage.setItem('wb_selected_stock_type_id', typeId);
      } catch {
        // ignore
      }
    }
    setScreen('stock');
  };

  // Live 19L can stats (never hardcoded)
  const can19L = products.find(
    (p) => Boolean(p.is_returnable) || String(p.type_id).includes('19L') || p.name.includes('19 L') || p.name.includes('19L'),
  );
  const can19Stock = can19L ? Number(can19L.stock ?? 0) : 0;
  const can19Used = can19L ? Number(can19L.used_empties_count ?? 0) : 0;
  const can19Damaged = can19L ? Number(can19L.damaged_empties_count ?? 0) : 0;
  const cansAtCustomers = customers.reduce((sum, c) => sum + Number(c.cans ?? 0), 0);

  // Top overdue / held-can accounts
  const priorityCustomers = customers
    .filter((c) => Number(c.balance ?? 0) > 0 || Number(c.cans ?? 0) > 0)
    .sort((a, b) => Number(b.balance ?? 0) - Number(a.balance ?? 0) || Number(b.cans ?? 0) - Number(a.cans ?? 0))
    .slice(0, 4);

  // Filter low stock products for attention
  const lowStockItems = products
    .filter((p) => (p.stock ?? 0) === 0 || ((p.low_stock_limit ?? 0) > 0 && (p.stock ?? 0) <= p.low_stock_limit!))
    .sort((a, b) => (a.stock ?? 0) - (b.stock ?? 0));

  const quickActions: Array<{
    screen: Screen;
    icon: IconName;
    title: string;
    desc: string;
    tag: string;
    accentColor: string;
  }> = [
    {
      screen: 'sale',
      icon: 'sale',
      title: t('newSaleInvoiceTitle'),
      desc: t('newSaleInvoiceDesc'),
      tag: 'Alt+1',
      accentColor: '#0284C7',
    },
    {
      screen: 'stock',
      icon: 'stock',
      title: t('inventoryIntakeTitle'),
      desc: t('inventoryIntakeDesc'),
      tag: 'Alt+2',
      accentColor: '#16A34A',
    },
    {
      screen: 'payments',
      icon: 'wallet',
      title: t('creditCollectionsTitle'),
      desc: t('creditCollectionsDesc'),
      tag: 'Alt+3',
      accentColor: '#D97706',
    },
    {
      screen: 'reports',
      icon: 'chart',
      title: t('financialReportsTitle'),
      desc: t('financialReportsDesc'),
      tag: 'Alt+4',
      accentColor: '#7C3AED',
    },
  ];

  const formattedDate = (summary.date ? new Date(`${summary.date}T12:00:00`) : new Date()).toLocaleDateString(
    isTa ? 'ta-LK' : 'en-GB',
    {
      timeZone: 'Asia/Colombo',
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    },
  );

  return (
    <div className="pro-dashboard inside-scroll">
      {/* 1. Header Bar */}
      <div className="pro-header">
        <div>
          <div className="pro-header-badge">
            <span className="pro-pulse-dot" />
            <span>{t('liveStatus')}</span>
          </div>
          <h1 className="pro-title">
            {t('executiveOverview')}
          </h1>
          <p className="pro-subtitle">
            {`${formattedDate} • ${t('dashboardSubtitle')}`}
          </p>
        </div>

        <div className="pro-header-actions">
          <button
            type="button"
            className="pro-btn-secondary"
            onClick={() => setScreen('payments')}
            title={t('receivePayment')}
          >
            <Icon name="wallet" size={16} />
            <span>{t('receivePayment')}</span>
          </button>

          <button
            type="button"
            className="pro-btn-primary"
            onClick={() => setScreen('sale')}
            title={t('newInvoice')}
          >
            <Icon name="sale" size={16} />
            <span>{t('newInvoice')}</span>
          </button>
        </div>
      </div>

      {/* 2. Top 4 Executive KPI Cards */}
      <div className="pro-kpi-grid">
        {/* KPI 1: Gross Sales */}
        <div className="pro-kpi-card">
          <div className="pro-kpi-top">
            <span className="pro-kpi-label">{t('todayRevenue')}</span>
            <span className="pro-kpi-icon blue">
              <Icon name="sale" size={16} />
            </span>
          </div>
          <div className="pro-kpi-val">
            {summary.sales === null ? '—' : formatMoney(summary.sales)}
          </div>
          <div className="pro-kpi-foot">
            <span className="pro-badge-neutral">{t('grossBilled')}</span>
            <span>{t('todaySalesNote')}</span>
          </div>
        </div>

        {/* KPI 2: Collections */}
        <div className="pro-kpi-card">
          <div className="pro-kpi-top">
            <span className="pro-kpi-label">{t('totalCollections')}</span>
            <span className="pro-kpi-icon green">
              <Icon name="wallet" size={16} />
            </span>
          </div>
          <div className="pro-kpi-val text-green">
            {summary.cash === null ? '—' : formatMoney(summary.cash)}
          </div>
          <div className="pro-kpi-foot">
            <span className="pro-badge-success">{t('cashAndBank')}</span>
            <span>{t('inflowToday')}</span>
          </div>
        </div>

        {/* KPI 3: Gross Profit or Invoice Count */}
        <div className="pro-kpi-card">
          <div className="pro-kpi-top">
            <span className="pro-kpi-label">
              {isManagerOrOwner ? t('estGrossProfit') : t('staffLevel')}
            </span>
            <span className="pro-kpi-icon purple">
              <Icon name="chart" size={16} />
            </span>
          </div>
          <div
            className="pro-kpi-val"
            style={
              summary.profit !== null && summary.profit < 0
                ? { color: '#DC2626' }
                : { color: isManagerOrOwner ? '#7C3AED' : '#0F172A' }
            }
          >
            {isManagerOrOwner ? (summary.profit !== null ? formatMoney(summary.profit) : '—') : t('activeTerminal')}
          </div>
          <div className="pro-kpi-foot">
            <span className="pro-badge-neutral">
              {isManagerOrOwner ? t('fifoMargin') : isTa ? t(role) : role.toUpperCase()}
            </span>
            <span>{t('excludesExpenses')}</span>
          </div>
        </div>

        {/* KPI 4: 19L Can Stock */}
        <div className="pro-kpi-card">
          <div className="pro-kpi-top">
            <span className="pro-kpi-label">{t('returnable19L')}</span>
            <span className="pro-kpi-icon amber">
              <Icon name="bottle" size={16} />
            </span>
          </div>
          <div className="pro-kpi-val">
            {can19Stock} <span style={{ fontSize: 14, fontWeight: 600, color: '#64748B' }}>{t('filled')}</span>
          </div>
          <div className="pro-kpi-foot">
            <span className="pro-badge-amber">{can19Used} {t('empties')}</span>
            <span>{can19Damaged} {t('damagedAtPlant')}</span>
          </div>
        </div>
      </div>

      {/* 3. Main Dashboard Body (65% / 35%) */}
      <div className="pro-body-grid">
        {/* Left Column: Core Workflows */}
        <div className="pro-col-main">
          <div className="pro-card">
            <div className="pro-card-header">
              <div>
                <h2 className="pro-card-title">
                  {t('operationsHub')}
                </h2>
                <p className="pro-card-subtitle">
                  {t('operationsSub')}
                </p>
              </div>
            </div>

            <div className="pro-actions-list">
              {quickActions.map((act) => (
                <div
                  key={act.screen}
                  className="pro-action-row"
                  onClick={() => setScreen(act.screen)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && setScreen(act.screen)}
                >
                  <div
                    className="pro-action-avatar"
                    style={{ backgroundColor: `${act.accentColor}15`, color: act.accentColor }}
                  >
                    <Icon name={act.icon} size={20} />
                  </div>

                  <div className="pro-action-info">
                    <div className="pro-action-title-row">
                      <b className="pro-action-title">{act.title}</b>
                      <span className="pro-shortcut-pill">{act.tag}</span>
                    </div>
                    <p className="pro-action-desc">{act.desc}</p>
                  </div>

                  <div className="pro-action-arrow">
                    <span style={{ fontSize: 16, fontWeight: 700 }}>→</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Today's Recent Invoices */}
          <div className="pro-card">
            <div className="pro-card-header">
              <div>
                <h2 className="pro-card-title">{t('recentBillsToday')}</h2>
                <p className="pro-card-subtitle">{t('recentBillsSub')}</p>
              </div>
              <button
                type="button"
                className="pro-link-btn"
                onClick={() => setScreen('reports')}
              >
                {t('viewAll')} →
              </button>
            </div>

            {recentBills.length === 0 ? (
              <div style={{ padding: '14px 12px', textAlign: 'center', color: '#64748B', fontSize: 13 }}>
                {t('noRecentBills')}
              </div>
            ) : (
              <div className="pro-stock-alert-list">
                {recentBills.map((b) => (
                  <div
                    key={b.id || b.invoice_number}
                    className="pro-stock-alert-item"
                    style={{ cursor: 'pointer' }}
                    onClick={() => setScreen('reports')}
                  >
                    <div className="pro-stock-alert-info">
                      <b className="pro-stock-name">{b.invoice_number}</b>
                      <span className="pro-stock-sku">{b.customer_name}</span>
                    </div>
                    <div className="pro-stock-alert-actions">
                      <b className="tabular-nums" style={{ fontSize: 13.5, color: '#0F172A' }}>
                        {formatMoney(Number(b.total || 0))}
                      </b>
                      <span className={`pro-stock-pill ${b.due > 0 ? 'warning' : ''}`} style={b.due > 0 ? undefined : { background: '#DCFCE7', color: '#166534' }}>
                        {b.due > 0 ? `${t('dueLabel')}: ${formatMoney(b.due)}` : t('paidBadge')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Inventory Health & 19L Containers */}
        <div className="pro-col-side">
          {/* 19L Container Tracking Card */}
          <div className="pro-card">
            <div className="pro-card-header">
              <div>
                <h2 className="pro-card-title">
                  {t('canCirculation')}
                </h2>
                <p className="pro-card-subtitle">
                  {t('canCirculationSub')}
                </p>
              </div>
              <button
                type="button"
                className="pro-link-btn"
                onClick={() => openStockForProduct(can19L?.type_id)}
              >
                {t('manage')} →
              </button>
            </div>

            <div className="pro-container-matrix">
              <button
                type="button"
                className="pro-matrix-cell"
                style={{ cursor: 'pointer', border: 'none', textAlign: 'center' }}
                onClick={() => openStockForProduct(can19L?.type_id)}
              >
                <span className="pro-matrix-label">{t('fullAtPlant')}</span>
                <b className="pro-matrix-val text-green">{can19Stock}</b>
              </button>
              <button
                type="button"
                className="pro-matrix-cell"
                style={{ cursor: 'pointer', border: 'none', textAlign: 'center' }}
                onClick={() => openStockForProduct(can19L?.type_id)}
              >
                <span className="pro-matrix-label">{t('emptyAtPlant')}</span>
                <b className="pro-matrix-val text-amber">{can19Used}</b>
              </button>
              <button
                type="button"
                className="pro-matrix-cell"
                style={{ cursor: 'pointer', border: 'none', textAlign: 'center' }}
                onClick={() => setScreen('customers')}
              >
                <span className="pro-matrix-label">{t('atCustomers')}</span>
                <b className="pro-matrix-val text-blue">{cansAtCustomers}</b>
              </button>
              <button
                type="button"
                className="pro-matrix-cell"
                style={{ cursor: 'pointer', border: 'none', textAlign: 'center' }}
                onClick={() => openStockForProduct(can19L?.type_id)}
              >
                <span className="pro-matrix-label">{t('damagedCount')}</span>
                <b className="pro-matrix-val text-red">{can19Damaged}</b>
              </button>
            </div>
          </div>

          {/* Low Stock Alerts Card */}
          <div className="pro-card">
            <div className="pro-card-header">
              <div>
                <h2 className="pro-card-title">
                  {t('stockAlerts')}
                </h2>
                <p className="pro-card-subtitle">
                  {t('stockAlertsSub')}
                </p>
              </div>
              <button
                type="button"
                className="pro-link-btn"
                onClick={() => openStockForProduct()}
              >
                {t('viewAll')} →
              </button>
            </div>

            {loadingStock ? (
              <div style={{ display: 'grid', gap: 8, padding: '4px 0' }} aria-label={t('loadingInventory')}>
                <div className="wbm-skeleton-row" />
                <div className="wbm-skeleton-row" />
              </div>
            ) : stockError ? (
              <div style={{ padding: '16px', color: '#DC2626', fontSize: 13 }}>
                {t('unableLoadInventory')}
              </div>
            ) : lowStockItems.length > 0 ? (
              <div className="pro-stock-alert-list">
                {lowStockItems.slice(0, 5).map((item) => {
                  const isZero = (item.stock ?? 0) === 0;
                  return (
                    <div key={item.type_id} className="pro-stock-alert-item">
                      <div className="pro-stock-alert-info">
                        <b className="pro-stock-name">
                          {isTa && item.ta ? item.ta : item.name}
                        </b>
                        <span className="pro-stock-sku">
                          {item.unit} • {t('threshold')}: {item.low_stock_limit ?? 10}
                        </span>
                      </div>

                      <div className="pro-stock-alert-actions">
                        <span className={`pro-stock-pill ${isZero ? 'danger' : 'warning'}`}>
                          {isZero ? t('outOfStock') : `${item.stock} ${t('left')}`}
                        </span>
                        <button
                          type="button"
                          className="pro-btn-restock"
                          onClick={() => openStockForProduct(item.type_id)}
                          title={t('restock')}
                        >
                          {t('restock')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="pro-stock-healthy-state">
                <span className="pro-healthy-check">✓</span>
                <div>
                  <b style={{ color: '#166534', fontSize: 13.5, display: 'block' }}>
                    {t('allHealthy')}
                  </b>
                  <small style={{ color: '#15803D', fontSize: 12 }}>
                    {t('allHealthySub')}
                  </small>
                </div>
              </div>
            )}
          </div>

          {/* Pending Staff Setup Requests (Manager / Owner) */}
          {isManagerOrOwner && setupRequests.length > 0 && (
            <div className="pro-card" style={{ borderLeft: '4px solid #0284C7' }}>
              <div className="pro-card-header">
                <div>
                  <h2 className="pro-card-title">
                    {isTa ? `பணியாளர் கோரிக்கைகள் (${setupRequests.length})` : `Staff Setup Requests (${setupRequests.length})`}
                  </h2>
                  <p className="pro-card-subtitle">
                    {isTa ? 'அமைக்க அல்லது மீட்கக் கோரப்பட்ட பொருட்கள்' : 'Products requested by cashiers'}
                  </p>
                </div>
                <button
                  type="button"
                  className="pro-link-btn"
                  onClick={() => setScreen('stock')}
                >
                  {isTa ? 'சரக்கில் காண்க' : 'Act in Stock'} →
                </button>
              </div>
              <div className="pro-stock-alert-list">
                {setupRequests.slice(0, 4).map((req) => (
                  <div key={req.id} className="pro-stock-alert-item">
                    <div className="pro-stock-alert-info">
                      <b className="pro-stock-name">{req.product_name}</b>
                      <span className="pro-stock-sku">
                        {isTa ? `கோரியவர்: ${req.requested_by_name}` : `Requested by ${req.requested_by_name}`}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="pro-btn-restock"
                      onClick={() => setScreen('stock')}
                    >
                      {isTa ? 'அமைக்கவும்' : 'Review'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Priority Collections & Held Cans */}
          <div className="pro-card">
            <div className="pro-card-header">
              <div>
                <h2 className="pro-card-title">{t('priorityAccounts')}</h2>
                <p className="pro-card-subtitle">{t('priorityAccountsSub')}</p>
              </div>
              <button
                type="button"
                className="pro-link-btn"
                onClick={() => setScreen('payments')}
              >
                {t('collectNow')} →
              </button>
            </div>

            {priorityCustomers.length === 0 ? (
              <div style={{ padding: '12px', textAlign: 'center', color: '#64748B', fontSize: 13 }}>
                {t('noOverdueBalances')}
              </div>
            ) : (
              <div className="pro-stock-alert-list">
                {priorityCustomers.map((c) => (
                  <div key={c.id} className="pro-stock-alert-item">
                    <div className="pro-stock-alert-info">
                      <b className="pro-stock-name">
                        {isTa && c.name_ta ? c.name_ta : c.name}
                      </b>
                      <span className="pro-stock-sku">
                        {c.cans > 0 ? `${c.cans} ${t('cansLabel')}` : c.phone || '—'}
                      </span>
                    </div>
                    <div className="pro-stock-alert-actions">
                      {c.balance > 0 && (
                        <span className="pro-stock-pill warning">
                          {formatMoney(c.balance)}
                        </span>
                      )}
                      <button
                        type="button"
                        className="pro-btn-restock"
                        onClick={() => setScreen('payments')}
                      >
                        {t('collectNow')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
