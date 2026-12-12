
import { FormEvent, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Check,
  ChefHat,
  CalendarDays,
  CircleAlert,
  CreditCard,
  Edit3,
  Eye,
  EyeOff,
  LayoutDashboard,
  LogOut,
  Package,
  Plus,
  Save,
  Search,
  Settings2,
  ShoppingBag,
  Trash2,
  Users,
  Truck,
  X,
  Bell,
  Star,
    Tag,
} from 'lucide-react';
import { ProductImageUpload } from '../components/ProductImageUpload';
import { AdminOrders } from './AdminOrders';
import { AdminCustomers } from './AdminCustomers';
import AdminFollowUps from './AdminFollowUps';
import AdminPayments from './AdminPayments';
import AdminReports from './AdminReports';
import AdminDelivery from './AdminDelivery';
import AdminKitchen from './AdminKitchen';
import AdminPickups from './AdminPickups';
import AdminCatering from './AdminCatering';
import AdminStaff from './AdminStaff';
import AdminSettings from './AdminSettings';
import './admin-overview.css';
import AdminNotifications from './AdminNotifications';
import AdminReviews from './AdminReviews';
import AdminPromotions from './AdminPromotions';
import AdminActivityLog from './AdminActivityLog';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';
const TOKEN_KEY = 'vees_taste_admin_token';

type Category = {
  id: string;
  name: string;
  slug: string;
  imageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
  _count?: { products: number };
};

type Variant = {
  id?: string;
  name: string;
  description: string;
  quantityValue: string;
  quantityUnit: string;
  priceNaira: string;
  isActive: boolean;
  sortOrder: number;
};

type Product = {
  id: string;
  categoryId: string;
  name: string;
  slug: string;
  description: string | null;
  type: string;
  imageUrl: string | null;
  basePriceKobo: number;
  minQuantity: number;
  preparationMins: number | null;
  isActive: boolean;
  isFeatured: boolean;
  category: Category;
  variants: Array<{
    id: string;
    name: string;
    description: string | null;
    quantityValue: number | null;
    quantityUnit: string | null;
    priceKobo: number;
    isActive: boolean;
    sortOrder: number;
  }>;
};

type ProductForm = {
  categoryId: string;
  name: string;
  slug: string;
  description: string;
  type: string;
  imageUrl: string;
  priceNaira: string;
  minQuantity: string;
  preparationMins: string;
  isActive: boolean;
  isFeatured: boolean;
  variants: Variant[];
};

const emptyForm: ProductForm = {
  categoryId: '',
  name: '',
  slug: '',
  description: '',
  type: 'MEAL',
  imageUrl: '',
  priceNaira: '',
  minQuantity: '1',
  preparationMins: '',
  isActive: true,
  isFeatured: false,
  variants: [],
};

type DashboardOrder = {
  id: string;
  orderNumber: string;
  customerName: string;
  totalKobo: number;
  status: string;
  paymentStatus: string;
  deliveryMethod: string;
  createdAt: string;
};

type DashboardData = {
  today: {
    orders: number;
    revenueKobo: number;
    refundsKobo: number;
    netRevenueKobo: number;
  };
  pendingPayments: number;
  kitchen: {
    confirmed: number;
    preparing: number;
    ready: number;
    total: number;
  };
  delivery: {
    awaitingDispatch: number;
    outForDelivery: number;
  };
  recentOrders: DashboardOrder[];
};

type DashboardFollowUp = {
  id: string;
  customerId: string;
  customerName: string;
  phone: string | null;
  reason: string;
  dueAt: string;
  isOverdue: boolean;
};

type DashboardFollowUpSummary = {
  overdueCount: number;
  upcomingCount: number;
  items: DashboardFollowUp[];
};

function money(kobo: number) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(kobo / 100);
}

function dashboardDateTime(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return 'Date unavailable';
  }

  return new Intl.DateTimeFormat('en-NG', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Africa/Lagos',
  }).format(date);
}

function dashboardLabel(value: string) {
  return value
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string,
): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(body?.error?.message || 'Something went wrong. Please try again.');
  }

  return body as T;
}

type AdminTab =
  | 'overview'
  | 'products'
  | 'categories'
  | 'orders'
  | 'customers'
  | 'follow-ups'
  | 'payments'
  | 'reports'
  | 'delivery'
  | 'kitchen'
  | 'pickups'
  | 'catering'
  | 'staff'
  | 'settings'
  | 'notifications'
  | 'reviews'
  | 'promotions'
  | 'activity-log';

type AdminIdentity = {
  id: string | null;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  role: string;
};

const ROLE_TABS: Record<string, AdminTab[]> = {
  ADMIN: [
    'overview', 'products', 'categories', 'orders', 'customers', 'follow-ups',
    'payments', 'notifications', 'reviews', 'promotions', 'reports', 'delivery', 'kitchen', 'pickups', 'catering', 'staff', 'settings', 'activity-log',
  ],
  MANAGER: [
    'overview', 'products', 'categories', 'orders', 'customers', 'follow-ups',
    'payments', 'notifications', 'reviews', 'promotions', 'reports', 'delivery', 'kitchen', 'pickups', 'catering', 'settings', 'activity-log',
  ],
  ORDER_MANAGER: ['orders', 'customers', 'follow-ups'],
  KITCHEN: ['kitchen', 'pickups', 'follow-ups'],
  DISPATCH: ['delivery', 'follow-ups'],
  CATERING: ['catering', 'follow-ups'],
  FINANCE: ['payments', 'reports', 'follow-ups'],
};

const TAB_TITLES: Record<AdminTab, string> = {
  overview: 'Overview',
  products: 'Product catalogue',
  categories: 'Categories',
  orders: 'Order management',
  customers: 'Customer management',
  'follow-ups': 'Customer follow-ups',
  payments: 'Payments management',
  notifications: 'Customer notifications',
  reviews: 'Customer reviews',
   promotions: 'Promotions & discount codes',
  reports: 'Business reports',
  delivery: 'Delivery management',
  kitchen: 'Kitchen management',
  pickups: 'Pickup collection',
  catering: 'Catering enquiries',
  staff: 'Staff accounts',
  'activity-log': 'Activity log',
  settings: 'Business settings',

};
export function AdminDashboard() {
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) || '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [currentUser, setCurrentUser] = useState<AdminIdentity | null>(null);
  const [authLoading, setAuthLoading] = useState(() =>
    Boolean(sessionStorage.getItem(TOKEN_KEY))
  );

const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ProductForm>(emptyForm);
  const [saving, setSaving] = useState(false);

  const [categoryName, setCategoryName] = useState('');
  const [categorySaving, setCategorySaving] = useState(false);

 const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
const [dashboardLoading, setDashboardLoading] = useState(false);
const [dashboardError, setDashboardError] = useState('');
const [followUpSummary, setFollowUpSummary] = useState<DashboardFollowUpSummary | null>(null);
const [followUpLoading, setFollowUpLoading] = useState(false);
const [followUpError, setFollowUpError] = useState('');
const [selectedFollowUpCustomerId, setSelectedFollowUpCustomerId] = useState<string | null>(null);

  const allowedTabs = ROLE_TABS[currentUser?.role ?? ''] ?? [];

  function logout() {
    sessionStorage.removeItem(TOKEN_KEY);
    setToken('');
    setCurrentUser(null);
    setAuthLoading(false);
    setProducts([]);
    setCategories([]);
    setPassword('');
    setActiveTab('overview');
    setDashboardData(null);
   setDashboardError('');
  }

  async function loadCatalogue(currentToken = token) {
    if (!currentToken) return;

    setLoading(true);
    setPageError('');

    try {
      const [productResult, categoryResult] = await Promise.all([
        apiRequest<{ data: Product[] }>('/admin/catalog/products', {}, currentToken),
        apiRequest<{ data: Category[] }>('/admin/catalog/categories', {}, currentToken),
      ]);

      setProducts(productResult.data);
      setCategories(categoryResult.data);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to load catalogue.';
      if (/session|administrator|sign in|expired|invalid/i.test(message)) {
        logout();
        setLoginError('Your session has expired. Please sign in again.');
      } else {
        setPageError(message);
      }
    } finally {
      setLoading(false);
    }
  }
  async function loadDashboard(currentToken = token) {
  if (!currentToken) return;

  setDashboardLoading(true);
  setDashboardError('');

  try {
    const result = await apiRequest<{ data: DashboardData }>(
      '/admin/dashboard',
      {},
      currentToken,
    );

    setDashboardData(result.data);
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : 'Unable to load dashboard information.';

    if (/session|administrator|sign in|expired|invalid/i.test(message)) {
      logout();
      setLoginError('Your session has expired. Please sign in again.');
    } else {
      setDashboardError(message);
    }
  } finally {
    setDashboardLoading(false);
  }
}

  async function loadFollowUpReminders(currentToken = token) {
  if (!currentToken) return;

  setFollowUpLoading(true);
  setFollowUpError('');

  try {
    const result = await apiRequest<{ data: DashboardFollowUpSummary }>(
      '/admin/dashboard/follow-ups',
      {},
      currentToken,
    );

    setFollowUpSummary(result.data);
  } catch (error) {
    setFollowUpError(
      error instanceof Error
        ? error.message
        : 'Unable to load staff reminders.',
    );
  } finally {
    setFollowUpLoading(false);
  }
}

// Verify the session and retrieve the actual identity and role from the backend.
  useEffect(() => {
    let cancelled = false;

    async function verifySession() {
      if (!token) {
        setCurrentUser(null);
        setAuthLoading(false);
        return;
      }

      setAuthLoading(true);

      try {
        const result = await apiRequest<{ data: AdminIdentity }>(
          '/admin/me',
          {},
          token,
        );

        if (!cancelled) {
          setCurrentUser(result.data);
          setLoginError('');
        }
      } catch {
        if (!cancelled) {
          sessionStorage.removeItem(TOKEN_KEY);
          setToken('');
          setCurrentUser(null);
          setLoginError('Your session is invalid or has expired. Please sign in again.');
        }
      } finally {
        if (!cancelled) {
          setAuthLoading(false);
        }
      }
    }

    void verifySession();

    return () => {
      cancelled = true;
    };
  }, [token]);

  // Keep users inside the workspace areas permitted for their role.
  useEffect(() => {
    if (!currentUser) return;

    const permittedTabs = ROLE_TABS[currentUser.role] ?? [];

    if (!permittedTabs.includes(activeTab)) {
      setActiveTab(permittedTabs[0] ?? 'overview');
    }
  }, [currentUser, activeTab]);

  // Only ADMIN and MANAGER can load and manage the product catalogue.
  useEffect(() => {
    if (!token || !currentUser) return;

    if (currentUser.role === 'ADMIN' || currentUser.role === 'MANAGER') {
      void loadCatalogue(token);
    } else {
      setProducts([]);
      setCategories([]);
      setLoading(false);
    }

    // Load catalogue when the verified identity or token changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, currentUser]);

  // Only ADMIN and MANAGER can access the business overview endpoint.
  useEffect(() => {
    if (!token || !currentUser) return;

    if (currentUser.role === 'ADMIN' || currentUser.role === 'MANAGER') {
      void loadDashboard(token);
    } else {
      setDashboardData(null);
      setDashboardError('');
      setDashboardLoading(false);
    }

    // Load overview information when the verified identity or token changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, currentUser]);
  // Refresh staff reminders while an authorised user is viewing the overview.
  useEffect(() => {
    if (!token || !currentUser) return;

    const authorised =
      currentUser.role === 'ADMIN' || currentUser.role === 'MANAGER';

    if (!authorised) {
      setFollowUpSummary(null);
      setFollowUpError('');
      setFollowUpLoading(false);
      return;
    }

    // Keep the sidebar badge current throughout the admin workspace.
    void loadFollowUpReminders(token);

    const timer = window.setInterval(() => {
      void loadFollowUpReminders(token);
    }, 60_000);

    return () => window.clearInterval(timer);

    // Refresh when the verified user or session changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, currentUser]);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginError('');
    setLoginLoading(true);

    try {
      const result = await apiRequest<{
        data: { token: string; user: { email: string; role: string } };
      }>('/admin/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });

      sessionStorage.setItem(TOKEN_KEY, result.data.token);
      setCurrentUser(null);
      setAuthLoading(true);
      setToken(result.data.token);
      setPassword('');
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'Login failed.');
    } finally {
      setLoginLoading(false);
    }
  }

  function openNewProduct() {
    setEditingId(null);
    setForm({
      ...emptyForm,
      categoryId: categories.find((category) => category.isActive)?.id ?? '',
    });
    setEditorOpen(true);
  }

  function openEditProduct(product: Product) {
    setEditingId(product.id);
    setForm({
      categoryId: product.categoryId,
      name: product.name,
      slug: product.slug,
      description: product.description ?? '',
      type: product.type,
      imageUrl: product.imageUrl ?? '',
      priceNaira: String(product.basePriceKobo / 100),
      minQuantity: String(product.minQuantity),
      preparationMins: product.preparationMins == null ? '' : String(product.preparationMins),
      isActive: product.isActive,
      isFeatured: product.isFeatured,
      variants: product.variants.map((variant) => ({
        id: variant.id,
        name: variant.name,
        description: variant.description ?? '',
        quantityValue: variant.quantityValue == null ? '' : String(variant.quantityValue),
        quantityUnit: variant.quantityUnit ?? '',
        priceNaira: String(variant.priceKobo / 100),
        isActive: variant.isActive,
        sortOrder: variant.sortOrder,
      })),
    });
    setEditorOpen(true);
  }

  function updateForm<K extends keyof ProductForm>(key: K, value: ProductForm[K]) {
    setForm((previous) => ({ ...previous, [key]: value }));
  }

  function updateVariant(index: number, key: keyof Variant, value: string | boolean) {
    setForm((previous) => ({
      ...previous,
      variants: previous.variants.map((variant, variantIndex) =>
        variantIndex === index ? { ...variant, [key]: value } : variant,
      ),
    }));
  }

  function addVariant() {
    setForm((previous) => ({
      ...previous,
      variants: [
        ...previous.variants,
        {
          name: '',
          description: '',
          quantityValue: '',
          quantityUnit: '',
          priceNaira: '',
          isActive: true,
          sortOrder: previous.variants.length,
        },
      ],
    }));
  }

  function removeVariant(index: number) {
    setForm((previous) => ({
      ...previous,
      variants: previous.variants.filter((_, variantIndex) => variantIndex !== index),
    }));
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setPageError('');
    setNotice('');

    try {
      const basePrice = Number(form.priceNaira);
      const variants = form.variants.map((variant) => ({
        ...(variant.id ? { id: variant.id } : {}),
        name: variant.name.trim(),
        description: variant.description.trim() || null,
        quantityValue: variant.quantityValue ? Number(variant.quantityValue) : null,
        quantityUnit: variant.quantityUnit.trim() || null,
        priceKobo: Math.round(Number(variant.priceNaira) * 100),
        isActive: variant.isActive,
        sortOrder: variant.sortOrder,
      }));

      if (!Number.isFinite(basePrice) || basePrice < 0) {
        throw new Error('Enter a valid product price.');
      }

      if (variants.some((variant) =>
        !variant.name ||
        !Number.isFinite(variant.priceKobo) ||
        variant.priceKobo < 0 ||
        (variant.quantityValue !== null &&
          (!Number.isFinite(variant.quantityValue) || variant.quantityValue <= 0))
      )) {
        throw new Error('Check the variant names, quantities and prices.');
      }

      const payload = {
        categoryId: form.categoryId,
        name: form.name.trim(),
        slug: form.slug.trim() || undefined,
        description: form.description.trim() || null,
        type: form.type,
        imageUrl: form.imageUrl.trim() || null,
        basePriceKobo: Math.round(basePrice * 100),
        minQuantity: Number(form.minQuantity),
        preparationMins: form.preparationMins ? Number(form.preparationMins) : null,
        isActive: form.isActive,
        isFeatured: form.isFeatured,
        variants,
      };

      await apiRequest(
        editingId ? `/admin/catalog/products/${editingId}` : '/admin/catalog/products',
        {
          method: editingId ? 'PATCH' : 'POST',
          body: JSON.stringify(payload),
        },
        token,
      );

      setEditorOpen(false);
      setNotice(editingId ? 'Product updated successfully.' : 'Product created successfully.');
      await loadCatalogue();
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Unable to save product.');
    } finally {
      setSaving(false);
    }
  }

  async function deactivateProduct(product: Product) {
    if (!window.confirm(`Deactivate "${product.name}"? It will no longer appear in the public menu.`)) {
      return;
    }

    try {
      await apiRequest(`/admin/catalog/products/${product.id}`, { method: 'DELETE' }, token);
      setNotice(`${product.name} has been deactivated.`);
      await loadCatalogue();
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Unable to deactivate product.');
    }
  }

  async function toggleProduct(product: Product, field: 'isActive' | 'isFeatured') {
    try {
      await apiRequest(
        `/admin/catalog/products/${product.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ [field]: !product[field] }),
        },
        token,
      );
      setNotice(field === 'isActive' ? 'Product availability updated.' : 'Featured status updated.');
      await loadCatalogue();
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Unable to update product.');
    }
  }

  async function createCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!categoryName.trim()) return;

    setCategorySaving(true);
    setPageError('');
    setNotice('');

    try {
      await apiRequest(
        '/admin/catalog/categories',
        {
          method: 'POST',
          body: JSON.stringify({ name: categoryName.trim() }),
        },
        token,
      );

      setCategoryName('');
      setNotice('Category created successfully.');
      await loadCatalogue();
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Unable to create category.');
    } finally {
      setCategorySaving(false);
    }
  }

  async function toggleCategory(category: Category) {
    try {
      await apiRequest(
        `/admin/catalog/categories/${category.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ isActive: !category.isActive }),
        },
        token,
      );
      setNotice('Category status updated.');
      await loadCatalogue();
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Unable to update category.');
    }
  }

  const visibleProducts = products.filter((product) => {
    const term = search.toLowerCase().trim();
    return !term ||
      product.name.toLowerCase().includes(term) ||
      product.category.name.toLowerCase().includes(term);
  });

  if (!token) {
    return (
      <main className="admin-login-page">
        <section className="admin-login-card">
          <a href="/" className="admin-login-brand">VEE'S <b>TASTE</b></a>
          <span className="eyebrow">BUSINESS MANAGEMENT PORTAL</span>
          <h1>Welcome back</h1>
          <p>Sign in to access your VEE'S TASTE workspace.</p>

          {loginError && <div className="admin-alert admin-alert-error"><CircleAlert size={17} />{loginError}</div>}

          <form onSubmit={handleLogin} className="admin-login-form">
            <label>
              Work email
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="staff@veestaste.com"
                autoComplete="username"
                required
              />
            </label>
            <label>
              Password
              <span className="admin-password-field">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  required
                />
                <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label="Toggle password visibility">
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </span>
            </label>
            <button className="admin-primary-button" disabled={loginLoading}>
              {loginLoading ? 'Signing in...' : 'Sign in to dashboard'}
            </button>
          </form>
          <a href="/" className="admin-back-link"> Back to VEE'S TASTE website</a>
        </section>
      </main>
    );
  }

  if (authLoading) {
    return (
      <main className="admin-login-page">
        <section className="admin-login-card">
          <a href="/" className="admin-login-brand">VEE'S <b>TASTE</b></a>
          <span className="eyebrow">BUSINESS MANAGEMENT PORTAL</span>
          <h1>Verifying your access</h1>
          <p>Please wait while we securely verify your staff account.</p>
        </section>
      </main>
    );
  }

  if (!currentUser) {
    return null;
  }

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <a href="/" className="admin-brand">VEE'S <b>TASTE</b><small>BUSINESS PORTAL</small></a>
        <span className="sidebar-label">WORKSPACE</span>

        {allowedTabs.includes('overview') && (
          <button className={activeTab === 'overview' ? 'selected' : ''} onClick={() => setActiveTab('overview')}>
            <Activity size={17} /> Overview
          </button>
        )}

        {allowedTabs.includes('products') && (
          <button className={activeTab === 'products' ? 'selected' : ''} onClick={() => setActiveTab('products')}>
            <Package size={17} /> Products
          </button>
        )}

        {allowedTabs.includes('categories') && (
          <button className={activeTab === 'categories' ? 'selected' : ''} onClick={() => setActiveTab('categories')}>
            <LayoutDashboard size={17} /> Categories
          </button>
        )}

        {allowedTabs.includes('orders') && (
          <button className={activeTab === 'orders' ? 'selected' : ''} onClick={() => setActiveTab('orders')}>
            <ShoppingBag size={17} /> Orders
          </button>
        )}

        {allowedTabs.includes('customers') && (
          <button className={activeTab === 'customers' ? 'selected' : ''} onClick={() => setActiveTab('customers')}>
            <Users size={17} /> Customers
            {(currentUser.role === 'ADMIN' || currentUser.role === 'MANAGER') &&
              (followUpSummary?.overdueCount ?? 0) > 0 && (
                <span
                  className="sidebar-reminder-badge"
                  aria-label={`${followUpSummary?.overdueCount ?? 0} overdue follow-ups`}
                >
                  {followUpSummary!.overdueCount > 99
                    ? '99+'
                    : followUpSummary!.overdueCount}
                </span>
              )}
          </button>
        )}

        {allowedTabs.includes('follow-ups') && (
          <button
            className={activeTab === 'follow-ups' ? 'selected' : ''}
            onClick={() => setActiveTab('follow-ups')}
          >
            <Bell size={17} /> Follow-ups
          </button>
        )}

        {allowedTabs.includes('payments') && (
          <button className={activeTab === 'payments' ? 'selected' : ''} onClick={() => setActiveTab('payments')}>
            <CreditCard size={17} /> Payments
          </button>
        )}
        {allowedTabs.includes('notifications') && (
  <button
    className={activeTab === 'notifications' ? 'selected' : ''}
    onClick={() => setActiveTab('notifications')}
  >
    <Bell size={17} /> Notifications
  </button>
        )}

        {allowedTabs.includes('reviews') && (
  <button
    className={activeTab === 'reviews' ? 'selected' : ''}
    onClick={() => setActiveTab('reviews')}
  >
    <Star size={17} /> Customer Reviews
  </button>
        )}

        {allowedTabs.includes('promotions') && (
  <button
    className={activeTab === 'promotions' ? 'selected' : ''}
    onClick={() => setActiveTab('promotions')}
  >
    <Tag size={17} /> Promotions
  </button>
)}

{allowedTabs.includes('reports') && (
  <button className={activeTab === 'reports' ? 'selected' : ''} onClick={() => setActiveTab('reports')}>
    <BarChart3 size={17} /> Reports
  </button>
)}

{allowedTabs.includes('delivery') && (
          <button className={activeTab === 'delivery' ? 'selected' : ''} onClick={() => setActiveTab('delivery')}>
            <Truck size={17} /> Delivery
          </button>
        )}

        {allowedTabs.includes('kitchen') && (
          <button className={activeTab === 'kitchen' ? 'selected' : ''} onClick={() => setActiveTab('kitchen')}>
            <ChefHat size={17} /> Kitchen
          </button>
        )}

        {allowedTabs.includes('pickups') && (
          <button
            className={activeTab === 'pickups' ? 'selected' : ''}
            onClick={() => setActiveTab('pickups')}
          >
            <Package size={17} /> Pickups
          </button>
        )}

        {allowedTabs.includes('catering') && (
          <button className={activeTab === 'catering' ? 'selected' : ''} onClick={() => setActiveTab('catering')}>
            <CalendarDays size={17} /> Catering
          </button>
        )}

        {allowedTabs.includes('staff') && (
          <button className={activeTab === 'staff' ? 'selected' : ''} onClick={() => setActiveTab('staff')}>
            <Users size={17} /> Staff Accounts
          </button>
        )}

        {allowedTabs.includes('activity-log') && (
          <button
            className={activeTab === 'activity-log' ? 'selected' : ''}
            onClick={() => setActiveTab('activity-log')}
          >
            <Activity size={17} /> Activity Log
          </button>
        )}

        {allowedTabs.includes('settings') && (
          <button className={activeTab === 'settings' ? 'selected' : ''} onClick={() => setActiveTab('settings')}>
            <Settings2 size={17} /> Settings
          </button>
        )}
        <div className="sidebar-bottom">
          <span>ABUJA, NIGERIA</span>
          <a href="/">View public website </a>
          <button onClick={logout}><LogOut size={15} /> Sign out</button>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar">
          <div>
            <span className="eyebrow">BUSINESS MANAGEMENT</span>
            <h1>{TAB_TITLES[activeTab]}</h1>
          </div>
          <div className="admin-user">
            <span>
              {(currentUser.firstName?.charAt(0) || currentUser.email?.charAt(0) || 'V').toUpperCase()}
            </span>
            <div>
              <b>
                {[currentUser.firstName, currentUser.lastName].filter(Boolean).join(' ') || currentUser.email || 'Staff member'}
              </b>
              <small>{dashboardLabel(currentUser.role)}</small>
            </div>
          </div>
        </header>

        {pageError && (
          <div className="admin-alert admin-alert-error">
            <CircleAlert size={17} /> <span>{pageError}</span>
            <button onClick={() => setPageError('')} aria-label="Dismiss error"><X size={16} /></button>
          </div>
        )}
        {notice && (
          <div className="admin-alert admin-alert-success">
            <Check size={17} /> <span>{notice}</span>
            <button onClick={() => setNotice('')} aria-label="Dismiss message"><X size={16} /></button>
          </div>
        )}

        {activeTab === 'overview' && (
          <>
            <div className="setup-notice">
              <b>Welcome to your VEE'S TASTE workspace</b>
              <p>Manage your products, prices, categories and menu availability from one place.</p>
            </div>
            <section className="overview-section">
  <div className="overview-section-heading">
    <div>
      <span className="eyebrow">BUSINESS PERFORMANCE</span>
      <h2>Today's overview</h2>
      <p>Live order, payment and fulfilment activity.</p>
    </div>

    <button
      type="button"
      className="overview-refresh-button"
      onClick={() => void loadDashboard()}
      disabled={dashboardLoading}
    >
      <Activity size={15} />
      {dashboardLoading ? 'Refreshing...' : 'Refresh'}
    </button>
  </div>

  {dashboardError && (
    <div className="overview-error">
      <CircleAlert size={17} />
      <span>{dashboardError}</span>
      <button
        type="button"
        onClick={() => void loadDashboard()}
      >
        Try again
      </button>
    </div>
  )}

  <div className="overview-metric-grid">
    <article className="overview-metric-card">
      <div className="overview-metric-top">
        <span>Orders today</span>
        <ShoppingBag size={19} />
      </div>
      <strong>
        {dashboardLoading && !dashboardData
          ? '-'
          : dashboardData?.today.orders ?? 0}
      </strong>
      <small>Orders received today</small>
    </article>

    <article className="overview-metric-card">
      <div className="overview-metric-top">
        <span>Net revenue today</span>
        <CreditCard size={19} />
      </div>
      <strong className="overview-revenue">
        {dashboardLoading && !dashboardData
          ? '-'
          : money(dashboardData?.today.netRevenueKobo ?? 0)}
      </strong>
      <small>
        Gross: {money(dashboardData?.today.revenueKobo ?? 0)}
        {' · '}
        Refunds: {money(dashboardData?.today.refundsKobo ?? 0)}
      </small>
    </article>

    <article className="overview-metric-card">
      <div className="overview-metric-top">
        <span>Pending payments</span>
        <CircleAlert size={19} />
      </div>
      <strong>{dashboardData?.pendingPayments ?? (dashboardLoading ? '-' : 0)}</strong>
      <small>Awaiting payment confirmation</small>
      <button
        type="button"
        className="overview-card-link"
        onClick={() => setActiveTab('payments')}
      >
        View payments
      </button>
    </article>

    <article className="overview-metric-card">
      <div className="overview-metric-top">
        <span>Kitchen workload</span>
        <ChefHat size={19} />
      </div>
      <strong>{dashboardData?.kitchen.total ?? (dashboardLoading ? '-' : 0)}</strong>
      <small>
        {dashboardData?.kitchen.confirmed ?? 0} confirmed ·{' '}
        {dashboardData?.kitchen.preparing ?? 0} preparing ·{' '}
        {dashboardData?.kitchen.ready ?? 0} ready
      </small>
      <button
        type="button"
        className="overview-card-link"
        onClick={() => setActiveTab('kitchen')}
      >
        Open kitchen
      </button>
    </article>

    <article className="overview-metric-card">
      <div className="overview-metric-top">
        <span>Delivery activity</span>
        <Truck size={19} />
      </div>
      <strong>
        {(dashboardData?.delivery.awaitingDispatch ?? 0) +
          (dashboardData?.delivery.outForDelivery ?? 0)}
      </strong>
      <small>
        {dashboardData?.delivery.awaitingDispatch ?? 0} awaiting dispatch ·{' '}
        {dashboardData?.delivery.outForDelivery ?? 0} on the way
      </small>
      <button
        type="button"
        className="overview-card-link"
        onClick={() => setActiveTab('delivery')}
      >
        Manage deliveries
      </button>
    </article>
  </div>

  <section className="admin-panel overview-followups-panel">
    <div className="overview-section-heading">
      <div>
        <span className="eyebrow">CUSTOMER RELATIONSHIPS</span>
        <h2>Staff follow-up reminders</h2>
        <p>Overdue tasks and customer follow-ups due within the next 24 hours.</p>
      </div>

      <button
        type="button"
        className="overview-view-all"
        onClick={() => void loadFollowUpReminders()}
        disabled={followUpLoading}
      >
        <Bell size={15} />
        {followUpLoading ? 'Refreshing...' : 'Refresh'}
      </button>
    </div>

    <div className="overview-followup-counts">
      <div className="overview-followup-count overview-followup-overdue">
        <CircleAlert size={18} />
        <div>
          <strong>{followUpSummary?.overdueCount ?? (followUpLoading ? '-' : 0)}</strong>
          <span>Overdue</span>
        </div>
      </div>

      <div className="overview-followup-count overview-followup-upcoming">
        <CalendarDays size={18} />
        <div>
          <strong>{followUpSummary?.upcomingCount ?? (followUpLoading ? '-' : 0)}</strong>
          <span>Due within 24 hours</span>
        </div>
      </div>
    </div>

    {followUpError ? (
      <div className="overview-followup-message overview-followup-error">
        <span>{followUpError}</span>
        <button type="button" onClick={() => void loadFollowUpReminders()}>
          Try again
        </button>
      </div>
    ) : followUpLoading && !followUpSummary ? (
      <div className="admin-empty">Loading staff reminders...</div>
    ) : followUpSummary?.items.length ? (
      <div className="overview-followup-list">
        {followUpSummary.items.map((item) => (
          <article className="overview-followup-row" key={item.id}>
            <div className="overview-followup-main">
              <div className="overview-followup-customer">
                <strong>{item.customerName}</strong>
                <span className={item.isOverdue ? 'overview-followup-badge overdue' : 'overview-followup-badge upcoming'}>
                  {item.isOverdue ? 'Overdue' : 'Due soon'}
                </span>
              </div>

              <p>{item.reason}</p>

              <small>
                Due: {dashboardDateTime(item.dueAt)}
                {item.phone ? ` · ${item.phone}` : ''}
              </small>
            </div>

            <button
              type="button"
              className="overview-followup-open"
              onClick={() => {
                setSelectedFollowUpCustomerId(item.customerId);
                setActiveTab('customers');
              }}
            >
              Open customer
            </button>
          </article>
        ))}
      </div>
    ) : (
      <div className="overview-followup-empty">
        <Check size={19} />
        <span>No overdue or upcoming customer follow-ups.</span>
      </div>
    )}

    <div className="overview-followup-footnote">
      Reminders refresh automatically every minute while this overview is open.
    </div>
  </section>

  <section className="admin-panel overview-recent-panel">
    <div className="overview-section-heading">
      <div>
        <span className="eyebrow">LATEST ACTIVITY</span>
        <h2>Recent orders</h2>
        <p>The latest orders received by VEE'S TASTE.</p>
      </div>

      <button
        type="button"
        className="overview-view-all"
        onClick={() => setActiveTab('orders')}
      >
        View all orders
      </button>
    </div>

    {!dashboardData && dashboardLoading ? (
      <div className="admin-empty">Loading recent orders...</div>
    ) : dashboardData?.recentOrders.length ? (
      <div className="overview-orders-list">
        {dashboardData.recentOrders.map((order) => (
          <article className="overview-order-row" key={order.id}>
            <div className="overview-order-main">
              <div className="overview-order-number">
                {order.orderNumber}
              </div>
              <strong>{order.customerName}</strong>
              <small>
                {dashboardDateTime(order.createdAt)}
                {' · '}
                {order.deliveryMethod === 'DELIVERY' ? 'Delivery' : 'Pickup'}
              </small>
            </div>

            <div className="overview-order-total">
              <strong>{money(order.totalKobo)}</strong>
              <span className={`overview-status status-${order.status.toLowerCase()}`}>
                {dashboardLabel(order.status)}
              </span>
            </div>

            <div className="overview-order-payment">
              <span className={`overview-payment payment-${order.paymentStatus.toLowerCase()}`}>
                {dashboardLabel(order.paymentStatus)}
              </span>
            </div>
          </article>
        ))}
      </div>
    ) : (
      <div className="admin-empty">
        <ShoppingBag size={28} />
        <b>No orders yet</b>
        <p>New customer orders will appear here.</p>
      </div>
    )}
  </section>
</section>
            <section className="metric-grid">
              <article className="metric-card">
                <div className="metric-top"><span>Total products</span><Package size={19} /></div>
                <strong>{products.length}</strong><small>Products in your catalogue</small>
              </article>
              <article className="metric-card">
                <div className="metric-top"><span>Active products</span><Check size={19} /></div>
                <strong>{products.filter((product) => product.isActive).length}</strong><small>Visible on the public menu</small>
              </article>
              <article className="metric-card">
                <div className="metric-top"><span>Categories</span><LayoutDashboard size={19} /></div>
                <strong>{categories.length}</strong><small>Menu categories configured</small>
              </article>
              <article className="metric-card">
                <div className="metric-top"><span>Featured products</span><ChefHat size={19} /></div>
                <strong>{products.filter((product) => product.isFeatured).length}</strong><small>Highlighted on the menu</small>
              </article>
            </section>

            <section className="admin-panel admin-quick-actions">
              <div className="panel-heading">
                <div><span className="eyebrow">CATALOGUE</span><h2>Manage your menu</h2></div>
              </div>
              <p>Keep your food catalogue up to date with current prices, sizes and availability.</p>
              <div className="admin-action-row">
                <button className="admin-primary-button" onClick={openNewProduct}><Plus size={17} /> Add a product</button>
                <button className="admin-secondary-button" onClick={() => setActiveTab('products')}>View all products</button>
                <button className="admin-secondary-button" onClick={() => setActiveTab('categories')}>Manage categories</button>
              </div>
            </section>
          </>
        )}

        {activeTab === 'products' && (
          <section className="admin-panel admin-catalog-panel">
            <div className="panel-heading">
              <div><span className="eyebrow">MENU MANAGEMENT</span><h2>All products</h2></div>
              <button className="admin-primary-button" onClick={openNewProduct}><Plus size={16} /> Add product</button>
            </div>

            <div className="admin-search">
              <Search size={17} />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search products or categories..." />
            </div>

            {loading ? <div className="admin-empty">Loading catalogue...</div> : visibleProducts.length === 0 ? (
              <div className="admin-empty">
                <Package size={32} />
                <b>{search ? 'No matching products' : 'Your catalogue is empty'}</b>
                <p>Add your first product to start building the online menu.</p>
                {!search && <button className="admin-primary-button" onClick={openNewProduct}><Plus size={16} /> Add your first product</button>}
              </div>
            ) : (
              <div className="admin-product-list">
                {visibleProducts.map((product) => (
                  <article className="admin-product-row" key={product.id}>
                    <div className="admin-product-image">
                      {product.imageUrl ? <img src={product.imageUrl} alt={product.name} /> : <Package size={24} />}
                    </div>
                    <div className="admin-product-details">
                      <b>{product.name}</b>
                      <span>{product.category.name} · {product.type.replace(/_/g, ' ')}</span>
                      <strong>{money(product.basePriceKobo)}</strong>
                      <div className="admin-product-badges">
                        <span className={product.isActive ? 'active' : 'inactive'}>{product.isActive ? 'Active' : 'Inactive'}</span>
                        {product.isFeatured && <span className="featured">Featured</span>}
                        {product.variants.length > 0 && <span>{product.variants.filter((variant) => variant.isActive).length} variants</span>}
                      </div>
                    </div>
                    <div className="admin-product-actions">
                      <button onClick={() => openEditProduct(product)} title="Edit product"><Edit3 size={16} /></button>
                      <button onClick={() => void toggleProduct(product, 'isFeatured')} title="Toggle featured"><ChefHat size={16} /></button>
                      <button onClick={() => void toggleProduct(product, 'isActive')} title="Toggle availability">{product.isActive ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                      <button className="danger" onClick={() => void deactivateProduct(product)} title="Deactivate product"><Trash2 size={16} /></button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'categories' && (
          <section className="admin-panel admin-catalog-panel">
            <div className="panel-heading">
              <div><span className="eyebrow">MENU ORGANISATION</span><h2>Product categories</h2></div>
            </div>

            <form className="admin-category-form" onSubmit={createCategory}>
              <label>
                New category name
                <input value={categoryName} onChange={(event) => setCategoryName(event.target.value)} placeholder="e.g. Soup Bowls" required />
              </label>
              <button className="admin-primary-button" disabled={categorySaving}><Plus size={16} /> {categorySaving ? 'Adding...' : 'Add category'}</button>
            </form>

            <div className="admin-category-list">
              {categories.map((category) => (
                <article className="admin-category-row" key={category.id}>
                  <div>
                    <b>{category.name}</b>
                    <small>{category.slug} · {category._count?.products ?? 0} products</small>
                  </div>
                  <button
                    className={category.isActive ? 'admin-status-button active' : 'admin-status-button inactive'}
                    onClick={() => void toggleCategory(category)}
                  >
                    {category.isActive ? 'Active - deactivate' : 'Inactive - activate'}
                  </button>
                </article>
              ))}
              {categories.length === 0 && <div className="admin-empty">No categories created yet.</div>}
            </div>
          </section>
        )}
       {activeTab === 'orders' && <AdminOrders token={token} />}
{activeTab === 'customers' && (
  <AdminCustomers
    token={token}
    initialCustomerId={selectedFollowUpCustomerId}
  />
)}
{activeTab === 'follow-ups' && <AdminFollowUps token={token} />}
{activeTab === 'payments' && <AdminPayments token={token} />}
{activeTab === 'reports' && <AdminReports token={token} />}
        {activeTab === 'delivery' && <AdminDelivery token={token} />}
        {activeTab === 'kitchen' && <AdminKitchen token={token} />}
        {activeTab === 'pickups' && <AdminPickups token={token} />}
        {activeTab === 'catering' && <AdminCatering token={token} />}
        {activeTab === 'staff' && currentUser.role === 'ADMIN' && (
          <AdminStaff token={token} />
        )}
        {activeTab === 'activity-log' &&
          (currentUser.role === 'ADMIN' || currentUser.role === 'MANAGER') && (
            <AdminActivityLog token={token} />
          )}

        {activeTab === 'settings' && (
          (currentUser.role === 'ADMIN' || currentUser.role === 'MANAGER') && (
            <AdminSettings token={token} />
          )
        )}
        {activeTab === 'notifications' &&
  (currentUser.role === 'ADMIN' || currentUser.role === 'MANAGER') && (
    <AdminNotifications token={token} />
          )}

        {activeTab === 'reviews' &&
  (currentUser.role === 'ADMIN' || currentUser.role === 'MANAGER') && (
    <AdminReviews token={token} />
          )}
        {activeTab === 'promotions' &&
  (currentUser.role === 'ADMIN' || currentUser.role === 'MANAGER') && (
    <AdminPromotions token={token} />
  )}
      </main>

      {editorOpen && (
        <div className="admin-modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setEditorOpen(false);
        }}>
          <section className="admin-product-modal">
            <header className="admin-modal-heading">
              <div><span className="eyebrow">PRODUCT CATALOGUE</span><h2>{editingId ? 'Edit product' : 'Add a product'}</h2></div>
              <button type="button" onClick={() => setEditorOpen(false)} aria-label="Close editor"><X size={21} /></button>
            </header>

            <form onSubmit={saveProduct} className="admin-product-form">
              <div className="admin-form-grid">
                <label className="full">
                  Product name
                  <input value={form.name} onChange={(event) => updateForm('name', event.target.value)} placeholder="e.g. Jollof Rice & Chicken" required minLength={2} />
                </label>
                <label>
                  Category
                  <select value={form.categoryId} onChange={(event) => updateForm('categoryId', event.target.value)} required>
                    <option value="">Select category</option>
                    {categories.filter((category) => category.isActive).map((category) => (
                      <option value={category.id} key={category.id}>{category.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Product type
                  <select value={form.type} onChange={(event) => updateForm('type', event.target.value)}>
                    <option value="MEAL">Main meal</option>
                    <option value="SOUP">Soup</option>
                    <option value="BREAKFAST_TRAY">Breakfast tray</option>
                    <option value="LUNCH_TRAY">Lunch tray</option>
                    <option value="CATERING_PACKAGE">Catering package</option>
                  </select>
                </label>
                <label>
                  Base price (₦)
                  <input type="number" min="0" step="0.01" value={form.priceNaira} onChange={(event) => updateForm('priceNaira', event.target.value)} required />
                </label>
                <label>
                  Minimum order quantity
                  <input type="number" min="1" step="1" value={form.minQuantity} onChange={(event) => updateForm('minQuantity', event.target.value)} required />
                </label>
              <div className="full">
           <ProductImageUpload
    value={form.imageUrl}
    onChange={(url) => updateForm('imageUrl', url)}
         />
              </div>
                {form.imageUrl && (
                  <div className="admin-image-preview full">
                    <img src={form.imageUrl} alt="Product preview" onError={(event) => { event.currentTarget.style.display = 'none'; }} />
                  </div>
                )}
                <label className="full">
                  Product description
                  <textarea rows={3} value={form.description} onChange={(event) => updateForm('description', event.target.value)} placeholder="Describe the food, ingredients, serving size or other details..." />
                </label>
                <label>
                  Preparation time (minutes)
                  <input type="number" min="0" value={form.preparationMins} onChange={(event) => updateForm('preparationMins', event.target.value)} placeholder="Optional" />
                </label>
                <label>
                  URL slug (optional)
                  <input value={form.slug} onChange={(event) => updateForm('slug', event.target.value)} placeholder="jollof-rice-chicken" />
                </label>
              </div>

              <div className="admin-variant-heading">
                <div><b>Product sizes and variants</b><small>Optional - add different serving sizes and their prices.</small></div>
                <button type="button" className="admin-secondary-button" onClick={addVariant}><Plus size={15} /> Add variant</button>
              </div>

              {form.variants.map((variant, index) => (
                <div className="admin-variant-card" key={variant.id ?? `new-${index}`}>
                  <div className="admin-variant-fields">
                    <label>Variant name<input value={variant.name} onChange={(event) => updateVariant(index, 'name', event.target.value)} placeholder="e.g. 2 Litres" required /></label>
                    <label>Quantity<input type="number" min="0.01" step="0.01" value={variant.quantityValue} onChange={(event) => updateVariant(index, 'quantityValue', event.target.value)} placeholder="2" /></label>
                    <label>Unit<input value={variant.quantityUnit} onChange={(event) => updateVariant(index, 'quantityUnit', event.target.value)} placeholder="Litres" /></label>
                    <label>Price (₦)<input type="number" min="0" step="0.01" value={variant.priceNaira} onChange={(event) => updateVariant(index, 'priceNaira', event.target.value)} required /></label>
                  </div>
                  <div className="admin-variant-footer">
                    <label className="admin-inline-check"><input type="checkbox" checked={variant.isActive} onChange={(event) => updateVariant(index, 'isActive', event.target.checked)} /> Available</label>
                    <button type="button" className="admin-remove-variant" onClick={() => removeVariant(index)}><Trash2 size={14} /> Remove</button>
                  </div>
                </div>
              ))}

              <div className="admin-product-options">
                <label className="admin-inline-check"><input type="checkbox" checked={form.isActive} onChange={(event) => updateForm('isActive', event.target.checked)} /> Publish product / available for ordering</label>
                <label className="admin-inline-check"><input type="checkbox" checked={form.isFeatured} onChange={(event) => updateForm('isFeatured', event.target.checked)} /> Feature this product on the menu</label>
              </div>

              <footer className="admin-modal-footer">
                <button type="button" className="admin-secondary-button" onClick={() => setEditorOpen(false)}>Cancel</button>
                <button className="admin-primary-button" disabled={saving}><Save size={16} /> {saving ? 'Saving...' : editingId ? 'Save changes' : 'Create product'}</button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
