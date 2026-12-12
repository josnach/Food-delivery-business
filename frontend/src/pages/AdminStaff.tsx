
import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import './admin-staff.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

type StaffRole =
  | 'MANAGER'
  | 'ORDER_MANAGER'
  | 'KITCHEN'
  | 'DISPATCH'
  | 'CATERING'
  | 'FINANCE';

type StaffStatus = 'ACTIVE' | 'SUSPENDED';

type StaffMember = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  role: StaffRole;
  status: StaffStatus;
  createdAt: string;
  updatedAt?: string;
};

type ApiErrorBody = {
  error?: {
    message?: string;
  };
};

const ROLE_LABELS: Record<StaffRole, string> = {
  MANAGER: 'Manager',
  ORDER_MANAGER: 'Order Manager',
  KITCHEN: 'Kitchen',
  DISPATCH: 'Dispatch',
  CATERING: 'Catering',
  FINANCE: 'Finance',
};

async function staffRequest<T>(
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
      errorBody.error?.message || 'The request could not be completed.',
    );
  }

  return body as T;
}

type AdminStaffProps = {
  token: string;
};

export default function AdminStaff({ token }: AdminStaffProps) {
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<StaffRole>('ORDER_MANAGER');

  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [temporaryPasswordTitle, setTemporaryPasswordTitle] = useState('');

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const loadStaff = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const result = await staffRequest<{ data: StaffMember[] }>(
        '/admin/staff',
        token,
      );

      setStaff(result.data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load staff accounts.',
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

  async function createStaff(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');

    try {
      const result = await staffRequest<{
        data: {
          staff: StaffMember;
          temporaryPassword: string;
        };
        message: string;
      }>('/admin/staff', token, {
        method: 'POST',
        body: JSON.stringify({
          firstName,
          lastName,
          email,
          phone: phone.trim() || null,
          role,
        }),
      });

      setStaff((current) =>
        [...current, result.data.staff].sort((a, b) =>
          `${a.firstName} ${a.lastName}`.localeCompare(
            `${b.firstName} ${b.lastName}`,
          ),
        ),
      );

      setTemporaryPassword(result.data.temporaryPassword);
      setTemporaryPasswordTitle(
        `Temporary password for ${result.data.staff.firstName} ${result.data.staff.lastName}`,
      );

      setFirstName('');
      setLastName('');
      setEmail('');
      setPhone('');
      setRole('ORDER_MANAGER');
      setFormOpen(false);
      setNotice('Staff account created successfully.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to create staff account.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(
    member: StaffMember,
    nextStatus: StaffStatus,
  ) {
    const action =
      nextStatus === 'SUSPENDED' ? 'suspend' : 'reactivate';

    if (
      !window.confirm(
        `Are you sure you want to ${action} ${member.firstName} ${member.lastName}'s account?`,
      )
    ) {
      return;
    }

    setError('');
    setNotice('');

    try {
      const result = await staffRequest<{ data: StaffMember; message: string }>(
        `/admin/staff/${member.id}/status`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        },
      );

      setStaff((current) =>
        current.map((item) =>
          item.id === member.id ? result.data : item,
        ),
      );

      setNotice(result.message);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update staff status.',
      );
    }
  }

  async function resetPassword(member: StaffMember) {
    if (
      !window.confirm(
        `Reset the password for ${member.firstName} ${member.lastName}? Their current session will be revoked.`,
      )
    ) {
      return;
    }

    setError('');
    setNotice('');

    try {
      const result = await staffRequest<{
        data: { temporaryPassword: string };
        message: string;
      }>(`/admin/staff/${member.id}/reset-password`, token, {
        method: 'POST',
      });

      setTemporaryPassword(result.data.temporaryPassword);
      setTemporaryPasswordTitle(
        `New temporary password for ${member.firstName} ${member.lastName}`,
      );
      setNotice(result.message);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to reset password.',
      );
    }
  }

  async function copyTemporaryPassword() {
    try {
      await navigator.clipboard.writeText(temporaryPassword);
      setNotice('Temporary password copied.');
    } catch {
      setError('Unable to copy automatically. Select and copy the password.');
    }
  }

  const filteredStaff = staff.filter((member) => {
    const term = search.trim().toLowerCase();

    const matchesSearch =
      !term ||
      `${member.firstName} ${member.lastName}`.toLowerCase().includes(term) ||
      member.email.toLowerCase().includes(term) ||
      (member.phone ?? '').toLowerCase().includes(term);

    const matchesRole =
      roleFilter === 'ALL' || member.role === roleFilter;

    const matchesStatus =
      statusFilter === 'ALL' || member.status === statusFilter;

    return matchesSearch && matchesRole && matchesStatus;
  });

  const activeCount = staff.filter(
    (member) => member.status === 'ACTIVE',
  ).length;

  const suspendedCount = staff.filter(
    (member) => member.status === 'SUSPENDED',
  ).length;

  return (
    <div className="staff-management">
      <section className="staff-summary-grid">
        <article className="staff-summary-card">
          <Users size={20} />
          <span>Total staff</span>
          <strong>{staff.length}</strong>
        </article>

        <article className="staff-summary-card">
          <UserCheck size={20} />
          <span>Active accounts</span>
          <strong>{activeCount}</strong>
        </article>

        <article className="staff-summary-card">
          <UserMinus size={20} />
          <span>Suspended accounts</span>
          <strong>{suspendedCount}</strong>
        </article>
      </section>

      {error && (
        <div className="admin-alert admin-alert-error">
          <AlertCircle size={17} />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="admin-alert admin-alert-success">
          <Check size={17} />
          <span>{notice}</span>
        </div>
      )}

      <section className="admin-panel staff-panel">
        <div className="staff-heading">
          <div>
            <span className="eyebrow">ACCESS CONTROL</span>
            <h2>Staff accounts</h2>
            <p>Create staff accounts and manage their system access.</p>
          </div>

          <div className="staff-heading-actions">
            <button
              type="button"
              className="admin-secondary-button"
              onClick={() => void loadStaff()}
              disabled={loading}
            >
              <RefreshCw size={15} />
              Refresh
            </button>

            <button
              type="button"
              className="admin-primary-button"
              onClick={() => setFormOpen((value) => !value)}
            >
              <Plus size={16} />
              Add staff
            </button>
          </div>
        </div>

        {formOpen && (
          <form className="staff-create-form" onSubmit={createStaff}>
            <h3>Create staff account</h3>

            <div className="staff-form-grid">
              <label>
                First name
                <input
                  value={firstName}
                  onChange={(event) => setFirstName(event.target.value)}
                  required
                  maxLength={100}
                />
              </label>

              <label>
                Last name
                <input
                  value={lastName}
                  onChange={(event) => setLastName(event.target.value)}
                  required
                  maxLength={100}
                />
              </label>

              <label>
                Work email
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  maxLength={180}
                />
              </label>

              <label>
                Phone number
                <input
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  maxLength={30}
                />
              </label>

              <label className="staff-role-field">
                Access role
                <select
                  value={role}
                  onChange={(event) =>
                    setRole(event.target.value as StaffRole)
                  }
                >
                  {Object.entries(ROLE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <p className="staff-form-hint">
              A secure temporary password will be generated automatically.
              Copy it after creating the account and share it with the staff
              member securely.
            </p>

            <div className="staff-form-actions">
              <button
                type="button"
                className="admin-secondary-button"
                onClick={() => setFormOpen(false)}
              >
                Cancel
              </button>

              <button
                type="submit"
                className="admin-primary-button"
                disabled={saving}
              >
                <Plus size={15} />
                {saving ? 'Creating account...' : 'Create account'}
              </button>
            </div>
          </form>
        )}

        <div className="staff-filters">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search staff by name, email or phone..."
          />

          <select
            value={roleFilter}
            onChange={(event) => setRoleFilter(event.target.value)}
          >
            <option value="ALL">All roles</option>
            {Object.entries(ROLE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="ALL">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="SUSPENDED">Suspended</option>
          </select>
        </div>

        {loading ? (
          <div className="admin-empty">Loading staff accounts...</div>
        ) : filteredStaff.length === 0 ? (
          <div className="admin-empty">
            <Users size={30} />
            <b>{staff.length ? 'No matching staff' : 'No staff accounts yet'}</b>
            <p>
              {staff.length
                ? 'Try changing your search or filters.'
                : 'Create your first staff account to get started.'}
            </p>
          </div>
        ) : (
          <div className="staff-table-wrap">
            <table className="staff-table">
              <thead>
                <tr>
                  <th>Staff member</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {filteredStaff.map((member) => (
                  <tr key={member.id}>
                    <td>
                      <strong>
                        {member.firstName} {member.lastName}
                      </strong>
                      <span>{member.email}</span>
                      {member.phone && <small>{member.phone}</small>}
                    </td>

                    <td>
                      <span className="staff-role-badge">
                        {ROLE_LABELS[member.role]}
                      </span>
                    </td>

                    <td>
                      <span
                        className={`staff-status-badge ${member.status.toLowerCase()}`}
                      >
                        {member.status === 'ACTIVE' ? 'Active' : 'Suspended'}
                      </span>
                    </td>

                    <td>
                      {new Date(member.createdAt).toLocaleDateString(
                        'en-NG',
                        {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        },
                      )}
                    </td>

                    <td>
                      <div className="staff-row-actions">
                        <button
                          type="button"
                          title="Reset password"
                          onClick={() => void resetPassword(member)}
                        >
                          <KeyRound size={16} />
                          Reset
                        </button>

                        {member.status === 'ACTIVE' ? (
                          <button
                            type="button"
                            className="staff-danger-action"
                            onClick={() =>
                              void updateStatus(member, 'SUSPENDED')
                            }
                          >
                            <UserMinus size={16} />
                            Suspend
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              void updateStatus(member, 'ACTIVE')
                            }
                          >
                            <ShieldCheck size={16} />
                            Reactivate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {temporaryPassword && (
        <div className="admin-modal-backdrop">
          <section className="admin-product-modal staff-password-modal">
            <header className="admin-modal-heading">
              <div>
                <span className="eyebrow">SECURITY</span>
                <h2>Temporary password</h2>
              </div>
            </header>

            <div className="staff-password-content">
              <div className="staff-password-icon">
                <KeyRound size={24} />
              </div>

              <h3>{temporaryPasswordTitle}</h3>

              <p>
                This password is displayed only now. Copy it and share it
                securely with the staff member. A password reset will be
                required if it is lost.
              </p>

              <div className="staff-password-value">
                <code>{temporaryPassword}</code>
                <button
                  type="button"
                  onClick={() => void copyTemporaryPassword()}
                  aria-label="Copy temporary password"
                >
                  <Copy size={17} />
                </button>
              </div>

              <button
                type="button"
                className="admin-primary-button"
                onClick={() => setTemporaryPassword('')}
              >
                Done
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
