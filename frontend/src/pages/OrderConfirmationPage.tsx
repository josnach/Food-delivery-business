import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, PackageCheck } from 'lucide-react';
import './ordering.css';

const SAVED_ORDERS_STORAGE_KEY = 'vees-taste-saved-orders';

type SavedTrackedOrder = {
  token: string;
  orderNumber: string;
  savedAt: string;
};

export function OrderConfirmationPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token')?.trim() ?? '';

  const [savedOrder] = useState<SavedTrackedOrder | null>(() => {
    if (!token) return null;

    try {
      const saved = localStorage.getItem(SAVED_ORDERS_STORAGE_KEY);
      const parsed: unknown = saved ? JSON.parse(saved) : [];

      if (!Array.isArray(parsed)) return null;

      return (
        parsed.find(
          (item): item is SavedTrackedOrder =>
            Boolean(
              item &&
              typeof item.token === 'string' &&
              item.token === token &&
              typeof item.orderNumber === 'string',
            ),
        ) ?? null
      );
    } catch {
      return null;
    }
  });

  const trackingUrl = token
    ? `/order/track/${encodeURIComponent(token)}`
    : null;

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

      <section className="vt-track-card vt-confirmation-card">
        <div className="vt-track-success-icon">
          <CheckCircle2 size={34} />
        </div>

        <span className="vt-eyebrow">ORDER CONFIRMED</span>

        <h1>Thank you for choosing VEE'S TASTE!</h1>

        <p className="vt-track-intro">
          Your order has been placed successfully. Our team will take it
          from here, and you can follow its progress using your private
          tracking link.
        </p>

        {savedOrder ? (
          <>
            <div className="vt-order-number">
              <span>YOUR ORDER NUMBER</span>
              <strong>{savedOrder.orderNumber}</strong>
            </div>

            <div className="vt-confirmation-note" role="status">
              <PackageCheck size={21} />
              <p>
                Keep your order number handy. You can return to your
                tracking page at any time to check for updates.
              </p>
            </div>

            {trackingUrl && (
              <div className="vt-confirmation-actions">
                <Link
                  className="vt-button vt-button-gold"
                  to={trackingUrl}
                >
                  Track my order
                  <ArrowRight size={17} />
                </Link>

                <Link
                  className="vt-button vt-button-outline"
                  to="/"
                >
                  Continue shopping
                </Link>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="vt-confirmation-note" role="status">
              <PackageCheck size={21} />
              <p>
                Your order confirmation could not be restored from this
                browser session. If you saved your tracking link, use it
                to view your order.
              </p>
            </div>

            <div className="vt-confirmation-actions">
              {trackingUrl && (
                <Link
                  className="vt-button vt-button-gold"
                  to={trackingUrl}
                >
                  Open order tracking
                  <ArrowRight size={17} />
                </Link>
              )}

              <Link
                className="vt-button vt-button-outline"
                to="/account"
              >
                Go to my account
              </Link>

              <Link
                className="vt-button vt-button-outline"
                to="/"
              >
                Return to home
              </Link>
            </div>
          </>
        )}
      </section>
    </main>
  );
}