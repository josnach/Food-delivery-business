import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, LoaderCircle, LockKeyhole } from 'lucide-react';
import './customer-auth.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

export function CustomerResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');

    if (!token || !/^[a-f0-9]{64}$/i.test(token)) {
      setError('This password reset link is invalid. Please request a new one.');
      return;
    }

    if (password.length < 8) {
      setError('Your new password must contain at least 8 characters.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Your passwords do not match.');
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(
        `${API_URL}/customer/auth/password-reset/complete`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token, password }),
        },
      );

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          result?.error?.message ||
          result?.message ||
          result?.data?.message ||
          'This reset link may have expired. Please request another one.',
        );
      }

      setSuccess(true);
      setPassword('');
      setConfirmPassword('');
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to reset your password. Please try again.',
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
          {success ? (
            <CheckCircle2 className="vt-auth-icon vt-auth-icon-success" size={44} />
          ) : (
            <LockKeyhole className="vt-auth-icon" size={44} />
          )}

          <h1>{success ? 'Password updated' : 'Create a new password'}</h1>

          <p>
            {success
              ? 'Your password has been changed. You can now sign in using your new password.'
              : 'Choose a new password for your VEE’S TASTE customer account.'}
          </p>
        </div>

        {error && (
          <div className="vt-auth-alert vt-auth-alert-error" role="alert">
            {error}
          </div>
        )}

        {!success && (
          <form className="vt-account-form" onSubmit={handleSubmit}>
            <label>
              New password
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                required
                minLength={8}
                maxLength={100}
              />
              <span className="vt-auth-field-hint">Use at least 8 characters.</span>
            </label>

            <label>
              Confirm new password
              <input
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
                required
                minLength={8}
                maxLength={100}
              />
            </label>

            <button
              type="submit"
              className="vt-auth-button vt-account-submit"
              disabled={loading || !token}
            >
              {loading ? (
                <>
                  <LoaderCircle size={17} className="vt-auth-inline-spinner" />
                  Updating password...
                </>
              ) : (
                'Reset password'
              )}
            </button>
          </form>
        )}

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