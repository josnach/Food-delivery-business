import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, LoaderCircle, MailWarning } from 'lucide-react';
import './customer-auth.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

type VerificationResponse = {
  data?: {
    message?: string;
  };
  error?: {
    message?: string;
  };
};

export function CustomerEmailVerificationPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token')?.trim() ?? '';

  const [status, setStatus] = useState<
    'loading' | 'success' | 'error'
  >('loading');

  const [message, setMessage] = useState(
    'Please wait while we verify your email address.',
  );

  const attemptedTokenRef = useRef('');

  useEffect(() => {
    if (!token) {
      setStatus('error');
      setMessage(
        'This verification link is incomplete. Please request a new verification email.',
      );
      return;
    }

    // Prevent duplicate requests when React Strict Mode runs effects twice.
    if (attemptedTokenRef.current === token) {
      return;
    }

    attemptedTokenRef.current = token;

    async function verifyEmail() {
      try {
        const response = await fetch(
          `${API_URL}/customer/auth/verify-email`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ token }),
          },
        );

        const result = (await response
          .json()
          .catch(() => null)) as VerificationResponse | null;

        if (!response.ok) {
          setStatus('error');
          setMessage(
            result?.error?.message ||
              'We could not verify this email address. Please request a new verification email.',
          );
          return;
        }

        setStatus('success');
        setMessage(
          result?.data?.message ||
            'Your email address has been verified successfully.',
        );
      } catch {
        setStatus('error');
        setMessage(
          'We could not connect to the verification service. Please check your connection and try again.',
        );
      }
    }

    void verifyEmail();
  }, [token]);

  return (
    <main className="vt-auth-page">
      <section className="vt-auth-card">
        <Link to="/" className="vt-auth-brand">
          VEE’S TASTE
        </Link>

        {status === 'loading' && (
          <div className="vt-auth-status">
            <LoaderCircle
              className="vt-auth-icon vt-auth-icon-loading"
              size={48}
            />
            <h1>Verifying your email</h1>
            <p>{message}</p>
          </div>
        )}

        {status === 'success' && (
          <div className="vt-auth-status">
            <CheckCircle2
              className="vt-auth-icon vt-auth-icon-success"
              size={52}
            />
            <h1>Email verified successfully!</h1>
            <p>{message}</p>
            <Link to="/" className="vt-auth-button">
              Continue to VEE’S TASTE
            </Link>
          </div>
        )}

        {status === 'error' && (
          <div className="vt-auth-status">
            <MailWarning
              className="vt-auth-icon vt-auth-icon-error"
              size={52}
            />
            <h1>Verification unsuccessful</h1>
            <p>{message}</p>
            <Link to="/" className="vt-auth-button">
              Return to homepage
            </Link>
          </div>
        )}

        <p className="vt-auth-footer">
          Delicious taste you can trust always.
        </p>
      </section>
    </main>
  );
}