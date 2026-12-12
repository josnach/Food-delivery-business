import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock3,
  RefreshCw,
  Search,
  UserRound,
  Activity,
  AlertCircle,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import './admin-activity-log.css';

const API_URL =
  import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

type ActivityLog = {
  id: string;
  actorUserId: string | null;
  actorName: string;
  actorEmail: string | null;
  actorRole: string;
  isEnvironmentAdministrator: boolean;
  action: string;
  entityType: string;
  entityId: string;
  ipAddress: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

type ActivityResponse = {
  data: ActivityLog[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
};

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '—';

  return new Intl.DateTimeFormat('en-NG', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos',
  }).format(date);
}

function formatMetadataLabel(value: string) {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function renderMetadataValue(key: string, value: unknown): ReactNode {
  if (value === null || value === undefined || value === '') {
    return '—';
  }

  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }

  if (typeof value === 'number') {
    if (/kobo$/i.test(key)) {
      return new Intl.NumberFormat('en-NG', {
        style: 'currency',
        currency: 'NGN',
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      }).format(value / 100);
    }

    return value.toLocaleString('en-NG');
  }

  if (typeof value === 'string') {
    if (/(date|time|createdat|updatedat)$/i.test(key)) {
      const parsed = new Date(value);
      if (!Number.isNaN(parsed.getTime())) {
        return formatDate(value);
      }
    }

    if (/^[A-Z][A-Z0-9_]+$/.test(value)) {
      return humanize(value);
    }

    return value;
  }

  if (Array.isArray(value)) {
    if (value.length === 0) return 'None';

    return (
      <div className="activity-metadata-list">
        {value.map((item, index) => (
          <div key={`${key}-${index}`}>
            {renderMetadataValue(key, item)}
          </div>
        ))}
      </div>
    );
  }

  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);

    if (entries.length === 0) return 'No details';

    return (
      <div className="activity-metadata-nested">
        {entries.map(([nestedKey, nestedValue]) => (
          <div className="activity-metadata-item" key={nestedKey}>
            <strong>{formatMetadataLabel(nestedKey)}</strong>
            <span>{renderMetadataValue(nestedKey, nestedValue)}</span>
          </div>
        ))}
      </div>
    );
  }

  return String(value);
}

function humanize(value: string) {
  return value
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function getErrorMessage(body: any, fallback: string) {
  return body?.error?.message ?? body?.message ?? fallback;
}

export default function AdminActivityLog({
  token,
}: {
  token: string;
}) {
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [action, setAction] = useState('');
  const [entityType, setEntityType] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [expandedId, setExpandedId] = useState('');

  const loadActivity = useCallback(
    async (showRefresh = false) => {
      if (showRefresh) setRefreshing(true);
      else setLoading(true);

      setError('');

      try {
        const params = new URLSearchParams({
          page: String(page),
          pageSize: '25',
        });

        if (search) params.set('search', search);
        if (action.trim()) params.set('action', action.trim());
        if (entityType) params.set('entityType', entityType);

        const response = await fetch(
          `${API_URL}/admin/activity-log?${params.toString()}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        );

        const body = await response.json();

        if (!response.ok) {
          throw new Error(
            getErrorMessage(body, 'Unable to load activity records.'),
          );
        }

        const result = body as ActivityResponse;

        setLogs(result.data ?? []);
        setTotal(result.pagination?.total ?? 0);
        setTotalPages(result.pagination?.totalPages ?? 0);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load activity records.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, page, search, action, entityType],
  );

  useEffect(() => {
    void loadActivity();
  }, [loadActivity]);

  function submitSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  }

  function changeAction(value: string) {
    setAction(value);
    setPage(1);
  }

  function changeEntityType(value: string) {
    setEntityType(value);
    setPage(1);
  }

  return (
    <section className="admin-activity-page">
      <div className="activity-page-heading">
        <div>
          <span className="eyebrow">STAFF ACCOUNTABILITY</span>
          <h2>Activity Log</h2>
          <p>
            Review important actions performed across the VEE'S TASTE
            administration workspace.
          </p>
        </div>

        <button
          type="button"
          className="activity-refresh-button"
          onClick={() => void loadActivity(true)}
          disabled={loading || refreshing}
        >
          <RefreshCw
            size={16}
            className={refreshing ? 'activity-spinning' : ''}
          />
          Refresh
        </button>
      </div>

      <div className="activity-summary">
        <div className="activity-summary-icon">
          <Activity size={21} />
        </div>
        <div>
          <strong>{total.toLocaleString('en-NG')}</strong>
          <span>Recorded activities</span>
        </div>
      </div>

      <form className="activity-filters" onSubmit={submitSearch}>
        <label className="activity-search-field">
          <span>Search activity</span>
          <div>
            <Search size={17} />
            <input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search staff, action, entity ID or IP address..."
            />
          </div>
        </label>

        <label>
          <span>Action</span>
          <input
            value={action}
            onChange={(event) => changeAction(event.target.value)}
            placeholder="e.g. ORDER_STATUS_CHANGED"
          />
        </label>

        <label>
          <span>Entity type</span>
          <select
            value={entityType}
            onChange={(event) => changeEntityType(event.target.value)}
          >
            <option value="">All entities</option>
            <option value="Order">Orders</option>
            <option value="Payment">Payments</option>
            <option value="Product">Products</option>
            <option value="Staff">Staff</option>
            <option value="User">Users</option>
          </select>
        </label>

        <button type="submit" className="activity-search-button">
          <Search size={16} />
          Search
        </button>
      </form>

      {error && (
        <div className="activity-error">
          <AlertCircle size={17} />
          <span>{error}</span>
          <button type="button" onClick={() => void loadActivity(true)}>
            Try again
          </button>
        </div>
      )}

      <div className="activity-table-wrap">
        <div className="activity-table-heading">
          <div>
            <h3>Recent activity</h3>
            <span>Newest records appear first.</span>
          </div>
          <span className="activity-record-count">
            {total.toLocaleString('en-NG')} records
          </span>
        </div>

        {loading ? (
          <div className="activity-empty">
            <RefreshCw size={22} className="activity-spinning" />
            <span>Loading activity records...</span>
          </div>
        ) : logs.length === 0 ? (
          <div className="activity-empty">
            <Activity size={28} />
            <strong>No activity records found</strong>
            <span>
              Activity will appear here as staff and administrators perform
              recorded actions.
            </span>
          </div>
        ) : (
          <div className="activity-table-scroll">
            <table className="activity-table">
              <thead>
                <tr>
                  <th>Staff member</th>
                  <th>Action</th>
                  <th>Entity</th>
                  <th>Date and time</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <>
                    <tr key={log.id}>
                      <td>
                        <div className="activity-staff-cell">
                          <span className="activity-avatar">
                            <UserRound size={17} />
                          </span>
                          <div>
                            <strong>{log.actorName}</strong>
                            <small>{log.actorEmail ?? 'No email recorded'}</small>
                            <small className="activity-role">
                              {humanize(log.actorRole)}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="activity-action">
                          {humanize(log.action)}
                        </span>
                        <small className="activity-action-code">
                          {log.action}
                        </small>
                      </td>
                      <td>
                        <strong>{log.entityType}</strong>
                        <small className="activity-entity-id">
                          {log.entityId}
                        </small>
                      </td>
                      <td>
                        <div className="activity-date">
                          <Clock3 size={14} />
                          {formatDate(log.createdAt)}
                        </div>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="activity-details-button"
                          onClick={() =>
                            setExpandedId(
                              expandedId === log.id ? '' : log.id,
                            )
                          }
                        >
                          {expandedId === log.id ? (
                            <>
                              Hide <ChevronUp size={15} />
                            </>
                          ) : (
                            <>
                              View <ChevronDown size={15} />
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                    {expandedId === log.id && (
                      <tr key={`${log.id}-details`}>
                        <td colSpan={5}>
                          <div className="activity-details-panel">
                            <div>
                              <strong>Record ID</strong>
                              <span>{log.id}</span>
                            </div>
                            <div>
                              <strong>Staff account ID</strong>
                              <span>
                                {log.actorUserId ??
                                  (log.isEnvironmentAdministrator
                                    ? 'Environment administrator account'
                                    : 'Not linked to a staff account')}
                              </span>
                            </div>
                            <div>
                              <strong>IP address</strong>
                              <span>{log.ipAddress ?? 'Not recorded'}</span>
                            </div>
                            <div className="activity-metadata">
                              <strong>Additional details</strong>
                              {log.metadata && Object.keys(log.metadata).length > 0 ? (
                                <div className="activity-metadata-grid">
                                  {Object.entries(log.metadata).map(([key, value]) => (
                                    <div className="activity-metadata-item" key={key}>
                                      <strong>{formatMetadataLabel(key)}</strong>
                                      <span>{renderMetadataValue(key, value)}</span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="activity-no-metadata">
                                  No additional metadata recorded.
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="activity-pagination">
          <span>
            Page {page} of {Math.max(totalPages, 1)}
          </span>
          <div>
            <button
              type="button"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={page <= 1 || loading}
            >
              <ChevronLeft size={16} /> Previous
            </button>
            <button
              type="button"
              onClick={() =>
                setPage((current) =>
                  totalPages > 0 ? Math.min(totalPages, current + 1) : current,
                )
              }
              disabled={page >= totalPages || loading || totalPages === 0}
            >
              Next <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
