
import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  ChefHat,
  Clock,
  RefreshCw,
  Search,
  CheckCircle2,
  Play,
  AlertCircle,
  Package,
  Truck,
  ShoppingBag,
} from 'lucide-react';
import './admin-kitchen.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';
const AUTO_REFRESH_INTERVAL = 20_000;

type KitchenStatus = 'CONFIRMED' | 'PREPARING' | 'READY';
type StatusFilter = 'ALL' | KitchenStatus;

type KitchenItem = {
  id: string;
  productNameSnapshot: string;
  variantSnapshot: string | null;
  quantity: number;
  optionsSnapshot: unknown;
  product: {
    preparationMins: number | null;
  } | null;
};

type KitchenOrder = {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  status: KitchenStatus;
  deliveryMethod: string;
  deliveryAddress: string | null;
  deliveryAreaName: string | null;
  customerNote: string | null;
  requestedFor: string | null;
  createdAt: string;
  items: KitchenItem[];
};

type KitchenSummary = {
  confirmed: number;
  preparing: number;
  ready: number;
  total: number;
};

type Props = {
  token: string;
};

const EMPTY_SUMMARY: KitchenSummary = {
  confirmed: 0,
  preparing: 0,
  ready: 0,
  total: 0,
};

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return 'Date unavailable';
  }

  return date.toLocaleString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatOptions(value: unknown) {
  if (value == null) return '';

  if (typeof value === 'string') return value;

  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
}

export default function AdminKitchen({ token }: Props) {
  const [orders, setOrders] = useState<KitchenOrder[]>([]);
  const [summary, setSummary] = useState<KitchenSummary>(EMPTY_SUMMARY);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingId, setSavingId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  const loadData = useCallback(async (background = false) => {
    if (background) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    setError('');

    try {
      const params = new URLSearchParams({
        status: statusFilter,
      });

      if (search) {
        params.set('search', search);
      }

      const [ordersResponse, summaryResponse] = await Promise.all([
        fetch(`${API_URL}/admin/kitchen?${params.toString()}`, {
          headers,
        }),
        fetch(`${API_URL}/admin/kitchen/summary`, {
          headers,
        }),
      ]);

      const ordersPayload = await ordersResponse.json();
      const summaryPayload = await summaryResponse.json();

      if (!ordersResponse.ok) {
        throw new Error(
          ordersPayload?.error?.message || 'Unable to load kitchen orders.',
        );
      }

      if (!summaryResponse.ok) {
        throw new Error(
          summaryPayload?.error?.message || 'Unable to load kitchen summary.',
        );
      }

      setOrders(ordersPayload.data ?? []);
      setSummary(summaryPayload.data ?? EMPTY_SUMMARY);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load kitchen data.',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [headers.Authorization, statusFilter, search]);

  // Load orders whenever the filter or search changes.
  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Automatically refresh the kitchen queue and summary every 20 seconds.
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void loadData(true);
    }, AUTO_REFRESH_INTERVAL);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [loadData]);

  async function updateStatus(order: KitchenOrder) {
    const nextStatus: KitchenStatus =
      order.status === 'CONFIRMED' ? 'PREPARING' : 'READY';

    const confirmation =
      nextStatus === 'PREPARING'
        ? `Start preparing ${order.orderNumber}?`
        : `Mark ${order.orderNumber} as ready?`;

    if (!window.confirm(confirmation)) return;

    setSavingId(order.id);
    setError('');
    setNotice('');

    try {
      const response = await fetch(
        `${API_URL}/admin/kitchen/${order.id}/status`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ status: nextStatus }),
        },
      );

      const payload = await response.json();

      if (!response.ok) {
        throw new Error(
          payload?.error?.message || 'Unable to update this order.',
        );
      }

      setNotice(
        `${order.orderNumber} moved to ${
          nextStatus === 'PREPARING' ? 'preparation' : 'ready'
        }.`,
      );

      await loadData(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update order status.',
      );
    } finally {
      setSavingId('');
    }
  }

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    setSearch(searchInput.trim());
  }

  return (
    <section className="ak-page">
      <div className="ak-intro">
        <div>
          <span className="ak-eyebrow">FOOD PRODUCTION</span>
          <h2>
            <ChefHat size={24} />
            Kitchen Management
          </h2>
          <p>Manage confirmed orders and track preparation progress.</p>
        </div>

        <button
          className="ak-refresh"
          onClick={() => void loadData(true)}
          disabled={refreshing || loading}
          type="button"
        >
          <RefreshCw
            size={16}
            className={refreshing ? 'ak-spinning' : ''}
          />
          {refreshing ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      <div className="ak-metrics">
        <article className="ak-metric">
          <span className="ak-metric-icon ak-icon-confirmed">
            <ShoppingBag size={19} />
          </span>
          <div>
            <small>Awaiting preparation</small>
            <strong>{summary.confirmed}</strong>
          </div>
        </article>

        <article className="ak-metric">
          <span className="ak-metric-icon ak-icon-preparing">
            <ChefHat size={19} />
          </span>
          <div>
            <small>Being prepared</small>
            <strong>{summary.preparing}</strong>
          </div>
        </article>

        <article className="ak-metric">
          <span className="ak-metric-icon ak-icon-ready">
            <CheckCircle2 size={19} />
          </span>
          <div>
            <small>Ready for dispatch</small>
            <strong>{summary.ready}</strong>
          </div>
        </article>

        <article className="ak-metric">
          <span className="ak-metric-icon ak-icon-total">
            <Package size={19} />
          </span>
          <div>
            <small>Active kitchen orders</small>
            <strong>{summary.total}</strong>
          </div>
        </article>
      </div>

      {error && (
        <div className="ak-alert ak-alert-error" role="alert">
          <AlertCircle size={17} />
          {error}
        </div>
      )}

      {notice && (
        <div className="ak-alert ak-alert-success" role="status">
          <CheckCircle2 size={17} />
          {notice}
        </div>
      )}

      <div className="ak-toolbar">
        <div>
          <h3>Kitchen order queue</h3>
          <p>
            Orders are listed in the order they were received.
            {' '}Automatically refreshes every 20 seconds.
          </p>
        </div>

        <form className="ak-search" onSubmit={submitSearch}>
          <Search size={16} />

          <input
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search order, customer or phone"
            aria-label="Search kitchen orders"
          />

          <button type="submit">Search</button>
        </form>
      </div>

      <div className="ak-filters">
        {([
          ['ALL', 'All orders'],
          ['CONFIRMED', 'Awaiting preparation'],
          ['PREPARING', 'Preparing'],
          ['READY', 'Ready'],
        ] as [StatusFilter, string][]).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={statusFilter === value ? 'active' : ''}
            aria-pressed={statusFilter === value}
            onClick={() => setStatusFilter(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="ak-empty">
          <RefreshCw className="ak-spinning" size={24} />
          <p>Loading kitchen orders...</p>
        </div>
      ) : orders.length === 0 ? (
        <div className="ak-empty">
          <ChefHat size={32} />
          <strong>No kitchen orders found</strong>
          <p>Confirmed and paid orders will appear here.</p>
        </div>
      ) : (
        <div className="ak-order-list">
          {orders.map((order) => {
            const isSaving = savingId === order.id;

            return (
              <article className="ak-order-card" key={order.id}>
                <div className="ak-order-top">
                  <div>
                    <span className="ak-order-number">
                      {order.orderNumber}
                    </span>

                    <h3>{order.customerName}</h3>

                    <span className="ak-phone">
                      {order.customerPhone}
                    </span>
                  </div>

                  <span
                    className={`ak-status ak-status-${order.status.toLowerCase()}`}
                  >
                    {order.status === 'CONFIRMED'
                      ? 'Awaiting preparation'
                      : order.status === 'PREPARING'
                        ? 'Preparing'
                        : 'Ready'}
                  </span>
                </div>

                <div className="ak-order-meta">
                  <span>
                    <Clock size={14} />
                    Received {formatDate(order.createdAt)}
                  </span>

                  <span>
                    {order.deliveryMethod === 'DELIVERY' ? (
                      <Truck size={14} />
                    ) : (
                      <ShoppingBag size={14} />
                    )}

                    {order.deliveryMethod === 'DELIVERY'
                      ? 'Delivery'
                      : 'Pickup'}
                  </span>

                  {order.requestedFor && (
                    <span>
                      <Clock size={14} />
                      Requested {formatDate(order.requestedFor)}
                    </span>
                  )}
                </div>

                <div className="ak-items">
                  <h4>Order items ({order.items.length})</h4>

                  {order.items.map((item) => {
                    const options = formatOptions(item.optionsSnapshot);

                    return (
                      <div className="ak-item" key={item.id}>
                        <div className="ak-item-quantity">
                          {item.quantity}×
                        </div>

                        <div className="ak-item-details">
                          <strong>{item.productNameSnapshot}</strong>

                          {item.variantSnapshot && (
                            <span>{item.variantSnapshot}</span>
                          )}

                          {options && (
                            <small>Options: {options}</small>
                          )}

                          {item.product?.preparationMins != null && (
                            <small>
                              Estimated preparation:{' '}
                              {item.product.preparationMins} min
                            </small>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {order.customerNote && (
                  <div className="ak-special-note">
                    <strong>Special instructions</strong>
                    <p>{order.customerNote}</p>
                  </div>
                )}

                {order.deliveryMethod === 'DELIVERY' && (
                  <div className="ak-destination">
                    <Truck size={15} />

                    <span>
                      {order.deliveryAreaName || 'Delivery area'}

                      {order.deliveryAddress
                        ? ` · ${order.deliveryAddress}`
                        : ''}
                    </span>
                  </div>
                )}

                <div className="ak-order-footer">
                  <span>
                    {order.status === 'READY'
                      ? 'Awaiting dispatch'
                      : order.status === 'PREPARING'
                        ? 'Preparation in progress'
                        : 'Ready to begin preparation'}
                  </span>

                  {order.status !== 'READY' && (
                    <button
                      type="button"
                      onClick={() => void updateStatus(order)}
                      disabled={isSaving}
                    >
                      {isSaving ? (
                        <RefreshCw
                          size={15}
                          className="ak-spinning"
                        />
                      ) : order.status === 'CONFIRMED' ? (
                        <Play size={15} />
                      ) : (
                        <CheckCircle2 size={15} />
                      )}

                      {isSaving
                        ? 'Saving...'
                        : order.status === 'CONFIRMED'
                          ? 'Start preparation'
                          : 'Mark as ready'}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="ak-footnote">
        <AlertCircle size={15} />

        <span>
          Kitchen orders refresh automatically every 20 seconds. Marking an
          order ready does not dispatch it. Delivery dispatch and rider
          assignment remain in Delivery Management.
        </span>
      </div>
    </section>
  );
}
