import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  MessageCircle,
  RefreshCw,
  Save,
  Settings2,
  Store,
} from 'lucide-react';
import './admin-settings.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

type BusinessSettings = {
  id: number;
  acceptingOrders: boolean;
  closedMessage: string | null;
  whatsappNumber: string | null;
  bankName: string | null;
  accountName: string | null;
  accountNumber: string | null;
  updatedAt: string;
};

type SettingsForm = {
  acceptingOrders: boolean;
  closedMessage: string;
  whatsappNumber: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
};

type ApiErrorBody = {
  error?: {
    message?: string;
  };
};

type AdminSettingsProps = {
  token: string;
};

const emptyForm: SettingsForm = {
  acceptingOrders: true,
  closedMessage: '',
  whatsappNumber: '',
  bankName: '',
  accountName: '',
  accountNumber: '',
};

async function settingsRequest<T>(
  path: string,
  token: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });

  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    const errorBody = body as ApiErrorBody;
    throw new Error(
      errorBody.error?.message || 'The settings request could not be completed.',
    );
  }

  return body as T;
}

function toForm(settings: BusinessSettings): SettingsForm {
  return {
    acceptingOrders: settings.acceptingOrders,
    closedMessage: settings.closedMessage ?? '',
    whatsappNumber: settings.whatsappNumber ?? '',
    bankName: settings.bankName ?? '',
    accountName: settings.accountName ?? '',
    accountNumber: settings.accountNumber ?? '',
  };
}

export default function AdminSettings({ token }: AdminSettingsProps) {
  const [form, setForm] = useState<SettingsForm>(emptyForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [lastUpdated, setLastUpdated] = useState('');

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError('');
    setNotice('');

    try {
      const result = await settingsRequest<{ data: BusinessSettings }>(
        '/admin/settings',
        token,
      );

      setForm(toForm(result.data));
      setLastUpdated(result.data.updatedAt);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load business settings.',
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  function updateField<K extends keyof SettingsForm>(
    field: K,
    value: SettingsForm[K],
  ) {
    setForm((current) => ({ ...current, [field]: value }));
    setNotice('');
  }

  async function saveSettings(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setNotice('');

    const accountNumber = form.accountNumber.trim();

    if (accountNumber && !/^\d{10}$/.test(accountNumber)) {
      setError('The bank account number must contain exactly 10 digits.');
      return;
    }

    setSaving(true);

    try {
      const result = await settingsRequest<{ data: BusinessSettings }>(
        '/admin/settings',
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({
            acceptingOrders: form.acceptingOrders,
            closedMessage: form.closedMessage.trim() || null,
            whatsappNumber: form.whatsappNumber.trim() || null,
            bankName: form.bankName.trim() || null,
            accountName: form.accountName.trim() || null,
            accountNumber: accountNumber || null,
          }),
        },
      );

      setForm(toForm(result.data));
      setLastUpdated(result.data.updatedAt);
      setNotice('Business settings saved successfully.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save business settings.',
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <section className="admin-settings-page">
        <div className="admin-settings-loading">
          <RefreshCw size={19} className="admin-settings-spin" />
          <span>Loading business settings...</span>
        </div>
      </section>
    );
  }

  return (
    <section className="admin-settings-page">
      <div className="admin-settings-intro">
        <div>
          <span className="admin-settings-eyebrow">BUSINESS CONFIGURATION</span>
          <h2>Manage business settings</h2>
          <p>
            Control when customers can place orders and maintain the contact
            and bank details used by your business.
          </p>
        </div>

        <button
          type="button"
          className="admin-settings-refresh"
          onClick={() => void loadSettings()}
          disabled={saving}
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="admin-settings-alert admin-settings-alert-error" role="alert">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="admin-settings-alert admin-settings-alert-success" role="status">
          <CheckCircle2 size={18} />
          <span>{notice}</span>
        </div>
      )}

      <form onSubmit={saveSettings} className="admin-settings-form">
        <section className="admin-settings-card">
          <div className="admin-settings-card-heading">
            <span className="admin-settings-icon">
              <Store size={19} />
            </span>
            <div>
              <h3>Order availability</h3>
              <p>Control whether customers can place new orders.</p>
            </div>
          </div>

          <div className="admin-settings-toggle-row">
            <div>
              <strong>Accepting online orders</strong>
              <p>
                {form.acceptingOrders
                  ? 'Your online ordering service is currently open.'
                  : 'Your online ordering service is currently paused.'}
              </p>
            </div>

            <label className="admin-settings-switch">
              <input
                type="checkbox"
                checked={form.acceptingOrders}
                onChange={(event) =>
                  updateField('acceptingOrders', event.target.checked)
                }
                aria-label="Accept online orders"
              />
              <span className="admin-settings-switch-track" />
            </label>
          </div>

          <div className="admin-settings-status">
            <span
              className={
                form.acceptingOrders
                  ? 'admin-settings-status-dot is-open'
                  : 'admin-settings-status-dot is-closed'
              }
            />
            {form.acceptingOrders ? 'Open for orders' : 'Not accepting orders'}
          </div>

          {!form.acceptingOrders && (
            <label className="admin-settings-field admin-settings-closed-message">
              Message displayed to customers
              <textarea
                value={form.closedMessage}
                onChange={(event) =>
                  updateField('closedMessage', event.target.value)
                }
                maxLength={300}
                rows={3}
                placeholder="e.g. We are temporarily not accepting orders. Please check back soon."
              />
              <small>{form.closedMessage.length}/300 characters</small>
            </label>
          )}
        </section>

        <section className="admin-settings-card">
          <div className="admin-settings-card-heading">
            <span className="admin-settings-icon">
              <MessageCircle size={19} />
            </span>
            <div>
              <h3>WhatsApp contact</h3>
              <p>Set the business WhatsApp number customers can contact.</p>
            </div>
          </div>

          <label className="admin-settings-field">
            Business WhatsApp number
            <input
              type="tel"
              value={form.whatsappNumber}
              onChange={(event) =>
                updateField('whatsappNumber', event.target.value)
              }
              maxLength={30}
              placeholder="e.g. 2348012345678"
            />
            <small>
              Include the country code. This number is used for customer
              contact links.
            </small>
          </label>
        </section>

        <section className="admin-settings-card">
          <div className="admin-settings-card-heading">
            <span className="admin-settings-icon">
              <CreditCard size={19} />
            </span>
            <div>
              <h3>Bank transfer details</h3>
              <p>
                Maintain the bank account information used for transfer
                payments.
              </p>
            </div>
          </div>

          <div className="admin-settings-fields-grid">
            <label className="admin-settings-field">
              Bank name
              <input
                type="text"
                value={form.bankName}
                onChange={(event) => updateField('bankName', event.target.value)}
                maxLength={120}
                placeholder="e.g. Access Bank"
              />
            </label>

            <label className="admin-settings-field">
              Account name
              <input
                type="text"
                value={form.accountName}
                onChange={(event) =>
                  updateField('accountName', event.target.value)
                }
                maxLength={120}
                placeholder="Name registered on the account"
              />
            </label>

            <label className="admin-settings-field admin-settings-field-full">
              Account number
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={form.accountNumber}
                onChange={(event) =>
                  updateField(
                    'accountNumber',
                    event.target.value.replace(/\D/g, '').slice(0, 10),
                  )
                }
                maxLength={10}
                placeholder="10-digit account number"
              />
              <small>
                Enter exactly 10 digits. Leave blank if bank transfer details
                are not configured.
              </small>
            </label>
          </div>
        </section>

        <div className="admin-settings-save-row">
          {lastUpdated && (
            <span className="admin-settings-updated">
              Last saved: {new Date(lastUpdated).toLocaleString('en-NG')}
            </span>
          )}

          <button
            type="submit"
            className="admin-settings-save-button"
            disabled={saving}
          >
            {saving ? (
              <RefreshCw size={17} className="admin-settings-spin" />
            ) : (
              <Save size={17} />
            )}
            {saving ? 'Saving settings...' : 'Save settings'}
          </button>
        </div>
      </form>

      <div className="admin-settings-footnote">
        <Settings2 size={16} />
        <span>
          These settings are shared across the VEE'S TASTE business platform.
          Bank account details are available only through the protected
          administration endpoint.
        </span>
      </div>
    </section>
  );
}