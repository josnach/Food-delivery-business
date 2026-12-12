
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Truck,
  Users,
  X,
} from 'lucide-react';
import './admin-delivery.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';
const PAGE_SIZE = 25;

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

type Delivery = {
  riderName: string | null;
  riderPhone: string | null;
  status: string;
};

type DeliveryOrder = {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  status: OrderStatus;
  deliveryMethod: string;
  deliveryAddress: string | null;
  deliveryAreaName: string | null;
  deliveryFeeKobo: number;
  deliveryFeeStatus: 'PENDING' | 'SET';
  totalKobo: number;
  requestedFor: string | null;
  createdAt: string;
  delivery?: Delivery | null;
};

type DeliveryArea = {
  id: string;
  name: string;
  typicalFeeKobo: number | null;
  isActive: boolean;
  sortOrder: number;
};

type DeliveryMetrics = {
  awaitingDispatch: number;
  outForDelivery: number;
  delivered: number;
  unassigned: number;
};

type ApiError = {
  error?: {
    message?: string;
  };
};

const EMPTY_METRICS: DeliveryMetrics = {
  awaitingDispatch: 0,
  outForDelivery: 0,
  delivered: 0,
  unassigned: 0,
};

const money = (kobo: number) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format((kobo || 0) / 100);

const label = (value: string) =>
  value.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (letter) =>
    letter.toUpperCase(),
  );

function formatDate(value: string | null) {
  if (!value) return 'Not scheduled';

  return new Intl.DateTimeFormat('en-NG', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

async function getErrorMessage(response: Response) {
  try {
    const body = (await response.json()) as ApiError;
    return body.error?.message || `Request failed (${response.status})`;
  } catch {
    return `Request failed (${response.status})`;
  }
}

type Props = {
  token: string;
};

export default function AdminDelivery({ token }: Props) {
  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [areas, setAreas] = useState<DeliveryArea[]>([]);
  const [metrics, setMetrics] = useState<DeliveryMetrics>(EMPTY_METRICS);

  const [totalOrders, setTotalOrders] = useState(0);
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [activeSection, setActiveSection] = useState<'dispatch' | 'areas'>('dispatch');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [riderOrder, setRiderOrder] = useState<DeliveryOrder | null>(null);
  const [riderName, setRiderName] = useState('');
  const [riderPhone, setRiderPhone] = useState('');
  const [providerName, setProviderName] = useState('');
  const [reassignmentReason, setReassignmentReason] = useState('');

  const [areaEditing, setAreaEditing] = useState<string | null>(null);
  const [areaName, setAreaName] = useState('');
  const [areaFee, setAreaFee] = useState('');
  const [areaSortOrder, setAreaSortOrder] = useState('0');

  const headers = useMemo(
    () => ({
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    }),
    [token],
  );

  const totalPages = Math.max(1, Math.ceil(totalOrders / PAGE_SIZE));

  // The backend now handles filtering and pagination.
  // Metrics are fetched separately so they represent every delivery order.
  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
        deliveryMethod: 'DELIVERY',
      });

      if (statusFilter !== 'ALL') {
        params.set('status', statusFilter);
      }

      if (search.trim()) {
        params.set('search', search.trim());
      }

      const [ordersResponse, summaryResponse, areasResponse] =
        await Promise.all([
          fetch(`${API_URL}/admin/orders?${params.toString()}`, {
            headers,
          }),
          fetch(`${API_URL}/admin/orders/delivery-summary`, {
            headers,
          }),
          fetch(`${API_URL}/admin/delivery-areas`, {
            headers,
          }),
        ]);

      if (!ordersResponse.ok) {
        throw new Error(await getErrorMessage(ordersResponse));
      }

      if (!summaryResponse.ok) {
        throw new Error(await getErrorMessage(summaryResponse));
      }

      if (!areasResponse.ok) {
        throw new Error(await getErrorMessage(areasResponse));
      }

      const [ordersBody, summaryBody, areasBody] = await Promise.all([
        ordersResponse.json(),
        summaryResponse.json(),
        areasResponse.json(),
      ]);

      setOrders(ordersBody.data || []);
      setTotalOrders(ordersBody.pagination?.total ?? 0);
      setMetrics(summaryBody.data || EMPTY_METRICS);
      setAreas(areasBody.data || []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load delivery data.',
      );
    } finally {
      setLoading(false);
    }
  }, [headers, page, search, statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // These are already filtered and paginated by the backend.
  const filteredOrders = orders;

  function openRiderForm(order: DeliveryOrder) {
    setRiderOrder(order);
    setRiderName(order.delivery?.riderName || '');
    setRiderPhone(order.delivery?.riderPhone || '');
    setProviderName('');
    setReassignmentReason('');
    setError('');
    setNotice('');
  }

  async function saveRider(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!riderOrder) return;

    setSaving(true);
    setError('');
    setNotice('');

    try {
      const response = await fetch(
        `${API_URL}/admin/orders/${riderOrder.id}/rider`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            riderName: riderName.trim(),
            riderPhone: riderPhone.trim(),
            providerName: providerName.trim() || null,
            reason: reassignmentReason.trim() || null,
          }),
        },
      );

      if (!response.ok) {
        throw new Error(await getErrorMessage(response));
      }

      setRiderOrder(null);
      setNotice(`Rider assigned to ${riderOrder.orderNumber}.`);
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to assign rider.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function updateOrderStatus(
    order: DeliveryOrder,
    status: 'OUT_FOR_DELIVERY' | 'COMPLETED',
  ) {
    const action =
      status === 'OUT_FOR_DELIVERY'
        ? 'dispatch this order'
        : 'mark this delivery as completed';

    if (!window.confirm(`Are you sure you want to ${action}?`)) return;

    setSaving(true);
    setError('');
    setNotice('');

    try {
      const response = await fetch(
        `${API_URL}/admin/orders/${order.id}/status`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            status,
            note:
              status === 'OUT_FOR_DELIVERY'
                ? 'Dispatched from Delivery Management.'
                : 'Delivery completed.',
          }),
        },
      );

      if (!response.ok) {
        throw new Error(await getErrorMessage(response));
      }

      setNotice(
        status === 'OUT_FOR_DELIVERY'
          ? `${order.orderNumber} has been dispatched.`
          : `${order.orderNumber} has been marked as delivered.`,
      );

      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update delivery.',
      );
    } finally {
      setSaving(false);
    }
  }

  function resetAreaForm() {
    setAreaEditing(null);
    setAreaName('');
    setAreaFee('');
    setAreaSortOrder('0');
  }

  function editArea(area: DeliveryArea) {
    setAreaEditing(area.id);
    setAreaName(area.name);
    setAreaFee(
      area.typicalFeeKobo === null
        ? ''
        : String(area.typicalFeeKobo / 100),
    );
    setAreaSortOrder(String(area.sortOrder));
    setError('');
    setNotice('');
  }

  async function saveArea(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setSaving(true);
    setError('');
    setNotice('');

    try {
      const feeInKobo =
        areaFee.trim() === '' ? null : Math.round(Number(areaFee) * 100);

      if (
        feeInKobo !== null &&
        (!Number.isFinite(feeInKobo) || feeInKobo < 0)
      ) {
        throw new Error('Enter a valid delivery fee.');
      }

      const payload = {
        name: areaName.trim(),
        typicalFeeKobo: feeInKobo,
        sortOrder: Math.max(0, Number(areaSortOrder) || 0),
      };

      const response = await fetch(
        areaEditing
          ? `${API_URL}/admin/delivery-areas/${areaEditing}`
          : `${API_URL}/admin/delivery-areas`,
        {
          method: areaEditing ? 'PATCH' : 'POST',
          headers,
          body: JSON.stringify(payload),
        },
      );

      if (!response.ok) {
        throw new Error(await getErrorMessage(response));
      }

      resetAreaForm();
      setNotice(
        areaEditing ? 'Delivery area updated.' : 'Delivery area created.',
      );

      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save delivery area.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function toggleArea(area: DeliveryArea) {
    setSaving(true);
    setError('');
    setNotice('');

    try {
      const response = await fetch(
        `${API_URL}/admin/delivery-areas/${area.id}`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ isActive: !area.isActive }),
        },
      );

      if (!response.ok) {
        throw new Error(await getErrorMessage(response));
      }

      setNotice(
        `${area.name} ${area.isActive ? 'deactivated' : 'activated'}.`,
      );

      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update area.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function deleteArea(area: DeliveryArea) {
    if (!window.confirm(`Delete the delivery area "${area.name}"?`)) return;

    setSaving(true);
    setError('');
    setNotice('');

    try {
      const response = await fetch(
        `${API_URL}/admin/delivery-areas/${area.id}`,
        {
          method: 'DELETE',
          headers,
        },
      );

      if (!response.ok) {
        throw new Error(await getErrorMessage(response));
      }

      setNotice(`${area.name} deleted.`);
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to delete area.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="ad-page">
      <div className="ad-heading">
        <div>
          <span className="ad-eyebrow">FULFILMENT OPERATIONS</span>
          <h2>Delivery management</h2>
          <p>Coordinate riders, dispatch orders and manage delivery areas.</p>
        </div>

        <button
          className="ad-refresh"
          onClick={() => void loadData()}
          disabled={loading}
        >
          <RefreshCw size={16} className={loading ? 'ad-spin' : ''} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="ad-alert ad-alert-error">
          <AlertCircle size={17} />
          {error}
        </div>
      )}

      {notice && (
        <div className="ad-alert ad-alert-success">
          <CheckCircle2 size={17} />
          {notice}
          <button
            onClick={() => setNotice('')}
            aria-label="Dismiss notice"
          >
            <X size={15} />
          </button>
        </div>
      )}

      <div className="ad-metrics">
        <article>
          <span>Awaiting dispatch</span>
          <strong>{metrics.awaitingDispatch}</strong>
          <small>Ready/preparing with a rider</small>
        </article>
        <article>
          <span>Out for delivery</span>
          <strong>{metrics.outForDelivery}</strong>
          <small>Currently with riders</small>
        </article>
        <article>
          <span>Delivered</span>
          <strong>{metrics.delivered}</strong>
          <small>Completed delivery orders</small>
        </article>
        <article>
          <span>Unassigned</span>
          <strong>{metrics.unassigned}</strong>
          <small>Active orders without a rider</small>
        </article>
      </div>

      <div className="ad-tabs">
        <button
          className={activeSection === 'dispatch' ? 'active' : ''}
          onClick={() => setActiveSection('dispatch')}
        >
          <Truck size={16} /> Dispatch board
        </button>
        <button
          className={activeSection === 'areas' ? 'active' : ''}
          onClick={() => setActiveSection('areas')}
        >
          <MapPin size={16} /> Delivery areas
          <span>{areas.length}</span>
        </button>
      </div>

      {activeSection === 'dispatch' && (
        <section className="ad-panel">
          <div className="ad-panel-heading">
            <div>
              <h3>Delivery orders</h3>
              <p>
                {totalOrders} matching delivery order
                {totalOrders === 1 ? '' : 's'}
              </p>
            </div>
          </div>

          <div className="ad-toolbar">
            <label className="ad-search">
              <Search size={17} />
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Search order, customer, phone, address or rider..."
              />
            </label>

            <select
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="ALL">All statuses</option>
              <option value="PENDING_PAYMENT">Pending payment</option>
              <option value="AWAITING_FEE">Awaiting fee</option>
              <option value="RECEIVED">Received</option>
              <option value="CONFIRMED">Confirmed</option>
              <option value="PREPARING">Preparing</option>
              <option value="READY">Ready</option>
              <option value="OUT_FOR_DELIVERY">Out for delivery</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>

          {loading ? (
            <div className="ad-empty">Loading delivery orders...</div>
          ) : filteredOrders.length === 0 ? (
            <div className="ad-empty">
              <Truck size={30} />
              <strong>No delivery orders found</strong>
              <span>Try changing your search or status filter.</span>
            </div>
          ) : (
            <div className="ad-order-list">
              {filteredOrders.map((order) => {
                const closed = ['COMPLETED', 'CANCELLED'].includes(order.status);
                const hasRider = Boolean(order.delivery?.riderName);

                const canDispatch =
                  ['PREPARING', 'READY'].includes(order.status) && hasRider;

                const canComplete = order.status === 'OUT_FOR_DELIVERY';

                return (
                  <article className="ad-order-card" key={order.id}>
                    <div className="ad-order-top">
                      <div>
                        <strong>{order.orderNumber}</strong>
                        <span>{formatDate(order.createdAt)}</span>
                      </div>
                      <span
                        className={`ad-status ad-status-${order.status.toLowerCase()}`}
                      >
                        {label(order.status)}
                      </span>
                    </div>

                    <div className="ad-order-grid">
                      <div>
                        <span className="ad-field-label">CUSTOMER</span>
                        <strong>{order.customerName}</strong>
                        <a href={`tel:${order.customerPhone}`}>
                          {order.customerPhone}
                        </a>
                      </div>

                      <div>
                        <span className="ad-field-label">DESTINATION</span>
                        <strong>
                          {order.deliveryAreaName || 'Area not specified'}
                        </strong>
                        <span>
                          {order.deliveryAddress || 'No delivery address provided'}
                        </span>
                      </div>

                      <div>
                        <span className="ad-field-label">RIDER</span>
                        {hasRider ? (
                          <>
                            <strong>{order.delivery?.riderName}</strong>
                            <a href={`tel:${order.delivery?.riderPhone}`}>
                              {order.delivery?.riderPhone}
                            </a>
                          </>
                        ) : (
                          <span className="ad-unassigned">
                            No rider assigned
                          </span>
                        )}
                      </div>

                      <div>
                        <span className="ad-field-label">DELIVERY</span>
                        <strong>{money(order.deliveryFeeKobo)}</strong>
                        <span>
                          {order.deliveryFeeStatus === 'SET'
                            ? 'Fee confirmed'
                            : 'Fee pending'}
                        </span>
                      </div>
                    </div>

                    <div className="ad-order-bottom">
                      <div className="ad-delivery-meta">
                        <span>
                          <Clock size={14} />{' '}
                          {label(order.delivery?.status || 'UNASSIGNED')}
                        </span>
                        <span>
                          Total: <strong>{money(order.totalKobo)}</strong>
                        </span>
                        {order.requestedFor && (
                          <span>
                            Requested: {formatDate(order.requestedFor)}
                          </span>
                        )}
                      </div>

                      {!closed && (
                        <div className="ad-actions">
                          <button
                            className="ad-button-secondary"
                            onClick={() => openRiderForm(order)}
                          >
                            <Users size={15} />
                            {hasRider ? 'Update rider' : 'Assign rider'}
                          </button>

                          {canDispatch && (
                            <button
                              className="ad-button-primary"
                              disabled={saving}
                              onClick={() =>
                                void updateOrderStatus(order, 'OUT_FOR_DELIVERY')
                              }
                            >
                              <Truck size={15} /> Dispatch
                            </button>
                          )}

                          {canComplete && (
                            <button
                              className="ad-button-primary"
                              disabled={saving}
                              onClick={() =>
                                void updateOrderStatus(order, 'COMPLETED')
                              }
                            >
                              <CheckCircle2 size={15} /> Mark delivered
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          <div className="ad-pagination">
            <span>
              Showing{' '}
              {totalOrders === 0 ? 0 : (page - 1) * PAGE_SIZE + 1}
              {'–'}
              {Math.min(page * PAGE_SIZE, totalOrders)} of {totalOrders}{' '}
              delivery orders
            </span>

            <div>
              <button
                type="button"
                className="ad-button-secondary"
                disabled={loading || page <= 1}
                onClick={() =>
                  setPage((current) => Math.max(1, current - 1))
                }
              >
                Previous
              </button>

              <span>
                Page {page} of {totalPages}
              </span>

              <button
                type="button"
                className="ad-button-secondary"
                disabled={loading || page >= totalPages}
                onClick={() =>
                  setPage((current) => Math.min(totalPages, current + 1))
                }
              >
                Next
              </button>
            </div>
          </div>
        </section>
      )}

      {activeSection === 'areas' && (
        <div className="ad-area-layout">
          <section className="ad-panel ad-area-form-panel">
            <div className="ad-panel-heading">
              <div>
                <h3>{areaEditing ? 'Edit delivery area' : 'Add delivery area'}</h3>
                <p>Configure service zones and typical delivery fees.</p>
              </div>
            </div>

            <form className="ad-area-form" onSubmit={saveArea}>
              <label>
                Area name
                <input
                  value={areaName}
                  onChange={(event) => setAreaName(event.target.value)}
                  placeholder="e.g. Wuse 2"
                  minLength={2}
                  maxLength={80}
                  required
                />
              </label>

              <label>
                Typical delivery fee (₦)
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={areaFee}
                  onChange={(event) => setAreaFee(event.target.value)}
                  placeholder="Leave blank for fee confirmation per order"
                />
              </label>

              <label>
                Display order
                <input
                  type="number"
                  min="0"
                  value={areaSortOrder}
                  onChange={(event) => setAreaSortOrder(event.target.value)}
                />
              </label>

              <p className="ad-form-hint">
                Leave the fee blank when the delivery fee should be confirmed individually.
              </p>

              <div className="ad-actions">
                <button
                  className="ad-button-primary"
                  type="submit"
                  disabled={saving}
                >
                  <Plus size={15} />{' '}
                  {areaEditing ? 'Save changes' : 'Create area'}
                </button>

                {areaEditing && (
                  <button
                    className="ad-button-secondary"
                    type="button"
                    onClick={resetAreaForm}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </section>

          <section className="ad-panel">
            <div className="ad-panel-heading">
              <div>
                <h3>Configured delivery areas</h3>
                <p>{areas.length} areas configured</p>
              </div>
            </div>

            {loading ? (
              <div className="ad-empty">Loading areas...</div>
            ) : areas.length === 0 ? (
              <div className="ad-empty">
                <MapPin size={28} />
                <strong>No delivery areas configured</strong>
                <span>Create your first delivery area.</span>
              </div>
            ) : (
              <div className="ad-area-list">
                {areas.map((area) => (
                  <article className="ad-area-card" key={area.id}>
                    <div>
                      <strong>{area.name}</strong>
                      <span>
                        {area.typicalFeeKobo === null
                          ? 'Fee confirmed per order'
                          : money(area.typicalFeeKobo)}
                      </span>
                      <small>Display order: {area.sortOrder}</small>
                    </div>

                    <div className="ad-area-actions">
                      <span className={area.isActive ? 'ad-active' : 'ad-inactive'}>
                        {area.isActive ? 'Active' : 'Inactive'}
                      </span>

                      <button onClick={() => editArea(area)}>Edit</button>

                      <button
                        onClick={() => void toggleArea(area)}
                        disabled={saving}
                      >
                        {area.isActive ? 'Deactivate' : 'Activate'}
                      </button>

                      <button
                        className="ad-delete"
                        onClick={() => void deleteArea(area)}
                        disabled={saving}
                      >
                        Delete
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {riderOrder && (
        <div
          className="ad-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setRiderOrder(null);
            }
          }}
        >
          <section className="ad-modal">
            <div className="ad-modal-heading">
              <div>
                <span className="ad-eyebrow">RIDER ASSIGNMENT</span>
                <h3>{riderOrder.orderNumber}</h3>
                <p>
                  {riderOrder.customerName} ·{' '}
                  {riderOrder.deliveryAddress || 'No address'}
                </p>
              </div>

              <button
                onClick={() => setRiderOrder(null)}
                aria-label="Close"
              >
                <X size={19} />
              </button>
            </div>

            <form className="ad-area-form" onSubmit={saveRider}>
              <label>
                Rider name
                <input
                  value={riderName}
                  onChange={(event) => setRiderName(event.target.value)}
                  minLength={2}
                  maxLength={120}
                  required
                />
              </label>

              <label>
                Rider phone
                <input
                  type="tel"
                  value={riderPhone}
                  onChange={(event) => setRiderPhone(event.target.value)}
                  minLength={7}
                  maxLength={30}
                  required
                />
              </label>

              {riderOrder.status === 'OUT_FOR_DELIVERY' &&
                riderOrder.delivery?.riderName &&
                (
                  riderName.trim() !== riderOrder.delivery.riderName.trim() ||
                  riderPhone.trim() !== (riderOrder.delivery.riderPhone ?? '').trim()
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
                Delivery company / provider (optional)
                <input
                  value={providerName}
                  onChange={(event) => setProviderName(event.target.value)}
                  maxLength={120}
                  placeholder="e.g. In-house or dispatch company"
                />
              </label>

              <div className="ad-actions">
                <button
                  className="ad-button-primary"
                  type="submit"
                  disabled={saving}
                >
                  <CheckCircle2 size={15} />
                  {saving
                    ? 'Saving...'
                    : riderOrder.status === 'OUT_FOR_DELIVERY' &&
                        riderOrder.delivery?.riderName &&
                        (
                          riderName.trim() !== riderOrder.delivery.riderName.trim() ||
                          riderPhone.trim() !== (riderOrder.delivery.riderPhone ?? '').trim()
                        )
                      ? 'Save rider reassignment'
                      : 'Save rider assignment'}
                </button>

                <button
                  className="ad-button-secondary"
                  type="button"
                  onClick={() => setRiderOrder(null)}
                >
                  Cancel
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
