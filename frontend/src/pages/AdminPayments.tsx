import { Fragment, useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Activity,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  CreditCard,
  History,
  RefreshCw,
  Search,
  X,
  XCircle,
  RotateCcw,
  AlertCircle,
} from 'lucide-react';
import './admin-payments.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

type PaymentStatus =
  | 'PENDING'
  | 'SUCCESS'
  | 'FAILED'
  | 'REFUNDED'
  | 'PARTIALLY_REFUNDED'
  | 'AWAITING_CONFIRMATION';

type PaymentMethod = 'BANK_TRANSFER' | 'CASH_ON_DELIVERY';

interface PaymentOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string;
  totalKobo: number;
  paymentStatus: PaymentStatus;
  status: string;
}

interface Refund {
  id: string;
  paymentId: string;
  amountKobo: number;
  reason: string;
  processedAt: string;
  processedByUserId: string | null;
  processedByName: string;
  processedByRole: string;
  externalReference: string | null;
  createdAt: string;
}

interface Payment {
  id: string;
  orderId: string | null;
  provider: string;
  providerReference: string | null;
  customerReference: string | null;
  amountKobo: number;
  currency: string;
  status: PaymentStatus;
  method: PaymentMethod | null;
  receiptUrl: string | null;
  claimedAt: string | null;
  verifiedAt: string | null;
  confirmedBy: string | null;
  createdAt: string;
  order: PaymentOrder | null;
  refunds: Refund[];
}

interface PaymentSummary {
  totalPayments: number;
  successfulPayments: number;
  pendingPayments: number;
  awaitingConfirmation: number;
  failedPayments: number;
  refundedPayments: number;
  successfulAmountKobo: number;
  grossCollectedAmountKobo?: number;
  totalRefundedAmountKobo?: number;
  netCollectedAmountKobo?: number;
  collectedPayments?: number;
}

interface Pagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

interface AdminPaymentsProps {
  token: string;
}

const money = (amountKobo: number, currency = 'NGN') =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(amountKobo / 100);

const dateTime = (value: string) =>
  new Date(value).toLocaleString('en-NG', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

const statusLabel = (status: PaymentStatus) =>
  status
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (char: string) => char.toUpperCase());

const refundedAmount = (payment: Payment) =>
  (payment.refunds ?? []).reduce(
    (total, refund) => total + refund.amountKobo,
    0,
  );

const remainingAmount = (payment: Payment) =>
  Math.max(0, payment.amountKobo - refundedAmount(payment));

const canRefund = (payment: Payment) =>
  (payment.status === 'SUCCESS' ||
    payment.status === 'PARTIALLY_REFUNDED') &&
  remainingAmount(payment) > 0;

export default function AdminPayments({ token }: AdminPaymentsProps) {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [summary, setSummary] = useState<PaymentSummary | null>(null);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 0,
  });

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [method, setMethod] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedPayment, setSelectedPayment] = useState<Payment | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [externalReference, setExternalReference] = useState('');
  const [submittingRefund, setSubmittingRefund] = useState(false);
  const [refundError, setRefundError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [expandedHistory, setExpandedHistory] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    const response = await fetch(`${API_URL}/admin/payments/summary`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!response.ok) {
      throw new Error('Unable to load payment summary.');
    }

    const result = await response.json();
    setSummary(result.data);
  }, [token]);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: '25',
      });

      if (search.trim()) params.set('search', search.trim());
      if (status) params.set('status', status);
      if (method) params.set('method', method);

      const response = await fetch(
        `${API_URL}/admin/payments?${params.toString()}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );

      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(
          result?.error?.message ?? 'Unable to load payments.',
        );
      }

      const result = await response.json();
      setPayments(
        (result.data ?? []).map((payment: Payment) => ({
          ...payment,
          refunds: payment.refunds ?? [],
        })),
      );
      setPagination(
        result.pagination ?? {
          page: 1,
          pageSize: 25,
          total: 0,
          totalPages: 0,
        },
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load payments.',
      );
    } finally {
      setLoading(false);
    }
  }, [token, page, search, status, method]);

  useEffect(() => {
    loadSummary().catch((err) => {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load payment summary.',
      );
    });
  }, [loadSummary]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadPayments();
    }, search ? 300 : 0);

    return () => window.clearTimeout(timer);
  }, [loadPayments, search]);

  const refresh = () => {
    loadSummary().catch(() => undefined);
    loadPayments();
  };

  const openRefundModal = (payment: Payment) => {
    setSelectedPayment(payment);
    setRefundAmount((remainingAmount(payment) / 100).toFixed(2));
    setRefundReason('');
    setExternalReference('');
    setRefundError('');
    setSuccessMessage('');
  };

  const closeRefundModal = () => {
    if (submittingRefund) return;

    setSelectedPayment(null);
    setRefundAmount('');
    setRefundReason('');
    setExternalReference('');
    setRefundError('');
  };

  const submitRefund = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!selectedPayment) return;

    const amountInNaira = Number(refundAmount);
    const amountKobo = Math.round(amountInNaira * 100);
    const remainingKobo = remainingAmount(selectedPayment);

    if (!Number.isFinite(amountInNaira) || amountKobo <= 0) {
      setRefundError('Enter a valid refund amount greater than zero.');
      return;
    }

    if (amountKobo > remainingKobo) {
      setRefundError(
        `The refund cannot exceed the remaining balance of ${money(remainingKobo)}.`,
      );
      return;
    }

    if (refundReason.trim().length < 3) {
      setRefundError('Please provide a reason of at least 3 characters.');
      return;
    }

    setSubmittingRefund(true);
    setRefundError('');

    try {
      const response = await fetch(
        `${API_URL}/admin/payments/${selectedPayment.id}/refunds`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amountKobo,
            reason: refundReason.trim(),
            externalReference: externalReference.trim() || undefined,
          }),
        },
      );

      const result = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          result?.error?.message ??
            result?.message ??
            'Unable to record this refund.',
        );
      }

      setSelectedPayment(null);
      setRefundAmount('');
      setRefundReason('');
      setExternalReference('');
      setSuccessMessage(
        `Refund of ${money(amountKobo)} recorded successfully.`,
      );

      // The refund has been recorded. Refresh failures must not imply
      // that the refund operation itself failed.
      await Promise.allSettled([loadSummary(), loadPayments()]);
    } catch (err) {
      setRefundError(
        err instanceof Error ? err.message : 'Unable to record this refund.',
      );
    } finally {
      setSubmittingRefund(false);
    }
  };

  const grossCollected =
    summary?.grossCollectedAmountKobo ??
    summary?.successfulAmountKobo ??
    0;

  const totalRefunded = summary?.totalRefundedAmountKobo ?? 0;

  const netCollected =
    summary?.netCollectedAmountKobo ??
    grossCollected - totalRefunded;

  return (
    <section className="ap-page">
      <div className="ap-heading">
        <div>
          <span className="ap-eyebrow">FINANCE</span>
          <h2>Payments</h2>
          <p>Review collections, record refunds and monitor payment activity.</p>
        </div>

        <button className="ap-refresh" onClick={refresh} disabled={loading}>
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>

      {successMessage && (
        <div className="ap-success" role="status">
          <CheckCircle2 size={17} />
          <span>{successMessage}</span>
          <button
            type="button"
            aria-label="Dismiss success message"
            onClick={() => setSuccessMessage('')}
          >
            <X size={16} />
          </button>
        </div>
      )}

      <div className="ap-summary-grid">
        <article className="ap-summary-card ap-summary-primary">
          <div className="ap-summary-icon"><CreditCard size={19} /></div>
          <span>Gross collections</span>
          <strong>{money(grossCollected)}</strong>
          <small>
            {summary?.collectedPayments ??
              summary?.successfulPayments ??
              0}{' '}
            collected payment records
          </small>
        </article>

        <article className="ap-summary-card ap-summary-refunds">
          <div className="ap-summary-icon"><RotateCcw size={19} /></div>
          <span>Total refunds</span>
          <strong>{money(totalRefunded)}</strong>
          <small>
            {summary?.refundedPayments ?? 0} fully or partially refunded payments
          </small>
        </article>

        <article className="ap-summary-card ap-summary-net">
          <div className="ap-summary-icon"><Activity size={19} /></div>
          <span>Net collections</span>
          <strong>{money(netCollected)}</strong>
          <small>Gross collections less recorded refunds</small>
        </article>

        <article className="ap-summary-card">
          <div className="ap-summary-icon"><CreditCard size={19} /></div>
          <span>All payment records</span>
          <strong>{summary?.totalPayments ?? 0}</strong>
          <small>Across all payment statuses</small>
        </article>

        <article className="ap-summary-card">
          <div className="ap-summary-icon"><Clock3 size={19} /></div>
          <span>Awaiting confirmation</span>
          <strong>{summary?.awaitingConfirmation ?? 0}</strong>
          <small>
            {summary?.pendingPayments ?? 0} additional pending records
          </small>
        </article>

        <article className="ap-summary-card">
          <div className="ap-summary-icon"><XCircle size={19} /></div>
          <span>Failed payments</span>
          <strong>{summary?.failedPayments ?? 0}</strong>
          <small>Payments that were not successful</small>
        </article>
      </div>

      <div className="ap-register">
        <div className="ap-register-heading">
          <div>
            <h3>Payment register</h3>
            <p>{pagination.total} payment records</p>
          </div>
          <span className="ap-live-label">
            <span /> Payment records
          </span>
        </div>

        <div className="ap-filters">
          <div className="ap-search">
            <Search size={17} />
            <input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Search reference, order, customer..."
            />
            {search && (
              <button
                aria-label="Clear search"
                onClick={() => {
                  setSearch('');
                  setPage(1);
                }}
              >
                <X size={15} />
              </button>
            )}
          </div>

          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            <option value="SUCCESS">Successful</option>
            <option value="AWAITING_CONFIRMATION">Awaiting confirmation</option>
            <option value="PENDING">Pending</option>
            <option value="FAILED">Failed</option>
            <option value="REFUNDED">Refunded</option>
            <option value="PARTIALLY_REFUNDED">Partially refunded</option>
          </select>

          <select
            value={method}
            onChange={(event) => {
              setMethod(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All methods</option>
            <option value="BANK_TRANSFER">Bank transfer</option>
            <option value="CASH_ON_DELIVERY">Cash on delivery</option>
          </select>
        </div>

        {error && <div className="ap-error">{error}</div>}

        <div className="ap-table-wrap">
          <table className="ap-table">
            <thead>
              <tr>
                <th>Payment / Reference</th>
                <th>Customer / Order</th>
                <th>Method</th>
                <th>Amount</th>
                <th>Refunded</th>
                <th>Status</th>
                <th>Date</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} className="ap-empty">
                    Loading payment records...
                  </td>
                </tr>
              ) : payments.length === 0 ? (
                <tr>
                  <td colSpan={8} className="ap-empty">
                    No payment records match your search.
                  </td>
                </tr>
              ) : (
                payments.map((payment) => {
                  const refunded = refundedAmount(payment);
                  const remaining = remainingAmount(payment);
                  const hasHistory = (payment.refunds ?? []).length > 0;
                  const historyIsOpen = expandedHistory === payment.id;

                  return (
                    <Fragment key={payment.id}>
                      <tr>
                        <td>
                          <strong className="ap-reference">
                            {payment.providerReference ||
                              payment.customerReference ||
                              'No reference'}
                          </strong>
                          <small>{payment.provider}</small>
                        </td>

                        <td>
                          {payment.order ? (
                            <>
                              <strong>{payment.order.customerName}</strong>
                              <small>{payment.order.orderNumber}</small>
                            </>
                          ) : (
                            <>
                              <strong>Unlinked payment</strong>
                              <small>{payment.orderId ?? 'No order attached'}</small>
                            </>
                          )}
                        </td>

                        <td>
                          {payment.method
                            ? payment.method.replace(/_/g, ' ')
                            : 'Not specified'}
                        </td>

                        <td className="ap-amount">
                          {money(payment.amountKobo, payment.currency)}
                        </td>

                        <td>
                          {refunded > 0 ? (
                            <>
                              <strong>{money(refunded, payment.currency)}</strong>
                              <small className="ap-remaining">
                                {money(remaining, payment.currency)} remaining
                              </small>
                            </>
                          ) : (
                            <span className="ap-no-refund">—</span>
                          )}
                        </td>

                        <td>
                          <span
                            className={`ap-status ap-status-${payment.status.toLowerCase()}`}
                          >
                            {payment.status === 'SUCCESS' && (
                              <CheckCircle2 size={13} />
                            )}
                            {payment.status === 'FAILED' && (
                              <XCircle size={13} />
                            )}
                            {statusLabel(payment.status)}
                          </span>
                        </td>

                        <td>
                          <span className="ap-date">
                            {dateTime(payment.createdAt)}
                          </span>
                          {payment.verifiedAt && (
                            <small>Verified {dateTime(payment.verifiedAt)}</small>
                          )}
                          {payment.claimedAt && !payment.verifiedAt && (
                            <small>Claimed {dateTime(payment.claimedAt)}</small>
                          )}
                        </td>

                        <td>
                          <div className="ap-row-actions">
                            {hasHistory && (
                              <button
                                type="button"
                                className="ap-history-button"
                                onClick={() =>
                                  setExpandedHistory(
                                    historyIsOpen ? null : payment.id,
                                  )
                                }
                              >
                                <History size={13} />
                                {historyIsOpen ? 'Hide' : 'History'}
                              </button>
                            )}

                            {canRefund(payment) && (
                              <button
                                type="button"
                                className="ap-refund-button"
                                onClick={() => openRefundModal(payment)}
                              >
                                <RotateCcw size={13} />
                                Refund
                              </button>
                            )}

                            {!hasHistory && !canRefund(payment) && (
                              <span className="ap-no-refund">—</span>
                            )}
                          </div>
                        </td>
                      </tr>

                      {historyIsOpen && (
                        <tr className="ap-history-row">
                          <td colSpan={8}>
                            <div className="ap-history-panel">
                              <h4>Refund history</h4>

                              <div className="ap-history-summary">
                                <span>
                                  Original payment:{' '}
                                  <strong>
                                    {money(payment.amountKobo, payment.currency)}
                                  </strong>
                                </span>
                                <span>
                                  Total refunded:{' '}
                                  <strong>
                                    {money(refunded, payment.currency)}
                                  </strong>
                                </span>
                                <span>
                                  Remaining:{' '}
                                  <strong>
                                    {money(remaining, payment.currency)}
                                  </strong>
                                </span>
                              </div>

                              {(payment.refunds ?? [])
                                .slice()
                                .sort(
                                  (a, b) =>
                                    new Date(b.processedAt).getTime() -
                                    new Date(a.processedAt).getTime(),
                                )
                                .map((refund) => (
                                  <div className="ap-refund-entry" key={refund.id}>
                                    <div>
                                      <strong>
                                        {money(refund.amountKobo, payment.currency)}
                                      </strong>
                                      <span>{dateTime(refund.processedAt)}</span>
                                    </div>

                                    <div>
                                      <strong>Reason</strong>
                                      <span>{refund.reason}</span>
                                      {refund.externalReference && (
                                        <small>
                                          External reference: {refund.externalReference}
                                        </small>
                                      )}
                                    </div>

                                    <div>
                                      <strong>Processed by</strong>
                                      <span>
                                        {refund.processedByName} (
                                        {refund.processedByRole})
                                      </span>
                                    </div>
                                  </div>
                                ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="ap-pagination">
          <span>
            Showing {payments.length ? (page - 1) * pagination.pageSize + 1 : 0}
            {' '}–{' '}
            {(page - 1) * pagination.pageSize + payments.length}
            {' '}of {pagination.total}
          </span>

          <div>
            <button
              disabled={page <= 1 || loading}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              aria-label="Previous page"
            >
              <ChevronLeft size={17} />
            </button>
            <strong>{page} / {Math.max(1, pagination.totalPages)}</strong>
            <button
              disabled={
                page >= Math.max(1, pagination.totalPages) || loading
              }
              onClick={() => setPage((current) => current + 1)}
              aria-label="Next page"
            >
              <ChevronRight size={17} />
            </button>
          </div>
        </div>
      </div>

      {selectedPayment && (
        <div
          className="ap-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeRefundModal();
          }}
        >
          <section
            className="ap-refund-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ap-refund-title"
          >
            <div className="ap-modal-heading">
              <div>
                <span className="ap-modal-eyebrow">PAYMENT MANAGEMENT</span>
                <h2 id="ap-refund-title">Record a refund</h2>
              </div>
              <button
                type="button"
                aria-label="Close refund form"
                onClick={closeRefundModal}
                disabled={submittingRefund}
              >
                <X size={18} />
              </button>
            </div>

            <div className="ap-refund-payment-info">
              <span>Payment reference</span>
              <strong>
                {selectedPayment.providerReference ||
                  selectedPayment.customerReference ||
                  selectedPayment.id}
              </strong>

              <span>Customer</span>
              <strong>
                {selectedPayment.order?.customerName ?? 'Unlinked payment'}
              </strong>

              <span>Original payment amount</span>
              <strong>
                {money(
                  selectedPayment.amountKobo,
                  selectedPayment.currency,
                )}
              </strong>

              <span className="ap-refund-balance">
                Maximum refundable balance:{' '}
                {money(
                  remainingAmount(selectedPayment),
                  selectedPayment.currency,
                )}
              </span>
            </div>

            <div className="ap-refund-warning">
              <AlertCircle size={15} />
              This form records a refund that has already been returned to the
              customer outside this application. It does not initiate a bank
              transfer or send money.
            </div>

            <form className="ap-refund-form" onSubmit={submitRefund}>
              <label>
                Refund amount (NGN)
                <input
                  type="number"
                  min="0.01"
                  max={(remainingAmount(selectedPayment) / 100).toFixed(2)}
                  step="0.01"
                  value={refundAmount}
                  onChange={(event) => setRefundAmount(event.target.value)}
                  placeholder="Enter amount in naira"
                  required
                  disabled={submittingRefund}
                />
              </label>

              <label>
                Reason for refund
                <textarea
                  value={refundReason}
                  onChange={(event) => setRefundReason(event.target.value)}
                  placeholder="Explain why this refund was issued..."
                  rows={3}
                  minLength={3}
                  maxLength={500}
                  required
                  disabled={submittingRefund}
                />
              </label>

              <label>
                External transaction reference <span>(optional)</span>
                <input
                  type="text"
                  value={externalReference}
                  onChange={(event) => setExternalReference(event.target.value)}
                  placeholder="Bank transfer or transaction reference"
                  maxLength={120}
                  disabled={submittingRefund}
                />
              </label>

              {refundError && (
                <div className="ap-error ap-modal-error" role="alert">
                  {refundError}
                </div>
              )}

              <div className="ap-refund-modal-actions">
                <button
                  type="button"
                  className="ap-cancel-button"
                  onClick={closeRefundModal}
                  disabled={submittingRefund}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="ap-confirm-refund-button"
                  disabled={submittingRefund}
                >
                  {submittingRefund ? (
                    <>
                      <RefreshCw size={14} />
                      Recording...
                    </>
                  ) : (
                    <>
                      <RotateCcw size={14} />
                      Record refund
                    </>
                  )}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}