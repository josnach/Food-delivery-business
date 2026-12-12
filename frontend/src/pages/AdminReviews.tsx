
import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock3,
  RefreshCw,
  Star,
  X,
} from 'lucide-react';
import './admin-reviews.css';

const API_URL =
  import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

type ReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
type ReviewFilter = ReviewStatus | 'ALL';

type Review = {
  id: string;
  rating: number;
  comment: string;
  status: ReviewStatus;
  createdAt: string;
  updatedAt: string;
  productName: string;
  variant: string | null;
  orderNumber: string;
};

type Props = {
  token: string;
};

const FILTERS: { value: ReviewFilter; label: string }[] = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'ALL', label: 'All reviews' },
];

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '—';

  return new Intl.DateTimeFormat('en-NG', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos',
  }).format(date);
}

function getErrorMessage(body: any, fallback: string) {
  return body?.error?.message ?? body?.message ?? fallback;
}

function RatingStars({ rating }: { rating: number }) {
  return (
    <div className="admin-review-stars" aria-label={`${rating} out of 5 stars`}>
      {Array.from({ length: 5 }, (_, index) => (
        <Star
          key={index}
          size={17}
          fill={index < rating ? 'currentColor' : 'none'}
          aria-hidden="true"
        />
      ))}
      <span>{rating}/5</span>
    </div>
  );
}

export default function AdminReviews({ token }: Props) {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [filter, setFilter] = useState<ReviewFilter>('PENDING');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadReviews = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const response = await fetch(
        `${API_URL}/admin/reviews?status=${filter}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      const body = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          getErrorMessage(body, 'Unable to load customer reviews.'),
        );
      }

      setReviews(body?.data ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load customer reviews.',
      );
    } finally {
      setLoading(false);
    }
  }, [filter, token]);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  async function updateReview(
    reviewId: string,
    status: 'APPROVED' | 'REJECTED',
  ) {
    setBusyId(reviewId);
    setError('');
    setNotice('');

    try {
      const response = await fetch(
        `${API_URL}/admin/reviews/${encodeURIComponent(reviewId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ status }),
        },
      );

      const body = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          getErrorMessage(body, 'Unable to update this review.'),
        );
      }

      setNotice(
        status === 'APPROVED'
          ? 'Review approved and published successfully.'
          : 'Review rejected successfully.',
      );

      await loadReviews();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to update this review.',
      );
    } finally {
      setBusyId(null);
    }
  }



  return (
    <section className="admin-reviews-page">
      <div className="admin-reviews-heading">
        <div>
          <span className="eyebrow">CUSTOMER FEEDBACK</span>
          <h2>Customer reviews</h2>
          <p>
            Review customer feedback and decide which reviews appear on
            the public website.
          </p>
        </div>

        <button
          type="button"
          className="admin-reviews-refresh"
          onClick={() => void loadReviews()}
          disabled={loading}
        >
          <RefreshCw size={16} />
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      <div className="admin-reviews-toolbar">
        <div className="admin-reviews-filters" aria-label="Filter reviews">
          {FILTERS.map((item) => (
            <button
              key={item.value}
              type="button"
              className={filter === item.value ? 'selected' : ''}
              onClick={() => setFilter(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <span className="admin-reviews-count">
          {loading
            ? 'Loading reviews...'
            : `${reviews.length} review${reviews.length === 1 ? '' : 's'} shown`}
        </span>
      </div>

      {error && (
        <div className="admin-reviews-alert error">
          <AlertCircle size={17} />
          <span>{error}</span>
          <button type="button" onClick={() => void loadReviews()}>
            Try again
          </button>
        </div>
      )}

      {notice && (
        <div className="admin-reviews-alert success">
          <Check size={17} />
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss">
            <X size={16} />
          </button>
        </div>
      )}

      {!loading && !error && reviews.length === 0 && (
        <div className="admin-reviews-empty">
          <Star size={28} />
          <h3>No reviews found</h3>
          <p>
            {filter === 'PENDING'
              ? 'There are no customer reviews awaiting approval.'
              : 'No reviews match this filter yet.'}
          </p>
        </div>
      )}

      <div className="admin-reviews-list">
        {reviews.map((review) => (
          <article className="admin-review-card" key={review.id}>
            <div className="admin-review-card-top">
              <div>
                <span className="admin-review-product">
                  {review.productName}
                </span>
                {review.variant && (
                  <span className="admin-review-variant">
                    {review.variant}
                  </span>
                )}
              </div>

              <span className={`admin-review-status ${review.status.toLowerCase()}`}>
                {review.status === 'PENDING' && <Clock3 size={13} />}
                {review.status === 'APPROVED' && <Check size={13} />}
                {review.status === 'REJECTED' && <X size={13} />}
                {review.status}
              </span>
            </div>

            <RatingStars rating={review.rating} />

            <p className="admin-review-comment">{review.comment}</p>

            <div className="admin-review-meta">
              <span>Order: {review.orderNumber}</span>
              <span>{formatDate(review.createdAt)}</span>
            </div>

            {review.status === 'PENDING' && (
              <div className="admin-review-actions">
                <button
                  type="button"
                  className="admin-review-approve"
                  onClick={() => void updateReview(review.id, 'APPROVED')}
                  disabled={busyId !== null}
                >
                  <Check size={15} />
                  {busyId === review.id ? 'Updating...' : 'Approve & publish'}
                </button>

                <button
                  type="button"
                  className="admin-review-reject"
                  onClick={() => void updateReview(review.id, 'REJECTED')}
                  disabled={busyId !== null}
                >
                  <X size={15} />
                  Reject
                </button>
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
