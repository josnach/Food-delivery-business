import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  LoaderCircle,
  LockKeyhole,
  Mail,
  MailWarning,
  Phone,
  UserRound,
} from 'lucide-react';
import './customer-auth.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';
const CUSTOMER_TOKEN_KEY = 'vees_taste_customer_token';
const CHECKOUT_INTENT_KEY = 'vees-taste-checkout-intent';

type CustomerProfile = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  emailVerifiedAt?: string | null;
  customer: {
    id: string;
    fullName: string;
    addresses: Array<{
      id: string;
      label?: string | null;
      addressLine: string;
      area: string;
      city: string;
      state: string;
      instructions?: string | null;
      isDefault: boolean;
    }>;
  };
};

type ApiError = {
  error?: {
    code?: string;
    message?: string;
  };
  data?: {
    message?: string;
    token?: string;
    user?: {
      id: string;
      email: string;
      firstName: string;
      lastName: string;
    };
  };
};

type AccountMode = 'login' | 'register';
type CustomerOrder = {
  id: string;
  orderNumber: string;
  publicToken: string;
  status: string;
  paymentStatus: string;
  subtotalKobo: number;
  discountKobo: number;
  deliveryFeeKobo: number | null;
  deliveryFeeStatus: string;
  totalKobo: number;
  deliveryMethod: string;
  deliveryAddress: string | null;
  deliveryAreaName: string | null;
  requestedFor: string | null;
  createdAt: string;
  items: Array<{
    id: string;
    productNameSnapshot: string;
    variantSnapshot: string | null;
    quantity: number;
    unitPriceKobo: number;
    lineTotalKobo: number;
  }>;
};

async function postRequest(
  path: string,
  payload: unknown,
  token?: string,
): Promise<ApiError> {
  const response = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });

  const result = (await response.json().catch(() => ({}))) as ApiError;

  if (!response.ok) {
    const error = new Error(
      result.error?.message || 'Unable to complete your request.',
    );
    Object.assign(error, { code: result.error?.code });
    throw error;
  }

  return result;
}

async function addressRequest(
  path: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  token: string,
  payload?: unknown,
): Promise<void> {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(payload ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });

  const result = (await response.json().catch(() => ({}))) as ApiError;

  if (!response.ok) {
    throw new Error(
      result.error?.message || 'Unable to update your saved address.',
    );
  }
}
async function loadCustomerProfile(token: string): Promise<CustomerProfile> {
  const response = await fetch(`${API_URL}/customer/auth/me`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const result = (await response.json().catch(() => ({}))) as {
    data?: CustomerProfile;
    error?: { message?: string };
  };

  if (!response.ok || !result.data) {
    throw new Error(
      result.error?.message || 'Your account session has expired.',
    );
  }

  return result.data;
}
async function loadCustomerOrders(token: string): Promise<CustomerOrder[]> {
  const response = await fetch(`${API_URL}/customer/auth/orders`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const result = (await response.json().catch(() => ({}))) as {
    data?: CustomerOrder[];
    error?: { message?: string };
  };

  if (!response.ok) {
    throw new Error(
      result.error?.message || 'Unable to load your orders.',
    );
  }

  return result.data ?? [];
}

function formatOrderMoney(kobo: number) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(kobo / 100);
}

function formatOrderStatus(status: string) {
  return status
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function getOrderStatusClass(status: string) {
  switch (status) {
    case 'COMPLETED':
      return 'success';
    case 'CANCELLED':
      return 'danger';
    case 'PENDING_PAYMENT':
    case 'AWAITING_FEE':
      return 'warning';
    case 'RECEIVED':
    case 'CONFIRMED':
    case 'PREPARING':
    case 'READY':
    case 'OUT_FOR_DELIVERY':
      return 'progress';
    default:
      return 'neutral';
  }
}

function getPaymentStatusClass(status: string) {
  switch (status) {
    case 'SUCCESS':
      return 'success';
    case 'FAILED':
    case 'REFUNDED':
      return 'danger';
    case 'PENDING':
    case 'AWAITING_CONFIRMATION':
    case 'PARTIALLY_REFUNDED':
      return 'warning';
    default:
      return 'neutral';
  }
}

export function CustomerAccountPage() {
  const navigate = useNavigate();

  const [mode, setMode] = useState<AccountMode>('login');
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
const [loadingOrders, setLoadingOrders] = useState(false);
const [ordersError, setOrdersError] = useState('');
const [ordersReloadKey, setOrdersReloadKey] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [verificationPending, setVerificationPending] = useState(false);
  const [verificationEmail, setVerificationEmail] = useState('');
  const emptyAddressForm = {
    label: '',
    addressLine: '',
    area: '',
    city: '',
    state: '',
    instructions: '',
    isDefault: false,
  };

  const [addressForm, setAddressForm] = useState(emptyAddressForm);
  const [addressFormOpen, setAddressFormOpen] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [savingAddress, setSavingAddress] = useState(false);
  const [addressError, setAddressError] = useState('');
  const [addressMessage, setAddressMessage] = useState('');

  const [profileEditorOpen, setProfileEditorOpen] = useState(false);
  const [profileForm, setProfileForm] = useState({
    firstName: '',
    lastName: '',
    phone: '',
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [profileMessage, setProfileMessage] = useState('');

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [changePasswordError, setChangePasswordError] = useState('');
  const [changePasswordMessage, setChangePasswordMessage] = useState('');

  useEffect(() => {
    let active = true;

    async function checkSession() {
      try {
        const token = localStorage.getItem(CUSTOMER_TOKEN_KEY);

        if (!token) return;

        const customer = await loadCustomerProfile(token);

        if (active) {
          setProfile(customer);
        }
      } catch {
        localStorage.removeItem(CUSTOMER_TOKEN_KEY);
      } finally {
        if (active) {
          setCheckingSession(false);
        }
      }
    }

    void checkSession();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
  if (!profile) {
    setOrders([]);
    return;
  }

  let active = true;

  async function fetchOrders() {
    const token = localStorage.getItem(CUSTOMER_TOKEN_KEY);

    if (!token) {
      setOrders([]);
      return;
    }

    setLoadingOrders(true);
    setOrdersError('');

    try {
      const customerOrders = await loadCustomerOrders(token);

      if (active) {
        setOrders(customerOrders);
      }
    } catch (requestError) {
      if (active) {
        setOrdersError(
          requestError instanceof Error
            ? requestError.message
            : 'Unable to load your orders.',
        );
      }
    } finally {
      if (active) {
        setLoadingOrders(false);
      }
    }
  }

  void fetchOrders();

  return () => {
    active = false;
  };
}, [profile, ordersReloadKey]);

  function switchMode(nextMode: AccountMode) {
    setMode(nextMode);
    setError('');
    setMessage('');
    setVerificationPending(false);
    setPassword('');
  }

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');

    if (password.length < 8) {
      setError('Your password must contain at least 8 characters.');
      return;
    }

    setLoading(true);

    try {
      await postRequest('/customer/auth/register', {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim() || null,
        password,
      });

      setVerificationEmail(email.trim().toLowerCase());
      setVerificationPending(true);
      setMessage(
        'If this email can be registered, verification instructions will be sent to it. Please check your inbox and spam folder.',
      );
      setPassword('');
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'We could not create your account. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);

    try {
      const result = await postRequest('/customer/auth/login', {
        email: email.trim().toLowerCase(),
        password,
      });

      const token = result.data?.token;

      if (!token) {
        throw new Error('The sign-in response was incomplete. Please try again.');
      }

      localStorage.setItem(CUSTOMER_TOKEN_KEY, token);

      const customer = await loadCustomerProfile(token);
           setProfile(customer);
      setPassword('');
      setVerificationPending(false);

      if (localStorage.getItem(CHECKOUT_INTENT_KEY) === 'true') {
        navigate('/');
        return;
      }
    } catch (requestError) {
      const authError = requestError as Error & { code?: string };

      if (authError.code === 'EMAIL_NOT_VERIFIED') {
        setVerificationEmail(email.trim().toLowerCase());
        setVerificationPending(true);
      }

      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to sign in. Please try again.',
      );
      localStorage.removeItem(CUSTOMER_TOKEN_KEY);
    } finally {
      setLoading(false);
    }
  }

  async function handleResendVerification() {
    setError('');
    setMessage('');
    setLoading(true);

    try {
      const result = await postRequest(
        '/customer/auth/resend-verification',
        { email: verificationEmail },
      );

      setMessage(
        result.data?.message ||
          'If an unverified account exists, a new verification email will be sent.',
      );
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to request another verification email.',
      );
    } finally {
      setLoading(false);
    }
  }

  function openNewAddressForm() {
    setEditingAddressId(null);
    setAddressForm({
      ...emptyAddressForm,
      isDefault: profile?.customer.addresses.length === 0,
    });
    setAddressError('');
    setAddressMessage('');
    setAddressFormOpen(true);
  }

  function openEditAddressForm(address: CustomerProfile['customer']['addresses'][number]) {
    setEditingAddressId(address.id);
    setAddressForm({
      label: address.label || '',
      addressLine: address.addressLine,
      area: address.area,
      city: address.city,
      state: address.state,
      instructions: address.instructions || '',
      isDefault: address.isDefault,
    });
    setAddressError('');
    setAddressMessage('');
    setAddressFormOpen(true);
  }

  function openProfileEditor() {
    if (!profile) return;

    setProfileForm({
      firstName: profile.firstName,
      lastName: profile.lastName,
      phone: profile.phone || '',
    });
    setProfileError('');
    setProfileMessage('');
    setProfileEditorOpen(true);
  }

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileError('');
    setProfileMessage('');

    const token = localStorage.getItem(CUSTOMER_TOKEN_KEY);

    if (!token) {
      setProfileError('Your session has expired. Please sign in again.');
      return;
    }

    const first = profileForm.firstName.trim();
    const last = profileForm.lastName.trim();
    const phoneValue = profileForm.phone.trim();

    if (first.length < 2 || last.length < 2) {
      setProfileError('First name and last name must each contain at least 2 characters.');
      return;
    }

    if (phoneValue.length > 0 && phoneValue.length < 7) {
      setProfileError('Please enter a valid phone number, or leave it blank.');
      return;
    }

    setSavingProfile(true);

    try {
      await addressRequest(
        '/customer/auth/me',
        'PATCH',
        token,
        {
          firstName: first,
          lastName: last,
          phone: phoneValue || null,
        },
      );

      await refreshCustomerProfile();
      setProfileEditorOpen(false);
      setProfileMessage('Your profile has been updated successfully.');
    } catch (requestError) {
      setProfileError(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to update your profile. Please try again.',
      );
    } finally {
      setSavingProfile(false);
    }
  }
  async function refreshCustomerProfile() {
    const token = localStorage.getItem(CUSTOMER_TOKEN_KEY);
    if (!token) throw new Error('Please sign in again to manage your addresses.');

    const customer = await loadCustomerProfile(token);
    setProfile(customer);
  }

  async function handleSaveAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAddressError('');
    setAddressMessage('');

    const token = localStorage.getItem(CUSTOMER_TOKEN_KEY);
    if (!token) {
      setAddressError('Your session has expired. Please sign in again.');
      return;
    }

    setSavingAddress(true);

    try {
      const payload = {
        label: addressForm.label.trim() || null,
        addressLine: addressForm.addressLine.trim(),
        area: addressForm.area.trim(),
        city: addressForm.city.trim(),
        state: addressForm.state.trim(),
        instructions: addressForm.instructions.trim() || null,
        isDefault: addressForm.isDefault,
      };

      await addressRequest(
        editingAddressId
          ? `/customer/addresses/${encodeURIComponent(editingAddressId)}`
          : '/customer/addresses',
        editingAddressId ? 'PATCH' : 'POST',
        token,
        payload,
      );

      await refreshCustomerProfile();
      setAddressFormOpen(false);
      setEditingAddressId(null);
      setAddressForm(emptyAddressForm);
      setAddressMessage(
        editingAddressId
          ? 'Your delivery address has been updated.'
          : 'Your delivery address has been saved.',
      );
    } catch (requestError) {
      setAddressError(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to save your address. Please try again.',
      );
    } finally {
      setSavingAddress(false);
    }
  }

  async function handleSetDefaultAddress(addressId: string) {
    const token = localStorage.getItem(CUSTOMER_TOKEN_KEY);
    if (!token) {
      setAddressError('Your session has expired. Please sign in again.');
      return;
    }

    setAddressError('');
    setAddressMessage('');
    setSavingAddress(true);

    try {
      await addressRequest(
        `/customer/addresses/${encodeURIComponent(addressId)}/default`,
        'PATCH',
        token,
      );
      await refreshCustomerProfile();
      setAddressMessage('Your default delivery address has been changed.');
    } catch (requestError) {
      setAddressError(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to change your default address.',
      );
    } finally {
      setSavingAddress(false);
    }
  }

  async function handleDeleteAddress(addressId: string) {
    if (!window.confirm('Are you sure you want to delete this saved address?')) {
      return;
    }

    const token = localStorage.getItem(CUSTOMER_TOKEN_KEY);
    if (!token) {
      setAddressError('Your session has expired. Please sign in again.');
      return;
    }

    setAddressError('');
    setAddressMessage('');
    setSavingAddress(true);

    try {
      await addressRequest(
        `/customer/addresses/${encodeURIComponent(addressId)}`,
        'DELETE',
        token,
      );
      await refreshCustomerProfile();
      setAddressMessage('Your saved address has been deleted.');
    } catch (requestError) {
      setAddressError(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to delete this address.',
      );
    } finally {
      setSavingAddress(false);
    }
  }
  async function handleLogout() {
    const token = localStorage.getItem(CUSTOMER_TOKEN_KEY);

    setLoading(true);

    try {
      if (token) {
        await postRequest('/customer/auth/logout', {}, token);
      }
    } catch {
      // Clear the local session even if the network request fails.
    } finally {
      localStorage.removeItem(CUSTOMER_TOKEN_KEY);
      setProfile(null);
      setVerificationPending(false);
      setMessage('You have signed out of your account.');
      setError('');
      setLoading(false);
      setMode('login');
      navigate('/account');
    }
  }

  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setChangePasswordError('');
    setChangePasswordMessage('');

    if (newPassword.length < 8) {
      setChangePasswordError('Your new password must contain at least 8 characters.');
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setChangePasswordError('Your new passwords do not match.');
      return;
    }

    if (currentPassword === newPassword) {
      setChangePasswordError('Your new password must be different from your current password.');
      return;
    }

    const token = localStorage.getItem(CUSTOMER_TOKEN_KEY);

    if (!token) {
      setChangePasswordError('Your session has expired. Please sign in again.');
      return;
    }

    setChangingPassword(true);

    try {
      const response = await fetch(`${API_URL}/customer/auth/change-password`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          result?.error?.message ||
          result?.message ||
          result?.data?.message ||
          'Unable to change your password. Please try again.',
        );
      }

      localStorage.removeItem(CUSTOMER_TOKEN_KEY);

      setProfile(null);
      setOrders([]);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setChangePasswordError('');
      setChangePasswordMessage(
        'Your password has been changed. Please sign in again with your new password.',
      );
      setMode('login');
      setError('');
      setMessage(
        'Your password has been changed successfully. Please sign in again.',
      );

      navigate('/account');
    } catch (requestError) {
      setChangePasswordError(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to change your password. Please try again.',
      );
    } finally {
      setChangingPassword(false);
    }
  }
  if (checkingSession) {
    return (
      <main className="vt-auth-page">
        <section className="vt-auth-card">
          <div className="vt-auth-status">
            <LoaderCircle
              className="vt-auth-icon vt-auth-icon-loading"
              size={44}
            />
            <h1>Loading your account</h1>
            <p>Please wait while we check your session.</p>
          </div>
        </section>
      </main>
    );
  }

  if (profile) {
    return (
      <main className="vt-auth-page">
        <section className="vt-auth-card vt-account-card">
          <Link to="/" className="vt-auth-brand">
            VEE’S TASTE
          </Link>

          <div className="vt-account-heading">
            <CheckCircle2
              className="vt-auth-icon vt-auth-icon-success"
              size={48}
            />
            <h1>Welcome, {profile.firstName}</h1>
            <p>Your VEE’S TASTE customer account.</p>
          </div>

          <div className="vt-profile-editor-heading">
            <h2>My Profile</h2>
            {!profileEditorOpen && (
              <button
                type="button"
                className="vt-profile-edit-button"
                onClick={openProfileEditor}
              >
                Edit profile
              </button>
            )}
          </div>

          {profileMessage && (
            <p className="vt-profile-message" role="status" aria-live="polite">
              {profileMessage}
            </p>
          )}

          {profileEditorOpen && (
            <form
              className="vt-address-form vt-profile-form"
              onSubmit={handleSaveProfile}
              aria-busy={savingProfile}
            >
              <h3>Edit your details</h3>

              <div className="vt-address-form-grid">
                <label>
                  First name
                  <input
                    type="text"
                    autoComplete="given-name"
                    value={profileForm.firstName}
                    onChange={(event) =>
                      setProfileForm((current) => ({
                        ...current,
                        firstName: event.target.value,
                      }))
                    }
                    required
                    minLength={2}
                    maxLength={80}
                  />
                </label>

                <label>
                  Last name
                  <input
                    type="text"
                    autoComplete="family-name"
                    value={profileForm.lastName}
                    onChange={(event) =>
                      setProfileForm((current) => ({
                        ...current,
                        lastName: event.target.value,
                      }))
                    }
                    required
                    minLength={2}
                    maxLength={80}
                  />
                </label>
              </div>

              <label>
                Phone number
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={profileForm.phone}
                  onChange={(event) =>
                    setProfileForm((current) => ({
                      ...current,
                      phone: event.target.value,
                    }))
                  }
                  maxLength={30}
                  placeholder="Enter your phone number"
                />
              </label>

              <label>
                Email address
                <input
                  type="email"
                  value={profile.email}
                  readOnly
                  disabled
                />
                <small>Email address cannot be changed here because it is used for account verification and sign-in.</small>
              </label>

              {profileError && (
                <p className="vt-profile-error" role="alert">
                  {profileError}
                </p>
              )}

              <div className="vt-address-form-actions">
                <button type="submit" disabled={savingProfile}>
                  {savingProfile ? 'Saving...' : 'Save changes'}
                </button>
                <button
                  type="button"
                  className="vt-address-cancel"
                  disabled={savingProfile}
                  onClick={() => {
                    setProfileEditorOpen(false);
                    setProfileError('');
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
          <div className="vt-account-details">
            <div className="vt-account-detail">
              <UserRound size={19} />
              <div>
                <span>Full name</span>
                <strong>{profile.firstName} {profile.lastName}</strong>
              </div>
            </div>

            <div className="vt-account-detail">
              <Mail size={19} />
              <div>
                <span>Email address</span>
                <strong>{profile.email}</strong>
              </div>
            </div>

            <div className="vt-account-detail">
              <Phone size={19} />
              <div>
                <span>Phone number</span>
                <strong>{profile.phone || 'Not provided'}</strong>
              </div>
            </div>
          </div>
          <section className="vt-account-security">
            <div className="vt-profile-editor-heading">
              <h2>Account Security</h2>
            </div>

            <p className="vt-security-description">
              Keep your account secure by updating your password regularly.
            </p>

            {changePasswordMessage && (
              <p className="vt-profile-message" role="status" aria-live="polite">
                {changePasswordMessage}
              </p>
            )}

            <form
              className="vt-address-form vt-password-form"
              onSubmit={handleChangePassword}
              aria-busy={changingPassword}
            >
              <label>
                Current password
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                  maxLength={100}
                />
              </label>

              <label>
                New password
                <input
                  type="password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={100}
                />
                <small>Use at least 8 characters.</small>
              </label>

              <label>
                Confirm new password
                <input
                  type="password"
                  value={confirmNewPassword}
                  onChange={(event) => setConfirmNewPassword(event.target.value)}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={100}
                />
              </label>

              {changePasswordError && (
                <p className="vt-profile-error" role="alert">
                  {changePasswordError}
                </p>
              )}

              <div className="vt-address-form-actions">
                <button type="submit" disabled={changingPassword}>
                  {changingPassword ? 'Updating password...' : 'Update password'}
                </button>
              </div>
            </form>
          </section>
          <div className="vt-account-orders">
  <div className="vt-account-orders-heading">
    <h2>My Orders</h2>
    <span>{orders.length} {orders.length === 1 ? 'order' : 'orders'}</span>
  </div>

  {loadingOrders ? (
    <div className="vt-account-orders-message" role="status" aria-live="polite">
      <LoaderCircle size={19} className="vt-auth-inline-spinner" />
      <span>Loading your orders...</span>
    </div>
  ) : ordersError ? (
    <div className="vt-account-orders-error" role="alert">
      <span>{ordersError}</span>
      <button
        type="button"
        className="vt-account-orders-retry"
        onClick={() => setOrdersReloadKey((current) => current + 1)}
      >
        Try again
      </button>
    </div>
  ) : orders.length === 0 ? (
    <div className="vt-account-orders-empty">
      <p>You haven't placed any orders yet.</p>
      <Link to="/">Explore our menu and place your first order.</Link>
    </div>
  ) : (
    <div className="vt-account-orders-list">
      {orders.map((order) => (
        <article className="vt-account-order" key={order.id}>
          <div className="vt-account-order-top">
            <div>
              <strong>#{order.orderNumber}</strong>
              <span>
                {new Intl.DateTimeFormat('en-NG', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }).format(new Date(order.createdAt))}
              </span>
            </div>

            <span
              className={`vt-account-order-status is-${getOrderStatusClass(order.status)}`}
            >
              {formatOrderStatus(order.status)}
            </span>
          </div>

          <div className="vt-account-order-items">
            {order.items.map((item) => (
              <div key={item.id}>
                <span>
                  {item.quantity} × {item.productNameSnapshot}
                  {item.variantSnapshot ? ` (${item.variantSnapshot})` : ''}
                </span>
                <strong>{formatOrderMoney(item.lineTotalKobo)}</strong>
              </div>
            ))}
          </div>

          <div className="vt-account-order-payment">
            <span>Payment</span>
            <span
              className={`vt-account-payment-status is-${getPaymentStatusClass(order.paymentStatus)}`}
            >
              {formatOrderStatus(order.paymentStatus)}
            </span>
            <strong>{formatOrderMoney(order.totalKobo)}</strong>
          </div>

          <div className="vt-account-order-bottom">
            <span>
              {order.deliveryMethod === 'DELIVERY'
                ? `Delivery${order.deliveryAreaName ? ` · ${order.deliveryAreaName}` : ''}`
                : 'Pickup'}
            </span>

            <Link
              to={`/order/track/${order.publicToken}`}
              className="vt-account-order-track"
            >
              Track order
            </Link>
          </div>
        </article>
      ))}
    </div>
  )}
</div>

          <div className="vt-account-addresses">
            <div className="vt-account-addresses-heading">
              <h2>Saved addresses</h2>
              <button
                type="button"
                className="vt-address-add-button"
                onClick={openNewAddressForm}
                disabled={savingAddress}
              >
                + Add address
              </button>
            </div>

            {addressMessage && (
              <p className="vt-address-success" role="status" aria-live="polite">
                {addressMessage}
              </p>
            )}

            {addressError && (
              <p className="vt-address-error" role="alert" aria-live="assertive">
                {addressError}
              </p>
            )}

            {profile.customer.addresses.length === 0 ? (
              <p>You have not saved a delivery address yet.</p>
            ) : (
              profile.customer.addresses.map((address) => (
                <div className="vt-account-address" key={address.id}>
                  <strong>
                    {address.label || 'Delivery address'}
                    {address.isDefault ? ' · Default' : ''}
                  </strong>
                  <span>{address.addressLine}</span>
                  <span>
                    {address.area}, {address.city}, {address.state}
                  </span>
                  {address.instructions && (
                    <span>Delivery instructions: {address.instructions}</span>
                  )}

                  <div className="vt-address-actions">
                    <button
                      type="button"
                      onClick={() => openEditAddressForm(address)}
                      disabled={savingAddress}
                    >
                      Edit
                    </button>
                    {!address.isDefault && (
                      <button
                        type="button"
                        onClick={() => void handleSetDefaultAddress(address.id)}
                        disabled={savingAddress}
                      >
                        Set as default
                      </button>
                    )}
                    <button
                      type="button"
                      className="vt-address-delete"
                      onClick={() => void handleDeleteAddress(address.id)}
                      disabled={savingAddress}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))
            )}

            {addressFormOpen && (
              <form className="vt-address-form" onSubmit={handleSaveAddress} aria-busy={savingAddress}>
                <h3>{editingAddressId ? 'Edit delivery address' : 'Add delivery address'}</h3>

                <label>
                  Address label (optional)
                  <input
                    type="text"
                    maxLength={60}
                    placeholder="e.g. Home, Office"
                    value={addressForm.label}
                    onChange={(event) =>
                      setAddressForm({ ...addressForm, label: event.target.value })
                    }
                  />
                </label>

                <label>
                  Street address
                  <input
                    type="text"
                    required
                    minLength={5}
                    maxLength={200}
                    placeholder="House number, street name" autoComplete="address-line1"
                    value={addressForm.addressLine}
                    onChange={(event) =>
                      setAddressForm({ ...addressForm, addressLine: event.target.value })
                    }
                  />
                </label>

                <label>
                  Area / Neighbourhood
                  <input
                    type="text"
                    required
                    maxLength={100}
                    placeholder="e.g. Wuse 2"
                    value={addressForm.area}
                    onChange={(event) =>
                      setAddressForm({ ...addressForm, area: event.target.value })
                    }
                  />
                </label>

                <div className="vt-address-form-grid">
                  <label>
                    City
                    <input
                      type="text"
                      required
                      maxLength={80}
                      autoComplete="address-level2"
                      value={addressForm.city}
                      onChange={(event) =>
                        setAddressForm({ ...addressForm, city: event.target.value })
                      }
                    />
                  </label>

                  <label>
                    State
                    <input
                      type="text"
                      required
                      maxLength={80}
                      autoComplete="address-level1"
                      value={addressForm.state}
                      onChange={(event) =>
                        setAddressForm({ ...addressForm, state: event.target.value })
                      }
                    />
                  </label>
                </div>

                <label>
                  Delivery instructions (optional)
                  <textarea
                    rows={3}
                    maxLength={500}
                    placeholder="Landmarks, gate instructions or directions"
                    value={addressForm.instructions}
                    onChange={(event) =>
                      setAddressForm({ ...addressForm, instructions: event.target.value })
                    }
                  />
                </label>

                <label className="vt-address-default-option">
                  <input
                    type="checkbox"
                    checked={addressForm.isDefault}
                    onChange={(event) =>
                      setAddressForm({ ...addressForm, isDefault: event.target.checked })
                    }
                  />
                  Make this my default delivery address
                </label>

                <div className="vt-address-form-actions">
                  <button type="submit" disabled={savingAddress}>
                    {savingAddress ? 'Saving...' : editingAddressId ? 'Save changes' : 'Save address'}
                  </button>
                  <button
                    type="button"
                    className="vt-address-cancel"
                    onClick={() => {
                      setAddressFormOpen(false);
                      setEditingAddressId(null);
                      setAddressForm(emptyAddressForm);
                      setAddressError('');
                    }}
                    disabled={savingAddress}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="vt-account-actions">
            <Link to="/" className="vt-auth-button">
              Continue shopping
            </Link>

            <button
              type="button"
              className="vt-auth-secondary-button"
              onClick={handleLogout}
              disabled={loading}
            >
              {loading ? 'Signing out...' : 'Sign out'}
            </button>
          </div>

          <p className="vt-auth-footer">
            Delicious taste you can trust always.
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="vt-auth-page">
      <section className="vt-auth-card vt-account-card">
        <Link to="/" className="vt-auth-brand">
          VEE’S TASTE
        </Link>

        <div className="vt-account-heading">
          <h1>{verificationPending ? 'Verify your email' : 'Your customer account'}</h1>
          <p>
            {verificationPending
              ? 'One more step before you can sign in.'
              : 'Sign in or create an account to manage your customer details.'}
          </p>
        </div>

        {verificationPending && (
          <div className="vt-verification-notice">
            <MailWarning size={25} />
            <div>
              <strong>Check your email</strong>
              <p>
                We sent verification instructions to{' '}
                <strong>{verificationEmail}</strong>. You must verify your
                email before signing in.
              </p>
              <button
                type="button"
                className="vt-auth-text-button"
                onClick={handleResendVerification}
                disabled={loading}
              >
                {loading ? 'Please wait...' : 'Resend verification email'}
              </button>
            </div>
          </div>
        )}

        {!verificationPending && (
          <div className="vt-account-tabs">
            <button
              type="button"
              className={mode === 'login' ? 'active' : ''}
              onClick={() => switchMode('login')}
            >
              Sign in
            </button>
            <button
              type="button"
              className={mode === 'register' ? 'active' : ''}
              onClick={() => switchMode('register')}
            >
              Create account
            </button>
          </div>
        )}

        {error && <div className="vt-auth-alert vt-auth-alert-error">{error}</div>}
        {message && <div className="vt-auth-alert vt-auth-alert-success">{message}</div>}

        {!verificationPending && (
          <form
            className="vt-account-form"
            onSubmit={mode === 'register' ? handleRegister : handleLogin}
          >
            {mode === 'register' && (
              <>
                <label>
                  First name
                  <input
                    value={firstName}
                    onChange={(event) => setFirstName(event.target.value)}
                    autoComplete="given-name"
                    required
                    minLength={2}
                    maxLength={80}
                  />
                </label>

                <label>
                  Last name
                  <input
                    value={lastName}
                    onChange={(event) => setLastName(event.target.value)}
                    autoComplete="family-name"
                    required
                    minLength={2}
                    maxLength={80}
                  />
                </label>

                <label>
                  Phone number <span className="vt-auth-optional">(optional)</span>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                    autoComplete="tel"
                    maxLength={30}
                  />
                </label>
              </>
            )}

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

            <label>
              Password
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                required
                minLength={mode === 'register' ? 8 : 1}
                maxLength={100}
              />
              {mode === 'register' && (
                <span className="vt-auth-field-hint">
                  Use at least 8 characters.
                </span>
              )}
            </label>

            <button
              type="submit"
              className="vt-auth-button vt-account-submit"
              disabled={loading}
            >
              {loading ? (
                <>
                  <LoaderCircle size={17} className="vt-auth-inline-spinner" />
                  Please wait...
                </>
              ) : mode === 'register' ? (
                'Create customer account'
              ) : (
                <>
                  <LockKeyhole size={17} />
                  Sign in
                </>
              )}
            </button>
          </form>
        )}

        {mode === 'login' && !verificationPending && (
          <div className="vt-forgot-password">
            <Link to="/forgot-password">Forgot your password?</Link>
          </div>
        )}
        {verificationPending && (
          <button
            type="button"
            className="vt-auth-button vt-account-submit"
            onClick={() => {
              setVerificationPending(false);
              setMode('login');
              setError('');
              setMessage('');
            }}
          >
            Return to sign in
          </button>
        )}

        <Link to="/" className="vt-account-back">
          Return to VEE’S TASTE homepage
        </Link>

        <p className="vt-auth-footer">
          Delicious taste you can trust always.
        </p>
      </section>
    </main>
  );
}
