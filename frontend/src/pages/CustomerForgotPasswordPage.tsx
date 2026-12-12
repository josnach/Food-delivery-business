import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, LoaderCircle, Mail } from 'lucide-react';
import './customer-auth.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

export function CustomerForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setMessage('');
    setError('');

    try {
      const response = await fetch(
        `${API_URL}/customer/auth/password-reset/request`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email.trim() }),
        },
      );

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          result?.error?.message ||
          result?.message ||
          result?.data?.message ||
          'We could not process your request. Please try again.',
        );
      }

      setMessage(
        result?.data?.message ||
        result?.message ||
        'If an eligible account exists for that email address, password reset instructions will be sent to it. Please check your inbox.',
      );
      setEmail('');
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'We could not process your request. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="vt-auth-page">
      <section className="vt-auth-card vt-account-card">
        <Link to="/" className="vt-auth-brand">
          VEE’S TASTE
        </Link>

        <div className="vt-account-heading">
          <Mail className="vt-auth-icon" size={44} />
          <h1>Forgot your password?</h1>
          <p>
            Enter the email address associated with your customer account.
            If your account is eligible, we will email you a password reset link.
          </p>
        </div>

        {error && (
          <div className="vt-auth-alert vt-auth-alert-error" role="alert">
            {error}
          </div>
        )}

        {message && (
          <div className="vt-auth-alert vt-auth-alert-success" role="status" aria-live="polite">
            {message}
          </div>
        )}

        <form className="vt-account-form" onSubmit={handleSubmit}>
          <label>
            Email address
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
              maxLength={180}
            />
          </label>

          <button
            type="submit"
            className="vt-auth-button vt-account-submit"
            disabled={loading}
          >
            {loading ? (
              <>
                <LoaderCircle size={17} className="vt-auth-inline-spinner" />
                Sending request...
              </>
            ) : (
              'Send password reset link'
            )}
          </button>
        </form>

        <Link to="/account" className="vt-account-back">
          <ArrowLeft size={16} /> Return to sign in
        </Link>

        <p className="vt-auth-footer">
          Delicious taste you can trust always.
        </p>
      </section>
    </main>
  );
}