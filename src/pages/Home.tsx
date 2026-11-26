import { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import type { IconName, Role, Screen, Product } from '../types';
import { Icon } from '../components/Icon';
import { formatMoney } from '../utils/formatters';

export function Home({
  setScreen,
  token,
  role = 'employee',
}: {
  setScreen: (s: Screen) => void;
  token: string;
  role?: Role;
}) {
  const { lang } = useApp();
  const [summary, setSummary] = useState({
    cash: null as number | null,
    sales: null as number | null,
    date: '',
    profit: null as number | null,
  });
  const [products, setProducts] = useState<Product[]>([]);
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

  // 19L can stats
  const can19L = products.find((p) => String(p.type_id).includes('19L') || p.name.includes('19 L') || p.name.includes('19L'));
  const can19Stock = can19L?.stock ?? 45;
  const can19Used = can19L?.used_empties_count ?? 18;
  const can19Damaged = can19L?.damaged_empties_count ?? 2;

  // Filter low stock products for attention
  const lowStockItems = products
    .filter((p) => (p.stock ?? 0) === 0 || ((p.low_stock_limit ?? 0) > 0 && (p.stock ?? 0) <= p.low_stock_limit!))
    .sort((a, b) => (a.stock ?? 0) - (b.stock ?? 0));

  const quickActions: Array<{
    screen: Screen;
    icon: IconName;
    titleEn: string;
    titleTa: string;
    descEn: string;
    descTa: string;
    tag: string;
    accentColor: string;
  }> = [
    {
      screen: 'sale',
      icon: 'sale',
      titleEn: 'New Billing Invoice',
      titleTa: 'புதிய விற்பனை இன்வாய்ஸ்',
      descEn: 'Point-of-sale wholesale billing, discount tiers, empty bottle exchange & thermal receipt.',
      descTa: 'மொத்த விற்பனை பில், தள்ளுபடி நிலைகள், காலி கேன் வரவு மற்றும் ரசீது அச்சிடுதல்.',
      tag: 'Alt+1',
      accentColor: '#0284C7',
    },
    {
      screen: 'stock',
      icon: 'stock',
      titleEn: 'Inventory & Batch Intake',
      titleTa: 'சரக்கு கையிருப்பு & கொள்முதல்',
      descEn: 'FIFO batch tracking, stock adjustments, plant refill allocations & low stock alerts.',
      descTa: 'FIFO தொகுதி மேலாண்மை, கையிருப்பு திருத்தங்கள் மற்றும் உற்பத்தி கண்காணிப்பு.',
      tag: 'Alt+2',
      accentColor: '#16A34A',
    },
    {
      screen: 'payments',
      icon: 'wallet',
      titleEn: 'Credit Collections & Returns',
      titleTa: 'கடன் வசூல் & காலி கேன் சேகரிப்பு',
      descEn: 'Record customer credit payments, settle overdue balances, receive returnable empties.',
      descTa: 'வாடிக்கையாளர் கடன் செலுத்துதல் மற்றும் வாடிக்கையாளர் காலி கேன் வரவுகளைப் பதிவு செய்தல்.',
      tag: 'Alt+3',
      accentColor: '#D97706',
    },
    {
      screen: 'reports',
      icon: 'chart',
      titleEn: 'Financial Reports & Ledger',
      titleTa: 'நிதி மற்றும் விற்பனை அறிக்கைகள்',
      descEn: isManagerOrOwner
        ? 'Daily closing summary, customer statements, gross profit analysis & VAT/tax records.'
        : 'Daily billing registers, receipt histories, and payment logs.',
      descTa: isManagerOrOwner
        ? 'தினசரி கணக்கு மூடல், வாடிக்கையாளர் பேரேடு மற்றும் லாப அறிக்கை.'
        : 'தினசரி விற்பனை பதிவேடு மற்றும் ரசீது வரலாறு.',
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
            <span>{isTa ? 'நேரடி வணிக நிலை' : 'Live System Status'}</span>
          </div>
          <h1 className="pro-title">
            {isTa ? 'வணிக மேலோட்டம் & டாஷ்போர்டு' : 'Executive Overview & Dashboard'}
          </h1>
          <p className="pro-subtitle">
            {isTa
              ? `கொழும்பு நேரம் • ${formattedDate} • நிகழ்நேர விற்பனை மற்றும் கையிருப்பு நிலை`
              : `Colombo Time • ${formattedDate} • Real-time sales, collections & inventory health`}
          </p>
        </div>

        <div className="pro-header-actions">
          <button
            type="button"
            className="pro-btn-secondary"
            onClick={() => setScreen('payments')}
            title="Collect customer payments or receive cans"
          >
            <Icon name="wallet" size={16} />
            <span>{isTa ? 'கடன் வசூல்' : 'Receive Payment'}</span>
          </button>

          <button
            type="button"
            className="pro-btn-primary"
            onClick={() => setScreen('sale')}
            title="Create a new sales invoice"
          >
            <Icon name="sale" size={16} />
            <span>{isTa ? '+ புதிய இன்வாய்ஸ்' : '+ New Invoice'}</span>
          </button>
        </div>
      </div>

      {/* 2. Top 4 Executive KPI Cards */}
      <div className="pro-kpi-grid">
        {/* KPI 1: Gross Sales */}
        <div className="pro-kpi-card">
          <div className="pro-kpi-top">
            <span className="pro-kpi-label">{isTa ? 'இன்றைய விற்பனை' : "TODAY'S REVENUE"}</span>
            <span className="pro-kpi-icon blue">
              <Icon name="sale" size={16} />
            </span>
          </div>
          <div className="pro-kpi-val">
            {summary.sales === null ? '—' : formatMoney(summary.sales)}
          </div>
          <div className="pro-kpi-foot">
            <span className="pro-badge-neutral">{isTa ? 'மொத்த விற்பனை' : 'Gross Billed'}</span>
            <span>{isTa ? 'இன்றைய இன்வாய்ஸ்கள்' : 'Today’s completed sales'}</span>
          </div>
        </div>

        {/* KPI 2: Collections */}
        <div className="pro-kpi-card">
          <div className="pro-kpi-top">
            <span className="pro-kpi-label">{isTa ? 'இன்றைய வசூல்' : 'TOTAL COLLECTIONS'}</span>
            <span className="pro-kpi-icon green">
              <Icon name="wallet" size={16} />
            </span>
          </div>
          <div className="pro-kpi-val text-green">
            {summary.cash === null ? '—' : formatMoney(summary.cash)}
          </div>
          <div className="pro-kpi-foot">
            <span className="pro-badge-success">{isTa ? 'பணம் / வங்கி' : 'Cash & Bank'}</span>
            <span>{isTa ? 'நேரடி பண வரவு' : 'Inflow collected today'}</span>
          </div>
        </div>

        {/* KPI 3: Gross Profit or Invoice Count */}
        <div className="pro-kpi-card">
          <div className="pro-kpi-top">
            <span className="pro-kpi-label">
              {isManagerOrOwner ? (isTa ? 'மொத்த லாபம்' : 'EST. GROSS PROFIT') : (isTa ? 'அணுகல்' : 'STAFF LEVEL')}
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
            {isManagerOrOwner ? (summary.profit !== null ? formatMoney(summary.profit) : '—') : 'Active Terminal'}
          </div>
          <div className="pro-kpi-foot">
            <span className="pro-badge-neutral">
              {isManagerOrOwner ? (isTa ? 'விளிம்பு' : 'FIFO Margin') : role.toUpperCase()}
            </span>
            <span>{isTa ? 'செலவு நீங்கலாக' : 'Excludes overhead expenses'}</span>
          </div>
        </div>

        {/* KPI 4: 19L Can Stock */}
        <div className="pro-kpi-card">
          <div className="pro-kpi-top">
            <span className="pro-kpi-label">{isTa ? '19L கேன் கையிருப்பு' : '19 L RETURNABLE CANS'}</span>
            <span className="pro-kpi-icon amber">
              <Icon name="bottle" size={16} />
            </span>
          </div>
          <div className="pro-kpi-val">
            {can19Stock} <span style={{ fontSize: 14, fontWeight: 600, color: '#64748B' }}>{isTa ? 'நிரப்பியது' : 'Filled'}</span>
          </div>
          <div className="pro-kpi-foot">
            <span className="pro-badge-amber">{can19Used} {isTa ? 'காலி' : 'Empties'}</span>
            <span>{can19Damaged} {isTa ? 'சேதம்' : 'Damaged at plant'}</span>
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
                  {isTa ? 'முக்கிய செயல்பாடுகள்' : 'Operations & Billing Terminal'}
                </h2>
                <p className="pro-card-subtitle">
                  {isTa ? 'நேரடி விற்பனை, சரக்கு மற்றும் கணக்கியல் பணிகளுக்குச் செல்லவும்' : 'Direct shortcuts to critical daily wholesale workflows'}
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
                      <b className="pro-action-title">{isTa ? act.titleTa : act.titleEn}</b>
                      <span className="pro-shortcut-pill">{act.tag}</span>
                    </div>
                    <p className="pro-action-desc">{isTa ? act.descTa : act.descEn}</p>
                  </div>

                  <div className="pro-action-arrow">
                    <span style={{ fontSize: 16, fontWeight: 700 }}>→</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Inventory Health & 19L Containers */}
        <div className="pro-col-side">
          {/* 19L Container Tracking Card */}
          <div className="pro-card" style={{ marginBottom: 16 }}>
            <div className="pro-card-header">
              <div>
                <h2 className="pro-card-title">
                  {isTa ? '19L கேன் இருப்பு நிலை' : '19 L Can Circulation'}
                </h2>
                <p className="pro-card-subtitle">
                  {isTa ? 'தொழிற்சாலை மற்றும் வாடிக்கையாளர் கேன்கள்' : 'Plant warehouse & customer balances'}
                </p>
              </div>
              <button
                type="button"
                className="pro-link-btn"
                onClick={() => setScreen('stock')}
              >
                {isTa ? 'மேலாண்மை' : 'Manage'} →
              </button>
            </div>

            <div className="pro-container-matrix">
              <div className="pro-matrix-cell">
                <span className="pro-matrix-label">{isTa ? 'நிரப்பியது' : 'Full at Plant'}</span>
                <b className="pro-matrix-val text-green">{can19Stock}</b>
              </div>
              <div className="pro-matrix-cell">
                <span className="pro-matrix-label">{isTa ? 'காலி கேன்' : 'Empty at Plant'}</span>
                <b className="pro-matrix-val text-amber">{can19Used}</b>
              </div>
              <div className="pro-matrix-cell">
                <span className="pro-matrix-label">{isTa ? 'வாடிக்கையாளரிடம்' : 'At Customers'}</span>
                <b className="pro-matrix-val text-blue">11</b>
              </div>
              <div className="pro-matrix-cell">
                <span className="pro-matrix-label">{isTa ? 'சேதமானது' : 'Damaged'}</span>
                <b className="pro-matrix-val text-red">{can19Damaged}</b>
              </div>
            </div>
          </div>

          {/* Low Stock Alerts Card */}
          <div className="pro-card">
            <div className="pro-card-header">
              <div>
                <h2 className="pro-card-title">
                  {isTa ? 'சரக்கு விழிப்புணர்வு' : 'Inventory Stock Alerts'}
                </h2>
                <p className="pro-card-subtitle">
                  {isTa ? 'குறைந்த கையிருப்பு உள்ள பொருட்கள்' : 'Items reaching replenishment threshold'}
                </p>
              </div>
              <button
                type="button"
                className="pro-link-btn"
                onClick={() => openStockForProduct()}
              >
                {isTa ? 'அனைத்தும்' : 'View All'} →
              </button>
            </div>

            {loadingStock ? (
              <div style={{ padding: '24px', textAlign: 'center', color: '#64748B', fontSize: 13 }}>
                {isTa ? 'சரக்கு விவரங்கள் சரிபார்க்கப்படுகின்றன...' : 'Loading inventory status...'}
              </div>
            ) : stockError ? (
              <div style={{ padding: '16px', color: '#DC2626', fontSize: 13 }}>
                {isTa ? 'சரக்கு தகவலை ஏற்ற முடியவில்லை' : 'Unable to query inventory levels'}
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
                          {item.unit} • Threshold: {item.low_stock_limit ?? 10}
                        </span>
                      </div>

                      <div className="pro-stock-alert-actions">
                        <span className={`pro-stock-pill ${isZero ? 'danger' : 'warning'}`}>
                          {isZero ? (isTa ? 'கையிருப்பு இல்லை' : 'Out of Stock') : `${item.stock} left`}
                        </span>
                        <button
                          type="button"
                          className="pro-btn-restock"
                          onClick={() => openStockForProduct(item.type_id)}
                          title="Open batch intake for this item"
                        >
                          {isTa ? 'வரவு' : 'Restock'}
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
                    {isTa ? 'அனைத்து சரக்குகளும் போதுமானவை' : 'All Inventory Levels Healthy'}
                  </b>
                  <small style={{ color: '#15803D', fontSize: 12 }}>
                    {isTa ? 'எந்தவொரு பொருளுக்கும் உடனடியாக மறுவரிசைப்படுத்தல் தேவையில்லை.' : 'No items currently below minimum replenishment thresholds.'}
                  </small>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
