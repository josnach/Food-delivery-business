
import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  FileText,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import './admin-catering.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';
const PAGE_SIZE = 20;

const STATUSES = [
  'NEW',
  'UNDER_REVIEW',
  'QUOTED',
  'ACCEPTED',
  'DECLINED',
  'CONVERTED',
  'CLOSED',
] as const;

const MANUAL_STATUSES = [
  'NEW',
  'UNDER_REVIEW',
  'DECLINED',
  'CLOSED',
] as const;

const TYPES = ['CORPORATE', 'SOCIAL_EVENT', 'CUSTOM_BULK'] as const;

type EnquiryStatus = typeof STATUSES[number];
type ManualEnquiryStatus = typeof MANUAL_STATUSES[number];
type CateringType = typeof TYPES[number];

type Booking = {
  id: string;
  reference: string;
  status: string;
  eventDate: string | null;
  totalKobo: number;
  depositKobo: number;
  balanceKobo: number;
};

type Quotation = {
  id: string;
  version: number;
  totalKobo: number;
  depositKobo: number;
  validUntil: string | null;
  terms: string | null;
  status: string;
  createdAt: string;
  booking?: Booking | null;
};

type Enquiry = {
  id: string;
  reference: string;
  type: CateringType;
  status: EnquiryStatus;
  contactName: string;
  organisation: string | null;
  email: string;
  phone: string;
  eventName: string | null;
  eventDate: string | null;
  guestCount: number | null;
  venueAddress: string | null;
  budgetMinKobo: number | null;
  budgetMaxKobo: number | null;
  requirements: string;
  createdAt: string;
  updatedAt: string;
  quotations: Quotation[];
  _count?: { quotations: number };
};

type Summary = {
  total: number;
  new: number;
  underReview: number;
  quoted: number;
  accepted: number;
  converted: number;
  upcomingEvents: number;
};

type Pagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

type ApiListResponse = {
  data: Enquiry[];
  pagination: Pagination;
};

function money(kobo: number | null | undefined) {
  if (kobo == null) return 'Not specified';

  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(kobo / 100);
}

function formatDate(value: string | null | undefined) {
  if (!value) return 'Not specified';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';

  return new Intl.DateTimeFormat('en-NG', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Africa/Lagos',
  }).format(date);
}

function getLagosDateKey(date: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;

  return `${year}-${month}-${day}`;
}

function isPastEventDate(value: string | null | undefined) {
  if (!value) return false;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;

  return getLagosDateKey(date) < getLagosDateKey(new Date());
}

function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';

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

function formatLagosEndOfDay(value: string) {
  if (!value) return null;

  // Interpret the date input as a Lagos calendar date, not browser local time.
  const date = new Date(`${value}T23:59:00+01:00`);

  if (Number.isNaN(date.getTime())) {
    throw new Error('Please enter a valid quotation expiry date.');
  }

  return date.toISOString();
}

function label(value: string) {
  return value.replace(/_/g, ' ').toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

async function apiRequest<T>(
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
      body?.error?.message || 'Something went wrong. Please try again.',
    );
  }

  return body as T;
}

function typeLabel(type: CateringType) {
  if (type === 'CORPORATE') return 'Corporate';
  if (type === 'SOCIAL_EVENT') return 'Social event';
  return 'Custom bulk order';
}

export default function AdminCatering({ token }: { token: string }) {
  const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);

  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    pageSize: PAGE_SIZE,
    total: 0,
    totalPages: 1,
  });

  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [selected, setSelected] = useState<Enquiry | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [statusSaving, setStatusSaving] = useState(false);
  const [acceptingQuotationId, setAcceptingQuotationId] = useState('');
  const [convertingQuotationId, setConvertingQuotationId] = useState('');

  const [totalNaira, setTotalNaira] = useState('');
  const [depositNaira, setDepositNaira] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [terms, setTerms] = useState('');
  const [quotationSaving, setQuotationSaving] = useState(false);

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);

    setError('');

    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });

      if (search) params.set('search', search);
      if (statusFilter) params.set('status', statusFilter);
      if (typeFilter) params.set('type', typeFilter);

      const [listResult, summaryResult] = await Promise.all([
        apiRequest<ApiListResponse>(
          `/admin/catering?${params.toString()}`,
          token,
        ),
        apiRequest<{ data: Summary }>('/admin/catering/summary', token),
      ]);

      setEnquiries(listResult.data);
      setPagination(listResult.pagination);
      setSummary(summaryResult.data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load catering enquiries.',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token, page, search, statusFilter, typeFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(1);
      setSearch(searchInput.trim());
    }, 350);

    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const refreshSelected = async (id: string) => {
    const result = await apiRequest<{ data: Enquiry }>(
      `/admin/catering/${id}`,
      token,
    );

    setSelected(result.data);
    await loadData(true);
  };

  // Measures the complete details API request, including response parsing.
  const openEnquiry = async (id: string) => {
    setSelected(null);
    setDetailLoading(true);
    setError('');
    setNotice('');

    const startedAt = performance.now();

    try {
      const result = await apiRequest<{ data: Enquiry }>(
        `/admin/catering/${id}`,
        token,
      );

      console.info(
        `[admin-catering] Enquiry details request: ${Math.round(
          performance.now() - startedAt,
        )}ms`,
      );

      setSelected(result.data);
    } catch (err) {
      console.error(
        `[admin-catering] Enquiry details request failed after ${Math.round(
          performance.now() - startedAt,
        )}ms`,
        err,
      );

      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load enquiry details.',
      );
    } finally {
      setDetailLoading(false);
    }
  };

  const updateStatus = async (status: ManualEnquiryStatus) => {
    if (!selected) return;

    setStatusSaving(true);
    setError('');
    setNotice('');

    try {
      const result = await apiRequest<{ data: Enquiry; message: string }>(
        `/admin/catering/${selected.id}/status`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        },
      );

      setSelected((current) => current
        ? { ...current, status: result.data.status }
        : current);

      setNotice('Enquiry status updated.');
      await loadData(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to update enquiry status.',
      );
    } finally {
      setStatusSaving(false);
    }
  };

  const createQuotation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected) return;

    const total = Number(totalNaira);
    const deposit = Number(depositNaira || 0);

    if (
      !Number.isFinite(total)
      || total <= 0
      || !Number.isFinite(deposit)
      || deposit < 0
    ) {
      setError('Enter a valid quotation total and deposit.');
      return;
    }

    const totalKobo = Math.round(total * 100);
    const depositKobo = Math.round(deposit * 100);

    if (depositKobo > totalKobo) {
      setError('The deposit cannot be greater than the quotation total.');
      return;
    }

    setQuotationSaving(true);
    setError('');
    setNotice('');

    try {
      await apiRequest(
        `/admin/catering/${selected.id}/quotations`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            totalKobo,
            depositKobo,
            validUntil: validUntil
              ? formatLagosEndOfDay(validUntil)
              : null,
            terms: terms.trim() || null,
          }),
        },
      );

      await refreshSelected(selected.id);

      setTotalNaira('');
      setDepositNaira('');
      setValidUntil('');
      setTerms('');
      setNotice('Quotation created. The enquiry is now marked as quoted.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to create quotation.',
      );
    } finally {
      setQuotationSaving(false);
    }
  };

  const acceptQuotation = async (quotation: Quotation) => {
    if (!selected) return;

    if (
      selected.status !== 'QUOTED'
      || quotation.status !== 'SENT'
      || quotation.booking
    ) {
      setError('This quotation is no longer eligible for acceptance.');
      return;
    }

    const confirmed = window.confirm(
      `Confirm that the customer has accepted quotation version ${quotation.version}?`,
    );

    if (!confirmed) return;

    setAcceptingQuotationId(quotation.id);
    setError('');
    setNotice('');

    try {
      const result = await apiRequest<{ message: string }>(
        `/admin/catering/${selected.id}/quotations/${quotation.id}/accept`,
        token,
        { method: 'POST' },
      );

      await refreshSelected(selected.id);

      setNotice(
        result.message || 'Quotation acceptance recorded successfully.',
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to accept quotation.',
      );
    } finally {
      setAcceptingQuotationId('');
    }
  };

  const convertToBooking = async (quotation: Quotation) => {
    if (!selected) return;

    // Recheck all conditions at the moment the action is requested.
    if (
      selected.status !== 'ACCEPTED'
      || quotation.status !== 'ACCEPTED'
      || quotation.booking
    ) {
      setError('This quotation is no longer eligible for booking conversion.');
      return;
    }

    if (isPastEventDate(selected.eventDate)) {
      setError(
        'This event date has passed. Correct the event date before converting this quotation.',
      );
      return;
    }

    const confirmed = window.confirm(
      `Convert quotation version ${quotation.version} into a catering booking? This will create a booking record.`,
    );

    if (!confirmed) return;

    setConvertingQuotationId(quotation.id);
    setError('');
    setNotice('');

    try {
      const result = await apiRequest<{
        data: Booking;
        message: string;
      }>(
        `/admin/catering/${selected.id}/quotations/${quotation.id}/convert`,
        token,
        { method: 'POST' },
      );

      await refreshSelected(selected.id);

      setNotice(
        `${result.message} Booking reference: ${result.data.reference}`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to convert quotation into a booking.',
      );
    } finally {
      setConvertingQuotationId('');
    }
  };

  const closeDetails = () => {
    setSelected(null);
    setError('');
  };

  return (
    <section className="catering-admin">
      <div className="catering-page-heading">
        <div>
          <span className="catering-eyebrow">EVENTS AND BULK ORDERS</span>
          <h2>Catering enquiries</h2>
          <p>
            Review customer requests, manage follow-ups and prepare quotations.
          </p>
        </div>

        <button
          type="button"
          className="catering-refresh"
          onClick={() => void loadData(true)}
          disabled={refreshing || loading}
        >
          <RefreshCw
            size={16}
            className={refreshing ? 'catering-spinning' : ''}
          />
          Refresh
        </button>
      </div>

      {error && (
        <div className="catering-alert catering-alert-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            aria-label="Dismiss error"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {notice && (
        <div className="catering-alert catering-alert-success" role="status">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            aria-label="Dismiss message"
          >
            <X size={16} />
          </button>
        </div>
      )}

      <div className="catering-summary-grid">
        <article className="catering-summary-card">
          <span><ClipboardList size={17} /> Total enquiries</span>
          <strong>{summary?.total ?? (loading ? '—' : 0)}</strong>
          <small>All requests received</small>
        </article>

        <article className="catering-summary-card">
          <span><Clock size={17} /> New enquiries</span>
          <strong>{summary?.new ?? (loading ? '—' : 0)}</strong>
          <small>Awaiting first review</small>
        </article>

        <article className="catering-summary-card">
          <span><Clock size={17} /> Under review</span>
          <strong>{summary?.underReview ?? (loading ? '—' : 0)}</strong>
          <small>Being processed</small>
        </article>

        <article className="catering-summary-card">
          <span><FileText size={17} /> Quoted</span>
          <strong>{summary?.quoted ?? (loading ? '—' : 0)}</strong>
          <small>Awaiting customer decision</small>
        </article>

        <article className="catering-summary-card">
          <span><FileText size={17} /> Accepted</span>
          <strong>{summary?.accepted ?? (loading ? '—' : 0)}</strong>
          <small>Ready for booking conversion</small>
        </article>

        <article className="catering-summary-card">
          <span><ClipboardList size={17} /> Converted bookings</span>
          <strong>{summary?.converted ?? (loading ? '—' : 0)}</strong>
          <small>Successfully converted</small>
        </article>

        <article className="catering-summary-card">
          <span><CalendarDays size={17} /> Upcoming events</span>
          <strong>{summary?.upcomingEvents ?? (loading ? '—' : 0)}</strong>
          <small>Future event dates</small>
        </article>
      </div>

      <div className="catering-list-panel">
        <div className="catering-list-heading">
          <div>
            <h3>All enquiries</h3>
            <p>
              {pagination.total} request{pagination.total === 1 ? '' : 's'} found
            </p>
          </div>
        </div>

        <div className="catering-filters">
          <label className="catering-search">
            <Search size={17} />
            <input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search reference, customer, phone or event..."
            />
          </label>

          <select
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value);
              setPage(1);
            }}
            aria-label="Filter by enquiry status"
          >
            <option value="">All statuses</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {label(status)}
              </option>
            ))}
          </select>

          <select
            value={typeFilter}
            onChange={(event) => {
              setTypeFilter(event.target.value);
              setPage(1);
            }}
            aria-label="Filter by catering type"
          >
            <option value="">All enquiry types</option>
            {TYPES.map((type) => (
              <option key={type} value={type}>
                {typeLabel(type)}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="catering-empty">Loading catering enquiries...</div>
        ) : enquiries.length === 0 ? (
          <div className="catering-empty">
            <ClipboardList size={32} />
            <strong>No catering enquiries found</strong>
            <p>New requests submitted through the website will appear here.</p>
          </div>
        ) : (
          <div className="catering-table-wrap">
            <table className="catering-table">
              <thead>
                <tr>
                  <th>Enquiry</th>
                  <th>Customer</th>
                  <th>Event details</th>
                  <th>Quotation</th>
                  <th>Status</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>

              <tbody>
                {enquiries.map((enquiry) => {
                  const latest = enquiry.quotations?.[0];
                  const eventDatePassed = isPastEventDate(enquiry.eventDate);

                  return (
                    <tr key={enquiry.id}>
                      <td>
                        <strong className="catering-reference">
                          {enquiry.reference}
                        </strong>
                        <small>{formatDateTime(enquiry.createdAt)}</small>
                        <span className="catering-type-tag">
                          {typeLabel(enquiry.type)}
                        </span>
                      </td>

                      <td>
                        <strong>{enquiry.contactName}</strong>
                        <small>{enquiry.organisation || enquiry.email}</small>
                        <small>{enquiry.phone}</small>
                      </td>

                      <td>
                        <strong>
                          {enquiry.eventName || typeLabel(enquiry.type)}
                        </strong>
                        <small className={eventDatePassed ? 'catering-past-event' : ''}>
                          {formatDate(enquiry.eventDate)}
                          {eventDatePassed ? ' · Past event' : ''}
                        </small>
                        <small>
                          {enquiry.guestCount
                            ? `${enquiry.guestCount.toLocaleString()} guests`
                            : 'Guest count not specified'}
                        </small>
                      </td>

                      <td>
                        {latest ? (
                          <>
                            <strong>{money(latest.totalKobo)}</strong>
                            <small>Version {latest.version}</small>
                            {latest.booking && (
                              <small>
                                Booking: {latest.booking.reference}
                              </small>
                            )}
                          </>
                        ) : (
                          <span className="catering-muted">Not quoted</span>
                        )}
                      </td>

                      <td>
                        <span className={`catering-status status-${enquiry.status.toLowerCase()}`}>
                          {label(enquiry.status)}
                        </span>
                      </td>

                      <td>
                        <button
                          type="button"
                          className="catering-view-button"
                          onClick={() => void openEnquiry(enquiry.id)}
                        >
                          View details
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="catering-pagination">
          <span>
            Page {pagination.page} of {Math.max(1, pagination.totalPages)}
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
              onClick={() => setPage((current) => Math.min(pagination.totalPages, current + 1))}
              disabled={page >= pagination.totalPages || loading}
            >
              Next <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>

      {detailLoading && (
        <div className="catering-modal-backdrop">
          <div className="catering-loading-modal">
            Loading enquiry details...
          </div>
        </div>
      )}

      {selected && (
        <div
          className="catering-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeDetails();
          }}
        >
          <section
            className="catering-detail-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="catering-detail-title"
          >
            <header className="catering-detail-header">
              <div>
                <span className="catering-eyebrow">ENQUIRY DETAILS</span>
                <h2 id="catering-detail-title">{selected.reference}</h2>
                <p>Received {formatDateTime(selected.createdAt)}</p>
              </div>

              <button
                type="button"
                onClick={closeDetails}
                aria-label="Close details"
              >
                <X size={21} />
              </button>
            </header>

            <div className="catering-detail-content">
              <section className="catering-detail-section">
                <div className="catering-detail-section-heading">
                  <h3>Enquiry status</h3>
                  <span className={`catering-status status-${selected.status.toLowerCase()}`}>
                    {label(selected.status)}
                  </span>
                </div>

                <label className="catering-field">
                  Update status
                  <select
                    value={
                      MANUAL_STATUSES.includes(selected.status as ManualEnquiryStatus)
                        ? selected.status
                        : ''
                    }
                    disabled={
                      statusSaving
                      || selected.status === 'ACCEPTED'
                      || selected.status === 'CONVERTED'
                    }
                    onChange={(event) => {
                      if (event.target.value) {
                        void updateStatus(event.target.value as ManualEnquiryStatus);
                      }
                    }}
                  >
                    {selected.status === 'QUOTED' && (
                      <option value="" disabled>
                        Quoted — use quotation actions
                      </option>
                    )}
                    {selected.status === 'ACCEPTED' && (
                      <option value="" disabled>
                        Accepted — ready for booking conversion
                      </option>
                    )}
                    {selected.status === 'CONVERTED' && (
                      <option value="" disabled>
                        Converted — booking created
                      </option>
                    )}
                    {MANUAL_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {label(status)}
                      </option>
                    ))}
                  </select>
                </label>
              </section>

              <section className="catering-detail-section">
                <h3>Customer information</h3>
                <div className="catering-detail-grid">
                  <div>
                    <small>Contact name</small>
                    <strong>{selected.contactName}</strong>
                  </div>
                  <div>
                    <small>Organisation</small>
                    <strong>{selected.organisation || 'Not provided'}</strong>
                  </div>
                  <div>
                    <small>Email</small>
                    <strong>{selected.email}</strong>
                  </div>
                  <div>
                    <small>Phone</small>
                    <strong>{selected.phone}</strong>
                  </div>
                </div>
              </section>

              <section className="catering-detail-section">
                <h3>Event information</h3>
                <div className="catering-detail-grid">
                  <div>
                    <small>Enquiry type</small>
                    <strong>{typeLabel(selected.type)}</strong>
                  </div>
                  <div>
                    <small>Event name</small>
                    <strong>{selected.eventName || 'Not provided'}</strong>
                  </div>
                  <div>
                    <small>Event date</small>
                    <strong className={isPastEventDate(selected.eventDate) ? 'catering-past-event' : ''}>
                      {formatDate(selected.eventDate)}
                      {isPastEventDate(selected.eventDate) ? ' — Past event' : ''}
                    </strong>
                  </div>
                  <div>
                    <small>Guest count</small>
                    <strong>
                      {selected.guestCount?.toLocaleString() ?? 'Not specified'}
                    </strong>
                  </div>
                  <div className="catering-detail-full">
                    <small>Venue address</small>
                    <strong>{selected.venueAddress || 'Not provided'}</strong>
                  </div>
                  <div>
                    <small>Budget range</small>
                    <strong>
                      {selected.budgetMinKobo != null || selected.budgetMaxKobo != null
                        ? `${money(selected.budgetMinKobo)} – ${money(selected.budgetMaxKobo)}`
                        : 'Not provided'}
                    </strong>
                  </div>
                </div>
              </section>

              <section className="catering-detail-section">
                <h3>Customer requirements</h3>
                <p className="catering-requirements">{selected.requirements}</p>
              </section>

              <section className="catering-detail-section">
                <h3>Quotation history</h3>

                {selected.quotations.length === 0 ? (
                  <p className="catering-muted">
                    No quotations have been created for this enquiry.
                  </p>
                ) : (
                  <div className="catering-quotation-history">
                    {selected.quotations.map((quotation) => {
                      const canAccept =
                        quotation.status === 'SENT'
                        && selected.status === 'QUOTED'
                        && !quotation.booking;

                      const eventDatePassed = isPastEventDate(selected.eventDate);

                      const canConvert =
                        quotation.status === 'ACCEPTED'
                        && selected.status === 'ACCEPTED'
                        && !quotation.booking
                        && !eventDatePassed;

                      return (
                        <article
                          className="catering-quotation-card"
                          key={quotation.id}
                        >
                          <div className="catering-quotation-top">
                            <strong>Quotation v{quotation.version}</strong>
                            <span>{label(quotation.status)}</span>
                          </div>

                          <div className="catering-quotation-amounts">
                            <div>
                              <small>Total</small>
                              <strong>{money(quotation.totalKobo)}</strong>
                            </div>
                            <div>
                              <small>Deposit</small>
                              <strong>{money(quotation.depositKobo)}</strong>
                            </div>
                            <div>
                              <small>Balance</small>
                              <strong>
                                {money(quotation.totalKobo - quotation.depositKobo)}
                              </strong>
                            </div>
                          </div>

                          <small>Created {formatDateTime(quotation.createdAt)}</small>

                          {quotation.validUntil && (
                            <small>
                              Valid until {formatDate(quotation.validUntil)}
                            </small>
                          )}

                          {quotation.terms && <p>{quotation.terms}</p>}

                          {canAccept && (
                            <button
                              type="button"
                              className="catering-submit-button"
                              disabled={Boolean(acceptingQuotationId || convertingQuotationId)}
                              onClick={() => void acceptQuotation(quotation)}
                            >
                              {acceptingQuotationId === quotation.id
                                ? 'Recording acceptance...'
                                : 'Accept quotation'}
                            </button>
                          )}

                          {canConvert && (
                            <button
                              type="button"
                              className="catering-submit-button"
                              disabled={Boolean(convertingQuotationId || acceptingQuotationId)}
                              onClick={() => void convertToBooking(quotation)}
                            >
                              {convertingQuotationId === quotation.id
                                ? 'Creating booking...'
                                : 'Convert to booking'}
                            </button>
                          )}

                          {quotation.status === 'ACCEPTED'
                            && selected.status === 'ACCEPTED'
                            && !quotation.booking
                            && eventDatePassed && (
                              <p className="catering-past-event-warning" role="alert">
                                This event date has passed. Booking conversion is blocked until the event date is corrected.
                              </p>
                            )}

                          {quotation.booking && (
                            <div className="catering-booking-details">
                              <strong>Catering booking created</strong>

                              <div>
                                <small>Booking reference</small>
                                <strong>{quotation.booking.reference}</strong>
                              </div>

                              <div>
                                <small>Booking status</small>
                                <strong>{label(quotation.booking.status)}</strong>
                              </div>

                              <div>
                                <small>Event date</small>
                                <strong>{formatDate(quotation.booking.eventDate)}</strong>
                              </div>

                              <div>
                                <small>Booking total</small>
                                <strong>{money(quotation.booking.totalKobo)}</strong>
                              </div>

                              <div>
                                <small>Deposit required</small>
                                <strong>{money(quotation.booking.depositKobo)}</strong>
                              </div>

                              <div>
                                <small>Outstanding balance</small>
                                <strong>{money(quotation.booking.balanceKobo)}</strong>
                              </div>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              {!['DECLINED', 'CLOSED', 'CONVERTED', 'ACCEPTED'].includes(selected.status) && (
                <section className="catering-detail-section">
                  <h3>Create a quotation</h3>
                  <p className="catering-form-intro">
                    Amounts are entered in naira. Creating a new quotation preserves all previous versions.
                  </p>

                  <form
                    className="catering-quotation-form"
                    onSubmit={createQuotation}
                  >
                    <label className="catering-field">
                      Quotation total (₦)
                      <input
                        type="number"
                        min="1"
                        step="0.01"
                        required
                        value={totalNaira}
                        onChange={(event) => setTotalNaira(event.target.value)}
                        placeholder="e.g. 250000"
                      />
                    </label>

                    <label className="catering-field">
                      Deposit required (₦)
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        value={depositNaira}
                        onChange={(event) => setDepositNaira(event.target.value)}
                        placeholder="e.g. 100000"
                      />
                    </label>

                    <label className="catering-field">
                      Quotation valid until
                      <input
                        type="date"
                        value={validUntil}
                        onChange={(event) => setValidUntil(event.target.value)}
                      />
                    </label>

                    <label className="catering-field catering-detail-full">
                      Terms and conditions
                      <textarea
                        rows={4}
                        value={terms}
                        onChange={(event) => setTerms(event.target.value)}
                        placeholder="Add payment terms, service details and other conditions..."
                      />
                    </label>

                    <button
                      type="submit"
                      className="catering-submit-button"
                      disabled={quotationSaving}
                    >
                      {quotationSaving
                        ? 'Creating quotation...'
                        : 'Create quotation'}
                    </button>
                  </form>
                </section>
              )}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
