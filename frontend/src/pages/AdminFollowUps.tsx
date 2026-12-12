import { useEffect, useState } from 'react';
import { Bell, CalendarClock, CheckCircle2, CircleAlert, ExternalLink, RefreshCw } from 'lucide-react';
import './admin-follow-ups.css';

type FollowUpStatus = 'PENDING' | 'COMPLETED' | 'CANCELLED';

type FollowUpItem = {
  id: string;
  customerName: string;
  phone: string | null;
  reason: string;
  dueAt: string;
  status: FollowUpStatus;
  isOverdue: boolean;
  createdByName: string;
  createdAt: string;
  completedAt: string | null;
  completedByName: string | null;
  completionNote: string | null;
};

type FollowUpResponse = {
  data: {
    total: number;
    page: number;
    pageSize: number;
    items: FollowUpItem[];
  };
};

type Props = {
  token: string;
};

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return 'Date unavailable';
  }

  return new Intl.DateTimeFormat('en-NG', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Africa/Lagos',
  }).format(date);
}

function whatsappUrl(phone: string) {
  const digits = phone.replace(/\D/g, '');
  return `https://wa.me/${digits}`;
}

export default function AdminFollowUps({ token }: Props) {
  const [filter, setFilter] = useState('PENDING');
  const [items, setItems] = useState<FollowUpItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function loadFollowUps() {
      setLoading(true);
      setError('');

      try {
        const params = new URLSearchParams({
          status: filter,
          page: '1',
          pageSize: '100',
        });

        const response = await fetch(
          `${API_URL}/admin/follow-ups?${params.toString()}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        );

        const body = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            body?.error?.message || 'Unable to load customer follow-ups.',
          );
        }

        if (!cancelled) {
          const result = body as FollowUpResponse;
          setItems(result.data.items);
          setTotal(result.data.total);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load customer follow-ups.',
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadFollowUps();

    return () => {
      cancelled = true;
    };
  }, [token, filter, refreshKey]);

  return (
    <section className="admin-followups-page">
      <header className="admin-followups-header">
        <div>
          <span className="eyebrow">CUSTOMER RELATIONSHIPS</span>
          <h1>Customer follow-ups</h1>
          <p>
            See which customers need attention, why they need a follow-up,
            and when the reminder is due.
          </p>
        </div>

        <button
          type="button"
          className="admin-followups-refresh"
          onClick={() => setRefreshKey((value) => value + 1)}
          disabled={loading}
        >
          <RefreshCw size={16} />
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </header>

      <div className="admin-followups-filters" role="group" aria-label="Follow-up status">
        <button
          type="button"
          className={filter === 'PENDING' ? 'active' : ''}
          onClick={() => setFilter('PENDING')}
        >
          <Bell size={15} />
          Pending
        </button>

        <button
          type="button"
          className={filter === 'OVERDUE' ? 'active' : ''}
          onClick={() => setFilter('OVERDUE')}
        >
          <CircleAlert size={15} />
          Overdue
        </button>

        <button
          type="button"
          className={filter === 'COMPLETED' ? 'active' : ''}
          onClick={() => setFilter('COMPLETED')}
        >
          <CheckCircle2 size={15} />
          Completed
        </button>

        <button
          type="button"
          className={filter === 'CANCELLED' ? 'active' : ''}
          onClick={() => setFilter('CANCELLED')}
        >
          Cancelled
        </button>

        <button
          type="button"
          className={filter === 'ALL' ? 'active' : ''}
          onClick={() => setFilter('ALL')}
        >
          All
        </button>
      </div>

      <div className="admin-followups-summary">
        <span>{total} {total === 1 ? 'reminder' : 'reminders'}</span>
        <span>Showing up to 100 records</span>
      </div>

      {error ? (
        <div className="admin-followups-state error">
          <CircleAlert size={20} />
          <span>{error}</span>
          <button type="button" onClick={() => setRefreshKey((value) => value + 1)}>
            Try again
          </button>
        </div>
      ) : loading ? (
        <div className="admin-followups-state">
          Loading customer follow-ups...
        </div>
      ) : items.length === 0 ? (
        <div className="admin-followups-state">
          <CheckCircle2 size={22} />
          <strong>No reminders found</strong>
          <span>There are no customer follow-ups in this category.</span>
        </div>
      ) : (
        <div className="admin-followups-list">
          {items.map((item) => (
            <article className="admin-followups-card" key={item.id}>
              <div className="admin-followups-card-top">
                <div className="admin-followups-customer">
                  <h3>{item.customerName}</h3>
                  {item.phone ? (
                    <span>{item.phone}</span>
                  ) : (
                    <span>Phone number not available</span>
                  )}
                </div>

                <span
                  className={`admin-followups-status ${
                    item.status === 'PENDING'
                      ? item.isOverdue ? 'overdue' : 'pending'
                      : item.status.toLowerCase()
                  }`}
                >
                  {item.isOverdue ? 'Overdue' : item.status.replace('_', ' ')}
                </span>
              </div>

              <p className="admin-followups-reason">{item.reason}</p>

              <div className="admin-followups-meta">
                <span>
                  <CalendarClock size={15} />
                  {item.status === 'PENDING' ? 'Due: ' : 'Scheduled: '}
                  {formatDate(item.dueAt)}
                </span>
                <span>Created by {item.createdByName}</span>
              </div>

              {item.status === 'COMPLETED' && (
                <div className="admin-followups-completion">
                  Completed by {item.completedByName || 'Staff'}
                  {item.completedAt ? ` · ${formatDate(item.completedAt)}` : ''}
                  {item.completionNote ? ` · ${item.completionNote}` : ''}
                </div>
              )}

              <div className="admin-followups-actions">
                {item.phone && (
                  <a
                    href={whatsappUrl(item.phone)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Contact on WhatsApp
                    <ExternalLink size={14} />
                  </a>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
