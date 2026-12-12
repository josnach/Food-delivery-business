import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  LoaderCircle,
  Package,
  RefreshCw,
    Share2,
  Star,
  Truck,
} from 'lucide-react';
import './ordering.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';
const REFRESH_INTERVAL = 15_000;

const SAVED_ORDERS_STORAGE_KEY = 'vees-taste-saved-orders';

type SavedTrackedOrder = {
  token: string;
  orderNumber: string;
  savedAt: string;
};

function rememberTrackedOrder(
  token: string,
  orderNumber: string,
): SavedTrackedOrder[] {
  try {
    const saved = localStorage.getItem(SAVED_ORDERS_STORAGE_KEY);
    const parsed: unknown = saved ? JSON.parse(saved) : [];

    const previous: SavedTrackedOrder[] = Array.isArray(parsed)
      ? parsed.filter(
          (item): item is SavedTrackedOrder =>
            Boolean(
              item &&
              typeof item.token === 'string' &&
              typeof item.orderNumber === 'string',
            ),
        )
      : [];

    const updated: SavedTrackedOrder[] = [
      {
        token,
        orderNumber,
        savedAt: new Date().toISOString(),
      },
      ...previous.filter((item) => item.token !== token),
    ].slice(0, 10);

    localStorage.setItem(
      SAVED_ORDERS_STORAGE_KEY,
      JSON.stringify(updated),
    );

    return updated;
  } catch {
    return [];
  }
}

type TrackedOrder = {
  orderNumber: string;
  status: string;
  paymentMethod: string | null;
  paymentStatus: string;
  deliveryMethod: string;
  deliveryAddress: string | null;
  deliveryAreaName: string | null;
  deliveryFeeStatus: string;
  subtotalKobo: number;
  deliveryFeeKobo: number;
  totalKobo: number;
  requestedFor: string | null;
  createdAt: string;
  items: {
    id: string;
    name: string;
    variant: string | null;
    quantity: number;
    unitPriceKobo: number;
    lineTotalKobo: number;
    review: {
      rating: number;
      comment: string;
      status: 'PENDING' | 'APPROVED' | 'REJECTED';
      createdAt: string;
    } | null;
  }[];
  statusHistory: {
    status: string;
    note: string | null;
    changedAt: string;
  }[];
  delivery: {
    status: string;
    deliveredAt: string | null;
  } | null;
  bankDetails: {
    bankName: string | null;
    accountName: string | null;
    accountNumber: string | null;
    paymentReference: string;
  } | null;
  whatsappNumber: string | null;
};

const ORDER_STEPS = [
  { status: 'RECEIVED', label: 'Order received', description: 'We have received your order.' },
  { status: 'CONFIRMED', label: 'Order confirmed', description: 'Your order has been confirmed.' },
  { status: 'PREPARING', label: 'Being prepared', description: 'Our kitchen is preparing your food.' },
  { status: 'READY', label: 'Ready', description: 'Your order is ready.' },
];

function money(kobo: number) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(kobo / 100);
}

function readable(value: string) {
  return value
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatDate(value: string) {
  return new Date(value).toLocaleString('en-NG', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function OrderTrackingPage() {
  const { token } = useParams<{ token: string }>();

  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [paymentReference, setPaymentReference] = useState('');
  const [claiming, setClaiming] = useState(false);
    const [claimMessage, setClaimMessage] = useState('');
    const [linkMessage, setLinkMessage] = useState('');
    const [linkCopied, setLinkCopied] = useState(false);
    const [reviewDrafts, setReviewDrafts] = useState<
  Record<string, { rating: number; comment: string }>
>({});
const [reviewSubmittingId, setReviewSubmittingId] = useState<string | null>(null);
const [reviewErrors, setReviewErrors] = useState<Record<string, string>>({});

  const loadOrder = useCallback(async (silent = false) => {
    if (!token) {
      setError('We could not find this order.');
      setLoading(false);
      return;
    }

    if (silent) {
      setRefreshing(true);
    }

    try {
      const response = await fetch(
        `${API_URL}/orders/track/${encodeURIComponent(token)}`,
      );
      const body = await response.json();

      if (!response.ok) {
        throw new Error(body?.error?.message || 'We could not find this order.');
      }
     setOrder(body.data);

rememberTrackedOrder(
  token,
  body.data.orderNumber,
);

setError('');
      setRefreshError('');
      setLastUpdated(new Date());
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to load this order.';

    if (silent) {
  setRefreshError('Unable to refresh right now. We will try again shortly.');
} else {
  setError(message);
}
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
 }, [token]);

  useEffect(() => {
    void loadOrder();

    const interval = window.setInterval(() => {
      void loadOrder(true);
    }, REFRESH_INTERVAL);

    return () => window.clearInterval(interval);
  }, [loadOrder]);
    function getTrackingUrl() {
  if (!token) return '';

  return `${window.location.origin}/order/track/${encodeURIComponent(token)}`;
}

async function copyTrackingLink() {
  const url = getTrackingUrl();

  if (!url) return;

  try {
    await navigator.clipboard.writeText(url);

    setLinkCopied(true);
    setLinkMessage('Your tracking link has been copied. Save it for later.');

    window.setTimeout(() => {
      setLinkCopied(false);
    }, 3000);
  } catch {
    setLinkMessage(
      'Unable to copy automatically. Please copy the page address from your browser.',
    );
  }
}

async function shareTrackingLink() {
  const url = getTrackingUrl();

  if (!url) return;

  try {
    if (navigator.share) {
      await navigator.share({
        title: `VEE'S TASTE order ${order?.orderNumber ?? ''}`,
        text: 'Use this private link to follow your VEE’S TASTE order.',
        url,
      });
    } else {
      await copyTrackingLink();
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return;
    }

    setLinkMessage('Unable to share the link. Please use Copy tracking link.');
  }
}

  async function reportPayment() {
    if (!token) return;

    setClaiming(true);
    setClaimMessage('');
    setError('');

    try {
      const response = await fetch(
        `${API_URL}/orders/track/${encodeURIComponent(token)}/payment-claim`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerReference: paymentReference || null,
          }),
        },
      );

      const body = await response.json();

      if (!response.ok) {
        throw new Error(body?.error?.message || 'Unable to report your payment.');
      }

      setClaimMessage(
        body.message || 'Thank you. We will confirm your payment shortly.',
      );

      await loadOrder(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to report your payment.',
      );
    } finally {
      setClaiming(false);
    }
  }

  if (loading) {
    return (
      <main className="vt-track-page">
        <div className="vt-track-card vt-track-centered" role="status" aria-live="polite" aria-atomic="true">
          <LoaderCircle className="vt-spin" size={30} />
          <p>Loading your order...</p>
        </div>
      </main>
    );
  }

  if (error && !order) {
    return (
      <main className="vt-track-page">
        <div className="vt-track-card vt-track-centered">
          <Package size={38} />
          <h1>Order not found</h1>
          <p role="alert">{error}</p>
          <Link className="vt-button vt-button-gold" to="/">
            Return to VEE'S TASTE
          </Link>
        </div>
      </main>
    );
  }

  if (!order) return null;


  const cancelled = order.status === 'CANCELLED';
  const paid = order.paymentStatus === 'SUCCESS';
  const feePending = order.deliveryFeeStatus === 'PENDING';

  const steps = [
    ...(order.status === 'AWAITING_FEE'
      ? [{
          status: 'AWAITING_FEE',
          label: 'Delivery fee confirmation',
          description: 'Our team is confirming your delivery fee.',
        }]
      : []),
    ...(order.status === 'PENDING_PAYMENT'
      ? [{
          status: 'PENDING_PAYMENT',
          label: 'Awaiting payment',
          description: 'Please complete your payment so we can process your order.',
        }]
      : []),
    ...ORDER_STEPS,
    ...(order.deliveryMethod === 'DELIVERY'
      ? [{
          status: 'OUT_FOR_DELIVERY',
          label: 'Out for delivery',
          description: 'Your order is on its way.',
        }]
      : []),
    {
      status: 'COMPLETED',
      label: order.deliveryMethod === 'PICKUP' ? 'Picked up' : 'Delivered',
      description: 'Your order has been completed.',
    },
  ];

  const currentStepIndex = steps.findIndex(
    (step) => step.status === order.status,
  );

    const history = [...(order.statusHistory ?? [])].reverse();

  const statusMessage = (() => {
    if (cancelled) {
      return {
        title: 'This order has been cancelled',
        message: 'Please contact our team if you need help with this order.',
      };
    }

    if (feePending) {
      return {
        title: 'Delivery fee confirmation in progress',
        message: 'Our team is confirming your delivery fee. Your final order total and bank transfer payment instructions will be available once this is confirmed.',
      };
    }

    if (order.status === 'PENDING_PAYMENT') {
      return {
        title: 'Your order is awaiting payment',
        message: 'Please review the payment instructions below. We will begin processing your order after payment is confirmed.',
      };
    }

    if (order.paymentStatus === 'AWAITING_CONFIRMATION') {
      return {
        title: 'Payment verification in progress',
        message: 'We have received your payment notification. Our team is checking the transfer and will update your order once it is verified.',
      };
    }

    if (order.status === 'COMPLETED') {
      return {
        title: 'Your order is complete',
        message: 'Thank you for choosing VEE’S TASTE. We hope you enjoyed your meal!',
      };
    }

    if (order.status === 'OUT_FOR_DELIVERY') {
      return {
        title: 'Your order is on its way',
        message: 'Your order has been dispatched. Please keep your phone available so the rider can reach you.',
      };
    }

    if (order.status === 'READY') {
      return {
        title: order.deliveryMethod === 'PICKUP'
          ? 'Your order is ready for collection'
          : 'Your order is ready',
        message: order.deliveryMethod === 'PICKUP'
          ? 'You can now arrange to collect your order.'
          : 'Your order is ready and will be dispatched when delivery arrangements are complete.',
      };
    }

    if (order.status === 'PREPARING') {
      return {
        title: 'Your food is being prepared',
        message: 'Our kitchen team is preparing your order with care.',
      };
    }

    if (order.status === 'CONFIRMED') {
      return {
        title: 'Your order is confirmed',
        message: 'We have confirmed your order and will begin preparing it shortly.',
      };
    }

    return {
      title: 'We have received your order',
      message: 'Your order is in our system. Our team will review it and update its progress here.',
    };
  })();


      async function submitReview(orderItemId: string) {
    if (!token) return;

    const draft = reviewDrafts[orderItemId] ?? {
      rating: 0,
      comment: '',
    };

    if (draft.rating < 1 || draft.rating > 5) {
      setReviewErrors((current) => ({
        ...current,
        [orderItemId]: 'Please select a star rating.',
      }));
      return;
    }

    if (draft.comment.trim().length < 5) {
      setReviewErrors((current) => ({
        ...current,
        [orderItemId]: 'Please enter at least 5 characters.',
      }));
      return;
    }

    setReviewSubmittingId(orderItemId);

    setReviewErrors((current) => ({
      ...current,
      [orderItemId]: '',
    }));

    try {
      const response = await fetch(
        `${API_URL}/orders/track/${encodeURIComponent(token)}/reviews`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            orderItemId,
            rating: draft.rating,
            comment: draft.comment.trim(),
          }),
        },
      );

      const body = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          body?.message ||
          body?.error?.message ||
          'Unable to submit your review. Please try again.',
        );
      }

      await loadOrder();
    } catch (error) {
      setReviewErrors((current) => ({
        ...current,
        [orderItemId]:
          error instanceof Error
            ? error.message
            : 'Something went wrong. Please try again.',
      }));
    } finally {
      setReviewSubmittingId(null);
    }
  }

  return (
    <main className="vt-track-page">
      <div className="vt-track-brand">
        <Link to="/">
          <span className="vt-brand-name">Vee's <em>Taste</em></span>
          <span className="vt-brand-tagline">
            Delicious taste you can trust always
          </span>
        </Link>
      </div>

      <section className="vt-track-card">
        <div className="vt-track-success-icon">
          {cancelled ? <Package size={30} /> : <CheckCircle2 size={32} />}
        </div>

        <span className="vt-eyebrow">YOUR ORDER</span>

        <h1>
          {cancelled
            ? 'This order was cancelled'
            : 'Thank you for your order!'}
        </h1>

        <p className="vt-track-intro">
  {cancelled
    ? 'Please contact our team if you need assistance.'
    : 'You can safely close this page and return later using your saved tracking link. Your order progress will continue to update.'}
</p>

        <div className="vt-order-number">
          <span>ORDER NUMBER</span>
          <strong>{order.orderNumber}</strong>
              </div>
              <div className="vt-track-link-panel">
  <div className="vt-track-link-heading">
    <strong>Keep your order tracking link</strong>
    <small>
      Save this private link so you can return to your order whenever you want.
    </small>
  </div>

  <div className="vt-track-link-actions">
    <button
      type="button"
      className="vt-button vt-button-gold"
      onClick={() => void copyTrackingLink()}
    >
      {linkCopied ? <Check size={16} /> : <Copy size={16} />}
      {linkCopied ? 'Link copied' : 'Copy tracking link'}
    </button>

    <button
      type="button"
      className="vt-button vt-button-outline"
      onClick={() => void shareTrackingLink()}
    >
      <Share2 size={16} />
      Share link
    </button>
  </div>

  {linkMessage && (
    <p className="vt-track-link-message" role="status">
      {linkMessage}
    </p>
  )}
</div>

        <div className="vt-track-status">
          <div>
            <span>Order status</span>
            <strong>{readable(order.status)}</strong>
          </div>
          <div>
            <span>Payment status</span>
            <strong>{readable(order.paymentStatus)}</strong>
          </div>
              </div>

        <div className={`vt-track-message${cancelled ? ' is-cancelled' : ''}`} role="status" aria-live="polite" aria-atomic="true">
          <strong>{statusMessage.title}</strong>
          <p>{statusMessage.message}</p>
        </div>


        <div className="vt-track-refresh">
          <span>
            {lastUpdated
              ? `Last updated ${lastUpdated.toLocaleTimeString('en-NG')}`
              : 'Checking for updates...'}
          </span>
          <button
            type="button"
            onClick={() => void loadOrder(true)}
            disabled={refreshing}
            aria-label="Refresh order status"
          >
            <RefreshCw size={15} className={refreshing ? 'vt-spin' : ''} />
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>

        {refreshError && (
          <div className="vt-alert vt-alert-warning" role="status" aria-live="polite">{refreshError}</div>
              )}


{!cancelled && (
  <div className="vt-track-section">
    <h2><Clock3 size={18} /> Order progress</h2>

    <div className="vt-progress-list">
      {steps.map((step, index) => {
        const completed =
          currentStepIndex >= 0 && index < currentStepIndex;
        const current = index === currentStepIndex;

        return (
          <div
            className={[
              'vt-progress-step',
              completed ? 'is-complete' : '',
              current ? 'is-current' : '',
            ].filter(Boolean).join(' ')}
            key={step.status}
          >
            <div className="vt-progress-marker">
              {completed ? <Check size={15} /> : index + 1}
            </div>

            <div className="vt-progress-copy">
              <strong>{step.label}</strong>
              <small>{step.description}</small>
            </div>
          </div>
        );
      })}
    </div>
  </div>
)}


        {!cancelled && (

<div className="vt-track-section">
  <h2><Package size={18} /> Items ordered</h2>

{order.items.map((item) => {
    const draft = reviewDrafts[item.id] ?? {
      rating: 0,
      comment: '',
    };

    return (
      <div className="vt-track-item-wrapper" key={item.id}>
        <div className="vt-track-item">
          <div>
            <strong>{item.name}</strong>
            {item.variant && <small>{item.variant}</small>}
            <small>
              Qty: {item.quantity} {'×'} {money(item.unitPriceKobo)}
            </small>
          </div>
          <b>{money(item.lineTotalKobo)}</b>
        </div>

        {order.status === 'COMPLETED' && (
          <div className="vt-customer-review">
            {item.review ? (
              <div className="vt-review-status">
                <div className="vt-review-stars">
                  {Array.from({ length: 5 }, (_, starIndex) => (
                    <Star
                      key={starIndex}
                      size={17}
                      fill={starIndex < item.review!.rating ? 'currentColor' : 'none'}
                    />
                  ))}
                </div>

                <strong>
                  {item.review.status === 'PENDING'
                    ? 'Review submitted — awaiting approval'
                    : item.review.status === 'APPROVED'
                      ? 'Your review has been published'
                      : 'Your review was not approved'}
                </strong>

                <p>{item.review.comment}</p>
              </div>
            ) : (
              <div className="vt-review-form">
                <h3>Rate this item</h3>
                <p>How did you enjoy this item?</p>

                <div className="vt-review-stars" aria-label="Select a rating">
                  {Array.from({ length: 5 }, (_, starIndex) => {
                    const rating = starIndex + 1;

                    return (
                      <button
                        key={rating}
                        type="button"
                        className={
                          rating <= draft.rating
                            ? 'vt-review-star active'
                            : 'vt-review-star'
                        }
                        onClick={() =>
                          setReviewDrafts((current) => ({
                            ...current,
                            [item.id]: {
                              ...draft,
                              rating,
                            },
                          }))
                        }
                        aria-label={`${rating} star${rating > 1 ? 's' : ''}`}
                        aria-pressed={draft.rating === rating}
                      >
                        <Star
                          size={23}
                          fill={rating <= draft.rating ? 'currentColor' : 'none'}
                        />
                      </button>
                    );
                  })}
                </div>

                <textarea
                  className="vt-review-input"
                  value={draft.comment}
                  onChange={(event) =>
                    setReviewDrafts((current) => ({
                      ...current,
                      [item.id]: {
                        ...draft,
                        comment: event.target.value.slice(0, 1000),
                      },
                    }))
                  }
                  placeholder="Tell us what you thought about this item..."
                  rows={3}
                  maxLength={1000}
                />

                <small>{draft.comment.length}/1000 characters</small>

                {reviewErrors[item.id] && (
                  <p className="vt-review-error">
                    {reviewErrors[item.id]}
                  </p>
                )}

                <button
                  type="button"
                  className="vt-button vt-button-gold vt-review-submit"
                  onClick={() => void submitReview(item.id)}
                  disabled={reviewSubmittingId === item.id}
                >
                  {reviewSubmittingId === item.id
                    ? 'Submitting review...'
                    : 'Submit review'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  })}
</div>

        )}

        {history.length > 0 && (
          <div className="vt-track-section">
            <h2><Clock3 size={18} /> Update history</h2>

            <div className="vt-history-list">
              {history.map((entry, index) => (
                <div className="vt-history-item" key={`${entry.status}-${entry.changedAt}-${index}`}>
                  <div>
                    <strong>{readable(entry.status)}</strong>
                    {entry.note && <p>{entry.note}</p>}
                    <small>{formatDate(entry.changedAt)}</small>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}


        <div className="vt-track-section vt-track-fulfilment">
          <h2><Truck size={18} /> Fulfilment</h2>

          <div className="vt-track-detail">
            <span>Method</span>
            <strong>
              {order.deliveryMethod === 'PICKUP' ? 'Pickup' : 'Delivery'}
            </strong>
          </div>

          {order.deliveryMethod === 'DELIVERY' && (
            <>
              <div className="vt-track-detail">
                <span>Area</span>
                <strong>{order.deliveryAreaName || 'To be confirmed'}</strong>
              </div>

              {order.deliveryAddress && (
                <div className="vt-track-detail">
                  <span>Address</span>
                  <strong>{order.deliveryAddress}</strong>
                </div>
              )}
            </>
          )}

          {order.requestedFor && (
            <div className="vt-track-detail">
              <span>Requested for</span>
              <strong>{formatDate(order.requestedFor)}</strong>
            </div>
          )}


          {order.delivery?.status && (
            <div className="vt-track-detail">
              <span>Delivery status</span>
              <strong>{readable(order.delivery.status)}</strong>
            </div>
          )}


          {order.delivery?.deliveredAt && (
            <div className="vt-track-detail">
              <span>Delivered at</span>
              <strong>{formatDate(order.delivery.deliveredAt)}</strong>
            </div>
          )}
        </div>

        <div className="vt-track-section vt-track-summary">
          <h2><Clock3 size={18} /> Order summary</h2>

          <div className="vt-track-detail">
            <span>Items subtotal</span>
            <strong>{money(order.subtotalKobo)}</strong>
          </div>

          <div className="vt-track-detail">
            <span>Delivery fee</span>
            <strong>
              {feePending
                ? 'Awaiting confirmation'
                : money(order.deliveryFeeKobo)}
            </strong>
          </div>

          <div className="vt-track-total">
            <span>{feePending ? 'Current amount (items only)' : 'Total'}</span>
            <strong>{money(order.totalKobo)}</strong>
          </div>

          {feePending && (
            <p className="vt-fee-note">
              Our team will confirm your delivery fee. Please wait for the
              final total before making a bank transfer.
            </p>
          )}
        </div>

        {order.paymentMethod === 'BANK_TRANSFER' && !paid && !cancelled && (
          <div className="vt-payment-panel">
            <h2>Bank transfer</h2>

            {order.bankDetails ? (
              <>
                <p>
                  Use the details below to make your transfer. Your payment
                  will be verified by our team.
                </p>

                <div className="vt-bank-details">
                  <div>
                    <span>Bank</span>
                    <strong>{order.bankDetails.bankName || 'To be confirmed'}</strong>
                  </div>
                  <div>
                    <span>Account name</span>
                    <strong>{order.bankDetails.accountName || 'To be confirmed'}</strong>
                  </div>
                  <div>
                    <span>Account number</span>
                    <strong>{order.bankDetails.accountNumber || 'To be confirmed'}</strong>
                  </div>
                  <div>
                    <span>Payment reference</span>
                    <strong>{order.bankDetails.paymentReference}</strong>
                  </div>
                </div>

                {order.paymentStatus !== 'AWAITING_CONFIRMATION' ? (
                  <>
                    <label className="vt-payment-reference">
                      Transfer reference (optional)
                      <input
                        value={paymentReference}
                        onChange={(event) => setPaymentReference(event.target.value)}
                        placeholder="Your bank transaction reference"
                        maxLength={120}
                      />
                    </label>

                    <button
                      type="button"
                      className="vt-button vt-button-gold"
                      onClick={reportPayment}
                      disabled={claiming || feePending}
                    >
                      {claiming ? 'Submitting...' : "I've made the transfer"}
                    </button>

                    {feePending && (
                      <small>
                        Payment reporting will be available once the delivery
                        fee is confirmed.
                      </small>
                    )}
                  </>
                ) : (
                  <p className="vt-payment-pending">
                    Your payment has been reported and is awaiting verification.
                  </p>
                )}
              </>
            ) : (
              <p>
                {feePending
                  ? 'Bank details will be shown after your delivery fee has been confirmed.'
                  : 'Bank transfer details have not yet been configured. Please contact our team.'}
              </p>
            )}
          </div>
        )}

        {paid && (
          <div className="vt-payment-pending">
            Payment confirmed. Thank you!
          </div>
        )}

        {claimMessage && (
          <div className="vt-payment-pending">{claimMessage}</div>
        )}

        {error && <div className="vt-alert vt-alert-error" role="alert">{error}</div>}

       {order.whatsappNumber && (
  <a
    className="vt-button vt-track-contact"
    href={`https://wa.me/${order.whatsappNumber.replace(/\D/g, '')}`}
    target="_blank"
    rel="noopener noreferrer"
    aria-label="Contact Vee's Taste on WhatsApp"
  >
    Contact us on WhatsApp
  </a>
)}

        <Link className="vt-track-home" to="/">
          Continue browsing VEE'S TASTE
        </Link>
      </section>

      <p className="vt-track-footnote">
        Please keep this private tracking link for your records.
      </p>
    </main>
  );
}
