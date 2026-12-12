
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  LoaderCircle,
  Minus,
  Package,
  Plus,
  ShoppingBag,
  Soup,
  Star,
  Truck,
  UserRound,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import { CateringEnquiryForm } from './CateringEnquiryForm';
import './ordering.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';
const CART_STORAGE_KEY = 'vees-taste-cart';
const CUSTOMER_TOKEN_KEY = 'vees_taste_customer_token';
const CHECKOUT_INTENT_KEY = 'vees-taste-checkout-intent';
const SAVED_ORDERS_STORAGE_KEY = 'vees-taste-saved-orders';
const PENDING_CHECKOUT_STORAGE_KEY = 'vees-taste-pending-checkout';

type PendingCheckout = {
  fingerprint: string;
  key: string;
};

function createCheckoutRequestKey(): string {
  return crypto.randomUUID();
}

async function createCheckoutFingerprint(
  payload: unknown,
  customerToken: string | null,
): Promise<string> {
  const input = new TextEncoder().encode(
    JSON.stringify({ payload, customerToken }),
  );

  const digest = await crypto.subtle.digest('SHA-256', input);

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

type SavedTrackedOrder = {
  token: string;
  orderNumber: string;
  savedAt: string;
};

function loadSavedTrackedOrders(): SavedTrackedOrder[] {
  try {
    const saved = localStorage.getItem(SAVED_ORDERS_STORAGE_KEY);

    if (!saved) return [];

    const parsed: unknown = JSON.parse(saved);

    if (!Array.isArray(parsed)) return [];

    return parsed.filter(
      (item): item is SavedTrackedOrder =>
        Boolean(
          item &&
          typeof item.token === 'string' &&
          typeof item.orderNumber === 'string',
        ),
    );
  } catch {
    return [];
  }
}

function rememberTrackedOrder(
  token: string,
  orderNumber: string,
): SavedTrackedOrder[] {
  try {
    const previous = loadSavedTrackedOrders();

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

type ProductVariant = {
  id: string;
  name: string;
  description?: string | null;
  priceKobo: number;
  quantityValue?: string | number | null;
  quantityUnit?: string | null;
};

type Product = {
  id: string;
  categoryId: string;
  name: string;
  slug: string;
  description?: string | null;
  type: string;
  imageUrl?: string | null;
  basePriceKobo: number;
  minQuantity: number;
  preparationMins?: number | null;
  isFeatured: boolean;
  category: {
    id: string;
    name: string;
    slug: string;
  };
  variants: ProductVariant[];
};

type DeliveryArea = {
  id: string;
  name: string;
  typicalFeeKobo: number | null;
};

type CustomerSavedAddress = {
  id: string;
  label?: string | null;
  addressLine: string;
  area: string;
  city: string;
  state: string;
  instructions?: string | null;
  isDefault: boolean;
};

type ServerCartItem = {
  id: string;
  productId: string;
  variantId: string | null;
  quantity: number;
};

type CartLine = {
  key: string;
  cartItemId?: string;
  product: Product;
  variantId: string | null;
  variantName: string | null;
  unitPriceKobo: number;
  quantity: number;
};

type CheckoutForm = {
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  notifyEmail: boolean;
  deliveryMethod: 'DELIVERY' | 'PICKUP';
  deliveryAreaId: string;
  customArea: string;
  deliveryAddress: string;
  paymentMethod: 'BANK_TRANSFER' | 'CASH_ON_DELIVERY';
  requestedFor: string;
  customerNote: string;
};
type AppliedPromotion = {
  code: string;
  name: string;
  discountKobo: number;
  subtotalKobo: number;
  discountedSubtotalKobo: number;
   cartSignature: string;
};

const initialCheckout: CheckoutForm = {
  customerName: '',
  customerEmail: '',
  customerPhone: '',
  notifyEmail: false,
  deliveryMethod: 'DELIVERY',
  deliveryAreaId: '',
  customArea: '',
  deliveryAddress: '',
  paymentMethod: 'BANK_TRANSFER',
  requestedFor: '',
  customerNote: '',
};

/**
 * Restore the customer's saved shopping cart.
 */
function loadSavedCart(storageKey = CART_STORAGE_KEY): CartLine[] {
  try {
    const saved = localStorage.getItem(storageKey);

    if (!saved) return [];

    const parsed: unknown = JSON.parse(saved);

    if (!Array.isArray(parsed)) return [];

    return parsed.filter((line): line is CartLine => {
      if (!line || typeof line !== 'object') return false;

      const item = line as Partial<CartLine>;

      if (!item.product || typeof item.product !== 'object') {
        return false;
      }

      return (
        typeof item.key === 'string' &&
        typeof item.product.id === 'string' &&
        typeof item.product.name === 'string' &&
        typeof item.quantity === 'number' &&
        Number.isSafeInteger(item.quantity) &&
        item.quantity > 0 &&
        typeof item.unitPriceKobo === 'number' &&
        Number.isFinite(item.unitPriceKobo) &&
        item.unitPriceKobo >= 0 &&
        (item.variantId === null || typeof item.variantId === 'string')
      );
    });
  } catch {
    return [];
  }
}

function formatMoney(kobo: number) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(kobo / 100);
}

async function apiGet<T>(path: string): Promise<T> {
  const response = await fetch(`${API_URL}${path}`);
  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(body?.error?.message || 'Unable to load information.');
  }

  return body.data as T;
}

async function apiPost<T>(
  path: string,
  payload: unknown,
  token?: string,
  extraHeaders?: Record<string, string>,
): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
    },
    body: JSON.stringify(payload),
  });



  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(body?.error?.message || 'Unable to complete your request.');
  }

  return body.data as T;
}

async function apiRequest<T>(
  path: string,
  method: 'GET' | 'PATCH' | 'DELETE',
  token: string,
  payload?: unknown,
): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(payload !== undefined
        ? { 'Content-Type': 'application/json' }
        : {}),
    },
    ...(payload !== undefined
      ? { body: JSON.stringify(payload) }
      : {}),
  });

  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      body?.error?.message || 'Unable to update your shopping cart.',
    );
  }

  return body.data as T;
}

type PublicReview = {
  id: string;
  rating: number;
  comment: string;
  productName: string;
  createdAt: string;
};

type PublicReviews = {
  averageRating: number;
  reviewCount: number;
  reviews: PublicReview[];
};

export function HomePage() {
  const navigate = useNavigate();

  const [products, setProducts] = useState<Product[]>([]);
  const [deliveryAreas, setDeliveryAreas] = useState<DeliveryArea[]>([]);
  const [acceptingOrders, setAcceptingOrders] = useState(true);
  const [closedMessage, setClosedMessage] = useState('');
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [catalogueError, setCatalogueError] = useState('');
    const [publicReviews, setPublicReviews] = useState<PublicReviews>({
    averageRating: 0,
    reviewCount: 0,
    reviews: [],
  });

  const [activeCategory, setActiveCategory] = useState('all');
  const [productSearch, setProductSearch] = useState('');

  const [sortOrder, setSortOrder] = useState<
    'default' | 'price-asc' | 'price-desc'
  >('default');

  const [selectedVariants, setSelectedVariants] = useState<
    Record<string, string>
    >({});
  // Soup bowl service slideshow and size guide.
  const [soupSlide, setSoupSlide] = useState(0);
  const [bowlSizesOpen, setBowlSizesOpen] = useState(false);
  const [bowlSizeSlide, setBowlSizeSlide] = useState(0);

  const bowlSizeImages = [
    '/images/bowl-sizes-guide.webp',
    '/images/bowl-sizes-guide-2.webp',
  ];

  // Product details modal state.
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [detailVariantId, setDetailVariantId] = useState('');
  const [detailQuantity, setDetailQuantity] = useState(1);

  const productModalRef = useRef<HTMLElement | null>(null);
  const modalCloseButtonRef = useRef<HTMLButtonElement | null>(null);
  const productDetailsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const productGridRef = useRef<HTMLDivElement | null>(null);
  const handleCategoryChange = (categorySlug: string) => {
  setActiveCategory(categorySlug);

  window.setTimeout(() => {
    productGridRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  }, 100);
};

const [cart, setCart] = useState<CartLine[]>([]);
const [cartOwnerMode, setCartOwnerMode] = useState<'guest' | 'customer'>('guest');
const [cartOwnerReady, setCartOwnerReady] = useState(false);
const [cartOwnerError, setCartOwnerError] = useState('');
const [cartReady, setCartReady] = useState(false);
  const [productsLoaded, setProductsLoaded] = useState(false);
  const cartMutationLockRef = useRef(false);


  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkout, setCheckout] = useState<CheckoutForm>(initialCheckout);
  const [savedAddresses, setSavedAddresses] = useState<CustomerSavedAddress[]>([]);
  const [selectedSavedAddressId, setSelectedSavedAddressId] = useState('manual');
  const [submitting, setSubmitting] = useState(false);
  const orderSubmissionLockRef = useRef(false);
  const pendingCheckoutRef = useRef<PendingCheckout | null>(null);
  const [checkoutError, setCheckoutError] = useState('');
  const [promotionCode, setPromotionCode] = useState('');
const [appliedPromotion, setAppliedPromotion] =
  useState<AppliedPromotion | null>(null);
const [validatingPromotion, setValidatingPromotion] = useState(false);
const [promotionMessage, setPromotionMessage] = useState('');

  const [savedOrders, setSavedOrders] = useState<SavedTrackedOrder[]>(
    loadSavedTrackedOrders,
  );

  // Load products, delivery areas and public business settings.
  useEffect(() => {
    let active = true;

    async function load() {
      setLoadingProducts(true);
      setCatalogueError('');

      const [productResult, areaResult, settingsResult] =
        await Promise.allSettled([
          apiGet<Product[]>('/products'),
          apiGet<DeliveryArea[]>('/delivery-areas'),
          apiGet<{
            acceptingOrders: boolean;
            closedMessage: string | null;
          }>('/settings/public'),
        ]);

      if (!active) return;

      if (productResult.status === 'fulfilled') {
        setProducts(productResult.value);
        setProductsLoaded(true);
      } else {
        setCatalogueError(
          productResult.reason instanceof Error
            ? productResult.reason.message
            : 'Could not load the menu. Please refresh the page.',
        );
      }

      if (areaResult.status === 'fulfilled') {
        setDeliveryAreas(areaResult.value);
      }

      if (settingsResult.status === 'fulfilled') {
        setAcceptingOrders(settingsResult.value.acceptingOrders);
        setClosedMessage(settingsResult.value.closedMessage ?? '');
      }

      setLoadingProducts(false);
    }

    void load();

    return () => {
      active = false;
    };
  }, []);

    // Load approved customer reviews for the homepage.
  useEffect(() => {
    let active = true;

    async function loadReviews() {
      try {
        const data = await apiGet<PublicReviews>('/reviews');

        if (active) {
          setPublicReviews(data);
        }
      } catch (error) {
        console.error('Could not load customer reviews:', error);
      }
    }

    void loadReviews();

    return () => {
      active = false;
    };
  }, []);


  // Load the correct cart after the product catalogue is available.
  useEffect(() => {
    if (!productsLoaded) return;

    let active = true;

    async function resolveCartOwner() {
      setCartOwnerReady(false);
      setCartReady(false);
      setCartOwnerError('');

      try {
        const token = localStorage.getItem(CUSTOMER_TOKEN_KEY);

        // Guests continue using their browser's local cart.
        if (!token) {
          if (!active) return;

          setCartOwnerMode('guest');
          setSavedAddresses([]);
          setSelectedSavedAddressId('manual');
          setCart(loadSavedCart(CART_STORAGE_KEY));
          setCartOwnerReady(true);
          return;
        }

        // Verify the customer token.
        const response = await fetch(`${API_URL}/customer/auth/me`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (!response.ok) {
          if (response.status === 401) {
            localStorage.removeItem(CUSTOMER_TOKEN_KEY);

            if (!active) return;

            setCartOwnerMode('guest');
            setSavedAddresses([]);
            setSelectedSavedAddressId('manual');
            setCart(loadSavedCart(CART_STORAGE_KEY));
            setCartOwnerReady(true);
            return;
          }

          throw new Error(
            'Unable to verify your account. Please refresh the page.',
          );
        }

        const profileBody = await response.json().catch(() => ({})) as {
          data?: {
            customer?: {
              addresses?: CustomerSavedAddress[];
            };
          };
        };

        const customerAddresses = Array.isArray(
          profileBody.data?.customer?.addresses,
        )
          ? profileBody.data.customer.addresses
          : [];

        if (!active) return;

        setSavedAddresses(customerAddresses);

        const preferredAddress =
          customerAddresses.find((address) => address.isDefault) ??
          customerAddresses[0];

        if (preferredAddress) {
          setSelectedSavedAddressId(preferredAddress.id);

          const matchingArea = deliveryAreas.find(
            (area) =>
              area.name.trim().toLowerCase() ===
              preferredAddress.area.trim().toLowerCase(),
          );

          setCheckout((current) => ({
            ...current,
            deliveryAddress: [
              preferredAddress.addressLine,
              preferredAddress.city,
              preferredAddress.state,
              preferredAddress.instructions,
            ]
              .filter(Boolean)
              .join(', '),
            deliveryAreaId: matchingArea?.id ?? 'other',
            customArea: matchingArea ? '' : preferredAddress.area,
          }));
        } else {
          setSelectedSavedAddressId('manual');
        }

        const guestCart = loadSavedCart(CART_STORAGE_KEY);

        let serverItems: ServerCartItem[];

        // Merge the guest cart into the customer's database cart.
        if (guestCart.length > 0) {
          const merged = await apiPost<{ items: ServerCartItem[] }>(
            '/customer/cart/merge',
            {
              items: guestCart.map((line) => ({
                productId: line.product.id,
                variantId: line.variantId,
                quantity: line.quantity,
              })),
            },
            token,
          );

          serverItems = merged.items;

          // Only clear the guest cart after a successful merge.
          localStorage.removeItem(CART_STORAGE_KEY);
        } else {
          const result = await apiRequest<{ items: ServerCartItem[] }>(
            '/customer/cart',
            'GET',
            token,
          );

          serverItems = result.items;
        }

        if (!active) return;

        const mappedCart: CartLine[] = serverItems.flatMap((item) => {
          const product = products.find(
            (candidate) => candidate.id === item.productId,
          );

          if (!product) return [];

          const variant = item.variantId
            ? product.variants.find(
                (candidate) => candidate.id === item.variantId,
              )
            : undefined;

          if (item.variantId && !variant) return [];

          return [{
            key: `${product.id}:${variant?.id ?? ''}`,
            cartItemId: item.id,
            product,
            variantId: variant?.id ?? null,
            variantName: variant?.name ?? null,
            unitPriceKobo: variant?.priceKobo ?? product.basePriceKobo,
            quantity: Math.max(product.minQuantity, item.quantity),
          }];
        });

        setCartOwnerMode('customer');
        setCart(mappedCart);
        setCartOwnerReady(true);
      } catch (error) {
        if (!active) return;

        setCartOwnerError(
          error instanceof Error
            ? error.message
            : 'Unable to load your shopping cart.',
        );
      }
    }

    void resolveCartOwner();

    return () => {
      active = false;
    };
  }, [products, productsLoaded, deliveryAreas]);

  // Reconcile the cart with the latest product catalogue.
  useEffect(() => {
    if (!productsLoaded || !cartOwnerReady) return;

    setCart((current) =>
      current.flatMap((line) => {
        const product = products.find(
          (item) => item.id === line.product.id,
        );

        if (!product) return [];

        const variant = line.variantId
          ? product.variants.find(
              (item) => item.id === line.variantId,
            )
          : undefined;

        if (line.variantId && !variant) return [];

        return [{
          ...line,
          key: `${product.id}:${variant?.id ?? ''}`,
          product,
          variantId: variant?.id ?? null,
          variantName: variant?.name ?? null,
          unitPriceKobo: variant?.priceKobo ?? product.basePriceKobo,
          quantity: Math.max(product.minQuantity, line.quantity),
        }];
      }),
    );

    setCartReady(true);
  }, [products, productsLoaded, cartOwnerReady]);

    // Resume checkout after the customer signs in and their cart is loaded.
  useEffect(() => {
    if (
      localStorage.getItem(CHECKOUT_INTENT_KEY) !== 'true' ||
      !cartOwnerReady ||
      !cartReady ||
      cartOwnerMode !== 'customer' ||
      cartOwnerError
    ) {
      return;
    }

    localStorage.removeItem(CHECKOUT_INTENT_KEY);
    setCartOpen(false);
    setCheckoutError('');
    setCheckoutOpen(true);
  }, [
    cartOwnerReady,
    cartReady,
    cartOwnerMode,
    cartOwnerError,
  ]);

  // Only guest carts are persisted in browser storage.
  // Customer carts are stored in the backend database.
  useEffect(() => {
    if (
      !cartReady ||
      !cartOwnerReady ||
      cartOwnerMode !== 'guest'
    ) {
      return;
    }

    try {
      if (cart.length > 0) {
        localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
      } else {
        localStorage.removeItem(CART_STORAGE_KEY);
      }
    } catch {
      // Continue to support shopping if browser storage is unavailable.
    }
  }, [cart, cartReady, cartOwnerReady, cartOwnerMode]);


  const categories = useMemo(() => {
    const unique = new Map<
      string,
      { id: string; name: string; slug: string }
    >();

    products.forEach((product) => {
      if (product.category) {
        unique.set(product.category.id, product.category);
      }
    });

    return Array.from(unique.values());
  }, [products]);
  const categoryProductCounts = useMemo(() => {
  const counts = new Map<string, number>();

  products.forEach((product) => {
    const slug = product.category?.slug;

    if (slug) {
      counts.set(slug, (counts.get(slug) ?? 0) + 1);
    }
  });

  return counts;
}, [products]);

  const visibleProducts = useMemo(() => {
    const searchTerm = productSearch.trim().toLowerCase();

    const filteredProducts = products.filter((product) => {
      const matchesCategory =
        activeCategory === 'all' ||
        product.category?.slug === activeCategory;

      const searchableText = [
        product.name,
        product.description ?? '',
        product.category?.name ?? '',
        ...product.variants.map((variant) => variant.name),
      ]
        .join(' ')
        .toLowerCase();

      const matchesSearch =
        !searchTerm || searchableText.includes(searchTerm);

      return matchesCategory && matchesSearch;
    });

    if (sortOrder === 'default') {
      return filteredProducts;
    }

    return [...filteredProducts].sort((a, b) => {
      const getProductPrice = (product: Product) => {
        const selectedVariantId = selectedVariants[product.id];

        const selectedVariant = product.variants.find(
          (variant) => variant.id === selectedVariantId,
        );

        return selectedVariant?.priceKobo ?? product.basePriceKobo;
      };

      const priceA = getProductPrice(a);
      const priceB = getProductPrice(b);

      return sortOrder === 'price-asc'
        ? priceA - priceB
        : priceB - priceA;
    });
  }, [
    products,
    activeCategory,
    productSearch,
    sortOrder,
    selectedVariants,
  ]);

  const cartCount = cart.reduce(
    (sum, line) => sum + line.quantity,
    0,
  );

const subtotalKobo = cart.reduce(
  (sum, line) => sum + line.unitPriceKobo * line.quantity,
  0,
);

const currentCartSignature = cart
  .map((line) => `${line.product.id}:${line.variantId ?? ''}:${line.quantity}`)
  .sort()
  .join('|');
  useEffect(() => {
  if (
    appliedPromotion &&
    appliedPromotion.cartSignature !== currentCartSignature
  ) {
    setAppliedPromotion(null);
    setPromotionMessage(
      'Your cart has changed. Please apply your promotion code again.',
    );
  }
}, [appliedPromotion, currentCartSignature]);

const selectedArea = deliveryAreas.find(
  (area) => area.id === checkout.deliveryAreaId,
);

// Pickup has no delivery fee. Delivery fees are estimates until confirmed.
const estimatedDeliveryFeeKobo =
  checkout.deliveryMethod === 'PICKUP'
    ? 0
    : selectedArea?.typicalFeeKobo ?? null;

const appliedDiscountKobo =
  appliedPromotion?.cartSignature === currentCartSignature
    ? appliedPromotion.discountKobo
    : 0;

const estimatedTotalKobo =
  estimatedDeliveryFeeKobo === null
    ? null
      : subtotalKobo - appliedDiscountKobo + estimatedDeliveryFeeKobo;


  function mapServerCartItems(items: ServerCartItem[]): CartLine[] {
    return items.flatMap((item) => {
      const product = products.find(
        (candidate) => candidate.id === item.productId,
      );

      if (!product) return [];

      const variant = item.variantId
        ? product.variants.find(
            (candidate) => candidate.id === item.variantId,
          )
        : undefined;

      if (item.variantId && !variant) return [];

      return [{
        key: `${product.id}:${variant?.id ?? ''}`,
        cartItemId: item.id,
        product,
        variantId: variant?.id ?? null,
        variantName: variant?.name ?? null,
        unitPriceKobo: variant?.priceKobo ?? product.basePriceKobo,
        quantity: item.quantity,
      }];
    });
  }

  async function addToCart(
    product: Product,
    quantity = product.minQuantity,
    selectedVariantId = selectedVariants[product.id] || '',
  ) {
    if (
      !cartOwnerReady ||
      cartOwnerError ||
      cartMutationLockRef.current
    ) {
      return;
    }

    const variant = product.variants.find(
      (item) => item.id === selectedVariantId,
    );

    if (product.variants.length > 0 && !variant) {
      return;
    }

    const safeQuantity = Math.max(product.minQuantity, quantity);

    if (cartOwnerMode === 'customer') {
      const token = localStorage.getItem(CUSTOMER_TOKEN_KEY);

      if (!token) {
        setCheckoutError('Your session has expired. Please sign in again.');
        return;
      }

      cartMutationLockRef.current = true;

      try {
        setCheckoutError('');

        const result = await apiPost<{ items: ServerCartItem[] }>(
          '/customer/cart/items',
          {
            productId: product.id,
            variantId: variant?.id ?? null,
            quantity: safeQuantity,
          },
          token,
        );

        setCart(mapServerCartItems(result.items));
        setCartOpen(true);
      } catch (error) {
        setCheckoutError(
          error instanceof Error
            ? error.message
            : 'Unable to add this item to your cart.',
        );
      } finally {
        cartMutationLockRef.current = false;
      }

      return;
    }

    const line: CartLine = {
      key: `${product.id}:${variant?.id ?? ''}`,
      product,
      variantId: variant?.id ?? null,
      variantName: variant?.name ?? null,
      unitPriceKobo: variant?.priceKobo ?? product.basePriceKobo,
      quantity: safeQuantity,
    };

    setCart((current) => {
      const existing = current.find(
        (item) => item.key === line.key,
      );

      if (existing) {
        return current.map((item) =>
          item.key === line.key
            ? {
                ...item,
                quantity: item.quantity + safeQuantity,
              }
            : item,
        );
      }

      return [...current, line];
    });

    setCartOpen(true);
  }




  function openProductDetails(product: Product) {
    const currentVariantId = selectedVariants[product.id] || '';

    setDetailProduct(product);
    setDetailVariantId(currentVariantId);
    setDetailQuantity(product.minQuantity);
  }

  function closeProductDetails() {
    setDetailProduct(null);
    setDetailVariantId('');
    setDetailQuantity(1);
  }

  // Product modal keyboard accessibility and focus management.
  useEffect(() => {
    if (!detailProduct) return;

    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = 'hidden';

    // Move focus into the modal after it has rendered.
    modalCloseButtonRef.current?.focus();

    function handleModalKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeProductDetails();
        return;
      }

      if (event.key !== 'Tab') return;

      const focusableElements =
        productModalRef.current?.querySelectorAll<HTMLElement>(
          [
            'a[href]',
            'button:not([disabled])',
            'input:not([disabled])',
            'select:not([disabled])',
            'textarea:not([disabled])',
            '[tabindex]:not([tabindex="-1"])',
          ].join(','),
        );

      if (!focusableElements || focusableElements.length === 0) {
        event.preventDefault();
        return;
      }

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];

      if (
        event.shiftKey &&
        document.activeElement === firstElement
      ) {
        event.preventDefault();
        lastElement.focus();
      } else if (
        !event.shiftKey &&
        document.activeElement === lastElement
      ) {
        event.preventDefault();
        firstElement.focus();
      }
    }

    document.addEventListener('keydown', handleModalKeyDown);

    return () => {
      document.removeEventListener('keydown', handleModalKeyDown);

      document.body.style.overflow = previousOverflow;

      // Return focus to the button that opened the modal.
      productDetailsTriggerRef.current?.focus();
    };
  }, [detailProduct]);

  // Automatically rotate the three Soup Bowls service photographs.
  useEffect(() => {
    const interval = window.setInterval(() => {
      setSoupSlide((current) => (current + 1) % 3);
    }, 4500);

    return () => window.clearInterval(interval);
  }, []);

  // Automatically rotate Bowl Sizes photographs while the guide is open.
  useEffect(() => {
    if (!bowlSizesOpen) return;

    const interval = window.setInterval(() => {
      setBowlSizeSlide((current) => (current + 1) % bowlSizeImages.length);
    }, 4500);

    return () => window.clearInterval(interval);
  }, [bowlSizesOpen]);

  // Independent keyboard and scroll handling for the Bowl Sizes guide.
  useEffect(() => {
    if (!bowlSizesOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function handleBowlGuideKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setBowlSizesOpen(false);
      }
    }

    document.addEventListener('keydown', handleBowlGuideKeyDown);

    return () => {
      document.removeEventListener('keydown', handleBowlGuideKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [bowlSizesOpen]);

  function addDetailedProductToCart() {
    if (!detailProduct) return;

    addToCart(
      detailProduct,
      detailQuantity,
      detailVariantId,
    );

    closeProductDetails();
  }


  async function changeQuantity(key: string, change: number) {
    if (cartMutationLockRef.current) return;

    const line = cart.find((item) => item.key === key);
    if (!line) return;

    const newQuantity = Math.max(
      line.product.minQuantity,
      line.quantity + change,
    );

    if (newQuantity === line.quantity) return;

    if (cartOwnerMode === 'customer') {
      const token = localStorage.getItem(CUSTOMER_TOKEN_KEY);

      if (!token || !line.cartItemId) {
        setCheckoutError('Unable to identify your saved cart item. Please refresh.');
        return;
      }

      cartMutationLockRef.current = true;

      try {
        setCheckoutError('');

        const result = await apiRequest<{ items: ServerCartItem[] }>(
          `/customer/cart/items/${encodeURIComponent(line.cartItemId)}`,
          'PATCH',
          token,
          { quantity: newQuantity },
        );

        setCart(mapServerCartItems(result.items));
      } catch (error) {
        setCheckoutError(
          error instanceof Error
            ? error.message
            : 'Unable to update the cart quantity.',
        );
      } finally {
        cartMutationLockRef.current = false;
      }

      return;
    }

    setCart((current) =>
      current.map((item) =>
        item.key === key
          ? { ...item, quantity: newQuantity }
          : item,
      ),
    );
  }

  async function removeFromCart(key: string) {
    if (cartMutationLockRef.current) return;

    const line = cart.find((item) => item.key === key);
    if (!line) return;

    if (cartOwnerMode === 'customer') {
      const token = localStorage.getItem(CUSTOMER_TOKEN_KEY);

      if (!token || !line.cartItemId) {
        setCheckoutError('Unable to identify your saved cart item. Please refresh.');
        return;
      }

      cartMutationLockRef.current = true;

      try {
        setCheckoutError('');

        const result = await apiRequest<{ items: ServerCartItem[] }>(
          `/customer/cart/items/${encodeURIComponent(line.cartItemId)}`,
          'DELETE',
          token,
        );

        setCart(mapServerCartItems(result.items));
      } catch (error) {
        setCheckoutError(
          error instanceof Error
            ? error.message
            : 'Unable to remove this item.',
        );
      } finally {
        cartMutationLockRef.current = false;
      }

      return;
    }

    setCart((current) =>
      current.filter((item) => item.key !== key),
    );
  }

  async function clearCart() {
    if (cartMutationLockRef.current) return;

    if (cartOwnerMode === 'customer') {
      const token = localStorage.getItem(CUSTOMER_TOKEN_KEY);

      if (!token) {
        setCheckoutError('Your session has expired. Please sign in again.');
        return;
      }

      cartMutationLockRef.current = true;

      try {
        setCheckoutError('');

        await apiRequest<{ items: ServerCartItem[] }>(
          '/customer/cart',
          'DELETE',
          token,
        );

        setCart([]);
        setCheckoutError('');
      } catch (error) {
        setCheckoutError(
          error instanceof Error
            ? error.message
            : 'Unable to clear your cart.',
        );
      } finally {
        cartMutationLockRef.current = false;
      }

      return;
    }

    setCart([]);
    setCheckoutError('');

    try {
      localStorage.removeItem(CART_STORAGE_KEY);
    } catch {
      // React cart state will still be cleared.
    }
  }


  function updateCheckout<K extends keyof CheckoutForm>(
    key: K,
    value: CheckoutForm[K],
  ) {
    if (key === 'deliveryAddress') {
      setSelectedSavedAddressId('manual');
    }

    setCheckout((current) => ({
      ...current,
      [key]: value,
    }));
  }
  function applySavedAddress(addressId: string) {
    setSelectedSavedAddressId(addressId);

    if (addressId === 'manual') {
      setCheckout((current) => ({
        ...current,
        deliveryAddress: '',
        deliveryAreaId: '',
        customArea: '',
      }));
      return;
    }

    const address = savedAddresses.find(
      (item) => item.id === addressId,
    );

    if (!address) return;

    const matchingArea = deliveryAreas.find(
      (area) =>
        area.name.trim().toLowerCase() ===
        address.area.trim().toLowerCase(),
    );

    setCheckout((current) => ({
      ...current,
      deliveryAddress: [
        address.addressLine,
        address.city,
        address.state,
        address.instructions,
      ]
        .filter(Boolean)
        .join(', '),
      deliveryAreaId: matchingArea?.id ?? 'other',
      customArea: matchingArea ? '' : address.area,
    }));
  }

  async function applyPromotion() {
  const code = promotionCode.trim().toUpperCase();

  if (!code) {
    setPromotionMessage('Please enter a promotion code.');
    setAppliedPromotion(null);
    return;
  }

  if (!cart.length) {
    setPromotionMessage('Add products to your cart before applying a promotion.');
    setAppliedPromotion(null);
    return;
  }

  setValidatingPromotion(true);
  setPromotionMessage('');

  try {
    const result = await apiPost<{
      valid: boolean;
      code: string;
      name: string;
      subtotalKobo: number;
      discountKobo: number;
      discountedSubtotalKobo: number;
    }>('/orders/promotion/validate', {
      code,
      items: cart.map((line) => ({
        productId: line.product.id,
        variantId: line.variantId,
        quantity: line.quantity,
      })),
    });

    setAppliedPromotion({
      code: result.code,
      name: result.name,
      discountKobo: result.discountKobo,
      subtotalKobo: result.subtotalKobo,
      discountedSubtotalKobo: result.discountedSubtotalKobo,
      cartSignature: currentCartSignature,
    });

    setPromotionCode(result.code);
    setPromotionMessage(
      `Promotion ${result.code} applied successfully.`,
    );
  } catch (error) {
    setAppliedPromotion(null);
    setPromotionMessage(
      error instanceof Error
        ? error.message
        : 'Unable to validate this promotion code.',
    );
  } finally {
    setValidatingPromotion(false);
  }
}

function removePromotion() {
  setAppliedPromotion(null);
  setPromotionCode('');
  setPromotionMessage('Promotion code removed.');
}

  async function submitOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    // Prevent duplicate submissions before React updates the button.
    if (orderSubmissionLockRef.current) return;

   setCheckoutError('');

if (!cartOwnerReady || cartOwnerError) {
  setCheckoutError(
    cartOwnerError ||
      'Please wait while we prepare your shopping cart.',
  );
  return;
}

if (!cart.length) {
      setCheckoutError(
        'Your cart is empty. Add products before checking out.',
      );
      return;
    }

    if (
      checkout.deliveryMethod === 'DELIVERY' &&
      (!checkout.deliveryAreaId ||
        checkout.deliveryAreaId === 'other') &&
      !checkout.customArea.trim()
    ) {
      setCheckoutError('Please select or enter your delivery area.');
      return;
    }

    orderSubmissionLockRef.current = true;
    setSubmitting(true);

    try {
      const requestedFor = checkout.requestedFor
        ? new Date(checkout.requestedFor).toISOString()
        : null;

     const customerToken = localStorage.getItem(CUSTOMER_TOKEN_KEY);

      const orderPayload = {
        customerName: checkout.customerName,
        customerEmail: checkout.customerEmail || null,
        customerPhone: checkout.customerPhone,
        notifyEmail: checkout.notifyEmail,
        deliveryMethod: checkout.deliveryMethod,
        deliveryAddress:
          checkout.deliveryMethod === 'DELIVERY'
            ? checkout.deliveryAddress
            : null,
        deliveryAreaId:
          checkout.deliveryMethod === 'DELIVERY' &&
          checkout.deliveryAreaId &&
          checkout.deliveryAreaId !== 'other'
            ? checkout.deliveryAreaId
            : null,
        deliveryAreaName:
          checkout.deliveryMethod === 'DELIVERY' &&
          (!checkout.deliveryAreaId ||
            checkout.deliveryAreaId === 'other')
            ? checkout.customArea.trim()
            : null,
        paymentMethod: checkout.paymentMethod,
        requestedFor,
        customerNote: checkout.customerNote || null,
        promotionCode:
          appliedPromotion?.cartSignature === currentCartSignature
            ? appliedPromotion.code
            : null,
        items: cart.map((line) => ({
          productId: line.product.id,
          variantId: line.variantId,
          quantity: line.quantity,
        })),
      };

      const fingerprint = await createCheckoutFingerprint(
        orderPayload,
        customerToken,
      );

      let pendingCheckout = pendingCheckoutRef.current;

      if (!pendingCheckout || pendingCheckout.fingerprint !== fingerprint) {
        let storedCheckout: PendingCheckout | null = null;

        try {
          const stored = localStorage.getItem(
            PENDING_CHECKOUT_STORAGE_KEY,
          );

          if (stored) {
            const parsed: unknown = JSON.parse(stored);

            if (
              parsed &&
              typeof parsed === 'object' &&
              'fingerprint' in parsed &&
              'key' in parsed &&
              typeof parsed.fingerprint === 'string' &&
              typeof parsed.key === 'string' &&
              /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parsed.key)
            ) {
              storedCheckout = {
                fingerprint: parsed.fingerprint,
                key: parsed.key,
              };
            }
          }
        } catch {
          // Continue with a fresh key if browser storage is unavailable.
        }

        pendingCheckout =
          storedCheckout?.fingerprint === fingerprint
            ? storedCheckout
            : {
                fingerprint,
                key: createCheckoutRequestKey(),
              };

        pendingCheckoutRef.current = pendingCheckout;

        try {
          localStorage.setItem(
            PENDING_CHECKOUT_STORAGE_KEY,
            JSON.stringify(pendingCheckout),
          );
        } catch {
          // The in-memory ref still protects retries during this page session.
        }
      }

      const order = await apiPost<{
        id: string;
        orderNumber: string;
        publicToken: string;
        status: string;
      }>(
        '/orders',
        orderPayload,
        customerToken ?? undefined,
        { 'Idempotency-Key': pendingCheckout.key },
      );

      // The server confirmed the order. A new checkout can now use a new key.
      pendingCheckoutRef.current = null;

      try {
        localStorage.removeItem(PENDING_CHECKOUT_STORAGE_KEY);
      } catch {
        // A stale entry is harmless when its fingerprint differs.
      }

      // Save the permanent tracking link so the customer can return later.
      const updatedSavedOrders = rememberTrackedOrder(
        order.publicToken,
        order.orderNumber,
      );

      setSavedOrders(updatedSavedOrders);

          // Clear the correct cart after successful order creation.
      if (customerToken) {
        // Clear the signed-in customer's database cart.
        // Do not treat a cleanup failure as an order failure.
        try {
          await apiRequest<{ items: ServerCartItem[] }>(
            '/customer/cart',
            'DELETE',
            customerToken,
          );
        } catch (error) {
          console.error(
            'Order was created, but the customer cart could not be cleared:',
            error,
          );
        }
      } else {
        // Guest carts remain in localStorage.
        try {
          localStorage.removeItem(CART_STORAGE_KEY);
        } catch {
          // Cart clearing in React should still proceed.
        }
      }

      // Clear the visible cart and reset checkout.
      setCart([]);
      setCheckout(initialCheckout);
      setPromotionCode('');
setAppliedPromotion(null);
setPromotionMessage('');
      setCheckoutError('');
      setCheckoutOpen(false);
      setCartOpen(false);

      // Navigate only after clearing the cart.
      navigate(`/order/confirmation?token=${encodeURIComponent(order.publicToken)}`);
    } catch (error) {
      setCheckoutError(
        error instanceof Error
          ? error.message
          : 'We could not place your order. Please try again.',
      );
    } finally {
      orderSubmissionLockRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div className="vt-shop">
      <div className="vt-announcement">
        PREMIUM FOOD EXPERIENCES <span>·</span> PROUDLY SERVING ABUJA
      </div>

      <header className="vt-header">
        <a className="vt-brand" href="/" aria-label="VEE'S TASTE home">
          <span className="vt-brand-name">
            Vee's <em>Taste</em>
          </span>
          <span className="vt-brand-tagline">
            Delicious taste you can trust always
          </span>
        </a>

        <nav className="vt-nav">
          <a href="#home">Home</a>
          <a href="#menu">Our Menu</a>
          <a href="#services">Our Services</a>
          <a href="#catering">Catering</a>
          <a href="#about">About Us</a>
          <a href="#contact">Contact</a>
        </nav>

        <div className="vt-header-actions">
          <button
            type="button"
            className="vt-cart-trigger"
            onClick={() => setCartOpen(true)}
            aria-label={`Open shopping cart, ${cartCount} items`}
          >
            <ShoppingBag size={19} />
            <span>Cart</span>
            <b>{cartCount}</b>
          </button>
          <Link
            className="vt-account-shortcut"
            to="/account"
            aria-label="My Account"
          >
            <UserRound size={17} />
            <span>My Account</span>
          </Link>

          {savedOrders.length > 0 && (
            <Link
              className="vt-track-order-shortcut"
              to={`/order/track/${encodeURIComponent(savedOrders[0].token)}`}
            >
              <Package size={17} />
              <span>Track order</span>
            </Link>
          )}

          <a
            className="vt-button vt-button-gold vt-header-order"
            href="#menu"
          >
            Order Food <ArrowRight size={16} />
          </a>
        </div>
      </header>

      <main>
        <section className="vt-hero" id="home">
          <div className="vt-hero-copy">
            <span className="vt-eyebrow">
              <i /> WELCOME TO VEE'S TASTE
            </span>

            <h1>
              Exceptional Taste.
              <br />
              <strong>Beautifully Prepared.</strong>
            </h1>

            <p>
              Delicious meals, premium catering and exceptional food
              experiences, thoughtfully prepared and delivered with care.
            </p>

            <div className="vt-hero-actions">
              <a className="vt-button vt-button-gold" href="#menu">
                <Utensils size={17} /> Order Food <ArrowRight size={17} />
              </a>

              <a className="vt-button vt-button-outline" href="#catering">
                Request Catering <ArrowRight size={17} />
              </a>
            </div>

            <div className="vt-trust-row">
              <div>
                <Clock3 />
                <span>
                  <b>24/7</b>
                  <small>Order placement</small>
                </span>
              </div>

              <div>
                <Soup />
                <span>
                  <b>Freshly prepared</b>
                  <small>Meals made with care</small>
                </span>
              </div>

              <div>
                <Truck />
                <span>
                  <b>Flexible delivery</b>
                  <small>Abuja and beyond*</small>
                </span>
              </div>
            </div>
          </div>

          <div className="vt-hero-image">
            <img
              src="https://images.unsplash.com/photo-1604329760661-e71dc83f8f26?auto=format&fit=crop&w=1500&q=90"
              alt="A beautifully presented meal"
            />

            <div className="vt-hero-image-caption">
              <span>MADE WITH CARE</span>
              <b>Good food. Memorable moments.</b>
            </div>
          </div>
        </section>

        <section className="vt-section" id="services">
          <div className="vt-section-heading">
            <span>WHAT WE DO</span>
            <h2>Explore Our Services</h2>
            <p>
              Thoughtful food experiences for everyday moments and special
              occasions.
            </p>
          </div>

          <div className="vt-service-grid">
            <div className="vt-service-card vt-soup-service-card">
              <div className="vt-soup-slideshow">
                {[
                  '/images/soup-bowls-1.webp',
                  '/images/soup-bowls-2.webp',
                  '/images/soup-bowls-3.webp',
                ].map((image, index) => (
                  <img
                    key={image}
                    src={image}
                    alt={`VEE'S TASTE soup bowl presentation ${index + 1}`}
                    className={soupSlide === index ? 'active' : ''}
                    aria-hidden={soupSlide !== index}
                  />
                ))}
              </div>

              <div className="vt-soup-service-copy">
                <Soup />
                <h3>Soup Bowls</h3>
                <p>From 1.5 litres</p>
                <button
                  type="button"
                  className="vt-bowl-sizes-trigger"
                  onClick={() => {
                    setBowlSizeSlide(0);
                    setBowlSizesOpen(true);
                  }}
                >
                  Bowl Sizes <ArrowRight size={14} />
                </button>
              </div>
            </div>

<a href="#menu" className="vt-service-card">
              <img
                src="/images/food-delivery-service.webp"
                alt=""
              />
              <div>
                <Truck />
                <h3>Food Delivery</h3>
                <p>Freshly prepared meals</p>
              </div>
            </a>

            <a href="#catering" className="vt-service-card">
              <img
                src="/images/corporate-catering-service.webp"
                alt=""
              />
              <div>
                <Users />
                <h3>Corporate Catering</h3>
                <p>For your organisation</p>
              </div>
            </a>

            <a href="#menu" className="vt-service-card">
              <img
                src="/images/breakfast-lunch-trays-service.webp"
                alt=""
              />
              <div>
                <Utensils />
                <h3>Breakfast & Lunch Trays</h3>
                <p>Premium breakfast &amp; lunch</p>
              </div>
            </a>
          </div>
        </section>

        <section className="vt-menu-section" id="menu">
          <div className="vt-section-heading">
            <span>MADE FRESH FOR YOU</span>
            <h2>
              Explore Our <em>Menu</em>
            </h2>
            <p>
              Choose your favourites, add them to your cart and order directly
              from VEE'S TASTE.
            </p>
          </div>

          {catalogueError && (
            <div className="vt-alert vt-alert-error">
              {catalogueError}
              <button
                type="button"
                onClick={() => window.location.reload()}
              >
                Try again
              </button>
            </div>
          )}

          {!catalogueError && (
            <>
            <div className="vt-menu-toolbar">
  <div className="vt-menu-search">
    <div className="vt-menu-search-box">
      <input
        type="search"
        value={productSearch}
        onChange={(event) => setProductSearch(event.target.value)}
        placeholder="Search meals, soups, trays..."
        aria-label="Search menu products"
      />

      {productSearch && (
        <button
          type="button"
          onClick={() => setProductSearch('')}
          aria-label="Clear search"
        >
          <X size={18} />
        </button>
      )}
    </div>

    {productSearch.trim() && (
      <span className="vt-search-count">
        {visibleProducts.length}{' '}
        {visibleProducts.length === 1 ? 'item' : 'items'} found
      </span>
    )}
  </div>

  <div className="vt-menu-sort">
    <label htmlFor="vt-price-sort">Sort by</label>

    <select
      id="vt-price-sort"
      value={sortOrder}
      onChange={(event) =>
        setSortOrder(
          event.target.value as
            | 'default'
            | 'price-asc'
            | 'price-desc',
        )
      }
    >
      <option value="default">Default order</option>
      <option value="price-asc">Price: Lowest to highest</option>
      <option value="price-desc">Price: Highest to lowest</option>
    </select>
  </div>
</div>

<div className="vt-category-list" aria-label="Filter menu by category">
  <button
    type="button"
    className={activeCategory === 'all' ? 'active' : ''}
   onClick={() => handleCategoryChange('all')}
  >
      All products
    <span className="vt-category-count">{products.length}</span>
  </button>

  {categories.map((category) => (
    <button
      type="button"
      key={category.id}
      className={
        activeCategory === category.slug ? 'active' : ''
      }
      onClick={() => handleCategoryChange(category.slug)}
    >
      {category.name}
      <span className="vt-category-count">
        {categoryProductCounts.get(category.slug) ?? 0}
      </span>
    </button>
  ))}
</div>

              {loadingProducts ? (
                <div className="vt-loading">
                  <LoaderCircle className="vt-spin" size={28} />
                  <span>Loading our menu...</span>
                </div>
              ) : visibleProducts.length === 0 ? (
                <div className="vt-empty">
                  <Soup size={35} />

                  <h3>
                    {productSearch.trim()
                      ? 'No matching meals found'
                      : 'No products available in this category yet'}
                  </h3>

                  <p>
                    {productSearch.trim()
                      ? 'Try another search term or clear your search.'
                      : 'Please explore another category or check back soon.'}
                  </p>

                  {productSearch.trim() && (
                    <button
                      type="button"
                      className="vt-search-reset"
                      onClick={() => setProductSearch('')}
                    >
                      Clear search
                    </button>
                  )}
                </div>
              ) : (
                <div
  className="vt-product-grid"
  ref={productGridRef}
>
                  {visibleProducts.map((product) => {
                    const selectedId = selectedVariants[product.id] || '';

                    const selectedVariant = product.variants.find(
                      (variant) => variant.id === selectedId,
                    );

                    const price =
                      selectedVariant?.priceKobo ?? product.basePriceKobo;

                    return (
                      <article
                        className="vt-product-card"
                        key={product.id}
                      >
                        <div className="vt-product-image">
                          {product.imageUrl ? (
                            <img
                              src={product.imageUrl}
                              alt={product.name}
                              loading="lazy"
                            />
                          ) : (
                            <div className="vt-product-placeholder">
                              <Soup size={42} />
                            </div>
                          )}

                          {product.isFeatured && (
                            <span className="vt-featured">
                              Customer favourite
                            </span>
                          )}
                        </div>

                        <div className="vt-product-content">
                          <span className="vt-product-category">
                            {product.category?.name}
                          </span>

                          <h3>{product.name}</h3>

                          {product.description && (
                            <p>{product.description}</p>
                          )}

                          {product.variants.length > 0 && (
                            <label className="vt-variant-label">
                              Choose an option

                              <select
                                value={selectedId}
                                onChange={(event) =>
                                  setSelectedVariants((current) => ({
                                    ...current,
                                    [product.id]: event.target.value,
                                  }))
                                }
                              >
                                <option value="" disabled>Select a size</option>

                                {product.variants.map((variant) => (
                                  <option
                                    key={variant.id}
                                    value={variant.id}
                                  >
                                    {variant.name} -{' '}
                                    {formatMoney(variant.priceKobo)}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}

                          <button
                            type="button"
                            className="vt-view-details"
                            onClick={(event) => {
                              productDetailsTriggerRef.current =
                                event.currentTarget;
                              openProductDetails(product);
                            }}
                          >
                            View details <ArrowRight size={14} />
                          </button>

                          <div className="vt-product-footer">
                            <div>
                              <strong>{formatMoney(price)}</strong>

                              {product.minQuantity > 1 && (
                                <small>
                                  Minimum order: {product.minQuantity}
                                </small>
                              )}
                            </div>

                            <button
                              type="button"
                              className="vt-add-button"
                              disabled={
                                !acceptingOrders ||
                                (product.variants.length > 0 && !selectedVariant)
                              }
                              onClick={() => addToCart(product)}
                            >
                              <Plus size={17} /> Add
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {!acceptingOrders && (
            <div className="vt-alert vt-alert-warning">
              {closedMessage ||
                'We are not accepting new orders at the moment.'}
            </div>
          )}
        </section>

        <section className="vt-catering" id="catering">
          <div className="vt-catering-image">
            <img
              src="https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=1200&q=85"
              alt="Catering buffet setup"
            />
          </div>

          <div className="vt-catering-copy">
            <span className="vt-eyebrow">
              CATERING FOR EVERY OCCASION
            </span>

            <h2>
              Make Your Occasion
              <br />
              Memorable.
            </h2>

            <p>
              From corporate meetings to life's celebrations, let us take care
              of the food.
            </p>

            <a
              className="vt-button vt-button-dark"
              href="#catering-enquiry"
            >
              Request a Catering Quote <ArrowRight size={16} />
            </a>

            <div className="vt-occasion-list">
              <span>
                <Users /> Corporate events
              </span>
              <span>
                <Check /> Weddings &amp; celebrations
              </span>
              <span>
                <Utensils /> Social gatherings
              </span>
            </div>
          </div>
        </section>

        <div className="vt-catering-form-wrap" id="catering-enquiry">
          <CateringEnquiryForm />
        </div>

        <section className="vt-about" id="about">
          <div>
            <span className="vt-eyebrow">THE VEE'S TASTE PROMISE</span>
            <h2>
              Food that brings people <em>together.</em>
            </h2>
          </div>

          <p>
            Whether it is a comforting bowl of soup, a carefully prepared lunch
            tray or catering for a room full of guests, we believe every meal
            deserves attention, quality and care.
          </p>
        </section>
                {publicReviews.reviewCount > 0 &&
          publicReviews.reviews.length > 0 && (
            <section className="vt-reviews-section" id="reviews">
              <div className="vt-section-heading">
                <span>WHAT OUR CUSTOMERS SAY</span>

                <h2>
                  Loved by our <em>Customers.</em>
                </h2>

                <p>
                  Every meal tells a story. Here are some kind words from
                  customers who have enjoyed Vee's Taste.
                </p>
              </div>

              <div className="vt-reviews-summary">
                <div className="vt-reviews-average">
                  <strong>
                    {publicReviews.averageRating.toFixed(1)}
                  </strong>

                  <div className="vt-review-stars">
                    {Array.from({ length: 5 }, (_, index) => (
                      <Star
                        key={index}
                        size={19}
                        fill={
                          index < Math.round(publicReviews.averageRating)
                            ? 'currentColor'
                            : 'none'
                        }
                      />
                    ))}
                  </div>

                  <span>
                    Based on {publicReviews.reviewCount}{' '}
                    {publicReviews.reviewCount === 1 ? 'review' : 'reviews'}
                  </span>
                </div>
              </div>

              <div className="vt-reviews-grid">
                {publicReviews.reviews.map((review) => (
                  <article className="vt-review-card" key={review.id}>
                    <div className="vt-review-card-stars">
                      {Array.from({ length: 5 }, (_, index) => (
                        <Star
                          key={index}
                          size={16}
                          fill={
                            index < review.rating
                              ? 'currentColor'
                              : 'none'
                          }
                        />
                      ))}
                    </div>

                    <p className="vt-review-comment">
                      {review.comment}
                    </p>

                    <div className="vt-review-product">
                      <span>PRODUCT REVIEWED</span>
                      <strong>{review.productName}</strong>
                    </div>

                    <time dateTime={review.createdAt}>
                      {new Date(review.createdAt).toLocaleDateString(
                        'en-NG',
                        {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        },
                      )}
                    </time>
                  </article>
                ))}
              </div>
            </section>
          )}
      </main>

      <footer className="vt-footer" id="contact">
        <div>
          <a className="vt-brand" href="/">
            <span className="vt-brand-name">
              Vee's <em>Taste</em>
            </span>
            <span className="vt-brand-tagline">
              Delicious taste you can trust always
            </span>
          </a>
        </div>

        <div>
          <span className="vt-footer-label">FIND US</span>
          <p>Abuja, Nigeria</p>
          <p>Contact details available on request</p>
        </div>

        <div>
          <span className="vt-footer-label">EXPLORE</span>
          <a href="#menu">Our Menu</a>
          <a href="#services">Our Services</a>
          <a href="#catering">Catering</a>

          {savedOrders.map((savedOrder) => (
            <Link
              key={savedOrder.token}
              to={`/order/track/${encodeURIComponent(savedOrder.token)}`}
            >
              Track {savedOrder.orderNumber}
            </Link>
          ))}
        </div>

        <div>
          <span className="vt-footer-label">
            LET'S MAKE SOMETHING DELICIOUS
          </span>
          <p>
            Contact VEE'S TASTE to discuss your next order or catering request.
          </p>
          <a className="vt-footer-admin" href="/admin">
            Admin portal
          </a>
        </div>

        <div className="vt-copyright">
          © {new Date().getFullYear()} VEE'S TASTE. All rights reserved.{' '}
          <span>Abuja, Nigeria</span>
        </div>
      </footer>

      {/* Shopping cart drawer */}
      {cartOpen && (
        <div
          className="vt-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setCartOpen(false);
            }
          }}
        >
          <aside className="vt-drawer" aria-label="Shopping cart">
          <div className="vt-drawer-header">
  <div>
    <span className="vt-eyebrow">YOUR SELECTION</span>
    <h2>Your Cart ({cartCount})</h2>

    {cart.length > 0 && (
      <small className="vt-cart-line-count">
        {cart.length} different {cart.length === 1 ? 'product' : 'products'}
      </small>
    )}
  </div>

  <div className="vt-cart-header-actions">
    {cart.length > 0 && (
      <button
        type="button"
        className="vt-clear-cart"
        onClick={() => {
          if (window.confirm('Are you sure you want to clear your cart?')) {
            clearCart();
          }
        }}
      >
        Clear cart
      </button>
    )}

    <button
      type="button"
      className="vt-icon-close"
      onClick={() => setCartOpen(false)}
      aria-label="Close cart"
    >
      <X />
    </button>
  </div>
</div>

            {cart.length === 0 ? (
              <div className="vt-empty-cart">
                <ShoppingBag size={42} />
                <h3>Your cart is empty</h3>
                <p>Explore our menu and add something delicious.</p>

               <button
  type="button"
  className="vt-button vt-button-gold"
  onClick={() => {
    setCartOpen(false);

    window.setTimeout(() => {
      document.getElementById('menu')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 100);
  }}
>
  Explore menu
</button>
              </div>
            ) : (
              <>
                <div className="vt-cart-lines">
                  {cart.map((line) => (
                    <div className="vt-cart-line" key={line.key}>
                      <div className="vt-cart-line-image">
                        {line.product.imageUrl ? (
                          <img
                            src={line.product.imageUrl}
                            alt=""
                          />
                        ) : (
                          <Soup />
                        )}
                      </div>

                      <div className="vt-cart-line-info">
                        <h3>{line.product.name}</h3>

                        {line.variantName && (
  <small className="vt-cart-line-size">
    Size: {line.variantName}
  </small>
)}

                       <div className="vt-cart-line-pricing">
  <small>
    Unit price: {formatMoney(line.unitPriceKobo)}
  </small>

  <b>
    Item total: {formatMoney(
      line.unitPriceKobo * line.quantity,
    )}
  </b>
</div>

                        <div className="vt-quantity-control">
  <span className="vt-quantity-label">Qty</span>
                          <button
  type="button"
  onClick={() => changeQuantity(line.key, -1)}
  disabled={line.quantity <= line.product.minQuantity}
  aria-label={`Decrease ${line.product.name} quantity`}
>
  <Minus size={14} />
</button>

                          <span>{line.quantity}</span>

                          <button
  type="button"
  onClick={() => changeQuantity(line.key, 1)}
  aria-label={`Increase ${line.product.name} quantity`}
>
  <Plus size={14} />
</button>

                          <button
                            type="button"
                            className="vt-remove-line"
                            onClick={() => removeFromCart(line.key)}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="vt-cart-summary">
  <div>
    <span>Items subtotal</span>
    <strong>{formatMoney(subtotalKobo)}</strong>
  </div>

  <small>
    Delivery charges and any applicable promotion discounts are confirmed during checkout.
  </small>

  <button
    type="button"
    className="vt-button vt-button-gold vt-checkout-button"
    disabled={!acceptingOrders}
   onClick={() => {
  if (!cartReady || !cartOwnerReady || cartOwnerError) {
    return;
  }

  const customerToken = localStorage.getItem(CUSTOMER_TOKEN_KEY);

  if (cartOwnerMode !== 'customer' || !customerToken) {
    localStorage.setItem(CHECKOUT_INTENT_KEY, 'true');
    setCartOpen(false);
    setCheckoutOpen(false);
    navigate('/account');
    return;
  }

  setCartOpen(false);
  setCheckoutOpen(true);
  setCheckoutError('');

    }}
  >
    Proceed to checkout <ArrowRight size={17} />
  </button>
</div>
              </>
            )}
          </aside>
        </div>
      )}

      {/* Checkout modal */}
      {checkoutOpen && (
        <div
          className="vt-overlay"
          onMouseDown={(event) => {
            if (
              event.target === event.currentTarget &&
              !submitting
            ) {
              setCheckoutOpen(false);
            }
          }}
        >
          <section
            className="vt-checkout-modal"
            aria-label="Checkout"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vt-checkout-title"
          >
            <div className="vt-drawer-header">
              <div>
                <span className="vt-eyebrow">ALMOST THERE</span>
                <h2 id="vt-checkout-title">Complete Your Order</h2>
              </div>

              <button
                type="button"
                className="vt-icon-close"
                onClick={() => setCheckoutOpen(false)}
                disabled={submitting}
                aria-label="Close checkout"
              >
                <X />
              </button>
            </div>

            <form
              className="vt-checkout-form"
              onSubmit={submitOrder}
            >
              <div className="vt-checkout-summary">
  <div>
    <span>Your order</span>
    <small>
      {cartCount} {cartCount === 1 ? 'item' : 'items'} across{' '}
      {cart.length} {cart.length === 1 ? 'product' : 'products'}
    </small>
  </div>

  <strong>{formatMoney(subtotalKobo)}</strong>
</div>

              <h3>Your details</h3>

              <div className="vt-form-grid">
                <label>
                  Full name *
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    autoComplete="name"
                    value={checkout.customerName}
                    onChange={(event) =>
                      updateCheckout('customerName', event.target.value)
                    }
                    placeholder="Your full name"
                  />
                </label>

                <label>
                  Phone number *
                  <input
                    required
                    minLength={7}
                    maxLength={30}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={checkout.customerPhone}
                    onChange={(event) =>
                      updateCheckout('customerPhone', event.target.value)
                    }
                    placeholder="e.g. 08012345678"
                  />
                </label>

                <label className="vt-form-full">
                  Email address
                  <input
                    type="email"
                    maxLength={180}
                    autoComplete="email"
                    value={checkout.customerEmail}
                    onChange={(event) =>
                      updateCheckout('customerEmail', event.target.value)
                    }
                    placeholder="you@example.com"
                  />
                </label>
              </div>

              <section className="vt-notification-consent">
                <div className="vt-notification-consent-heading">
                  <strong>Order updates</strong>
                  <p>
                    Choose whether you would like to receive transactional
                    order updates by email. These messages are not marketing.
                  </p>
                </div>

                <label className="vt-notification-consent-option">
                  <input
                    type="checkbox"
                    checked={checkout.notifyEmail}
                    onChange={(event) =>
                      updateCheckout('notifyEmail', event.target.checked)
                    }
                    disabled={!checkout.customerEmail.trim()}
                  />
                  <span>
                    <strong>Email</strong>
                    <small>
                      Receive order updates at your email address.
                    </small>
                  </span>
                </label>

                <p className="vt-notification-consent-note">
                  Email updates are optional. You can leave this unchecked.
                </p>
              </section>

              <h3>How would you like your order?</h3>

              <div className="vt-choice-row">
                <label
                  className={
                    checkout.deliveryMethod === 'DELIVERY'
                      ? 'selected'
                      : ''
                  }
                >
                  <input
                    type="radio"
                    name="deliveryMethod"
                    value="DELIVERY"
                    checked={checkout.deliveryMethod === 'DELIVERY'}
                    onChange={() =>
                      updateCheckout('deliveryMethod', 'DELIVERY')
                    }
                  />
                  <Truck /> Delivery
                </label>

                <label
                  className={
                    checkout.deliveryMethod === 'PICKUP'
                      ? 'selected'
                      : ''
                  }
                >
                  <input
                    type="radio"
                    name="deliveryMethod"
                    value="PICKUP"
                    checked={checkout.deliveryMethod === 'PICKUP'}
                    onChange={() =>
                      updateCheckout('deliveryMethod', 'PICKUP')
                    }
                  />
                  <ShoppingBag /> Pickup
                </label>
              </div>

              {checkout.deliveryMethod === 'DELIVERY' && (
                <div className="vt-form-grid">
                  {cartOwnerMode === 'customer' && savedAddresses.length > 0 && (
                    <label className="vt-form-full">
                      Use a saved delivery address

                      <select
                        value={selectedSavedAddressId}
                        onChange={(event) =>
                          applySavedAddress(event.target.value)
                        }
                      >
                        {savedAddresses.map((address) => (
                          <option key={address.id} value={address.id}>
                            {address.label?.trim() || address.addressLine}
                            {address.isDefault ? ' (Default)' : ''}
                          </option>
                        ))}

                        <option value="manual">
                          Enter a different address
                        </option>
                      </select>
                    </label>
                  )}

                  <label>
                    Delivery area *

                    <select
                      value={checkout.deliveryAreaId}
                      onChange={(event) => {
                        updateCheckout(
                          'deliveryAreaId',
                          event.target.value,
                        );
                        updateCheckout('customArea', '');
                      }}
                    >
                      <option value="">Choose your area</option>

                      {deliveryAreas.map((area) => (
                        <option key={area.id} value={area.id}>
                          {area.name}
                          {area.typicalFeeKobo === null
                            ? ' - Fee to be confirmed'
                            : ` - ${formatMoney(area.typicalFeeKobo)}`}
                        </option>
                      ))}

                      <option value="other">
                        My area is not listed
                      </option>
                    </select>
                  </label>

                  {checkout.deliveryAreaId === 'other' && (
                    <label>
                      Enter your area *

                      <input
                        required
                        value={checkout.customArea}
                        onChange={(event) =>
                          updateCheckout('customArea', event.target.value)
                        }
                        placeholder="Your area or district"
                      />
                    </label>
                  )}

                  <label className="vt-form-full">
                    Full delivery address *

                    <textarea
                      required
                      maxLength={500}
                      autoComplete="street-address"
                      rows={2}
                      value={checkout.deliveryAddress}
                      onChange={(event) =>
                        updateCheckout(
                          'deliveryAddress',
                          event.target.value,
                        )
                      }
                      placeholder="House number, street, estate, landmark..."
                    />
                  </label>

                  {selectedArea && (
                    <p className="vt-fee-note vt-form-full">
                      {selectedArea.typicalFeeKobo === null
                        ? 'The delivery fee for this area will be confirmed by our team after you place your order.'
                        : `Delivery fee: ${formatMoney(selectedArea.typicalFeeKobo)}`}
                    </p>
                  )}

                  {checkout.deliveryAreaId === 'other' && (
                    <p className="vt-fee-note vt-form-full">
                      Our team will confirm the delivery fee for your area
                      after you place your order.
                    </p>
                  )}
                </div>
              )}

              <h3>Payment method</h3>

              <div className="vt-choice-row">
                <label
                  className={
                    checkout.paymentMethod === 'BANK_TRANSFER'
                      ? 'selected'
                      : ''
                  }
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="BANK_TRANSFER"
                    checked={checkout.paymentMethod === 'BANK_TRANSFER'}
                    onChange={() =>
                      updateCheckout('paymentMethod', 'BANK_TRANSFER')
                    }
                  />
                  Bank transfer
                </label>

                <label
                  className={
                    checkout.paymentMethod === 'CASH_ON_DELIVERY'
                      ? 'selected'
                      : ''
                  }
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="CASH_ON_DELIVERY"
                    checked={checkout.paymentMethod === 'CASH_ON_DELIVERY'}
                    onChange={() =>
                      updateCheckout('paymentMethod', 'CASH_ON_DELIVERY')
                    }
                  />
                  Cash on delivery
                </label>
              </div>

              <h3>Timing and special instructions</h3>

              <div className="vt-form-grid">
                <label className="vt-form-full">
                  When would you like your order? (optional)

                  <input
                    type="datetime-local"
                    value={checkout.requestedFor}
                    onChange={(event) =>
                      updateCheckout('requestedFor', event.target.value)
                    }
                  />

                  <small>
                    Preparation lead time applies. The server will validate
                    your requested time.
                  </small>
                </label>

                <label className="vt-form-full">
                  Additional notes (optional)

                  <textarea
                    rows={3}
                    maxLength={2000}
                    value={checkout.customerNote}
                    onChange={(event) =>
                      updateCheckout('customerNote', event.target.value)
                    }
                    placeholder="Any special instructions for your order?"
                  />
                </label>
              </div>
              <div className="vt-promotion-panel">
  <div className="vt-promotion-heading">
    <div>
      <h3>Have a promotion code?</h3>
      <p>Enter your discount code to save on your order.</p>
    </div>
    <span aria-hidden="true">%</span>
  </div>

  {appliedPromotion ? (
    <div className="vt-promotion-applied">
      <div>
        <strong>{appliedPromotion.code}</strong>
        <span>{appliedPromotion.name}</span>
        <small>
          You saved {formatMoney(appliedPromotion.discountKobo)}
        </small>
      </div>

      <button
        type="button"
        className="vt-promotion-remove"
        onClick={removePromotion}
        disabled={submitting}
      >
        Remove
      </button>
    </div>
  ) : (
    <div className="vt-promotion-entry">
      <input
        type="text"
        value={promotionCode}
        onChange={(event) => {
          setPromotionCode(event.target.value.toUpperCase());
          setPromotionMessage('');
        }}
        placeholder="Enter promotion code"
        maxLength={40}
        autoComplete="off"
        aria-label="Promotion code"
        disabled={validatingPromotion || submitting}
      />

      <button
        type="button"
        className="vt-button vt-button-gold"
        onClick={applyPromotion}
        disabled={validatingPromotion || submitting || !promotionCode.trim()}
      >
        {validatingPromotion ? 'Checking...' : 'Apply code'}
      </button>
    </div>
  )}

  {promotionMessage && (
    <p
      className={`vt-promotion-message ${
        appliedPromotion ? 'is-success' : 'is-info'
      }`}
      role="status"
    >
      {promotionMessage}
    </p>
  )}
</div>

              {checkoutError && (
                <div className="vt-alert vt-alert-error">
                  {checkoutError}
                </div>
              )}

             <div className="vt-checkout-breakdown">
  <div>
                  <span>Items subtotal</span>
                  {appliedDiscountKobo > 0 && (
  <div className="vt-checkout-discount">
    <span>
      Promotion discount
      {appliedPromotion ? ` (${appliedPromotion.code})` : ''}
    </span>
    <strong>-{formatMoney(appliedDiscountKobo)}</strong>
  </div>
)}
    <strong>{formatMoney(subtotalKobo)}</strong>
  </div>

  <div>
    <span>
      {checkout.deliveryMethod === 'PICKUP'
        ? 'Delivery fee'
        : 'Estimated delivery fee'}
    </span>

    <strong>
      {estimatedDeliveryFeeKobo === null
        ? 'To be confirmed'
        : formatMoney(estimatedDeliveryFeeKobo)}
    </strong>
  </div>

  <div className="vt-checkout-grand-total">
    <span>Estimated order total</span>

    <strong>
      {estimatedTotalKobo === null
        ? 'To be confirmed'
        : formatMoney(estimatedTotalKobo)}
    </strong>
  </div>
</div>

<p className="vt-checkout-disclaimer">
  {checkout.deliveryMethod === 'PICKUP'
    ? 'Your displayed total is the items subtotal. No delivery fee applies to pickup.'
    : estimatedDeliveryFeeKobo === null
      ? 'Your delivery fee has not yet been determined. Our team will confirm the delivery fee and final order total before payment.'
      : 'The delivery amount shown is an estimate based on your selected area. Our team will confirm the final delivery charge before payment.'}
</p>

              <button
                type="submit"
                className="vt-button vt-button-gold vt-place-order"
                disabled={
                  submitting ||
                  !acceptingOrders ||
                  cart.length === 0
                }
              >
                {submitting ? (
                  <>
                    <LoaderCircle className="vt-spin" size={18} />
                    Placing your order...
                  </>
                ) : (
                  <>
                    Place Order <ArrowRight size={17} />
                  </>
                )}
              </button>
            </form>
          </section>
        </div>
      )}

      {/* Bowl Sizes information gallery */}
      {bowlSizesOpen && (
        <div
          className="vt-bowl-guide-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setBowlSizesOpen(false);
            }
          }}
        >
          <section
            className="vt-bowl-guide-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vt-bowl-guide-title"
          >
            <button
              type="button"
              className="vt-bowl-guide-close"
              onClick={() => setBowlSizesOpen(false)}
              aria-label="Close bowl sizes guide"
            >
              <X size={22} />
            </button>

            <header className="vt-bowl-guide-heading">
              <span>VEE'S TASTE</span>
              <h2 id="vt-bowl-guide-title">Explore Our Bowl Sizes</h2>
              <p>Take a look at our available soup bowl options.</p>
            </header>

            <div className="vt-bowl-guide-image-wrap">
              <img
                src={bowlSizeImages[bowlSizeSlide]}
                alt={`Bowl sizes guide ${bowlSizeSlide + 1} of ${bowlSizeImages.length}`}
              />

              <button
                type="button"
                className="vt-bowl-guide-arrow vt-bowl-guide-prev"
                onClick={() =>
                  setBowlSizeSlide(
                    (current) =>
                      (current - 1 + bowlSizeImages.length) %
                      bowlSizeImages.length
                  )
                }
                aria-label="Previous bowl sizes image"
              >
                <ChevronLeft />
              </button>

              <button
                type="button"
                className="vt-bowl-guide-arrow vt-bowl-guide-next"
                onClick={() =>
                  setBowlSizeSlide(
                    (current) => (current + 1) % bowlSizeImages.length
                  )
                }
                aria-label="Next bowl sizes image"
              >
                <ChevronRight />
              </button>
            </div>

            <div className="vt-bowl-guide-dots">
              {bowlSizeImages.map((image, index) => (
                <button
                  key={image}
                  type="button"
                  className={bowlSizeSlide === index ? 'active' : ''}
                  onClick={() => setBowlSizeSlide(index)}
                  aria-label={`Show bowl sizes image ${index + 1}`}
                  aria-current={bowlSizeSlide === index ? 'true' : undefined}
                />
              ))}
            </div>

            <p className="vt-bowl-guide-note">
              Minimum soup order: 1.5 litres. Contact us for assistance with
              your preferred bowl capacity.
            </p>
          </section>
        </div>
      )}
      {/* Product details modal */}
      {detailProduct && (
        <div
          className="vt-product-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeProductDetails();
            }
          }}
        >
          <section
            ref={productModalRef}
            className="vt-product-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vt-product-modal-title"
          >
            <button
              ref={modalCloseButtonRef}
              type="button"
              className="vt-product-modal-close"
              onClick={closeProductDetails}
              aria-label="Close product details"
            >
              <X size={20} />
            </button>

            <div className="vt-product-modal-image">
              {detailProduct.imageUrl ? (
                <img
                  src={detailProduct.imageUrl}
                  alt={detailProduct.name}
                />
              ) : (
                <div className="vt-product-placeholder">
                  <Soup size={48} />
                </div>
              )}

              {detailProduct.isFeatured && (
                <span className="vt-featured">
                  Customer favourite
                </span>
              )}
            </div>

            <div className="vt-product-modal-content">
              <span className="vt-product-category">
                {detailProduct.category?.name}
              </span>

              <h2 id="vt-product-modal-title">
                {detailProduct.name}
              </h2>

              {detailProduct.description && (
                <p>{detailProduct.description}</p>
              )}

              {detailProduct.preparationMins !== null &&
                detailProduct.preparationMins !== undefined && (
                  <div className="vt-product-preparation">
                    <Clock3 size={16} />
                    <span>
                      Preparation time: {detailProduct.preparationMins} minutes
                    </span>
                  </div>
                )}

              {detailProduct.variants.length > 0 && (
                <label className="vt-variant-label">
                  Choose an option

                  <select
                    value={detailVariantId}
                    onChange={(event) => {
                      const variantId = event.target.value;

                      setDetailVariantId(variantId);

                      setSelectedVariants((current) => ({
                        ...current,
                        [detailProduct.id]: variantId,
                      }));
                    }}
                  >
                    <option value="" disabled>Select a size</option>

                    {detailProduct.variants.map((variant) => (
                      <option
                        key={variant.id}
                        value={variant.id}
                      >
                        {variant.name}
                        {variant.quantityValue
                          ? ` (${variant.quantityValue}${variant.quantityUnit ?? ''})`
                          : ''}{' '}
                        - {formatMoney(variant.priceKobo)}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="vt-product-modal-price">
                <span>Price</span>
                <strong>
                  {formatMoney(
                    detailProduct.variants.find(
                      (variant) => variant.id === detailVariantId,
                    )?.priceKobo ?? detailProduct.basePriceKobo,
                  )}
                </strong>
              </div>

              {detailProduct.minQuantity > 1 && (
                <p className="vt-product-minimum">
                  Minimum order: {detailProduct.minQuantity}
                </p>
              )}

              <div className="vt-product-modal-quantity">
                <span>Quantity</span>

                <div className="vt-quantity-control">
                  <button
                    type="button"
                    onClick={() =>
                      setDetailQuantity((current) =>
                        Math.max(detailProduct.minQuantity, current - 1),
                      )
                    }
                    disabled={
                      detailQuantity <= detailProduct.minQuantity
                    }
                    aria-label="Decrease quantity"
                  >
                    <Minus size={15} />
                  </button>

                  <span>{detailQuantity}</span>

                  <button
                    type="button"
                    onClick={() =>
                      setDetailQuantity((current) => current + 1)
                    }
                    aria-label="Increase quantity"
                  >
                    <Plus size={15} />
                  </button>
                </div>
              </div>

              <div className="vt-product-modal-total">
                <span>Item total</span>
                <strong>
                  {formatMoney(
                    (detailProduct.variants.find(
                      (variant) => variant.id === detailVariantId,
                    )?.priceKobo ?? detailProduct.basePriceKobo) *
                      detailQuantity,
                  )}
                </strong>
              </div>

              {!acceptingOrders && (
                <div className="vt-alert vt-alert-warning">
                  {closedMessage ||
                    'We are not accepting new orders at the moment.'}
                </div>
              )}

              <button
                type="button"
                className="vt-button vt-button-primary"
                onClick={addDetailedProductToCart}
                disabled={
                  !acceptingOrders ||
                  (detailProduct.variants.length > 0 &&
                    !detailProduct.variants.some(
                      (variant) => variant.id === detailVariantId,
                    ))
                }
              >
                <ShoppingBag size={17} />
                Add to cart
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
