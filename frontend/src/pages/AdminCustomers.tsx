import { useEffect, useState } from 'react';
import {
  Search,
  Users,
  UserRound,
  Phone,
  Mail,
  MapPin,
  ShoppingBag,
  Wallet,
  X,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Package,
  Save,
  StickyNote,
} from 'lucide-react';
import './admin-customers.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

type CustomerRow = {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  createdAt: string;
  totalOrders: number;
  totalAddresses: number;
  totalSpentKobo: number;
  lastOrderAt?: string | null;
};

type CustomerSegment =
  | 'ALL'
  | 'HIGH_VALUE'
  | 'FREQUENT'
  | 'INACTIVE'
  | 'NEW'
  | 'NEVER_ORDERED';

type SegmentCounts = {
  ALL: number;
  HIGH_VALUE: number;
  FREQUENT: number;
  INACTIVE: number;
  NEW: number;
  NEVER_ORDERED: number;
};

type Address = {
  id: string;
  label: string | null;
  addressLine: string;
  area: string;
  city: string;
  state: string;
  instructions: string | null;
  isDefault: boolean;
};

type CustomerRefund = {
  id: string;
  amountKobo: number;
  reason: string;
  processedAt: string;
  processedByName: string;
  processedByRole: string;
  externalReference: string | null;
};

type CustomerPayment = {
  id: string;
  amountKobo: number;
  status: string;
  refunds: CustomerRefund[];
};

type CustomerOrder = {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string | null;
  subtotalKobo: number;
  discountKobo: number;
  deliveryFeeKobo: number;
  totalKobo: number;
  deliveryMethod: string;
  deliveryAddress: string | null;
  deliveryAreaName: string | null;
  requestedFor: string | null;
  createdAt: string;
  payments: CustomerPayment[];
  items: Array<{
    productNameSnapshot: string;
    variantSnapshot: string | null;
    quantity: number;
    lineTotalKobo: number;
  }>;
};

type CustomerNote = {
  id: string;
  content: string;
  authorUserId: string | null;
  authorName: string;
  authorRole: string;
  createdAt: string;
};

type CustomerFollowUpStatus =
  | 'ALL'
  | 'PENDING'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'OVERDUE';

type CustomerFollowUp = {
  id: string;
  customerId: string;
  reason: string;
  dueAt: string;
  status: 'PENDING' | 'COMPLETED' | 'CANCELLED';
  isOverdue: boolean;
  createdByUserId: string | null;
  createdByName: string;
  createdByRole: string;
  completedAt: string | null;
  completedByUserId: string | null;
  completedByName: string | null;
  completedByRole: string | null;
  completionNote: string | null;
  createdAt: string;
  updatedAt: string;
};

type CustomerActivityEvent = {
  id: string;
  type: string;
  title: string;
  description: string;
  occurredAt: string;
  orderId?: string;
  orderNumber?: string;
  amountKobo?: number;
  actorName?: string | null;
  actorRole?: string | null;
};

type CustomerActivityPagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

type CustomerDetail = CustomerRow & {
  favoriteFoods: string | null;
  dietaryRequirements: string | null;
  deliveryPreferences: string | null;
  specialOccasions: string | null;
  notes: CustomerNote[];
  userId: string | null;
  updatedAt: string;
  addresses: Address[];
  orders: CustomerOrder[];
  ordersReturned: number;
  paidOrderCount: number;
  averageOrderValueKobo: number;
  ordersPerMonth: number;
  firstOrderAt: string | null;
  lastOrderAt: string | null;
  activityStatus: 'ACTIVE' | 'INACTIVE' | 'NEVER_ORDERED';
  spendingCategory: 'HIGH_VALUE' | 'REGULAR' | 'EMERGING';
};

type Props = {
  token: string;
  initialCustomerId?: string | null;
};

function money(kobo: number) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(kobo / 100);
}

function date(value: string) {
  return new Intl.DateTimeFormat('en-NG', {
    dateStyle: 'medium',
  }).format(new Date(value));
}

function dateTime(value: string) {
  return new Intl.DateTimeFormat('en-NG', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function label(value: string | null | undefined) {
  if (!value) return 'Not provided';

  return value
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function whatsappUrl(phone: string | null, customerName: string) {
  if (!phone) return null;

  let digits = phone.replace(/\D/g, '');

  if (digits.startsWith('0')) {
    digits = `234${digits.slice(1)}`;
  }

  if (!digits.startsWith('234') || digits.length < 13 || digits.length > 14) {
    return null;
  }

  const message =
    `Hello ${customerName}, thank you for choosing VEE'S TASTE! ` +
    'We appreciate your support and would love to help with your next order. ' +
    'Let us know if you would like to see our latest menu.';

  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

async function apiRequest<T>(
  path: string,
  token: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);

  headers.set('Authorization', `Bearer ${token}`);
  headers.set('Content-Type', 'application/json');

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });

  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      body?.error?.message || 'Unable to complete the customer request.',
    );
  }

  return body as T;
}

export function AdminCustomers({ token, initialCustomerId }: Props) {
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [selectedSegment, setSelectedSegment] =
    useState<CustomerSegment>('ALL');
  const [segmentCounts, setSegmentCounts] = useState<SegmentCounts>({
    ALL: 0,
    HIGH_VALUE: 0,
    FREQUENT: 0,
    INACTIVE: 0,
    NEW: 0,
    NEVER_ORDERED: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedCustomer, setSelectedCustomer] =
    useState<CustomerDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const [preferencesSaving, setPreferencesSaving] = useState(false);
  const [preferencesError, setPreferencesError] = useState('');
  const [preferencesMessage, setPreferencesMessage] = useState('');

  const [newNote, setNewNote] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteError, setNoteError] = useState('');

  const [customerFollowUps, setCustomerFollowUps] = useState<CustomerFollowUp[]>([]);
  const [followUpLoading, setFollowUpLoading] = useState(false);
  const [followUpSaving, setFollowUpSaving] = useState(false);
  const [followUpError, setFollowUpError] = useState('');
  const [followUpMessage, setFollowUpMessage] = useState('');
  const [followUpStatus, setFollowUpStatus] =
    useState<CustomerFollowUpStatus>('ALL');
  const [followUpReason, setFollowUpReason] = useState('');
  const [followUpDueAt, setFollowUpDueAt] = useState('');
  const [completionNote, setCompletionNote] = useState('');

  const [activityEvents, setActivityEvents] = useState<CustomerActivityEvent[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState('');
  const [activityPage, setActivityPage] = useState(1);
  const [activityTotal, setActivityTotal] = useState(0);
  const [activityTotalPages, setActivityTotalPages] = useState(0);
  const activityPageSize = 10;

  const pageSize = 25;

  async function loadCustomers(
    currentPage = page,
    currentSearch = search,
    currentSegment = selectedSegment,
  ) {
    setLoading(true);
    setError('');

    try {
      const params = new URLSearchParams({
        page: String(currentPage),
        pageSize: String(pageSize),
        segment: currentSegment,
      });

      if (currentSearch.trim()) {
        params.set('search', currentSearch.trim());
      }

      const result = await apiRequest<{
        data: CustomerRow[];
        segments: SegmentCounts;
        pagination: {
          page: number;
          total: number;
          totalPages: number;
        };
      }>(`/admin/customers/segments?${params.toString()}`, token);

      setCustomers(result.data);
      setSegmentCounts(result.segments);
      setTotal(result.pagination.total);
      setTotalPages(result.pagination.totalPages);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load customers.',
      );
    } finally {
      setLoading(false);
    }
  }
  async function loadCustomerActivity(
    customerId: string,
    currentPage = 1,
  ) {
    setActivityLoading(true);
    setActivityError('');

    try {
      const result = await apiRequest<{
        data: CustomerActivityEvent[];
        pagination: CustomerActivityPagination;
      }>(
        `/admin/customers/${customerId}/activity?page=${currentPage}&pageSize=${activityPageSize}`,
        token,
      );

      setActivityEvents(result.data);
      setActivityPage(result.pagination.page);
      setActivityTotal(result.pagination.total);
      setActivityTotalPages(result.pagination.totalPages);
    } catch (err) {
      setActivityError(
        err instanceof Error
          ? err.message
          : 'Unable to load customer activity.',
      );
    } finally {
      setActivityLoading(false);
    }
  }

  async function loadCustomerFollowUps(
    customerId: string,
    status: CustomerFollowUpStatus = followUpStatus,
  ) {
    setFollowUpLoading(true);
    setFollowUpError('');

    try {
      const params = new URLSearchParams({
        page: '1',
        pageSize: '50',
        status,
      });

      const result = await apiRequest<{
        data: CustomerFollowUp[];
        pagination: {
          page: number;
          pageSize: number;
          total: number;
          totalPages: number;
        };
      }>(
        `/admin/customers/${customerId}/follow-ups?${params.toString()}`,
        token,
      );

      setCustomerFollowUps(result.data);
    } catch (err) {
      setFollowUpError(
        err instanceof Error
          ? err.message
          : 'Unable to load customer follow-ups.',
      );
    } finally {
      setFollowUpLoading(false);
    }
  }

  async function openCustomer(id: string) {
    setSelectedCustomer(null);
    setDetailLoading(true);
    setDetailError('');
    setPreferencesError('');
    setPreferencesMessage('');
    setNewNote('');
    setNoteError('');
    setCustomerFollowUps([]);
    setFollowUpError('');
    setFollowUpMessage('');
    setFollowUpStatus('ALL');
    setFollowUpReason('');
    setFollowUpDueAt('');
    setCompletionNote('');
    setActivityEvents([]);
    setActivityError('');
    setActivityPage(1);
    setActivityTotal(0);
    setActivityTotalPages(0);

    try {
      const result = await apiRequest<{ data: CustomerDetail }>(
        `/admin/customers/${id}`,
        token,
      );

      setSelectedCustomer(result.data);
      void loadCustomerActivity(id, 1);
      void loadCustomerFollowUps(id, 'ALL');
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : 'Unable to load customer profile.',
      );
    } finally {
      setDetailLoading(false);
    }
  }

  async function saveCustomerPreferences() {
    if (!selectedCustomer) return;

    setPreferencesSaving(true);
    setPreferencesError('');
    setPreferencesMessage('');

    try {
      const result = await apiRequest<{
        data: Pick<
          CustomerDetail,
          | 'favoriteFoods'
          | 'dietaryRequirements'
          | 'deliveryPreferences'
          | 'specialOccasions'
        >;
        message: string;
      }>(
        `/admin/customers/${selectedCustomer.id}/preferences`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({
            favoriteFoods: selectedCustomer.favoriteFoods ?? '',
            dietaryRequirements: selectedCustomer.dietaryRequirements ?? '',
            deliveryPreferences: selectedCustomer.deliveryPreferences ?? '',
            specialOccasions: selectedCustomer.specialOccasions ?? '',
          }),
        },
      );

      setSelectedCustomer((current) =>
        current && current.id === selectedCustomer.id
          ? { ...current, ...result.data }
          : current,
      );

      setPreferencesMessage('Customer preferences saved successfully.');
      void loadCustomerActivity(selectedCustomer.id, 1);
    } catch (err) {
      setPreferencesError(
        err instanceof Error ? err.message : 'Unable to save preferences.',
      );
    } finally {
      setPreferencesSaving(false);
    }
  }

  async function addCustomerNote() {
    if (!selectedCustomer) return;

    const content = newNote.trim();

    if (content.length < 2) {
      setNoteError('Please enter a note of at least 2 characters.');
      return;
    }

    if (content.length > 2000) {
      setNoteError('Notes cannot exceed 2,000 characters.');
      return;
    }

    setNoteSaving(true);
    setNoteError('');

    try {
      const result = await apiRequest<{
        data: CustomerNote;
        message: string;
      }>(
        `/admin/customers/${selectedCustomer.id}/notes`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({ content }),
        },
      );

      setSelectedCustomer((current) =>
        current && current.id === selectedCustomer.id
          ? {
              ...current,
              notes: [result.data, ...current.notes],
            }
          : current,
      );

      setNewNote('');
      void loadCustomerActivity(selectedCustomer.id, 1);
    } catch (err) {
      setNoteError(
        err instanceof Error ? err.message : 'Unable to add customer note.',
      );
    } finally {
      setNoteSaving(false);
    }
  }

  async function scheduleCustomerFollowUp() {
    if (!selectedCustomer) return;

    const reason = followUpReason.trim();

    if (reason.length < 2) {
      setFollowUpError('Please enter a follow-up reason of at least 2 characters.');
      return;
    }

    if (!followUpDueAt || Number.isNaN(new Date(followUpDueAt).getTime())) {
      setFollowUpError('Please select a valid follow-up date and time.');
      return;
    }

    setFollowUpSaving(true);
    setFollowUpError('');
    setFollowUpMessage('');

    try {
      await apiRequest<{ data: CustomerFollowUp; message: string }>(
        `/admin/customers/${selectedCustomer.id}/follow-ups`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            reason,
            dueAt: new Date(followUpDueAt).toISOString(),
          }),
        },
      );

      setFollowUpReason('');
      setFollowUpDueAt('');
      setFollowUpMessage('Follow-up scheduled successfully.');

      await Promise.all([
        loadCustomerFollowUps(selectedCustomer.id, followUpStatus),
        loadCustomerActivity(selectedCustomer.id, 1),
      ]);
    } catch (err) {
      setFollowUpError(
        err instanceof Error ? err.message : 'Unable to schedule follow-up.',
      );
    } finally {
      setFollowUpSaving(false);
    }
  }

  async function completeCustomerFollowUp(followUpId: string) {
    if (!selectedCustomer) return;

    setFollowUpSaving(true);
    setFollowUpError('');
    setFollowUpMessage('');

    try {
      await apiRequest<{ data: CustomerFollowUp; message: string }>(
        `/admin/customers/${selectedCustomer.id}/follow-ups/${followUpId}/complete`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({
            completionNote: completionNote.trim() || null,
          }),
        },
      );

      setCompletionNote('');
      setFollowUpMessage('Follow-up marked as completed.');

      await Promise.all([
        loadCustomerFollowUps(selectedCustomer.id, followUpStatus),
        loadCustomerActivity(selectedCustomer.id, 1),
      ]);
    } catch (err) {
      setFollowUpError(
        err instanceof Error ? err.message : 'Unable to complete follow-up.',
      );
    } finally {
      setFollowUpSaving(false);
    }
  }

  async function cancelCustomerFollowUp(followUpId: string) {
    if (!selectedCustomer) return;

    setFollowUpSaving(true);
    setFollowUpError('');
    setFollowUpMessage('');

    try {
      await apiRequest<{ data: CustomerFollowUp; message: string }>(
        `/admin/customers/${selectedCustomer.id}/follow-ups/${followUpId}/cancel`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({}),
        },
      );

      setFollowUpMessage('Follow-up cancelled.');

      await Promise.all([
        loadCustomerFollowUps(selectedCustomer.id, followUpStatus),
        loadCustomerActivity(selectedCustomer.id, 1),
      ]);
    } catch (err) {
      setFollowUpError(
        err instanceof Error ? err.message : 'Unable to cancel follow-up.',
      );
    } finally {
      setFollowUpSaving(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(1);
      void loadCustomers(1, search, selectedSegment);
    }, 300);

    return () => window.clearTimeout(timer);
  }, [search, token, selectedSegment]);

  useEffect(() => {
    void loadCustomers(page, search, selectedSegment);
  }, [page]);

  // Open the selected customer when arriving from a dashboard reminder.
  useEffect(() => {
    if (initialCustomerId) {
      void openCustomer(initialCustomerId);
    }
    // The profile should open when the requested customer ID changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCustomerId]);

  return (
    <section className="admin-customers">
      <div className="ac-heading">
        <div>
          <span className="eyebrow">CUSTOMER RELATIONSHIPS</span>
          <h2>Customer directory</h2>
          <p>View customer profiles, purchase history and delivery addresses.</p>
        </div>

        <div className="ac-total">
          <Users size={18} />
          <div>
            <strong>{total.toLocaleString('en-NG')}</strong>
            <small>Customers</small>
          </div>
        </div>
      </div>

      <div className="ac-segments" aria-label="Customer segments">
        <button type="button" className={`ac-segment-card ${selectedSegment === 'ALL' ? 'ac-segment-active' : ''}`} onClick={() => setSelectedSegment('ALL')} aria-pressed={selectedSegment === 'ALL'}>
          <span>All customers</span>
          <strong>{segmentCounts.ALL.toLocaleString('en-NG')}</strong>
          <small>Entire customer base</small>
        </button>
        <button type="button" className={`ac-segment-card ${selectedSegment === 'HIGH_VALUE' ? 'ac-segment-active' : ''}`} onClick={() => setSelectedSegment('HIGH_VALUE')} aria-pressed={selectedSegment === 'HIGH_VALUE'}>
          <span>High value</span>
          <strong>{segmentCounts.HIGH_VALUE.toLocaleString('en-NG')}</strong>
          <small>₦500,000+ net spending</small>
        </button>
        <button type="button" className={`ac-segment-card ${selectedSegment === 'FREQUENT' ? 'ac-segment-active' : ''}`} onClick={() => setSelectedSegment('FREQUENT')} aria-pressed={selectedSegment === 'FREQUENT'}>
          <span>Frequent buyers</span>
          <strong>{segmentCounts.FREQUENT.toLocaleString('en-NG')}</strong>
          <small>3 or more orders</small>
        </button>
        <button type="button" className={`ac-segment-card ${selectedSegment === 'INACTIVE' ? 'ac-segment-active' : ''}`} onClick={() => setSelectedSegment('INACTIVE')} aria-pressed={selectedSegment === 'INACTIVE'}>
          <span>Inactive</span>
          <strong>{segmentCounts.INACTIVE.toLocaleString('en-NG')}</strong>
          <small>No order in 90 days</small>
        </button>
        <button type="button" className={`ac-segment-card ${selectedSegment === 'NEW' ? 'ac-segment-active' : ''}`} onClick={() => setSelectedSegment('NEW')} aria-pressed={selectedSegment === 'NEW'}>
          <span>New customers</span>
          <strong>{segmentCounts.NEW.toLocaleString('en-NG')}</strong>
          <small>Exactly 1 order</small>
        </button>
        <button type="button" className={`ac-segment-card ${selectedSegment === 'NEVER_ORDERED' ? 'ac-segment-active' : ''}`} onClick={() => setSelectedSegment('NEVER_ORDERED')} aria-pressed={selectedSegment === 'NEVER_ORDERED'}>
          <span>Never ordered</span>
          <strong>{segmentCounts.NEVER_ORDERED.toLocaleString('en-NG')}</strong>
          <small>No orders yet</small>
        </button>
      </div>

      <div className="ac-toolbar">
        <div className="ac-search">
          <Search size={18} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, email or phone..."
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {error && <div className="ac-error">{error}</div>}

      {loading ? (
        <div className="ac-empty">Loading customers...</div>
      ) : customers.length === 0 ? (
        <div className="ac-empty">
          <Users size={34} />
          <strong>{search ? 'No matching customers' : 'No customers yet'}</strong>
          <p>
            {search
              ? 'Try another name, email address or phone number.'
              : 'Customers will appear here when orders are placed.'}
          </p>
        </div>
      ) : (
        <>
          <div className="ac-table-wrap">
            <table className="ac-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Customer type</th>
                  <th>Contact</th>
                  <th>Orders</th>
                  <th>Lifetime spending</th>
                  <th>Last order</th>
                  <th>Customer since</th>
                  <th></th>
                </tr>
              </thead>

              <tbody>
                {customers.map((customer) => (
                  <tr key={customer.id}>
                    <td>
                      <div className="ac-customer-name">
                        <span className="ac-avatar">
                          {customer.fullName.trim().charAt(0).toUpperCase()}
                        </span>
                        <div>
                          <strong>{customer.fullName}</strong>
                          <small>
                            {customer.totalAddresses} saved address
                            {customer.totalAddresses === 1 ? '' : 'es'}
                          </small>
                        </div>
                      </div>
                    </td>

                    <td>
                      <span className={`ac-customer-type ${customer.totalOrders >= 2 ? 'ac-returning' : 'ac-new'}`}>
                        {customer.totalOrders >= 2 ? 'Returning' : 'New'}
                      </span>
                    </td>

                    <td>
                      <div className="ac-contact">
                        <span>{customer.email || 'No email'}</span>
                        <small>{customer.phone || 'No phone'}</small>
                        {whatsappUrl(customer.phone, customer.fullName) && (
                          <a
                            className="ac-whatsapp-link"
                            href={whatsappUrl(customer.phone, customer.fullName) ?? undefined}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Prepare WhatsApp
                          </a>
                        )}
                      </div>
                    </td>

                    <td>
                      <strong>{customer.totalOrders}</strong>
                    </td>

                    <td>
                      <strong>{money(customer.totalSpentKobo)}</strong>
                    </td>

                    <td>
                      {customer.lastOrderAt ? date(customer.lastOrderAt) : 'No orders yet'}
                    </td>

                    <td>{date(customer.createdAt)}</td>

                    <td>
                      <button
                        className="ac-view-button"
                        onClick={() => void openCustomer(customer.id)}
                      >
                        View profile
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="ac-pagination">
            <span>
              Showing {Math.min((page - 1) * pageSize + 1, total)}–
              {Math.min(page * pageSize, total)} of {total} customers
            </span>

            <div>
              <button
                disabled={page <= 1}
                onClick={() => setPage((current) => current - 1)}
                aria-label="Previous page"
              >
                <ChevronLeft size={17} />
              </button>
              <strong>
                {page} / {Math.max(totalPages, 1)}
              </strong>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage((current) => current + 1)}
                aria-label="Next page"
              >
                <ChevronRight size={17} />
              </button>
            </div>
          </div>
        </>
      )}

      {(detailLoading || detailError || selectedCustomer) && (
        <div
          className="ac-drawer-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedCustomer(null);
              setDetailError('');
            }
          }}
        >
          <aside className="ac-drawer">
            <header className="ac-drawer-header">
              <div>
                <span className="eyebrow">CUSTOMER PROFILE</span>
                <h2>{selectedCustomer?.fullName || 'Customer details'}</h2>
              </div>

              <button
                onClick={() => {
                  setSelectedCustomer(null);
                  setDetailError('');
                }}
                aria-label="Close customer profile"
              >
                <X size={20} />
              </button>
            </header>

            {detailLoading ? (
              <div className="ac-empty">Loading customer profile...</div>
            ) : detailError ? (
              <div className="ac-error">{detailError}</div>
            ) : selectedCustomer ? (
              <div className="ac-profile-content">
                <section className="ac-profile-summary">
                  <div className="ac-profile-avatar">
                    {selectedCustomer.fullName.trim().charAt(0).toUpperCase()}
                  </div>
                  <h3>{selectedCustomer.fullName}</h3>
                  <span>Customer since {date(selectedCustomer.createdAt)}</span>
                  <div className={`ac-customer-type ${selectedCustomer.totalOrders >= 2 ? 'ac-returning' : 'ac-new'}`}>
                    {selectedCustomer.totalOrders >= 2 ? 'Returning customer' : 'New customer'}
                  </div>
                  <small className="ac-profile-last-order">
                    Last order: {selectedCustomer.orders[0]?.createdAt
                      ? date(selectedCustomer.orders[0].createdAt)
                      : selectedCustomer.lastOrderAt
                        ? date(selectedCustomer.lastOrderAt)
                        : 'No orders yet'}
                  </small>

                  <div className="ac-profile-contact">
                    <p>
                      <Mail size={16} />
                      {selectedCustomer.email || 'No email provided'}
                    </p>
                    <p>
                      <Phone size={16} />
                      {selectedCustomer.phone || 'No phone provided'}
                    </p>
                  </div>
                </section>

                <div className="ac-profile-metrics">
                  <article>
                    <ShoppingBag size={18} />
                    <strong>{selectedCustomer.totalOrders}</strong>
                    <small>Total orders</small>
                  </article>
                  <article>
                    <Wallet size={18} />
                    <strong>{money(selectedCustomer.totalSpentKobo)}</strong>
                    <small>Paid spending</small>
                  </article>
                </div>

                <section className="ac-purchase-insights">
                  <h3>Purchase insights</h3>

                  <div className="ac-insight-grid">
                    <article>
                      <strong>{money(selectedCustomer.averageOrderValueKobo)}</strong>
                      <small>Average paid order value</small>
                    </article>
                    <article>
                      <strong>{selectedCustomer.ordersPerMonth.toFixed(1)}</strong>
                      <small>Orders per month</small>
                    </article>
                  </div>

                  <div className="ac-insight-statuses">
                    <div>
                      <small>Customer activity</small>
                      <span className={`ac-insight-tag ac-activity-${selectedCustomer.activityStatus.toLowerCase()}`}>
                        {selectedCustomer.activityStatus === 'NEVER_ORDERED'
                          ? 'Never ordered'
                          : selectedCustomer.activityStatus === 'ACTIVE'
                            ? 'Active'
                            : 'Inactive'}
                      </span>
                    </div>
                    <div>
                      <small>Spending category</small>
                      <span className={`ac-insight-tag ac-spending-${selectedCustomer.spendingCategory.toLowerCase().replace('_', '-')}`}>
                        {selectedCustomer.spendingCategory === 'HIGH_VALUE'
                          ? 'High Value'
                          : selectedCustomer.spendingCategory === 'REGULAR'
                            ? 'Regular'
                            : 'Emerging'}
                      </span>
                    </div>
                  </div>
                </section>

                <section className="ac-profile-section ac-preferences-section">
                  <h3><Users size={17} /> Food preferences &amp; requirements</h3>
                  <p className="ac-muted">
                    Keep useful details to help staff prepare and deliver future orders.
                  </p>

                  <div className="ac-preferences-grid">
                    <label>
                      <span>Favourite foods</span>
                      <textarea
                        rows={3}
                        maxLength={2000}
                        placeholder="e.g. Jollof rice, egusi soup, grilled fish..."
                        value={selectedCustomer.favoriteFoods ?? ''}
                        onChange={(event) => {
                          setSelectedCustomer({
                            ...selectedCustomer,
                            favoriteFoods: event.target.value,
                          });
                          setPreferencesMessage('');
                          setPreferencesError('');
                        }}
                      />
                    </label>

                    <label>
                      <span>Dietary requirements &amp; allergies</span>
                      <textarea
                        rows={3}
                        maxLength={2000}
                        placeholder="e.g. Food allergies, ingredients to avoid..."
                        value={selectedCustomer.dietaryRequirements ?? ''}
                        onChange={(event) => {
                          setSelectedCustomer({
                            ...selectedCustomer,
                            dietaryRequirements: event.target.value,
                          });
                          setPreferencesMessage('');
                          setPreferencesError('');
                        }}
                      />
                    </label>

                    <label>
                      <span>Delivery preferences</span>
                      <textarea
                        rows={3}
                        maxLength={2000}
                        placeholder="e.g. Call on arrival, preferred delivery time..."
                        value={selectedCustomer.deliveryPreferences ?? ''}
                        onChange={(event) => {
                          setSelectedCustomer({
                            ...selectedCustomer,
                            deliveryPreferences: event.target.value,
                          });
                          setPreferencesMessage('');
                          setPreferencesError('');
                        }}
                      />
                    </label>

                    <label>
                      <span>Special occasions</span>
                      <textarea
                        rows={3}
                        maxLength={2000}
                        placeholder="e.g. Birthday, anniversary, recurring events..."
                        value={selectedCustomer.specialOccasions ?? ''}
                        onChange={(event) => {
                          setSelectedCustomer({
                            ...selectedCustomer,
                            specialOccasions: event.target.value,
                          });
                          setPreferencesMessage('');
                          setPreferencesError('');
                        }}
                      />
                    </label>
                  </div>

                  {preferencesError && (
                    <p className="ac-error">{preferencesError}</p>
                  )}

                  {preferencesMessage && (
                    <p className="ac-success">{preferencesMessage}</p>
                  )}

                  <button
                    type="button"
                    className="ac-save-button"
                    onClick={() => void saveCustomerPreferences()}
                    disabled={preferencesSaving}
                  >
                    <Save size={15} />
                    {preferencesSaving ? 'Saving...' : 'Save preferences'}
                  </button>
                </section>

                <section className="ac-profile-section ac-notes-section">
                  <h3><StickyNote size={17} /> Internal customer notes</h3>
                  <p className="ac-muted">
                    Staff-only notes for customer service and order coordination.
                    Notes cannot be edited or deleted here.
                  </p>

                  <form
                    className="ac-note-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void addCustomerNote();
                    }}
                  >
                    <label htmlFor="ac-new-note">Add a note</label>
                    <textarea
                      id="ac-new-note"
                      rows={4}
                      minLength={2}
                      maxLength={2000}
                      placeholder="Record a useful customer-service detail..."
                      value={newNote}
                      onChange={(event) => {
                        setNewNote(event.target.value);
                        setNoteError('');
                      }}
                    />
                    <div className="ac-note-form-footer">
                      <small>{newNote.length}/2000 characters</small>
                      <button
                        type="submit"
                        className="ac-save-button"
                        disabled={noteSaving || newNote.trim().length < 2}
                      >
                        <StickyNote size={15} />
                        {noteSaving ? 'Adding...' : 'Add note'}
                      </button>
                    </div>
                  </form>

                  {noteError && <p className="ac-error">{noteError}</p>}

                  <div className="ac-notes-list">
                    {!selectedCustomer.notes?.length ? (
                      <p className="ac-muted">No internal notes yet.</p>
                    ) : (
                      selectedCustomer.notes.map((note) => (
                        <article className="ac-note-card" key={note.id}>
                          <p>{note.content}</p>
                          <div>
                            <strong>{note.authorName}</strong>
                            <span>{label(note.authorRole)}</span>
                            <time dateTime={note.createdAt}>
                              {dateTime(note.createdAt)}
                            </time>
                          </div>
                        </article>
                      ))
                    )}
                  </div>
                </section>

                <section className="ac-profile-section ac-followups-section">
                  <h3><CalendarDays size={17} /> Customer follow-ups &amp; reminders</h3>
                  <p className="ac-muted">
                    Schedule customer callbacks, payment checks, order enquiries and other service reminders.
                  </p>

                  <form
                    className="ac-followup-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void scheduleCustomerFollowUp();
                    }}
                  >
                    <label htmlFor="ac-followup-reason">Follow-up reason</label>
                    <textarea
                      id="ac-followup-reason"
                      rows={2}
                      minLength={2}
                      maxLength={1000}
                      placeholder="e.g. Call customer to confirm catering requirements..."
                      value={followUpReason}
                      onChange={(event) => {
                        setFollowUpReason(event.target.value);
                        setFollowUpError('');
                        setFollowUpMessage('');
                      }}
                    />

                    <label htmlFor="ac-followup-due">Due date and time</label>
                    <input
                      id="ac-followup-due"
                      type="datetime-local"
                      value={followUpDueAt}
                      onChange={(event) => {
                        setFollowUpDueAt(event.target.value);
                        setFollowUpError('');
                        setFollowUpMessage('');
                      }}
                    />

                    <div className="ac-followup-form-footer">
                      <small>{followUpReason.length}/1000 characters</small>
                      <button
                        type="submit"
                        className="ac-save-button"
                        disabled={
                          followUpSaving ||
                          followUpReason.trim().length < 2 ||
                          !followUpDueAt
                        }
                      >
                        <CalendarDays size={15} />
                        {followUpSaving ? 'Saving...' : 'Schedule follow-up'}
                      </button>
                    </div>
                  </form>

                  {followUpError && (
                    <p className="ac-error">{followUpError}</p>
                  )}

                  {followUpMessage && (
                    <p className="ac-success">{followUpMessage}</p>
                  )}

                  <div className="ac-followup-toolbar">
                    <label htmlFor="ac-followup-filter">Show reminders</label>
                    <select
                      id="ac-followup-filter"
                      value={followUpStatus}
                      onChange={(event) => {
                        const nextStatus = event.target.value as CustomerFollowUpStatus;
                        setFollowUpStatus(nextStatus);
                        if (selectedCustomer) {
                          void loadCustomerFollowUps(selectedCustomer.id, nextStatus);
                        }
                      }}
                    >
                      <option value="ALL">All follow-ups</option>
                      <option value="PENDING">Pending</option>
                      <option value="OVERDUE">Overdue</option>
                      <option value="COMPLETED">Completed</option>
                      <option value="CANCELLED">Cancelled</option>
                    </select>
                  </div>

                  {followUpLoading ? (
                    <p className="ac-muted">Loading follow-ups...</p>
                  ) : customerFollowUps.length === 0 ? (
                    <p className="ac-muted">
                      No follow-ups found for this filter.
                    </p>
                  ) : (
                    <div className="ac-followup-list">
                      {customerFollowUps.map((followUp) => (
                        <article className="ac-followup-card" key={followUp.id}>
                          <div className="ac-followup-card-top">
                            <span
                              className={`ac-followup-status ac-followup-${followUp.isOverdue ? 'overdue' : followUp.status.toLowerCase()}`}
                            >
                              {followUp.isOverdue ? 'OVERDUE' : label(followUp.status)}
                            </span>
                            <time dateTime={followUp.dueAt}>
                              Due {dateTime(followUp.dueAt)}
                            </time>
                          </div>

                          <p className="ac-followup-reason">{followUp.reason}</p>

                          <div className="ac-followup-meta">
                            <span>
                              Created by <strong>{followUp.createdByName}</strong>
                              {' · '}{label(followUp.createdByRole)}
                            </span>
                            <time dateTime={followUp.createdAt}>
                              {dateTime(followUp.createdAt)}
                            </time>
                          </div>

                          {followUp.status === 'COMPLETED' && (
                            <div className="ac-followup-outcome">
                              <strong>
                                Completed by {followUp.completedByName || 'Staff'}
                              </strong>
                              {followUp.completedAt && (
                                <time dateTime={followUp.completedAt}>
                                  {dateTime(followUp.completedAt)}
                                </time>
                              )}
                              {followUp.completionNote && (
                                <p>{followUp.completionNote}</p>
                              )}
                            </div>
                          )}

                          {followUp.status === 'PENDING' && (
                            <div className="ac-followup-actions">
                              <textarea
                                rows={2}
                                maxLength={1000}
                                aria-label={`Completion note for ${followUp.reason}`}
                                placeholder="Optional completion note..."
                                value={completionNote}
                                onChange={(event) => setCompletionNote(event.target.value)}
                              />
                              <div>
                                <button
                                  type="button"
                                  className="ac-followup-complete"
                                  disabled={followUpSaving}
                                  onClick={() => void completeCustomerFollowUp(followUp.id)}
                                >
                                  {followUpSaving ? 'Please wait...' : 'Mark completed'}
                                </button>
                                <button
                                  type="button"
                                  className="ac-followup-cancel"
                                  disabled={followUpSaving}
                                  onClick={() => void cancelCustomerFollowUp(followUp.id)}
                                >
                                  Cancel reminder
                                </button>
                              </div>
                            </div>
                          )}
                        </article>
                      ))}
                    </div>
                  )}
                </section>
                <section className="ac-profile-section">
                  <h3><MapPin size={17} /> Saved addresses</h3>

                  {selectedCustomer.addresses.length === 0 ? (
                    <p className="ac-muted">No saved addresses.</p>
                  ) : (
                    selectedCustomer.addresses.map((address) => (
                      <article className="ac-address" key={address.id}>
                        <div>
                          <strong>
                            {address.label || 'Delivery address'}
                          </strong>
                          {address.isDefault && <span>Default</span>}
                        </div>
                        <p>{address.addressLine}</p>
                        <small>
                          {address.area}, {address.city}, {address.state}
                        </small>
                        {address.instructions && (
                          <small>Instructions: {address.instructions}</small>
                        )}
                      </article>
                    ))
                  )}
                </section>

                <section className="ac-profile-section ac-activity-section">
                  <div className="ac-activity-heading">
                    <div>
                      <h3><CalendarDays size={17} /> Customer activity timeline</h3>
                      <p className="ac-muted">
                        Chronological record of customer interactions and transactions.
                      </p>
                    </div>
                    <span className="ac-activity-count">
                      {activityTotal} {activityTotal === 1 ? 'event' : 'events'}
                    </span>
                  </div>

                  {activityLoading ? (
                    <p className="ac-muted">Loading customer activity...</p>
                  ) : activityError ? (
                    <div className="ac-error">
                      {activityError}
                      <button
                        type="button"
                        className="ac-activity-retry"
                        onClick={() =>
                          void loadCustomerActivity(selectedCustomer.id, activityPage)
                        }
                      >
                        Try again
                      </button>
                    </div>
                  ) : activityEvents.length === 0 ? (
                    <p className="ac-muted">
                      No recorded customer activity yet.
                    </p>
                  ) : (
                    <>
                      <div className="ac-activity-list">
                        {activityEvents.map((event) => (
                          <article className="ac-activity-item" key={event.id}>
                            <span
                              className={`ac-activity-icon ac-activity-${event.type.toLowerCase().replace(/_/g, '-')}`}
                            >
                              {event.type === 'ORDER_PLACED' ? (
                                <ShoppingBag size={16} />
                              ) : event.type === 'ORDER_STATUS_CHANGED' ? (
                                <Package size={16} />
                              ) : event.type === 'PAYMENT_VERIFIED' ? (
                                <Wallet size={16} />
                              ) : event.type === 'REFUND_PROCESSED' ? (
                                <Wallet size={16} />
                              ) : event.type === 'CUSTOMER_NOTE_ADDED' ? (
                                <StickyNote size={16} />
                              ) : (
                                <Save size={16} />
                              )}
                            </span>

                            <div className="ac-activity-content">
                              <div className="ac-activity-top">
                                <strong>{event.title}</strong>
                                <time>{dateTime(event.occurredAt)}</time>
                              </div>

                              <p>{event.description}</p>

                              <div className="ac-activity-meta">
                                {event.orderNumber && (
                                  <span>Order: {event.orderNumber}</span>
                                )}

                                {typeof event.amountKobo === 'number' && (
                                  <strong>{money(event.amountKobo)}</strong>
                                )}

                                {event.actorName && (
                                  <span>By: {event.actorName}</span>
                                )}

                                {event.actorRole && (
                                  <span>{label(event.actorRole)}</span>
                                )}
                              </div>
                            </div>
                          </article>
                        ))}
                      </div>

                      {activityTotalPages > 1 && (
                        <div className="ac-activity-pagination">
                          <span>
                            Page {activityPage} of {activityTotalPages}
                          </span>

                          <div>
                            <button
                              type="button"
                              disabled={activityPage <= 1 || activityLoading}
                              onClick={() =>
                                void loadCustomerActivity(
                                  selectedCustomer.id,
                                  activityPage - 1,
                                )
                              }
                              aria-label="Previous activity page"
                            >
                              <ChevronLeft size={17} />
                            </button>

                            <button
                              type="button"
                              disabled={
                                activityPage >= activityTotalPages ||
                                activityLoading
                              }
                              onClick={() =>
                                void loadCustomerActivity(
                                  selectedCustomer.id,
                                  activityPage + 1,
                                )
                              }
                              aria-label="Next activity page"
                            >
                              <ChevronRight size={17} />
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </section>

                <section className="ac-profile-section">
                  <h3><ShoppingBag size={17} /> Order history</h3>

                  {selectedCustomer.orders.length === 0 ? (
                    <p className="ac-muted">No orders found.</p>
                  ) : (
                    <>
                      {selectedCustomer.orders.map((order) => (
                        <article className="ac-order" key={order.id}>
                          <div className="ac-order-top">
                            <div>
                              <strong>{order.orderNumber}</strong>
                              <small>{dateTime(order.createdAt)}</small>
                            </div>
                            <strong>{money(order.totalKobo)}</strong>
                          </div>

                          <div className="ac-order-badges">
                            <span>{label(order.status)}</span>
                            <span>{label(order.paymentStatus)}</span>
                          </div>

                          <div className="ac-order-items">
                            {order.items.map((item, index) => (
                              <p key={`${order.id}-${index}`}>
                                {item.quantity} × {item.productNameSnapshot}
                                {item.variantSnapshot
                                  ? ` (${item.variantSnapshot})`
                                  : ''}
                              </p>
                            ))}
                          </div>

                          <small>
                            {label(order.deliveryMethod)}
                            {order.deliveryAreaName
                              ? ` · ${order.deliveryAreaName}`
                              : ''}
                          </small>

                          {order.payments.some((payment) =>
                            payment.refunds.length > 0
                          ) && (
                            <div className="ac-order-refunds">
                              <strong className="ac-refunds-heading">
                                Refund history
                              </strong>

                              {order.payments.flatMap((payment) =>
                                payment.refunds
                              ).map((refund) => (
                                <div className="ac-refund" key={refund.id}>
                                  <div className="ac-refund-top">
                                    <strong>{money(refund.amountKobo)}</strong>
                                    <small>{dateTime(refund.processedAt)}</small>
                                  </div>

                                  <p>{refund.reason}</p>

                                  <small>
                                    Processed by: {refund.processedByName}
                                    {refund.processedByRole
                                      ? ` (${label(refund.processedByRole)})`
                                      : ''}
                                  </small>

                                  {refund.externalReference && (
                                    <small>
                                      Reference: {refund.externalReference}
                                    </small>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </article>
                      ))}

                      {selectedCustomer.totalOrders >
                        selectedCustomer.ordersReturned && (
                        <p className="ac-muted">
                          Showing the 50 most recent orders.
                        </p>
                      )}
                    </>
                  )}
                </section>
              </div>
            ) : null}
          </aside>
        </div>
      )}

      <span className="ac-screen-reader">
        <UserRound aria-hidden="true" />
        <CalendarDays aria-hidden="true" />
        <Package aria-hidden="true" />
      </span>
    </section>
  );
}
