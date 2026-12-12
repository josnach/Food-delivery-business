# VEE'S TASTE — System Design

**Version:** 1.0

## 1. Architecture approach

Use a modular monolith for the first release. The public website, customer account, admin portal, kitchen interface and dispatch interface share one backend API and PostgreSQL database. Modules are separated by business responsibility so they can be extracted later if scale justifies it.

## 2. Logical architecture

```mermaid
flowchart TB
  subgraph UI[React + TypeScript Frontend]
    WEB[Public Website]
    ACCOUNT[Customer Account]
    ADMIN[Admin Portal]
    KITCHEN[Kitchen Portal]
    DISPATCH[Dispatch Portal]
  end
  API[Express API]
  subgraph MODULES[Backend Modules]
    AUTH[Authentication and Authorization]
    CATALOG[Catalogue and Pricing]
    ORDER[Cart and Orders]
    CATERING[Catering and Quotations]
    PAYMENT[Payments]
    DELIVERY[Delivery]
    NOTIFY[Notifications]
    REPORT[Reporting and Audit]
  end
  DB[(PostgreSQL)]
  PROVIDERS[Paystack / WhatsApp / Email / SMS / Maps]
  UI --> API
  API --> MODULES
  MODULES --> DB
  MODULES --> PROVIDERS
```

## 3. Frontend application areas
- Public pages: Home, Menu, Product Details, Soup Bowls, Breakfast Trays, Lunch Trays, Corporate Catering, Event Catering, About and Contact.
- Customer pages: Account, Orders, Order Details, Addresses, Catering Requests, Quotations and Payments.
- Admin pages: Dashboard, Orders, Catalogue, Catering, Kitchen, Delivery, Customers, Payments, Reports, Staff and Settings.
- Staff pages should use role-aware navigation and route guards, but API authorization remains authoritative.

## 4. Backend module boundaries
- `auth`: login, sessions/tokens, password reset, role and permission checks.
- `catalog`: categories, products, variants, add-ons, availability.
- `pricing`: server-side product and order pricing.
- `orders`: cart validation, order creation, status history.
- `catering`: enquiries, quotations, revisions, booking conversion.
- `payments`: payment initiation, provider verification, webhooks, refunds.
- `kitchen`: preparation queue and task status.
- `delivery`: delivery zones, fee calculation, assignments and proof of delivery.
- `customers`: customer profiles, companies and addresses.
- `notifications`: templates, provider adapters and delivery logs.
- `reports`: operational and financial summaries.
- `audit`: immutable record of important administrative actions.

## 5. API conventions
- Base path: `/api`.
- JSON request and response bodies.
- ISO 8601 timestamps stored in UTC; display in Africa/Lagos.
- Currency amounts represented as integer kobo.
- Consistent error format: `{ "error": { "code": "...", "message": "...", "details": [] } }`.
- Pagination for list endpoints.
- Zod validation at API boundaries.
- Authentication and authorization middleware for protected endpoints.
- Idempotency for order creation and payment webhook processing.

## 6. Initial endpoint plan

### Public
- `GET /api/health`
- `GET /api/categories`
- `GET /api/products`
- `GET /api/products/:slug`
- `POST /api/catering/enquiries`

### Customer
- `GET /api/me`
- `GET /api/orders`
- `POST /api/orders`
- `GET /api/orders/:id`
- `POST /api/payments/initialize`
- `GET /api/payments/:reference/verify`

### Administration
- `GET /api/admin/dashboard`
- CRUD `/api/admin/categories`
- CRUD `/api/admin/products`
- `GET /api/admin/orders`
- `PATCH /api/admin/orders/:id/status`
- `GET /api/admin/catering/enquiries`
- `POST /api/admin/catering/quotations`
- `POST /api/admin/deliveries/:id/assign`

Endpoints are a target contract; only health and public product listing/detail are included in the initial code foundation.

## 7. Security
- Hash passwords using Argon2id or bcrypt with an appropriate work factor.
- Prefer secure, HTTP-only, SameSite cookies for browser sessions.
- Apply CSRF protection when cookie-based authentication is used.
- Enforce role and resource ownership checks in backend middleware/services.
- Never trust client-supplied prices, payment status or role.
- Verify payment provider signatures and transaction status server-side.
- Keep secrets only in backend environment variables.
- Validate and limit uploaded file types and sizes.
- Apply rate limiting to authentication and public submission endpoints.
- Log sensitive administrative actions without logging secrets or full payment credentials.

## 8. Deployment
Recommended initial deployment:
- Frontend: Vercel or equivalent static hosting.
- Backend: managed Node.js hosting or a maintained VPS.
- Database: managed PostgreSQL.
- Images: Cloudinary or object storage.
- HTTPS required in production.
- Automated database backups and restore drills.
- Separate development, staging and production environments.
