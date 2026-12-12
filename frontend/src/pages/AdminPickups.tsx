import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  History,
  Package,
  Phone,
  RefreshCw,
  Search,
  ShoppingBag,
  User,
} from 'lucide-react';
import './admin-pickups.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';
const AUTO_REFRESH_INTERVAL = 20_000;
const HISTORY_PAGE_SIZE = 20;

type PickupItem = {
  id: string;
  productNameSnapshot: string;
  variantSnapshot: string | null;
  quantity: number;
  optionsSnapshot: unknown;
  product: {
    preparationMins: number | null;
  } | null;
};

type PickupOrder = {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  status: string;
  deliveryMethod: string;
  requestedFor: string | null;
  createdAt: string;
  updatedAt?: string;
  customerNote: string | null;
  items: PickupItem[];
};

type PickupHistoryOrder = PickupOrder & {
  statusHistory: {
    id: string;
    changedBy: string | null;
    createdAt: string;
    note: string | null;
  }[];
};

type HistoryPagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

type Props = {
  token: string;
};

type PickupView = 'pending' | 'history';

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
    hour12: true,
    timeZone: 'Africa/Lagos',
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

export default function AdminPickups({ token }: Props) {
  const [activeView, setActiveView] = useState<PickupView>('pending');

  const [orders, setOrders] = useState<PickupOrder[]>([]);
  const [historyOrders, setHistoryOrders] = useState<PickupHistoryOrder[]>([]);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');

  const [historySearchInput, setHistorySearchInput] = useState('');
  const [historySearch, setHistorySearch] = useState('');

  const [historyPagination, setHistoryPagination] =
    useState<HistoryPagination>({
      page: 1,
      pageSize: HISTORY_PAGE_SIZE,
      total: 0,
      totalPages: 0,
    });

  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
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
      const params = new URLSearchParams();

      if (search) {
        params.set('search', search);
      }

      const query = params.toString();
      const response = await fetch(
        `${API_URL}/admin/pickups${query ? `?${query}` : ''}`,
        { headers },
      );

      const payload = await response.json();

      if (!response.ok) {
        throw new Error(
          payload?.error?.message || 'Unable to load pickup orders.',
        );
      }

      setOrders(payload.data ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load pickup orders.',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [headers.Authorization, search]);

  const loadHistory = useCallback(async (page = 1, background = false) => {
    if (background) {
      setRefreshing(true);
    } else {
      setHistoryLoading(true);
    }

    setError('');

    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(HISTORY_PAGE_SIZE),
      });

      if (historySearch) {
        params.set('search', historySearch);
      }

      const response = await fetch(
        `${API_URL}/admin/pickups/history?${params.toString()}`,
        { headers },
      );

      const payload = await response.json();

      if (!response.ok) {
        throw new Error(
          payload?.error?.message || 'Unable to load pickup history.',
        );
      }

      setHistoryOrders(payload.data ?? []);
      setHistoryPagination({
        page: payload.pagination?.page ?? page,
        pageSize: payload.pagination?.pageSize ?? HISTORY_PAGE_SIZE,
        total: payload.pagination?.total ?? 0,
        totalPages: payload.pagination?.totalPages ?? 0,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load pickup history.',
      );
    } finally {
      setHistoryLoading(false);
      setRefreshing(false);
    }
  }, [headers.Authorization, historySearch]);

  useEffect(() => {
    if (activeView === 'pending') {
      void loadData();
    }
  }, [activeView, loadData]);

  useEffect(() => {
    if (activeView === 'history') {
      void loadHistory(1);
    }
  }, [activeView, loadHistory]);

  useEffect(() => {
    if (activeView !== 'pending') return;

    const intervalId = window.setInterval(() => {
      void loadData(true);
    }, AUTO_REFRESH_INTERVAL);

    return () => window.clearInterval(intervalId);
  }, [activeView, loadData]);

  async function markPickedUp(order: PickupOrder) {
    const confirmed = window.confirm(
      `Confirm that the customer has collected order ${order.orderNumber}?`,
    );

    if (!confirmed) return;

    setSavingId(order.id);
    setError('');
    setNotice('');

    try {
      const response = await fetch(
        `${API_URL}/admin/pickups/${order.id}/picked-up`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({}),
        },
      );

      const payload = await response.json();

      if (!response.ok) {
        throw new Error(
          payload?.error?.message || 'Unable to confirm pickup collection.',
        );
      }

      setNotice(
        `${order.orderNumber} has been successfully marked as picked up.`,
      );

      await loadData(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to confirm pickup collection.',
      );
    } finally {
      setSavingId('');
    }
  }

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    setSearch(searchInput.trim());
  }

  function submitHistorySearch(event: FormEvent) {
    event.preventDefault();
    setHistorySearch(historySearchInput.trim());
    setHistoryPagination((current) => ({
      ...current,
      page: 1,
    }));
  }

  function changeView(view: PickupView) {
    setError('');
    setNotice('');
    setActiveView(view);
  }

  function renderItems(items: PickupItem[]) {
    return (
      <div className="ap-items">
        <h4>Order items</h4>
        {items.map((item) => {
          const options = formatOptions(item.optionsSnapshot);

          return (
            <div className="ap-item" key={item.id}>
              <div>
                <strong>{item.productNameSnapshot}</strong>
                {item.variantSnapshot && (
                  <small>{item.variantSnapshot}</small>
                )}
                {options && <small>{options}</small>}
              </div>
              <span>× {item.quantity}</span>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <section className="ap-page">
      <div className="ap-intro">
        <div>
          <span className="ap-eyebrow">CUSTOMER COLLECTION</span>
          <h2>
            <ShoppingBag size={24} />
            Pickup Management
          </h2>
          <p>
            Manage prepared orders waiting for customers to collect them.
          </p>
        </div>

        <button
          className="ap-refresh"
          type="button"
          onClick={() => {
            if (activeView === 'pending') {
              void loadData(true);
            } else {
              void loadHistory(historyPagination.page, true);
            }
          }}
          disabled={refreshing || loading || historyLoading}
        >
          <RefreshCw
            size={16}
            className={refreshing ? 'ap-spinning' : ''}
          />
          {refreshing ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      <div className="ap-tabs">
        <button
          type="button"
          className={`ap-tab ${activeView === 'pending' ? 'ap-tab-active' : ''}`}
          onClick={() => changeView('pending')}
        >
          <Package size={17} />
          Awaiting Pickup
          <span>{orders.length}</span>
        </button>

        <button
          type="button"
          className={`ap-tab ${activeView === 'history' ? 'ap-tab-active' : ''}`}
          onClick={() => changeView('history')}
        >
          <History size={17} />
          Picked Up History
          <span>{historyPagination.total}</span>
        </button>
      </div>

      <div className="ap-summary">
        <article className="ap-summary-card">
          <span className="ap-summary-icon">
            <Package size={20} />
          </span>
          <div>
            <small>
              {activeView === 'pending' ? 'Awaiting collection' : 'Orders collected'}
            </small>
            <strong>
              {activeView === 'pending'
                ? orders.length
                : historyPagination.total}
            </strong>
          </div>
        </article>

        <article className="ap-summary-card">
          <span className="ap-summary-icon ap-summary-icon-ready">
            {activeView === 'pending' ? (
              <CheckCircle2 size={20} />
            ) : (
              <History size={20} />
            )}
          </span>
          <div>
            <small>Current section</small>
            <strong>
              {activeView === 'pending' ? 'Ready' : 'Completed'}
            </strong>
          </div>
        </article>
      </div>

      {error && (
        <div className="ap-alert ap-alert-error" role="alert">
          <AlertCircle size={17} />
          {error}
        </div>
      )}

      {notice && (
        <div className="ap-alert ap-alert-success" role="status">
          <CheckCircle2 size={17} />
          {notice}
        </div>
      )}

      {activeView === 'pending' ? (
        <>
          <div className="ap-toolbar">
            <div>
              <h3>Orders awaiting pickup</h3>
              <p>
                Only paid orders marked ready by the kitchen appear here.
                {' '}Automatically refreshes every 20 seconds.
              </p>
            </div>

            <form className="ap-search" onSubmit={submitSearch}>
              <Search size={16} />
              <input
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search order, customer or phone..."
              />
              <button type="submit">Search</button>
            </form>
          </div>

          {loading ? (
            <div className="ap-empty">
              <RefreshCw size={22} className="ap-spinning" />
              <p>Loading pickup orders...</p>
            </div>
          ) : orders.length === 0 ? (
            <div className="ap-empty">
              <ShoppingBag size={30} />
              <h3>No orders awaiting pickup</h3>
              <p>
                When the kitchen marks a paid pickup order as ready, it will
                appear here.
              </p>
            </div>
          ) : (
            <div className="ap-order-list">
              {orders.map((order) => (
                <article className="ap-order-card" key={order.id}>
                  <div className="ap-order-top">
                    <div>
                      <span className="ap-order-label">ORDER NUMBER</span>
                      <h3>{order.orderNumber}</h3>
                    </div>
                    <span className="ap-ready-badge">
                      <CheckCircle2 size={14} />
                      Ready for pickup
                    </span>
                  </div>

                  <div className="ap-customer">
                    <div className="ap-customer-icon">
                      <User size={18} />
                    </div>
                    <div>
                      <strong>{order.customerName}</strong>
                      <a href={`tel:${order.customerPhone}`}>
                        <Phone size={13} />
                        {order.customerPhone}
                      </a>
                    </div>
                  </div>

                  <div className="ap-order-details">
                    <div>
                      <Clock size={15} />
                      <span>
                        <small>Collection time</small>
                        <strong>
                          {order.requestedFor
                            ? formatDate(order.requestedFor)
                            : 'Not specified'}
                        </strong>
                      </span>
                    </div>
                    <div>
                      <ShoppingBag size={15} />
                      <span>
                        <small>Order received</small>
                        <strong>{formatDate(order.createdAt)}</strong>
                      </span>
                    </div>
                  </div>

                  {renderItems(order.items)}

                  {order.customerNote && (
                    <div className="ap-customer-note">
                      <strong>Customer note</strong>
                      <p>{order.customerNote}</p>
                    </div>
                  )}

                  <div className="ap-order-footer">
                    <span>Customer collection confirmation</span>
                    <button
                      type="button"
                      onClick={() => void markPickedUp(order)}
                      disabled={Boolean(savingId)}
                    >
                      {savingId === order.id ? (
                        <>
                          <RefreshCw size={15} className="ap-spinning" />
                          Updating...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={16} />
                          Mark Picked Up
                        </>
                      )}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="ap-toolbar">
            <div>
              <h3>Picked up orders</h3>
              <p>
                A record of pickup orders confirmed as collected by staff.
              </p>
            </div>

            <form className="ap-search" onSubmit={submitHistorySearch}>
              <Search size={16} />
              <input
                type="search"
                value={historySearchInput}
                onChange={(event) => setHistorySearchInput(event.target.value)}
                placeholder="Search order, customer or phone..."
              />
              <button type="submit">Search</button>
            </form>
          </div>

          {historyLoading ? (
            <div className="ap-empty">
              <RefreshCw size={22} className="ap-spinning" />
              <p>Loading pickup history...</p>
            </div>
          ) : historyOrders.length === 0 ? (
            <div className="ap-empty">
              <History size={30} />
              <h3>No picked up orders found</h3>
              <p>
                Orders will appear here after staff confirm that customers
                have collected them.
              </p>
            </div>
          ) : (
            <>
              <div className="ap-order-list">
                {historyOrders.map((order) => {
                  const collection = order.statusHistory?.[0];

                  return (
                    <article className="ap-order-card" key={order.id}>
                      <div className="ap-order-top">
                        <div>
                          <span className="ap-order-label">ORDER NUMBER</span>
                          <h3>{order.orderNumber}</h3>
                        </div>
                        <span className="ap-collected-badge">
                          <CheckCircle2 size={14} />
                          Picked Up
                        </span>
                      </div>

                      <div className="ap-customer">
                        <div className="ap-customer-icon">
                          <User size={18} />
                        </div>
                        <div>
                          <strong>{order.customerName}</strong>
                          <a href={`tel:${order.customerPhone}`}>
                            <Phone size={13} />
                            {order.customerPhone}
                          </a>
                        </div>
                      </div>

                      <div className="ap-order-details">
                        <div>
                          <Clock size={15} />
                          <span>
                            <small>Collected on</small>
                            <strong>
                              {collection
                                ? formatDate(collection.createdAt)
                                : 'Date unavailable'}
                            </strong>
                          </span>
                        </div>
                        <div>
                          <ShoppingBag size={15} />
                          <span>
                            <small>Order received</small>
                            <strong>{formatDate(order.createdAt)}</strong>
                          </span>
                        </div>
                      </div>

                      <div className="ap-collected-by">
                        <CheckCircle2 size={16} />
                        <span>
                          <small>Marked picked up by</small>
                          <strong>
                            {collection?.changedBy || 'Staff role unavailable'}
                          </strong>
                        </span>
                      </div>

                      {renderItems(order.items)}
                    </article>
                  );
                })}
              </div>

              <div className="ap-pagination">
                <span>
                  Showing page {historyPagination.page} of{' '}
                  {Math.max(historyPagination.totalPages, 1)}
                  {' '}({historyPagination.total} orders)
                </span>

                <div>
                  <button
                    type="button"
                    onClick={() => void loadHistory(historyPagination.page - 1)}
                    disabled={
                      historyLoading || historyPagination.page <= 1
                    }
                  >
                    <ChevronLeft size={16} />
                    Previous
                  </button>

                  <button
                    type="button"
                    onClick={() => void loadHistory(historyPagination.page + 1)}
                    disabled={
                      historyLoading ||
                      historyPagination.page >= historyPagination.totalPages
                    }
                  >
                    Next
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
