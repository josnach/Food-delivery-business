
import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock3,
  RefreshCw,
  Search,
  Send,
  XCircle,
} from 'lucide-react';
import './admin-notifications.css';

const API_URL =
  import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

type EventStatus =
  | 'NOT_CONFIGURED'
  | 'QUEUED'
  | 'SENDING'
  | 'SENT'
  | 'FAILED'
  | 'UNKNOWN'
  | 'SKIPPED';

type DeliveryStatus = EventStatus;

type NotificationChannel = 'WHATSAPP' | 'EMAIL' | 'SMS';

type EventType =
  | 'ORDER_PLACED'
  | 'PAYMENT_CONFIRMED'
  | 'ORDER_PREPARING'
  | 'ORDER_READY'
  | 'ORDER_DISPATCHED'
  | 'ORDER_DELIVERED';

type NotificationDelivery = {
  id: string;
  channel: NotificationChannel;
  status: DeliveryStatus;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  providerMessageId: string | null;
  sentAt: string | null;
  nextAttemptAt: string;
  createdAt: string;
  updatedAt: string;
};

type NotificationEvent = {
  id: string;
  orderId: string;
  eventType: EventType;
  status: EventStatus;
  attempts: number;
  lastError: string | null;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
  order: {
    id: string;
    orderNumber: string;
    customerName: string;
    customerEmail: string | null;
    customerPhone: string;
    status: string;
    paymentStatus: string;
  };
  deliveries: NotificationDelivery[];
};

type Summary = {
  total: number;
  notConfigured: number;
  queued: number;
  sending: number;
  sent: number;
  failed: number;
  unknown: number;
  skipped: number;
  configuredChannels: Record<NotificationChannel, boolean>;
};

type ApiListResponse = {
  data: NotificationEvent[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
};

const EMPTY_SUMMARY: Summary = {
  total: 0,
  notConfigured: 0,
  queued: 0,
  sending: 0,
  sent: 0,
  failed: 0,
  unknown: 0,
  skipped: 0,
  configuredChannels: {
    WHATSAPP: false,
    EMAIL: false,
    SMS: false,
  },
};

const EVENT_LABELS: Record<EventType, string> = {
  ORDER_PLACED: 'Order placed',
  PAYMENT_CONFIRMED: 'Payment confirmed',
  ORDER_PREPARING: 'Order preparing',
  ORDER_READY: 'Order ready',
  ORDER_DISPATCHED: 'Out for delivery',
  ORDER_DELIVERED: 'Delivered',
};

const STATUS_LABELS: Record<EventStatus, string> = {
  NOT_CONFIGURED: 'Not configured',
  QUEUED: 'Queued',
  SENDING: 'Sending',
  SENT: 'Sent',
  FAILED: 'Failed',
  UNKNOWN: 'Outcome uncertain',
  SKIPPED: 'Skipped',
};

const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  NOT_CONFIGURED: 'Not configured',
  QUEUED: 'Queued',
  SENDING: 'Sending',
  SENT: 'Sent',
  FAILED: 'Failed',
  UNKNOWN: 'Outcome uncertain',
  SKIPPED: 'Skipped',
};

const CHANNEL_LABELS: Record<NotificationChannel, string> = {
  WHATSAPP: 'WhatsApp',
  EMAIL: 'Email',
  SMS: 'SMS',
};

function formatDate(value: string | null) {
  if (!value) return '—';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '—';

  return new Intl.DateTimeFormat('en-NG', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos',
  }).format(date);
}

function StatusIcon({ status }: { status: DeliveryStatus }) {
  if (status === 'SENT') return <CheckCircle2 size={14} />;
  if (status === 'FAILED') return <XCircle size={14} />;
  if (status === 'UNKNOWN') return <AlertTriangle size={14} />;

  if (status === 'NOT_CONFIGURED' || status === 'SKIPPED') {
    return <AlertCircle size={14} />;
  }

  if (status === 'SENDING') return <Send size={14} />;

  return <Clock3 size={14} />;
}

function getErrorMessage(body: any, fallback: string) {
  return (
    body?.error?.message ??
    body?.message ??
    fallback
  );
}

export default function AdminNotifications({
  token,
}: {
  token: string;
}) {
  const [summary, setSummary] = useState<Summary>(EMPTY_SUMMARY);
  const [events, setEvents] = useState<NotificationEvent[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [eventType, setEventType] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [retryingDeliveryId, setRetryingDeliveryId] = useState('');
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const loadNotifications = useCallback(
    async (showRefresh = false, background = false) => {
      if (showRefresh) setRefreshing(true);
      else if (!background) setLoading(true);

      setError('');

      try {
        const params = new URLSearchParams({
          page: String(page),
          pageSize: '25',
        });

        if (search.trim()) params.set('search', search.trim());
        if (status) params.set('status', status);
        if (eventType) params.set('eventType', eventType);

        const headers = {
          Authorization: `Bearer ${token}`,
        };

        const [summaryResponse, listResponse] = await Promise.all([
          fetch(`${API_URL}/admin/notifications/summary`, { headers }),
          fetch(`${API_URL}/admin/notifications?${params.toString()}`, {
            headers,
          }),
        ]);

        const summaryBody = await summaryResponse.json();
        const listBody = await listResponse.json();

        if (!summaryResponse.ok) {
          throw new Error(
            getErrorMessage(
              summaryBody,
              'Unable to load notification summary.',
            ),
          );
        }

        if (!listResponse.ok) {
          throw new Error(
            getErrorMessage(
              listBody,
              'Unable to load notification history.',
            ),
          );
        }

        setSummary({
          ...EMPTY_SUMMARY,
          ...(summaryBody.data ?? {}),
          configuredChannels: {
            ...EMPTY_SUMMARY.configuredChannels,
            ...(summaryBody.data?.configuredChannels ?? {}),
          },
        });

        const result = listBody as ApiListResponse;

        setEvents(Array.isArray(result.data) ? result.data : []);
        setTotal(result.pagination?.total ?? 0);
        setTotalPages(result.pagination?.totalPages ?? 0);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load customer notifications.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, page, search, status, eventType],
  );

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      void loadNotifications(false, true);
    }, 20000);

    return () => window.clearInterval(interval);
  }, [loadNotifications]);

  function updateFilter(
    setter: (value: string) => void,
    value: string,
  ) {
    setter(value);
    setPage(1);
  }

  async function retryDelivery(delivery: NotificationDelivery) {
    if (retryingDeliveryId) return;

    const isUncertain = delivery.status === 'UNKNOWN';

    if (
      isUncertain &&
      !window.confirm(
        'The provider may already have delivered this notification. Check the provider delivery records first. Do you still want to queue another attempt?',
      )
    ) {
      return;
    }

    setRetryingDeliveryId(delivery.id);
    setError('');
    setSuccessMessage('');

    try {
      const response = await fetch(
        `${API_URL}/admin/notifications/${encodeURIComponent(delivery.id)}/retry`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            ...(isUncertain ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(isUncertain
            ? { body: JSON.stringify({ confirmUncertainDelivery: true }) }
            : {}),
        },
      );

      const body = await response.json();

      if (!response.ok) {
        throw new Error(
          getErrorMessage(body, 'Unable to retry notification delivery.'),
        );
      }

      setSuccessMessage(
        isUncertain
          ? `${CHANNEL_LABELS[delivery.channel]} retry confirmed and queued. Check the provider first for possible duplicate delivery.`
          : `${CHANNEL_LABELS[delivery.channel]} delivery has been queued for retry.`,
      );

      await loadNotifications(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to retry notification delivery.',
      );
    } finally {
      setRetryingDeliveryId('');
    }
  }
  const configuredCount = Object.values(
    summary.configuredChannels,
  ).filter(Boolean).length;

  const totalAttempts = (item: NotificationEvent) =>
    item.deliveries.reduce(
      (attempts, delivery) => attempts + delivery.attempts,
      0,
    );

  return (
    <div className="an-page">
      <div className="an-heading">
        <div>
          <span className="an-eyebrow">DELIVERY MONITORING</span>
          <p>
            Review notification events recorded for customer orders and
            monitor WhatsApp, email and SMS delivery.
          </p>
        </div>

        <button
          type="button"
          className="an-refresh"
          onClick={() => void loadNotifications(true)}
          disabled={refreshing}
        >
          <RefreshCw
            size={16}
            className={refreshing ? 'an-spinning' : ''}
          />
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <div className="an-provider-notice">
        <AlertCircle size={19} />

        <div className="an-provider-content">
          <strong>
            {configuredCount === 3
              ? 'All notification providers configured'
              : configuredCount === 0
                ? 'Notification providers not configured'
                : `${configuredCount} of 3 notification providers configured`}
          </strong>

          <p>
            Provider configuration is checked on the server. Customers
            receive transaction updates only through channels they have
            opted into.
          </p>

          <div className="an-provider-channels">
            {(['WHATSAPP', 'EMAIL', 'SMS'] as NotificationChannel[]).map(
              (channel) => (
                <span
                  key={channel}
                  className={`an-provider-chip ${
                    summary.configuredChannels[channel]
                      ? 'an-provider-ready'
                      : 'an-provider-missing'
                  }`}
                >
                  {summary.configuredChannels[channel] ? (
                    <CheckCircle2 size={13} />
                  ) : (
                    <AlertCircle size={13} />
                  )}

                  <span className="an-provider-name">
                    {CHANNEL_LABELS[channel]}
                  </span>
                  <span className="an-provider-status">
                    {summary.configuredChannels[channel]
                      ? 'Configured'
                      : 'Not configured'}
                  </span>
                </span>
              ),
            )}
          </div>
        </div>
      </div>

      <section className="an-summary">
        <article className="an-summary-card">
          <span>Total events</span>
          <strong>{summary.total}</strong>
          <small>Recorded notification events</small>
        </article>

        <article className="an-summary-card an-summary-muted">
          <span>Not configured</span>
          <strong>{summary.notConfigured}</strong>
          <small>Waiting for a delivery provider</small>
        </article>

        <article className="an-summary-card an-summary-queued">
          <span>Queued / sending</span>
          <strong>{summary.queued + summary.sending}</strong>
          <small>
            {summary.queued} queued · {summary.sending} sending
          </small>
        </article>

        <article className="an-summary-card an-summary-success">
          <span>Sent</span>
          <strong>{summary.sent}</strong>
          <small>Successfully accepted by a provider</small>
        </article>

        <article className="an-summary-card an-summary-failed">
          <span>Failed</span>
          <strong>{summary.failed}</strong>
          <small>Events with delivery failures</small>
        </article>

        <article className="an-summary-card an-summary-unknown">
          <span>Outcome uncertain</span>
          <strong>{summary.unknown}</strong>
          <small>
            Provider may have received the notification. Review before retrying.
          </small>
        </article>

        <article className="an-summary-card">
          <span>Skipped</span>
          <strong>{summary.skipped}</strong>
          <small>
            Not sent because consent or recipient details were unavailable
          </small>
        </article>
      </section>

      <section className="an-history">
        <div className="an-history-heading">
          <div>
            <h3>Notification history</h3>
            <p>
              {total} {total === 1 ? 'event' : 'events'} found
            </p>
          </div>
        </div>

        <div className="an-filters">
          <label className="an-search">
            <Search size={17} />

            <input
              value={search}
              onChange={(event) =>
                updateFilter(setSearch, event.target.value)
              }
              placeholder="Search order, customer or error…"
            />
          </label>

          <select
            value={status}
            onChange={(event) =>
              updateFilter(setStatus, event.target.value)
            }
            aria-label="Filter by notification status"
          >
            <option value="">All statuses</option>
            <option value="NOT_CONFIGURED">Not configured</option>
            <option value="QUEUED">Queued</option>
            <option value="SENDING">Sending</option>
            <option value="SENT">Sent</option>
            <option value="FAILED">Failed</option>
            <option value="UNKNOWN">Outcome uncertain</option>
            <option value="SKIPPED">Skipped</option>
          </select>

          <select
            value={eventType}
            onChange={(event) =>
              updateFilter(setEventType, event.target.value)
            }
            aria-label="Filter by event type"
          >
            <option value="">All event types</option>

            {Object.entries(EVENT_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>

        {error && (
          <div className="an-error">
            <AlertCircle size={17} />
            {error}
          </div>
        )}

        {successMessage && (
          <div className="an-success-message">
            <CheckCircle2 size={17} />
            {successMessage}
          </div>
        )}

        {loading ? (
          <div className="an-empty">Loading notification history…</div>
        ) : events.length === 0 ? (
          <div className="an-empty">
            <Bell size={28} />
            <strong>No notification events found</strong>
            <span>
              Events will appear here when customers place orders and
              their order or payment status changes.
            </span>
          </div>
        ) : (
          <div className="an-table-wrap">
            <table className="an-table">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Order / customer</th>
                  <th>Event status</th>
                  <th>Channels and delivery</th>
                  <th>Attempts</th>
                  <th>Recorded</th>
                  <th>Sent at</th>
                </tr>
              </thead>

              <tbody>
                {events.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong className="an-event-name">
                        {EVENT_LABELS[item.eventType] ?? item.eventType}
                      </strong>

                      {item.lastError && (
                        <div
                          className="an-error-detail"
                          title={item.lastError}
                        >
                          <AlertCircle size={13} />
                          {item.lastError}
                        </div>
                      )}
                    </td>

                    <td>
                      <strong>
                        {item.order?.orderNumber ?? '—'}
                      </strong>

                      <span className="an-customer-name">
                        {item.order?.customerName ?? 'Unknown customer'}
                      </span>

                      <span className="an-customer-contact">
                        {item.order?.customerPhone ?? ''}
                      </span>
                    </td>

                    <td>
                      <span
                        className={`an-status an-status-${item.status.toLowerCase()}`}
                      >
                        <StatusIcon status={item.status} />
                        {STATUS_LABELS[item.status] ?? item.status}
                      </span>
                    </td>

                    <td>
                      <div className="an-delivery-list">
                        {item.deliveries?.map((delivery) => (
                          <div
                            className="an-delivery-item"
                            key={delivery.id}
                          >
                            <div className="an-delivery-heading">
                              <strong>
                                {CHANNEL_LABELS[delivery.channel]}
                              </strong>

                              <span
                                className={`an-status an-status-${delivery.status.toLowerCase()}`}
                              >
                                <StatusIcon status={delivery.status} />
                                {DELIVERY_STATUS_LABELS[delivery.status]}
                              </span>
                            </div>

                            {delivery.lastError && (
                              <div
                                className="an-delivery-error"
                                title={delivery.lastError}
                              >
                                {delivery.lastError}
                              </div>
                            )}

                            {delivery.status === 'SENT' &&
                              delivery.providerMessageId && (
                                <div className="an-delivery-reference">
                                  Provider reference:{' '}
                                  {delivery.providerMessageId}
                                </div>
                              )}

                            {delivery.status === 'SENT' &&
                              delivery.sentAt && (
                                <div className="an-delivery-reference">
                                  Sent: {formatDate(delivery.sentAt)}
                                </div>
                              )}

                            {(delivery.status === 'FAILED' ||
                              delivery.status === 'NOT_CONFIGURED' ||
                              delivery.status === 'UNKNOWN') && (
                              <button
                                type="button"
                                className="an-retry-button"
                                onClick={() =>
                                  void retryDelivery(delivery)
                                }
                                disabled={Boolean(retryingDeliveryId)}
                              >
                                <RefreshCw
                                  size={12}
                                  className={
                                    retryingDeliveryId === delivery.id
                                      ? 'an-spinning'
                                      : ''
                                  }
                                />

                                {retryingDeliveryId === delivery.id
                                  ? 'Queuing…'
                                  : 'Retry delivery'}
                              </button>
                            )}
                          </div>
                        ))}

                        {(!item.deliveries ||
                          item.deliveries.length === 0) && (
                          <span className="an-no-deliveries">
                            No channel records
                          </span>
                        )}
                      </div>
                    </td>

                    <td>{totalAttempts(item)}</td>
                    <td>{formatDate(item.createdAt)}</td>
                    <td>{formatDate(item.sentAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && totalPages > 1 && (
          <div className="an-pagination">
            <span>
              Page {page} of {totalPages}
            </span>

            <div>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((current) => current - 1)}
              >
                Previous
              </button>

              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
