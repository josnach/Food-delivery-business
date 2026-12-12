import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CalendarDays,
  CreditCard,
  Download,
  Package,
  RefreshCw,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import './admin-reports.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

type CountRow = {
  status: string;
  count: number;
};

type DailyRow = {
  date: string;
  orders: number;
  revenueKobo: number;
  refundsKobo: number;
  netRevenueKobo: number;
};

type ReportData = {
  dateRange: { from: string; to: string };
  sales: {
    revenueKobo: number;
    grossRevenueKobo: number;
    totalRefundedKobo: number;
    refundCount: number;
    netRevenueKobo: number;
    successfulPaymentCount: number;
    averagePaymentKobo: number;
  };
  orders: {
    total: number;
    completed: number;
    cancelled: number;
    outstandingCount: number;
    outstandingKobo: number;
    byStatus: CountRow[];
  };
  payments: { byStatus: CountRow[] };
  daily: DailyRow[];
  topProducts: {
    productName: string;
    variant: string | null;
    quantity: number;
    salesKobo: number;
  }[];
  catering: {
    enquiries: number;
    enquiriesByStatus: CountRow[];
    bookings: number;
    bookingValueKobo: number;
    depositsKobo: number;
    outstandingBalanceKobo: number;
    bookingsByStatus: CountRow[];
  };
};

interface AdminReportsProps {
  token: string;
}

function lagosToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function daysAgo(value: string, days: number) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

const money = (amountKobo: number) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(amountKobo / 100);

const label = (value: string) =>
  value.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());

const dateLabel = (value: string) =>
  new Date(`${value}T12:00:00+01:00`).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
  });

function csvCell(value: string | number) {
  let text = String(value ?? '');

  // Prevent spreadsheet formula injection in text fields.
  if (typeof value === 'string' && /^[\s]*[=+\-@]/.test(text)) {
    text = `'${text}`;
  }

  return `"${text.replace(/"/g, '""')}"`;
}
export default function AdminReports({ token }: AdminReportsProps) {
  const today = useMemo(() => lagosToday(), []);
  const [from, setFrom] = useState(() => daysAgo(lagosToday(), 29));
  const [to, setTo] = useState(today);
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const params = new URLSearchParams({ from, to });
      const response = await fetch(`${API_URL}/admin/reports?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      const result = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          result?.error?.message ?? 'Unable to load business reports.',
        );
      }

      setReport(result.data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load business reports.',
      );
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, [token, from, to]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const maxRevenue = Math.max(
    ...(report?.daily.map((item) => item.revenueKobo) ?? [0]),
    1,
  );
  const maxOrders = Math.max(
    ...(report?.daily.map((item) => item.orders) ?? [0]),
    1,
  );

  const setPreset = (days: number) => {
    const end = lagosToday();
    setFrom(daysAgo(end, days - 1));
    setTo(end);
  };

  const handleExportCsv = () => {
    if (!report) return;

    const rows: (string | number)[][] = [
      ["VEE'S TASTE - BUSINESS REPORT"],
      ['From', report.dateRange.from],
      ['To', report.dateRange.to],
      ['Timezone', 'Africa/Lagos'],
      [],
      ['SALES SUMMARY'],
      ['Metric', 'Value', 'Unit'],
      ['Gross collections', report.sales.grossRevenueKobo / 100, 'NGN'],
      ['Total refunds', report.sales.totalRefundedKobo / 100, 'NGN'],
      ['Refund transactions', report.sales.refundCount, 'Count'],
      ['Net collections', report.sales.netRevenueKobo / 100, 'NGN'],
      ['Successful payments', report.sales.successfulPaymentCount, 'Count'],
      ['Average successful payment', report.sales.averagePaymentKobo / 100, 'NGN'],
      [],
      ['ORDER SUMMARY'],
      ['Metric', 'Value', 'Unit'],
      ['Orders placed', report.orders.total, 'Count'],
      ['Completed orders', report.orders.completed, 'Count'],
      ['Cancelled orders', report.orders.cancelled, 'Count'],
      ['Outstanding orders', report.orders.outstandingCount, 'Count'],
      ['Outstanding order value', report.orders.outstandingKobo / 100, 'NGN'],
      [],
      ['ORDERS BY STATUS'],
      ['Status', 'Count'],
      ...report.orders.byStatus.map((item) => [item.status, item.count]),
      [],
      ['PAYMENTS BY STATUS'],
      ['Status', 'Count'],
      ...report.payments.byStatus.map((item) => [item.status, item.count]),
      [],
      ['DAILY PERFORMANCE'],
      ['Date', 'Orders', 'Gross collections (NGN)', 'Refunds (NGN)', 'Net collections (NGN)'],
      ...report.daily.map((item) => [
        item.date,
        item.orders,
        item.revenueKobo / 100,
        item.refundsKobo / 100,
        item.netRevenueKobo / 100,
      ]),
      [],
      ['BEST-SELLING PRODUCTS'],
      ['Product', 'Variant', 'Quantity sold', 'Sales (NGN)'],
      ...report.topProducts.map((item) => [
        item.productName,
        item.variant ?? '',
        item.quantity,
        item.salesKobo / 100,
      ]),
      [],
      ['CATERING PERFORMANCE'],
      ['Metric', 'Value', 'Unit'],
      ['Enquiries', report.catering.enquiries, 'Count'],
      ['Bookings', report.catering.bookings, 'Count'],
      ['Booking value', report.catering.bookingValueKobo / 100, 'NGN'],
      ['Deposits', report.catering.depositsKobo / 100, 'NGN'],
      ['Outstanding booking balance', report.catering.outstandingBalanceKobo / 100, 'NGN'],
      [],
      ['CATERING ENQUIRIES BY STATUS'],
      ['Status', 'Count'],
      ...report.catering.enquiriesByStatus.map((item) => [
        item.status,
        item.count,
      ]),
      [],
      ['CATERING BOOKINGS BY STATUS'],
      ['Status', 'Count'],
      ...report.catering.bookingsByStatus.map((item) => [
        item.status,
        item.count,
      ]),
    ];

    const csv = '\uFEFF' + rows
      .map((row) => row.map(csvCell).join(','))
      .join('\r\n');

    const blob = new Blob([csv], {
      type: 'text/csv;charset=utf-8;',
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = `vees-taste-business-report-${report.dateRange.from}-to-${report.dateRange.to}.csv`;

    document.body.appendChild(link);
    link.click();
    link.remove();

    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section className="ar-page">
      <div className="ar-heading">
        <div>
          <span className="ar-eyebrow">BUSINESS PERFORMANCE</span>
          <h2>Business reports</h2>
          <p>Track sales, orders, payments and catering performance.</p>
        </div>
        <button
          className="ar-refresh"
          type="button"
          onClick={handleExportCsv}
          disabled={loading || !report}
        >
          <Download size={15} />
          Download CSV
        </button>        <button
          className="ar-refresh"
          type="button"
          onClick={() => void loadReport()}
          disabled={loading}
        >
          <RefreshCw size={15} className={loading ? 'ar-spinning' : ''} />
          Refresh
        </button>
      </div>

      <div className="ar-filter-panel">
        <div className="ar-date-field">
          <label htmlFor="ar-from">From</label>
          <input
            id="ar-from"
            type="date"
            value={from}
            max={to}
            onChange={(event) => setFrom(event.target.value)}
          />
        </div>
        <div className="ar-date-field">
          <label htmlFor="ar-to">To</label>
          <input
            id="ar-to"
            type="date"
            value={to}
            min={from}
            max={today}
            onChange={(event) => setTo(event.target.value)}
          />
        </div>
        <div className="ar-presets">
          <button type="button" onClick={() => setPreset(7)}>7 days</button>
          <button type="button" onClick={() => setPreset(30)}>30 days</button>
          <button type="button" onClick={() => setPreset(90)}>90 days</button>
        </div>
        <button
          className="ar-apply"
          type="button"
          onClick={() => void loadReport()}
          disabled={loading || !from || !to || from > to}
        >
          Apply dates
        </button>
      </div>

      {error && (
        <div className="ar-error">
          <AlertCircle size={17} />
          <span>{error}</span>
          <button type="button" onClick={() => void loadReport()}>Retry</button>
        </div>
      )}

      {loading && !report ? (
        <div className="ar-state">Loading business reports…</div>
      ) : report ? (
        <>
          <div className="ar-period">
            <CalendarDays size={15} />
            <span>
              {dateLabel(report.dateRange.from)} – {dateLabel(report.dateRange.to)}
              {' · '}Africa/Lagos
            </span>
          </div>

          <div className="ar-kpi-grid">
            <article className="ar-kpi ar-kpi-primary">
              <span className="ar-kpi-icon"><TrendingUp size={19} /></span>
              <small>Gross collections</small>
              <strong>{money(report.sales.grossRevenueKobo)}</strong>
              <span>{report.sales.successfulPaymentCount} collected payments</span>
            </article>

            <article className="ar-kpi">
              <span className="ar-kpi-icon"><CreditCard size={19} /></span>
              <small>Total refunds</small>
              <strong>{money(report.sales.totalRefundedKobo)}</strong>
              <span>{report.sales.refundCount} refund transactions</span>
            </article>

            <article className="ar-kpi">
              <span className="ar-kpi-icon"><Activity size={19} /></span>
              <small>Net collections</small>
              <strong>{money(report.sales.netRevenueKobo)}</strong>
              <span>Gross collections less refunds</span>
            </article>
            <article className="ar-kpi">
              <span className="ar-kpi-icon"><ShoppingBag size={19} /></span>
              <small>Orders placed</small>
              <strong>{report.orders.total.toLocaleString('en-NG')}</strong>
              <span>{report.orders.completed} completed · {report.orders.cancelled} cancelled</span>
            </article>
            <article className="ar-kpi">
              <span className="ar-kpi-icon"><CreditCard size={19} /></span>
              <small>Average successful payment</small>
              <strong>{money(report.sales.averagePaymentKobo)}</strong>
              <span>Based on verified successful payments</span>
            </article>
            <article className="ar-kpi">
              <span className="ar-kpi-icon"><Activity size={19} /></span>
              <small>Outstanding order value</small>
              <strong>{money(report.orders.outstandingKobo)}</strong>
              <span>{report.orders.outstandingCount} orders awaiting payment resolution</span>
            </article>
          </div>

          <div className="ar-chart-grid">
            <article className="ar-panel">
              <div className="ar-panel-heading">
                <div>
                  <h3>Daily collections and refunds</h3>
                  <p>Gross collections by verification date, refunds by processing date, and resulting net collections</p>
                </div>
              </div>
              <div className="ar-trend-list">
                {report.daily.map((item) => (
                  <div className="ar-trend-row" key={item.date}>
                    <span>{dateLabel(item.date)}</span>
                    <div className="ar-bar-track">
                      <div
                        className="ar-bar ar-bar-revenue"
                        style={{ width: `${(item.revenueKobo / maxRevenue) * 100}%` }}
                      />
                    </div>
                    <strong>{money(item.revenueKobo)}</strong>
                    <small className="ar-refund-daily-detail">
                      Refunds: {money(item.refundsKobo)} · Net: {money(item.netRevenueKobo)}
                    </small>
                  </div>
                ))}
                {report.daily.length === 0 && <p className="ar-empty">No revenue data for this period.</p>}
              </div>
            </article>

            <article className="ar-panel">
              <div className="ar-panel-heading">
                <div>
                  <h3>Daily orders</h3>
                  <p>Orders created during the selected period</p>
                </div>
              </div>
              <div className="ar-trend-list">
                {report.daily.map((item) => (
                  <div className="ar-trend-row" key={item.date}>
                    <span>{dateLabel(item.date)}</span>
                    <div className="ar-bar-track">
                      <div
                        className="ar-bar ar-bar-orders"
                        style={{ width: `${(item.orders / maxOrders) * 100}%` }}
                      />
                    </div>
                    <strong>{item.orders}</strong>
                  </div>
                ))}
                {report.daily.length === 0 && <p className="ar-empty">No order data for this period.</p>}
              </div>
            </article>
          </div>

          <div className="ar-detail-grid">
            <article className="ar-panel">
              <div className="ar-panel-heading"><h3>Orders by status</h3></div>
              <div className="ar-status-list">
                {report.orders.byStatus.map((item) => (
                  <div className="ar-status-row" key={item.status}>
                    <span>{label(item.status)}</span>
                    <strong>{item.count}</strong>
                  </div>
                ))}
                {report.orders.byStatus.length === 0 && <p className="ar-empty">No orders in this period.</p>}
              </div>
            </article>

            <article className="ar-panel">
              <div className="ar-panel-heading"><h3>Payments by status</h3></div>
              <div className="ar-status-list">
                {report.payments.byStatus.map((item) => (
                  <div className="ar-status-row" key={item.status}>
                    <span>{label(item.status)}</span>
                    <strong>{item.count}</strong>
                  </div>
                ))}
                {report.payments.byStatus.length === 0 && <p className="ar-empty">No payment records in this period.</p>}
              </div>
            </article>

            <article className="ar-panel ar-products-panel">
              <div className="ar-panel-heading">
                <div>
                  <h3>Best-selling products</h3>
                  <p>Paid orders; fully refunded orders count only after preparation · ranked by quantity</p>
                </div>
                <Package size={18} />
              </div>
              <div className="ar-product-list">
                {report.topProducts.map((item, index) => (
                  <div className="ar-product-row" key={`${item.productName}-${item.variant ?? ''}`}>
                    <span className="ar-product-rank">{index + 1}</span>
                    <div>
                      <strong>{item.productName}</strong>
                      {item.variant && <small>{item.variant}</small>}
                    </div>
                    <b>{item.quantity} sold</b>
                  </div>
                ))}
                {report.topProducts.length === 0 && <p className="ar-empty">No qualifying product sales in this period.</p>}
              </div>
            </article>
          </div>

          <article className="ar-panel ar-catering-panel">
            <div className="ar-panel-heading">
              <div>
                <h3>Catering performance</h3>
                <p>Enquiries and bookings created during this period. Booking values are not included in order revenue.</p>
              </div>
              <CalendarDays size={19} />
            </div>
            <div className="ar-catering-kpis">
              <div><small>New enquiries</small><strong>{report.catering.enquiries}</strong></div>
              <div><small>Bookings created</small><strong>{report.catering.bookings}</strong></div>
              <div><small>Booking value</small><strong>{money(report.catering.bookingValueKobo)}</strong></div>
              <div><small>Outstanding booking balance</small><strong>{money(report.catering.outstandingBalanceKobo)}</strong></div>
            </div>
            <div className="ar-catering-status">
              <div>
                <b>Enquiries</b>
                {report.catering.enquiriesByStatus.map((item) => (
                  <span key={item.status}>{label(item.status)} <strong>{item.count}</strong></span>
                ))}
              </div>
              <div>
                <b>Bookings</b>
                {report.catering.bookingsByStatus.map((item) => (
                  <span key={item.status}>{label(item.status)} <strong>{item.count}</strong></span>
                ))}
              </div>
            </div>
          </article>
        </>
      ) : !error ? (
        <div className="ar-state">No report data is available.</div>
      ) : null}
    </section>
  );
}
