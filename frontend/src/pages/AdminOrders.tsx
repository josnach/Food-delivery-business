
import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Package,
  RefreshCw,
  Search,
  Truck,
  X,
} from 'lucide-react';
import './admin-orders.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'AWAITING_FEE'
  | 'RECEIVED'
  | 'CONFIRMED'
  | 'PREPARING'
  | 'READY'
  | 'OUT_FOR_DELIVERY'
  | 'COMPLETED'
  | 'CANCELLED';

type PaymentStatus =
  | 'PENDING'
  | 'AWAITING_CONFIRMATION'
  | 'SUCCESS'
  | 'FAILED'
  | 'REFUNDED'
  | 'PARTIALLY_REFUNDED';

type OrderItem = {
  id?: string;
  productNameSnapshot: string;
  variantSnapshot: string | null;
  quantity: number;
  unitPriceKobo?: number;
  lineTotalKobo?: number;
};

type Payment = {
  id: string;
  method: string;
  amountKobo: number;
  status: PaymentStatus;
  customerReference: string | null;
  claimedAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
};

type Delivery = {
  riderName: string | null;
  riderPhone: string | null;
  providerName?: string | null;
  status: string;
};

type RiderAuditEntry = {
  id: string;
  action: 'ORDER_RIDER_ASSIGNED' | 'ORDER_RIDER_REASSIGNED';
  actorName: string;
  createdAt: string;
  metadata: {
    previousRider?: {
      name?: string | null;
      phone?: string | null;
    } | null;
    newRider?: {
      name?: string | null;
      phone?: string | null;
    } | null;
    reason?: string | null;
  } | null;
};

type Order = {
  id: string;
  orderNumber: string;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: string;
  deliveryMethod: string;
  deliveryAddress: string | null;
  deliveryAreaName: string | null;
  deliveryFeeStatus: 'PENDING' | 'SET';
  subtotalKobo: number;
  discountKobo: number;
  deliveryFeeKobo: number;
  totalKobo: number;
  customerNote: string | null;
  requestedFor: string | null;
  createdAt: string;
  items: OrderItem[];
  delivery?: Delivery | null;
  payments?: Payment[];
  statusHistory?: Array<{
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    note: string | null;
    changedBy: string;
    createdAt: string;
  }>;
  riderAuditHistory?: RiderAuditEntry[];
};

type Summary = {
  byStatus: Partial<Record<OrderStatus, number>>;
  paymentsAwaitingConfirmation: number;
};

const statuses: OrderStatus[] = [
  'PENDING_PAYMENT',
  'AWAITING_FEE',
  'RECEIVED',
  'CONFIRMED',
  'PREPARING',
  'READY',
  'OUT_FOR_DELIVERY',
  'COMPLETED',
  'CANCELLED',
];

const paymentStatuses: PaymentStatus[] = [
  'PENDING',
  'AWAITING_CONFIRMATION',
  'SUCCESS',
  'FAILED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
];

const transitions: Record<OrderStatus, OrderStatus[]> = {
  PENDING_PAYMENT: ['RECEIVED', 'CANCELLED'],
  AWAITING_FEE: ['CANCELLED'],
  RECEIVED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'],
  READY: ['OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

function money(kobo: number) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format((kobo || 0) / 100);
}

function label(value: string) {
  return value.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (letter) =>
    letter.toUpperCase(),
  );
}

function dateTime(value: string | null) {
  if (!value) return 'Not specified';

  return new Intl.DateTimeFormat('en-NG', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

async function request<T>(
  path: string,
  token: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });

  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      body?.error?.message || 'The request could not be completed.',
    );
  }

  return body as T;
}

type Props = {
  token: string;
};

export function AdminOrders({ token }: Props) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [summary, setSummary] = useState<Summary>({
    byStatus: {},
    paymentsAwaitingConfirmation: 0,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const pageSize = 25;

  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  const [feeNaira, setFeeNaira] = useState('');
  const [riderName, setRiderName] = useState('');
  const [riderPhone, setRiderPhone] = useState('');
  const [providerName, setProviderName] = useState('');
  const [reassignmentReason, setReassignmentReason] = useState('');
  const [nextStatus, setNextStatus] = useState('');
  const [statusNote, setStatusNote] = useState('');

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });

      if (search) params.set('search', search);
      if (statusFilter) params.set('status', statusFilter);
      if (paymentFilter) params.set('paymentStatus', paymentFilter);

      const [listResult, summaryResult] = await Promise.all([
        request<{
          data: Order[];
          pagination: { page: number; pageSize: number; total: number };
        }>(`/admin/orders?${params.toString()}`, token),

        request<{ data: Summary }>('/admin/orders/summary', token),
      ]);

      setOrders(listResult.data);
      setTotal(listResult.pagination.total);
      setSummary(summaryResult.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load orders.');
    } finally {
      setLoading(false);
    }
  }, [token, page, search, statusFilter, paymentFilter]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  async function openOrder(id: string) {
    setDetailLoading(true);
    setError('');

    try {
      const result = await request<{ data: Order }>(
        `/admin/orders/${id}`,
        token,
      );

      setSelectedOrder(result.data);

      setFeeNaira(
        result.data.deliveryFeeStatus === 'SET'
          ? String(result.data.deliveryFeeKobo / 100)
          : '',
      );

      setRiderName(result.data.delivery?.riderName ?? '');
      setRiderPhone(result.data.delivery?.riderPhone ?? '');
      setProviderName(result.data.delivery?.providerName ?? '');
      setReassignmentReason('');

      setNextStatus('');
      setStatusNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open order.');
    } finally {
      setDetailLoading(false);
    }
  }

  async function refreshSelectedOrder() {
    if (!selectedOrder) return;

    await openOrder(selectedOrder.id);
    await loadOrders();
  }

  async function runAction(
    path: string,
    method: string,
    body?: Record<string, unknown>,
    successMessage = 'Order updated successfully.',
  ) {
    if (!selectedOrder) return;

    setActionLoading(true);
    setError('');
    setNotice('');

    try {
      await request(path, token, {
        method,
        ...(body ? { body: JSON.stringify(body) } : {}),
      });

      setNotice(successMessage);

      await openOrder(selectedOrder.id);
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update order.');
    } finally {
      setActionLoading(false);
    }
  }

  async function saveDeliveryFee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const naira = Number(feeNaira);

    if (!Number.isFinite(naira) || naira < 0) {
      setError('Enter a valid delivery fee.');
      return;
    }

    await runAction(
      `/admin/orders/${selectedOrder!.id}/delivery-fee`,
      'POST',
      { feeKobo: Math.round(naira * 100) },
      'Delivery fee saved and order total recalculated.',
    );
  }

  async function assignRider(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    await runAction(
      `/admin/orders/${selectedOrder!.id}/rider`,
      'POST',
      {
        riderName: riderName.trim(),
        riderPhone: riderPhone.trim(),
        providerName: providerName.trim() || null,
        reason: reassignmentReason.trim() || null,
      },
      'Delivery rider assigned successfully.',
    );
  }

  async function updateStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!nextStatus) return;

    await runAction(
      `/admin/orders/${selectedOrder!.id}/status`,
      'PATCH',
      {
        status: nextStatus,
        note: statusNote.trim() || null,
      },
      `Order status changed to ${label(nextStatus)}.`,
    );
  }

  async function confirmPayment() {
    if (!selectedOrder) return;

    if (!window.confirm('Confirm that the payment has been received?')) {
      return;
    }

    await runAction(
      `/admin/orders/${selectedOrder.id}/payment/confirm`,
      'POST',
      {},
      'Payment confirmed successfully.',
    );
  }

  async function rejectPayment() {
    if (!selectedOrder) return;

    if (!window.confirm('Reject this customer payment claim?')) {
      return;
    }

    await runAction(
      `/admin/orders/${selectedOrder.id}/payment/reject`,
      'POST',
      {},
      'Payment claim rejected. Payment is pending again.',
    );
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setPage(1);
    setSearch(searchInput.trim());
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const awaitingFeeCount = summary.byStatus.AWAITING_FEE ?? 0;
  const awaitingPaymentCount = summary.paymentsAwaitingConfirmation ?? 0;

  return (
    <section className="ao-page">
      <div className="ao-heading">
        <div>
          <span className="ao-eyebrow">ORDER MANAGEMENT</span>
          <h2>Customer orders</h2>
          <p>Review orders, confirm payments and manage fulfilment.</p>
        </div>

        <button
          className="ao-button ao-button-light"
          onClick={() => void loadOrders()}
        >
          <RefreshCw size={16} /> Refresh
        </button>
      </div>

      <div className="ao-metrics">
        <article>
          <span>Total orders</span>
          <strong>{total}</strong>
          <small>Matching current filters</small>
        </article>

        <article>
          <span>Awaiting delivery fee</span>
          <strong>{awaitingFeeCount}</strong>
          <small>Require fee confirmation</small>
        </article>

        <article>
          <span>Payment claims</span>
          <strong>{awaitingPaymentCount}</strong>
          <small>Require manual review</small>
        </article>

        <article>
          <span>Preparing</span>
          <strong>{summary.byStatus.PREPARING ?? 0}</strong>
          <small>Currently in the kitchen</small>
        </article>
      </div>

      {error && (
        <div className="ao-alert ao-alert-error">
          <AlertCircle size={17} /> {error}

          <button onClick={() => setError('')} aria-label="Dismiss error">
            <X size={16} />
          </button>
        </div>
      )}

      {notice && (
        <div className="ao-alert ao-alert-success">
          <CheckCircle2 size={17} /> {notice}

          <button onClick={() => setNotice('')} aria-label="Dismiss message">
            <X size={16} />
          </button>
        </div>
      )}

      <div className="ao-toolbar">
        <form className="ao-search" onSubmit={submitSearch}>
          <Search size={17} />

          <input
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search order number, customer or phone"
          />

          <button type="submit">Search</button>
        </form>

        <select
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value);
            setPage(1);
          }}
          aria-label="Filter by order status"
        >
          <option value="">All order statuses</option>

          {statuses.map((status) => (
            <option value={status} key={status}>
              {label(status)}
            </option>
          ))}
        </select>

        <select
          value={paymentFilter}
          onChange={(event) => {
            setPaymentFilter(event.target.value);
            setPage(1);
          }}
          aria-label="Filter by payment status"
        >
          <option value="">All payment statuses</option>

          {paymentStatuses.map((status) => (
            <option value={status} key={status}>
              {label(status)}
            </option>
          ))}
        </select>
      </div>

      <div className="ao-table-wrap">
        {loading ? (
          <div className="ao-empty">
            <RefreshCw className="ao-spin" size={24} />
            <span>Loading orders…</span>
          </div>
        ) : orders.length === 0 ? (
          <div className="ao-empty">
            <Package size={30} />
            <b>No orders found</b>
            <span>Try changing your search or filters.</span>
          </div>
        ) : (
          <table className="ao-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Customer</th>
                <th>Items</th>
                <th>Total</th>
                <th>Order status</th>
                <th>Payment</th>
                <th>Date</th>
                <th />
              </tr>
            </thead>

            <tbody>
              {orders.map((order) => (
                <tr key={order.id}>
                  <td>
                    <b>{order.orderNumber}</b>
                    <small>{label(order.deliveryMethod)}</small>
                  </td>

                  <td>
                    <b>{order.customerName}</b>
                    <small>{order.customerPhone}</small>
                  </td>

                  <td>
                    {order.items.reduce(
                      (sum, item) => sum + item.quantity,
                      0,
                    )}{' '}
                    item(s)

                    <small>
                      {order.items
                        .map((item) => item.productNameSnapshot)
                        .join(', ')}
                    </small>
                  </td>

                  <td>
                    <b>{money(order.totalKobo)}</b>
                  </td>

                  <td>
                    <span
                      className={`ao-status ao-status-${order.status.toLowerCase()}`}
                    >
                      {label(order.status)}
                    </span>

                    {order.deliveryFeeStatus === 'PENDING' && (
                      <small className="ao-warning-text">Fee pending</small>
                    )}
                  </td>

                  <td>
                    <span
                      className={`ao-status ao-payment-${order.paymentStatus.toLowerCase()}`}
                    >
                      {label(order.paymentStatus)}
                    </span>

                    <small>{label(order.paymentMethod)}</small>
                  </td>

                  <td>{dateTime(order.createdAt)}</td>

                  <td>
                    <button
                      className="ao-icon-button"
                      onClick={() => void openOrder(order.id)}
                      title="View order"
                    >
                      <Eye size={17} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="ao-pagination">
        <span>
          Showing {orders.length ? (page - 1) * pageSize + 1 : 0}–
          {Math.min(page * pageSize, total)} of {total} orders
        </span>

        <div>
          <button
            className="ao-button ao-button-light"
            disabled={page <= 1 || loading}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
          >
            <ChevronLeft size={16} /> Previous
          </button>

          <b>Page {page} of {totalPages}</b>

          <button
            className="ao-button ao-button-light"
            disabled={page >= totalPages || loading}
            onClick={() =>
              setPage((value) => Math.min(totalPages, value + 1))
            }
          >
            Next <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {(selectedOrder || detailLoading) && (
        <div
          className="ao-backdrop"
          onMouseDown={(event) => {
            if (
              event.target === event.currentTarget &&
              !actionLoading
            ) {
              setSelectedOrder(null);
            }
          }}
        >
          <section className="ao-drawer">
            <header className="ao-drawer-header">
              <div>
                <button
                  className="ao-back-link"
                  onClick={() => setSelectedOrder(null)}
                  disabled={actionLoading}
                >
                  <ArrowLeft size={15} /> Back to orders
                </button>

                <h2>{selectedOrder?.orderNumber ?? 'Order details'}</h2>
              </div>

              <button
                className="ao-icon-button"
                onClick={() => setSelectedOrder(null)}
                disabled={actionLoading}
                aria-label="Close order details"
              >
                <X size={20} />
              </button>
            </header>

            {detailLoading || !selectedOrder ? (
              <div className="ao-empty">
                <RefreshCw className="ao-spin" />
                Loading order details…
              </div>
            ) : (
              <div className="ao-drawer-content">
                <div className="ao-detail-status">
                  <span
                    className={`ao-status ao-status-${selectedOrder.status.toLowerCase()}`}
                  >
                    {label(selectedOrder.status)}
                  </span>

                  <span
                    className={`ao-status ao-payment-${selectedOrder.paymentStatus.toLowerCase()}`}
                  >
                    {label(selectedOrder.paymentStatus)}
                  </span>

                  <small>Placed {dateTime(selectedOrder.createdAt)}</small>
                </div>

                <section className="ao-detail-card">
                  <h3>Customer information</h3>

                  <b>{selectedOrder.customerName}</b>
                  <p>{selectedOrder.customerPhone}</p>

                  {selectedOrder.customerEmail && (
                    <p>{selectedOrder.customerEmail}</p>
                  )}

                  <p>{label(selectedOrder.deliveryMethod)}</p>

                  {selectedOrder.deliveryMethod === 'DELIVERY' && (
                    <>
                      <p>
                        {selectedOrder.deliveryAddress ||
                          'No address provided'}
                      </p>

                      <p>
                        Area: {selectedOrder.deliveryAreaName || 'Not specified'}
                      </p>
                    </>
                  )}

                  {selectedOrder.requestedFor && (
                    <p>
                      Requested for: {dateTime(selectedOrder.requestedFor)}
                    </p>
                  )}

                  {selectedOrder.customerNote && (
                    <p className="ao-note">
                      Customer note: {selectedOrder.customerNote}
                    </p>
                  )}
                </section>

                <section className="ao-detail-card">
                  <h3>Order items</h3>

                  {selectedOrder.items.map((item, index) => (
                    <div
                      className="ao-item-row"
                      key={item.id ?? index}
                    >
                      <div>
                        <b>
                          {item.quantity} × {item.productNameSnapshot}
                        </b>

                        {item.variantSnapshot && (
                          <small>{item.variantSnapshot}</small>
                        )}
                      </div>

                      {item.lineTotalKobo != null && (
                        <strong>{money(item.lineTotalKobo)}</strong>
                      )}
                    </div>
                  ))}

                  <div className="ao-total-lines">
                    <div>
                      <span>Subtotal</span>
                      <b>{money(selectedOrder.subtotalKobo)}</b>
                    </div>

                    {selectedOrder.discountKobo > 0 && (
                      <div>
                        <span>Discount</span>
                        <b>−{money(selectedOrder.discountKobo)}</b>
                      </div>
                    )}

                    <div>
                      <span>Delivery fee</span>

                      <b>
                        {selectedOrder.deliveryFeeStatus === 'PENDING'
                          ? 'Pending'
                          : money(selectedOrder.deliveryFeeKobo)}
                      </b>
                    </div>

                    <div className="ao-grand-total">
                      <span>Total</span>
                      <strong>{money(selectedOrder.totalKobo)}</strong>
                    </div>
                  </div>
                </section>

                {selectedOrder.deliveryMethod === 'DELIVERY' &&
                  selectedOrder.deliveryFeeStatus === 'PENDING' && (
                    <section className="ao-detail-card ao-action-card">
                      <h3>Confirm delivery fee</h3>

                      <p>
                        Enter the delivery charge in naira. The order total
                        will be recalculated.
                      </p>

                      <form onSubmit={saveDeliveryFee}>
                        <label>
                          Delivery fee (₦)

                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={feeNaira}
                            onChange={(event) =>
                              setFeeNaira(event.target.value)
                            }
                            placeholder="e.g. 2500"
                            required
                          />
                        </label>

                        <button
                          className="ao-button ao-button-primary"
                          disabled={actionLoading}
                        >
                          {actionLoading ? 'Saving…' : 'Set delivery fee'}
                        </button>
                      </form>
                    </section>
                  )}

                {/* PAYMENT DETAILS AND CLAIM REVIEW */}
                <section className="ao-detail-card ao-action-card">
                  <h3>Payment Details</h3>

                  <div className="ao-payment-record">
                    <p>
                      Payment method:{' '}
                      <b>{label(selectedOrder.paymentMethod)}</b>
                    </p>

                    <p>
                      Payment status:{' '}
                      <b>{label(selectedOrder.paymentStatus)}</b>
                    </p>

                    <p>
                      Total amount due:{' '}
                      <b>{money(selectedOrder.totalKobo)}</b>
                    </p>
                  </div>

                  {selectedOrder.paymentStatus === 'PENDING' && (
                    <div className="ao-action-row">
                      <button
                        className="ao-button ao-button-primary"
                        onClick={() => void confirmPayment()}
                        disabled={actionLoading}
                      >
                        <CheckCircle2 size={16} />
                        {actionLoading
                          ? 'Confirming…'
                          : 'Confirm payment'}
                      </button>
                    </div>
                  )}

                  {selectedOrder.paymentStatus ===
                    'AWAITING_CONFIRMATION' && (
                    <>
                      <h4>Payment claim requires review</h4>

                      {selectedOrder.payments
                        ?.filter(
                          (payment) =>
                            payment.status === 'AWAITING_CONFIRMATION',
                        )
                        .map((payment) => (
                          <div
                            className="ao-payment-record"
                            key={payment.id}
                          >
                            <p>
                              Customer reference:{' '}
                              <b>
                                {payment.customerReference ||
                                  'Not provided'}
                              </b>
                            </p>

                            <p>Claimed: {dateTime(payment.claimedAt)}</p>

                            <p>
                              Amount:{' '}
                              <b>{money(payment.amountKobo)}</b>
                            </p>
                          </div>
                        ))}

                      <div className="ao-action-row">
                        <button
                          className="ao-button ao-button-primary"
                          onClick={() => void confirmPayment()}
                          disabled={actionLoading}
                        >
                          <CheckCircle2 size={16} />
                          Confirm payment
                        </button>

                        <button
                          className="ao-button ao-button-danger"
                          onClick={() => void rejectPayment()}
                          disabled={actionLoading}
                        >
                          Reject claim
                        </button>
                      </div>

                      <small>
                        Only confirm after checking your bank account or
                        payment records.
                      </small>
                    </>
                  )}

                  {selectedOrder.paymentStatus === 'PENDING' && (
                    <small>
                      Confirm only after verifying that payment has actually
                      been received.
                    </small>
                  )}

                  {selectedOrder.payments &&
                    selectedOrder.payments.length > 0 && (
                      <>
                        <h4>Payment history</h4>

                        {selectedOrder.payments.map((payment) => (
                          <div
                            className="ao-history-row"
                            key={payment.id}
                          >
                            <div>
                              <b>{label(payment.status)}</b>

                              <small>
                                {label(payment.method)} ·{' '}
                                {dateTime(payment.createdAt)}
                              </small>
                            </div>

                            <strong>{money(payment.amountKobo)}</strong>
                          </div>
                        ))}
                      </>
                    )}
                </section>

                {/* DELIVERY RIDER */}
                {selectedOrder.deliveryMethod === 'DELIVERY' &&
                  selectedOrder.status !== 'COMPLETED' &&
                  selectedOrder.status !== 'CANCELLED' && (
                    <section className="ao-detail-card ao-action-card">
                      <h3>
                        <Truck size={17} /> Delivery rider
                      </h3>

                      {selectedOrder.delivery?.riderName && (
                        <p className="ao-assigned-rider">
                          Currently assigned:{' '}
                          <b>{selectedOrder.delivery.riderName}</b>
                          {' · '}
                          {selectedOrder.delivery.riderPhone}
                        </p>
                      )}

                      <form onSubmit={assignRider}>
                        <label>
                          Rider name

                          <input
                            value={riderName}
                            onChange={(event) =>
                              setRiderName(event.target.value)
                            }
                            minLength={2}
                            required
                          />
                        </label>

                        <label>
                          Rider phone

                          <input
                            value={riderPhone}
                            onChange={(event) =>
                              setRiderPhone(event.target.value)
                            }
                            minLength={7}
                            required
                          />
                        </label>

                        {selectedOrder.status === 'OUT_FOR_DELIVERY' &&
                          selectedOrder.delivery?.riderName &&
                          (
                            riderName.trim() !== selectedOrder.delivery.riderName.trim() ||
                            riderPhone.trim() !== (selectedOrder.delivery.riderPhone ?? '').trim()
                          ) && (
                            <label>
                              Reason for replacing rider (required)

                              <textarea
                                value={reassignmentReason}
                                onChange={(event) =>
                                  setReassignmentReason(event.target.value)
                                }
                                minLength={5}
                                maxLength={1000}
                                rows={3}
                                placeholder="Explain why the current rider cannot complete this delivery."
                                required
                              />
                            </label>
                          )}

                        <label>
                          Dispatch provider (optional)

                          <input
                            value={providerName}
                            onChange={(event) =>
                              setProviderName(event.target.value)
                            }
                            placeholder="e.g. In-house / dispatch company"
                          />
                        </label>

                        <button
                          className="ao-button ao-button-primary"
                          disabled={actionLoading}
                        >
                          {actionLoading
                            ? 'Saving…'
                            : selectedOrder.status === 'OUT_FOR_DELIVERY' &&
                                selectedOrder.delivery?.riderName &&
                                (
                                  riderName.trim() !== selectedOrder.delivery.riderName.trim() ||
                                  riderPhone.trim() !== (selectedOrder.delivery.riderPhone ?? '').trim()
                                )
                              ? 'Save rider reassignment'
                              : 'Save rider assignment'}
                        </button>
                      </form>
                    </section>
                  )}

                {/* UPDATE ORDER STATUS */}
                {transitions[selectedOrder.status].length > 0 && (
                  <section className="ao-detail-card ao-action-card">
                    <h3>Update order status</h3>

                    <form onSubmit={updateStatus}>
                      <label>
                        Move order to

                        <select
                          value={nextStatus}
                          onChange={(event) =>
                            setNextStatus(event.target.value)
                          }
                          required
                        >
                          <option value="">Select next status</option>

                          {transitions[selectedOrder.status].map(
                            (status) => (
                              <option key={status} value={status}>
                                {label(status)}
                              </option>
                            ),
                          )}
                        </select>
                      </label>

                      <label>
                        Internal note (optional)

                        <textarea
                          rows={2}
                          maxLength={500}
                          value={statusNote}
                          onChange={(event) =>
                            setStatusNote(event.target.value)
                          }
                          placeholder="Add a note about this status change"
                        />
                      </label>

                      <button
                        className="ao-button ao-button-primary"
                        disabled={actionLoading || !nextStatus}
                      >
                        {actionLoading ? 'Updating…' : 'Update status'}
                      </button>
                    </form>

                    {selectedOrder.status === 'AWAITING_FEE' && (
                      <small>
                        Set the delivery fee above to move this order to
                        Received.
                      </small>
                    )}

                    {nextStatus === 'OUT_FOR_DELIVERY' && (
                      <small>
                        A rider must be assigned before dispatch.
                      </small>
                    )}
                  </section>
                )}

                {/* ORDER TIMELINE */}
                {selectedOrder.statusHistory &&
                  selectedOrder.statusHistory.length > 0 && (
                    <section className="ao-detail-card">
                      <h3>
                        <Clock size={17} /> Order timeline
                      </h3>

                      {selectedOrder.statusHistory.map((entry, index) => (
                        <div
                          className="ao-timeline-row"
                          key={`${entry.createdAt}-${index}`}
                        >
                          <span />

                          <div>
                            <b>{label(entry.toStatus)}</b>

                            <small>
                              {dateTime(entry.createdAt)} · {entry.changedBy}
                            </small>

                            {entry.note && <p>{entry.note}</p>}
                          </div>
                        </div>
                      ))}
                    </section>
                  )}

                {/* RIDER ASSIGNMENT AND REASSIGNMENT HISTORY */}
                {selectedOrder.riderAuditHistory &&
                  selectedOrder.riderAuditHistory.length > 0 && (
                    <section className="ao-detail-card">
                      <h3>
                        <Clock size={17} /> Rider assignment history
                      </h3>

                      {selectedOrder.riderAuditHistory.map((entry) => {
                        const previousRider = entry.metadata?.previousRider;
                        const newRider = entry.metadata?.newRider;

                        const isReassignment =
                          entry.action === 'ORDER_RIDER_REASSIGNED';

                        return (
                          <div
                            className="ao-timeline-row"
                            key={entry.id}
                          >
                            <span />

                            <div>
                              <b>
                                {isReassignment
                                  ? 'Rider reassigned'
                                  : 'Rider assigned'}
                              </b>

                              <small>
                                {dateTime(entry.createdAt)} · {entry.actorName}
                              </small>

                              {isReassignment && previousRider && (
                                <p>
                                  <strong>Previous rider:</strong>{' '}
                                  {previousRider.name || 'Not recorded'}
                                  {previousRider.phone
                                    ? ` (${previousRider.phone})`
                                    : ''}
                                </p>
                              )}

                              {newRider && (
                                <p>
                                  <strong>
                                    {isReassignment
                                      ? 'Replacement rider:'
                                      : 'Assigned rider:'}
                                  </strong>{' '}
                                  {newRider.name || 'Not recorded'}
                                  {newRider.phone
                                    ? ` (${newRider.phone})`
                                    : ''}
                                </p>
                              )}

                              {isReassignment && entry.metadata?.reason && (
                                <p>
                                  <strong>Reason:</strong>{' '}
                                  {entry.metadata.reason}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </section>
                  )}

                <button
                  className="ao-button ao-button-light ao-full-button"
                  onClick={() => void refreshSelectedOrder()}
                  disabled={actionLoading}
                >
                  <RefreshCw size={16} /> Refresh order details
                </button>
              </div>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
