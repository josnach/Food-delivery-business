import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  Clock3,
  Edit3,
  Percent,
  Plus,
  RefreshCw,
  Tag,
  X,
} from 'lucide-react';
import './admin-promotions.css';

const API_URL =
  import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

type Promotion = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: number;
  minimumOrderKobo: number;
  maximumDiscountKobo: number | null;
  usageLimit: number | null;
  usageCount: number;
  startsAt: string | null;
  expiresAt: string | null;
  isActive: boolean;
  createdAt: string;
  _count?: {
    orders: number;
    promotionUsages: number;
  };
};

type PromotionReportItem = {
  promotionId: string;
  code: string;
  name: string;
  discountType: 'PERCENTAGE' | 'FIXED' | null;
  discountValue: number | null;
  redemptions: number;
  ordersGenerated: number;
  totalDiscountKobo: number;
};

type PromotionReport = {
  summary: {
    totalRedemptions: number;
    totalOrdersGenerated: number;
    totalDiscountKobo: number;
  };
  promotions: PromotionReportItem[];
  mostUsedPromotions: PromotionReportItem[];
  highestDiscountPromotions: PromotionReportItem[];
  monthlyTrends: {
    month: string;
    redemptions: number;
    totalDiscountKobo: number;
  }[];
  filters: {
    startDate: string | null;
    endDate: string | null;
  };
};

type Props = {
  token: string;
};

type PromotionForm = {
  code: string;
  name: string;
  description: string;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: string;
  minimumOrder: string;
  maximumDiscount: string;
  usageLimit: string;
  startsAt: string;
  expiresAt: string;
  isActive: boolean;
};

const EMPTY_FORM: PromotionForm = {
  code: '',
  name: '',
  description: '',
  discountType: 'PERCENTAGE',
  discountValue: '',
  minimumOrder: '0',
  maximumDiscount: '',
  usageLimit: '',
  startsAt: '',
  expiresAt: '',
  isActive: true,
};

function getErrorMessage(body: any, fallback: string) {
  return body?.error?.message ?? body?.message ?? fallback;
}

function formatMoney(kobo: number) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 2,
  }).format(kobo / 100);
}
function exportPromotionReport(report: PromotionReport) {
  const rows = [
    ['Coupon Code', 'Promotion Name', 'Redemptions', 'Orders', 'Total Discount (NGN)'],
    ...report.promotions.map((item) => [
      item.code,
      item.name,
      String(item.redemptions),
      String(item.ordersGenerated),
      (item.totalDiscountKobo / 100).toFixed(2),
    ]),
  ];

  const csv = rows
    .map((row) =>
      row
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(','),
    )
    .join('\r\n');

  const blob = new Blob(['\uFEFF', csv], {
    type: 'text/csv;charset=utf-8;',
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = 'vees-taste-promotion-report.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function formatDate(value: string | null) {
  if (!value) return 'No date set';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Invalid date';

  return new Intl.DateTimeFormat('en-NG', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos',
  }).format(date);
}

function toLocalDateTime(value: string | null) {
  if (!value) return '';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const local = new Date(
    date.getTime() - date.getTimezoneOffset() * 60_000,
  );

  return local.toISOString().slice(0, 16);
}

function getDiscountLabel(promotion: Promotion) {
  if (promotion.discountType === 'PERCENTAGE') {
    return `${promotion.discountValue}% off`;
  }

  return `${formatMoney(promotion.discountValue)} off`;
}

function getPromotionStatus(promotion: Promotion) {
  const now = Date.now();

  if (!promotion.isActive) return 'Inactive';

  if (
    promotion.startsAt &&
    new Date(promotion.startsAt).getTime() > now
  ) {
    return 'Scheduled';
  }

  if (
    promotion.expiresAt &&
    new Date(promotion.expiresAt).getTime() < now
  ) {
    return 'Expired';
  }

  if (
    promotion.usageLimit !== null &&
    promotion.usageCount >= promotion.usageLimit
  ) {
    return 'Limit reached';
  }

  return 'Active';
}

export default function AdminPromotions({ token }: Props) {
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [form, setForm] = useState<PromotionForm>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [report, setReport] = useState<PromotionReport | null>(null);
const [reportLoading, setReportLoading] = useState(false);
const [reportError, setReportError] = useState('');
const [reportStartDate, setReportStartDate] = useState('');
const [reportEndDate, setReportEndDate] = useState('');

  const loadPromotions = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const response = await fetch(`${API_URL}/admin/promotions`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const body = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          getErrorMessage(body, 'Unable to load promotions.'),
        );
      }

      setPromotions(body?.data ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load promotions.',
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  const loadReport = useCallback(async () => {
  setReportLoading(true);
  setReportError('');

  try {
    const params = new URLSearchParams();

    if (reportStartDate) {
      params.set('startDate', reportStartDate);
    }

    if (reportEndDate) {
      params.set('endDate', reportEndDate);
    }

    const query = params.toString();

    const response = await fetch(
      `${API_URL}/admin/promotions/report${query ? `?${query}` : ''}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    );

    const body = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        getErrorMessage(body, 'Unable to load promotion reports.'),
      );
    }

    setReport(body?.data ?? null);
  } catch (err) {
    setReportError(
      err instanceof Error
        ? err.message
        : 'Unable to load promotion reports.',
    );
  } finally {
    setReportLoading(false);
  }
}, [token, reportStartDate, reportEndDate]);

  useEffect(() => {
    void loadPromotions();
  }, [loadPromotions]);

  useEffect(() => {
  void loadReport();
}, [loadReport]);

  function updateField<K extends keyof PromotionForm>(
    field: K,
    value: PromotionForm[K],
  ) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setEditingId(null);
  }

  function editPromotion(promotion: Promotion) {
    setForm({
      code: promotion.code,
      name: promotion.name,
      description: promotion.description ?? '',
      discountType: promotion.discountType,
      discountValue: String(promotion.discountValue),
      minimumOrder: String(promotion.minimumOrderKobo / 100),
      maximumDiscount:
        promotion.maximumDiscountKobo === null
          ? ''
          : String(promotion.maximumDiscountKobo / 100),
      usageLimit:
        promotion.usageLimit === null
          ? ''
          : String(promotion.usageLimit),
      startsAt: toLocalDateTime(promotion.startsAt),
      expiresAt: toLocalDateTime(promotion.expiresAt),
      isActive: promotion.isActive,
    });

    setEditingId(promotion.id);
    setError('');
    setNotice('');

    document
      .getElementById('admin-promotion-editor')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function savePromotion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setNotice('');

    const discountNumber = Number(form.discountValue);
    const minimumOrder = Number(form.minimumOrder || 0);
    const maximumDiscount =
      form.maximumDiscount.trim() === ''
        ? null
        : Number(form.maximumDiscount);
    const usageLimit =
      form.usageLimit.trim() === '' ? null : Number(form.usageLimit);

    if (!Number.isFinite(discountNumber) || discountNumber <= 0) {
      setError('Enter a valid discount value greater than zero.');
      return;
    }

    if (
      form.discountType === 'PERCENTAGE' &&
      (!Number.isInteger(discountNumber) || discountNumber > 100)
    ) {
      setError('Percentage discounts must be a whole number from 1 to 100.');
      return;
    }

    if (
      !Number.isFinite(minimumOrder) ||
      minimumOrder < 0 ||
      (maximumDiscount !== null &&
        (!Number.isFinite(maximumDiscount) || maximumDiscount <= 0)) ||
      (usageLimit !== null &&
        (!Number.isInteger(usageLimit) || usageLimit <= 0))
    ) {
      setError('Check the minimum order, maximum discount and usage limit.');
      return;
    }

    const startsAt = form.startsAt
      ? new Date(form.startsAt).toISOString()
      : null;
    const expiresAt = form.expiresAt
      ? new Date(form.expiresAt).toISOString()
      : null;

    if (
      startsAt &&
      expiresAt &&
      new Date(expiresAt).getTime() <= new Date(startsAt).getTime()
    ) {
      setError('Expiry date must be after the start date.');
      return;
    }

    const payload = {
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      description: form.description.trim() || null,
      discountType: form.discountType,
      discountValue:
        form.discountType === 'FIXED'
          ? Math.round(discountNumber * 100)
          : discountNumber,
      minimumOrderKobo: Math.round(minimumOrder * 100),
      maximumDiscountKobo:
        maximumDiscount === null
          ? null
          : Math.round(maximumDiscount * 100),
      usageLimit,
      startsAt,
      expiresAt,
      isActive: form.isActive,
    };

    setSaving(true);

    try {
      const response = await fetch(
        editingId
          ? `${API_URL}/admin/promotions/${encodeURIComponent(editingId)}`
          : `${API_URL}/admin/promotions`,
        {
          method: editingId ? 'PATCH' : 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        },
      );

      const body = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          getErrorMessage(body, 'Unable to save this promotion.'),
        );
      }

      setNotice(
        editingId
          ? 'Promotion updated successfully.'
          : 'Promotion created successfully.',
      );

      resetForm();
      await loadPromotions();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save this promotion.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function togglePromotion(promotion: Promotion) {
    setBusyId(promotion.id);
    setError('');
    setNotice('');

    try {
      const response = await fetch(
        `${API_URL}/admin/promotions/${encodeURIComponent(promotion.id)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            isActive: !promotion.isActive,
          }),
        },
      );

      const body = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          getErrorMessage(body, 'Unable to update promotion status.'),
        );
      }

      setNotice(
        promotion.isActive
          ? `${promotion.code} has been deactivated.`
          : `${promotion.code} has been activated.`,
      );

      await loadPromotions();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to update promotion status.',
      );
    } finally {
      setBusyId(null);
    }
  }

  const totalRedemptions = promotions.reduce(
    (total, promotion) => total + promotion.usageCount,
    0,
  );

  const activePromotions = promotions.filter(
    (promotion) => getPromotionStatus(promotion) === 'Active',
  ).length;

  return (
    <section className="admin-promotions-page">
      <div className="admin-promotions-heading">
        <div>
          <span className="eyebrow">SALES & CUSTOMER OFFERS</span>
          <h2>Promotions and discount codes</h2>
          <p>
            Create discount codes, control redemption limits and monitor
            promotional activity.
          </p>
        </div>

        <button
          type="button"
          className="admin-promotions-refresh"
          onClick={() => void loadPromotions()}
          disabled={loading}
        >
          <RefreshCw size={16} />
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      <div className="admin-promotions-stats">
        <article>
          <span>Total codes</span>
          <strong>{promotions.length}</strong>
        </article>
        <article>
          <span>Currently active</span>
          <strong>{activePromotions}</strong>
        </article>
        <article>
          <span>Total redemptions</span>
          <strong>{totalRedemptions}</strong>
        </article>
      </div>
      <section className="admin-promotion-report">
  <div className="admin-promotion-report-heading">
    <div>
      <h2>Promotion Performance</h2>
      <p>Track coupon redemptions and discounts applied to orders.</p>
    </div>
    <span>
      {reportLoading ? 'Updating report...' : 'Updates automatically'}
    </span>
  </div>

  <div className="admin-promotion-report-filters">
    <label>
      Start date
      <input
        type="date"
        value={reportStartDate}
        onChange={(event) => setReportStartDate(event.target.value)}
      />
    </label>

    <label>
      End date
      <input
        type="date"
        value={reportEndDate}
        onChange={(event) => setReportEndDate(event.target.value)}
      />
    </label>

    <button
      type="button"
      onClick={() => {
        setReportStartDate('');
        setReportEndDate('');
      }}
    >
      Clear dates
    </button>
  </div>

  {reportError && (
    <div className="admin-promotion-report-error">
      <AlertCircle size={16} />
      {reportError}
    </div>
  )}

  <div className="admin-promotion-report-summary">
    <article>
      <span>Total redemptions</span>
      <strong>{report?.summary.totalRedemptions ?? 0}</strong>
    </article>

    <article>
      <span>Orders generated</span>
      <strong>{report?.summary.totalOrdersGenerated ?? 0}</strong>
    </article>

    <article>
      <span>Total discounts given</span>
      <strong>{formatMoney(report?.summary.totalDiscountKobo ?? 0)}</strong>
    </article>
        </div>

        <div className="admin-promotion-analytics">
  <div className="admin-promotion-analytics-card">
    <h3>Most-used coupons</h3>
    {report?.mostUsedPromotions.length ? (
      report.mostUsedPromotions.map((item) => (
        <div className="admin-promotion-ranking-row" key={item.promotionId}>
          <div>
            <strong>{item.code}</strong>
            <span>{item.name}</span>
          </div>
          <strong>{item.redemptions} uses</strong>
        </div>
      ))
    ) : (
      <p>No redemption data available yet.</p>
    )}
  </div>

  <div className="admin-promotion-analytics-card">
    <h3>Highest discount spending</h3>
    {report?.highestDiscountPromotions.length ? (
      report.highestDiscountPromotions.map((item) => (
        <div className="admin-promotion-ranking-row" key={item.promotionId}>
          <div>
            <strong>{item.code}</strong>
            <span>{item.name}</span>
          </div>
          <strong>{formatMoney(item.totalDiscountKobo)}</strong>
        </div>
      ))
    ) : (
      <p>No discount data available yet.</p>
    )}
  </div>
</div>

<div className="admin-promotion-monthly-trends">
  <h3>Monthly redemption trends</h3>

  {report?.monthlyTrends.length ? (
    <div className="admin-promotion-monthly-list">
      {report.monthlyTrends.map((item) => (
        <div className="admin-promotion-month-row" key={item.month}>
          <div>
            <strong>
              {new Date(`${item.month}-01T00:00:00`).toLocaleDateString(
                'en-NG',
                { month: 'long', year: 'numeric' },
              )}
            </strong>
            <span>{item.redemptions} redemptions</span>
          </div>

          <strong>{formatMoney(item.totalDiscountKobo)}</strong>
        </div>
      ))}
    </div>
  ) : (
    <p>No monthly redemption data available yet.</p>
  )}
</div>

<div className="admin-promotion-export">
  <button
    type="button"
    onClick={() => report && exportPromotionReport(report)}
    disabled={!report || report.promotions.length === 0}
  >
    Export CSV report
  </button>
</div>

  <div className="admin-promotion-report-table-wrap">
    <table className="admin-promotion-report-table">
      <thead>
        <tr>
          <th>Coupon code</th>
          <th>Promotion</th>
          <th>Redemptions</th>
          <th>Orders</th>
          <th>Total discount</th>
        </tr>
      </thead>

      <tbody>
        {report?.promotions.map((item) => (
          <tr key={`${item.promotionId}-${item.code}`}>
            <td><strong>{item.code}</strong></td>
            <td>{item.name}</td>
            <td>{item.redemptions}</td>
            <td>{item.ordersGenerated}</td>
            <td>{formatMoney(item.totalDiscountKobo)}</td>
          </tr>
        ))}

        {!reportLoading && report?.promotions.length === 0 && (
          <tr>
            <td colSpan={5} className="admin-promotion-report-empty">
              No coupon redemptions found for this date range.
            </td>
          </tr>
        )}

        {reportLoading && !report && (
          <tr>
            <td colSpan={5} className="admin-promotion-report-empty">
              Loading promotion report...
            </td>
          </tr>
        )}
      </tbody>
    </table>
  </div>
</section>

      {error && (
        <div className="admin-promotions-alert error">
          <AlertCircle size={17} />
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} aria-label="Dismiss">
            <X size={16} />
          </button>
        </div>
      )}

      {notice && (
        <div className="admin-promotions-alert success">
          <Check size={17} />
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss">
            <X size={16} />
          </button>
        </div>
      )}

      <section
        className="admin-promotion-editor"
        id="admin-promotion-editor"
      >
        <div className="admin-promotion-editor-heading">
          <div>
            <span className="eyebrow">
              {editingId ? 'UPDATE EXISTING OFFER' : 'NEW CUSTOMER OFFER'}
            </span>
            <h3>{editingId ? 'Edit promotion' : 'Create a promotion'}</h3>
            <p>
              Configure the code and discount rules customers will use at
              checkout.
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              className="admin-promotion-cancel"
              onClick={resetForm}
            >
              <X size={15} /> Cancel edit
            </button>
          )}
        </div>

        <form onSubmit={savePromotion}>
          <div className="admin-promotion-form-grid">
            <label>
              Promotion code
              <input
                value={form.code}
                onChange={(event) =>
                  updateField('code', event.target.value.toUpperCase())
                }
                placeholder="e.g. WELCOME10"
                minLength={3}
                maxLength={40}
                pattern="[A-Za-z0-9_-]+"
                required
              />
              <small>Letters, numbers, hyphens and underscores only.</small>
            </label>

            <label>
              Promotion name
              <input
                value={form.name}
                onChange={(event) => updateField('name', event.target.value)}
                placeholder="e.g. Welcome discount"
                maxLength={120}
                required
              />
            </label>

            <label className="wide">
              Description (optional)
              <input
                value={form.description}
                onChange={(event) =>
                  updateField('description', event.target.value)
                }
                placeholder="Short internal description of this offer"
                maxLength={500}
              />
            </label>

            <label>
              Discount type
              <select
                value={form.discountType}
                onChange={(event) =>
                  updateField(
                    'discountType',
                    event.target.value as PromotionForm['discountType'],
                  )
                }
              >
                <option value="PERCENTAGE">Percentage discount</option>
                <option value="FIXED">Fixed amount (₦)</option>
              </select>
            </label>

            <label>
              {form.discountType === 'PERCENTAGE'
                ? 'Discount percentage (%)'
                : 'Discount amount (₦)'}
              <input
                type="number"
                min="0.01"
                step={form.discountType === 'PERCENTAGE' ? '1' : '0.01'}
                max={form.discountType === 'PERCENTAGE' ? '100' : undefined}
                value={form.discountValue}
                onChange={(event) =>
                  updateField('discountValue', event.target.value)
                }
                placeholder={
                  form.discountType === 'PERCENTAGE' ? '10' : '1000'
                }
                required
              />
            </label>

            <label>
              Minimum order amount (₦)
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.minimumOrder}
                onChange={(event) =>
                  updateField('minimumOrder', event.target.value)
                }
              />
            </label>

            <label>
              Maximum discount cap (₦)
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={form.maximumDiscount}
                onChange={(event) =>
                  updateField('maximumDiscount', event.target.value)
                }
                placeholder="No cap"
              />
              <small>Optional. Useful for percentage discounts.</small>
            </label>

            <label>
              Total redemption limit
              <input
                type="number"
                min="1"
                step="1"
                value={form.usageLimit}
                onChange={(event) =>
                  updateField('usageLimit', event.target.value)
                }
                placeholder="Unlimited"
              />
              <small>Leave blank for unlimited redemptions.</small>
            </label>

            <label>
              Start date and time
              <input
                type="datetime-local"
                value={form.startsAt}
                onChange={(event) =>
                  updateField('startsAt', event.target.value)
                }
              />
              <small>Leave blank to start immediately.</small>
            </label>

            <label>
              Expiry date and time
              <input
                type="datetime-local"
                value={form.expiresAt}
                onChange={(event) =>
                  updateField('expiresAt', event.target.value)
                }
              />
              <small>Leave blank for no expiry date.</small>
            </label>
          </div>

          <label className="admin-promotion-active-toggle">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(event) =>
                updateField('isActive', event.target.checked)
              }
            />
            <span>
              <b>Promotion is active</b>
              <small>
                Customers can use this code when its dates and limits allow.
              </small>
            </span>
          </label>

          <div className="admin-promotion-form-actions">
            <button type="submit" disabled={saving}>
              {saving ? (
                'Saving...'
              ) : editingId ? (
                <>
                  <Check size={16} /> Save changes
                </>
              ) : (
                <>
                  <Plus size={16} /> Create promotion
                </>
              )}
            </button>
          </div>
        </form>
      </section>

      <div className="admin-promotions-list-heading">
        <div>
          <span className="eyebrow">PROMOTION REGISTER</span>
          <h3>Existing discount codes</h3>
        </div>
        <span>{promotions.length} code{promotions.length === 1 ? '' : 's'}</span>
      </div>

      {loading && promotions.length === 0 && (
        <div className="admin-promotions-empty">
          <RefreshCw size={22} />
          <p>Loading promotions...</p>
        </div>
      )}

      {!loading && promotions.length === 0 && (
        <div className="admin-promotions-empty">
          <Tag size={28} />
          <h3>No promotions created yet</h3>
          <p>Create your first discount code using the form above.</p>
        </div>
      )}

      <div className="admin-promotions-list">
        {promotions.map((promotion) => {
          const status = getPromotionStatus(promotion);

          return (
            <article className="admin-promotion-card" key={promotion.id}>
              <div className="admin-promotion-card-main">
                <div className="admin-promotion-card-title">
                  <div>
                    <span className="admin-promotion-code">
                      <Tag size={15} />
                      {promotion.code}
                    </span>
                    <h4>{promotion.name}</h4>
                    {promotion.description && (
                      <p>{promotion.description}</p>
                    )}
                  </div>

                  <span
                    className={`admin-promotion-status ${status
                      .toLowerCase()
                      .replace(/\s+/g, '-')}`}
                  >
                    {status === 'Scheduled' ? (
                      <Clock3 size={13} />
                    ) : (
                      <span className="admin-promotion-status-dot" />
                    )}
                    {status}
                  </span>
                </div>

                <div className="admin-promotion-discount">
                  <Percent size={17} />
                  <strong>{getDiscountLabel(promotion)}</strong>
                </div>

                <div className="admin-promotion-details">
                  <span>
                    Minimum order: {formatMoney(promotion.minimumOrderKobo)}
                  </span>
                  <span>
                    Max discount:{' '}
                    {promotion.maximumDiscountKobo === null
                      ? 'No cap'
                      : formatMoney(promotion.maximumDiscountKobo)}
                  </span>
                  <span>
                    Redemptions: {promotion.usageCount}
                    {promotion.usageLimit === null
                      ? ' / Unlimited'
                      : ` / ${promotion.usageLimit}`}
                  </span>
                </div>

                <div className="admin-promotion-dates">
                  <span>Starts: {formatDate(promotion.startsAt)}</span>
                  <span>Expires: {formatDate(promotion.expiresAt)}</span>
                </div>
              </div>

              <div className="admin-promotion-card-actions">
                <button
                  type="button"
                  className="edit"
                  onClick={() => editPromotion(promotion)}
                >
                  <Edit3 size={15} /> Edit
                </button>
                <button
                  type="button"
                  className={promotion.isActive ? 'deactivate' : 'activate'}
                  onClick={() => void togglePromotion(promotion)}
                  disabled={busyId === promotion.id}
                >
                  {busyId === promotion.id
                    ? 'Updating...'
                    : promotion.isActive
                      ? 'Deactivate'
                      : 'Activate'}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
