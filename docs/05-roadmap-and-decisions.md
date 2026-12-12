# VEE'S TASTE — Roadmap and Decision Register

**Version:** 1.0
**Status:** Living document

## 1. Agreed decisions
| Topic | Decision |
|---|---|
| Brand | VEE'S TASTE |
| Location | Abuja, Nigeria |
| Positioning | Premium |
| Existing logo | Use as primary brand source |
| Visual direction | Gold, warm ivory, champagne and deep green, refined from logo |
| Ordering | Instant checkout for standard menu; request/quotation for bulk and catering |
| Delivery | In-house riders and third-party services |
| Customer segments | Individuals/families, corporate organisations, event customers |
| Stack | React, TypeScript, Express, Prisma, PostgreSQL |
| Currency | NGN |
| Timezone | Africa/Lagos |

## 2. Owner confirmations still required
- Official logo file in a clean, preferably transparent format.
- Food catalogue, soup varieties and actual prices.
- Which soup sizes each variety supports.
- Protein options and add-on pricing.
- Tray/package names, contents and prices.
- Kitchen operating hours and immediate-delivery availability.
- Preparation lead times for regular and bulk orders.
- Abuja delivery areas, delivery charges and free-delivery rules.
- Pickup address and pickup availability.
- Catering deposit percentage and payment deadlines.
- Cancellation, rescheduling and refund policies.
- Corporate invoicing and credit terms.
- Preferred WhatsApp Business, email and SMS providers.
- Staff roles and approval responsibilities.

## 3. Delivery roadmap

### Phase 0 — Foundation
- Product documentation.
- Repository structure.
- Brand design tokens.
- Frontend and backend setup.
- Database schema foundation.
- Health and catalogue API.
- Initial responsive homepage and admin shell.

### Phase 1 — Commerce
- Catalogue administration.
- Product variants and add-ons.
- Soup size/protein configuration.
- Cart and checkout.
- Order creation and status management.
- Paystack integration and verification.
- Customer order history.

### Phase 2 — Catering
- Corporate and event enquiry forms.
- Quotation creation and revisions.
- Customer quotation acceptance.
- Deposit and balance handling.
- Booking calendar and fulfilment.

### Phase 3 — Operations
- Kitchen queue.
- Dispatch and rider assignment.
- Third-party dispatch records.
- Notifications.
- Customer order tracking.

### Phase 4 — Growth
- Corporate accounts and recurring orders.
- Inventory and recipe costing.
- Advanced analytics.
- Loyalty and promotions.

## 4. Change management
New owner requirements should be added to this decision register and the relevant PRD, workflow, database and acceptance criteria. Existing agreed behaviour should not be silently changed. Each new feature should identify its user, business rule, data impact, permissions, notifications and acceptance tests.

## 5. Implementation progress (28 November 2026)
- [x] Documentation baseline (PRD, system design, database design, workflows and roadmap).
- [x] React/Vite customer website foundation and admin workspace shell.
- [x] Express API health endpoint and public catalogue endpoints.
- [x] Public catering enquiry submission endpoint with server-side validation and generated enquiry reference.
- [x] Responsive catering enquiry form connected to the API.
- [ ] Authenticated administration for reviewing enquiries and preparing quotations.
- [ ] Production catalogue administration and owner-supplied menu data.
- [ ] Cart, checkout, payment provider integration and order workflow.

The catering enquiry form is a working first business workflow once PostgreSQL is configured and Prisma migrations are applied. It does not yet send email, WhatsApp or SMS notifications. No payment is collected by this form.
