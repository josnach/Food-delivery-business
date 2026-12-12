# VEE'S TASTE — Product Requirements Document (PRD)

**Version:** 1.0
**Status:** Initial baseline; expected to evolve with additional owner requirements
**Business location:** Abuja, Nigeria
**Currency:** Nigerian naira (NGN)
**Timezone:** Africa/Lagos

## 1. Product vision

Build a premium digital platform through which individuals, families, corporate organisations and event customers can discover VEE'S TASTE services, order food, request catering quotations, arrange delivery and manage their transactions. Provide the business with one operational system for orders, catering enquiries, customers, kitchen preparation and dispatch.

The product is more than a brochure website. It is a customer commerce platform and an internal business operations application.

## 2. Business services in scope

1. **Bulk orders and soup bowls:** Soup orders from a minimum of 2 litres, with configurable sizes, proteins, extras, custom quantities and quotation handling for exceptional requests.
2. **Food delivery:** Online orders at any time, subject to configurable kitchen availability, preparation lead time and delivery coverage.
3. **Corporate catering:** Office meals, staff feeding, meetings, conferences and recurring arrangements.
4. **Social event catering:** Weddings, birthdays, celebrations and other events.
5. **Premium breakfast and lunch trays:** Individual, group and corporate packages with configurable contents and quantities.

## 3. Business model

The platform supports two commercial flows:

### 3.1 Standard catalogue orders
- Customer selects an available product or package.
- Customer selects configured variants, add-ons and quantity.
- System calculates a provisional cart.
- Backend recalculates and validates all prices at checkout.
- Customer selects pickup or delivery and a time preference.
- Customer pays using an enabled payment method.
- Backend verifies payment before marking the payment as successful.
- Order enters the business order workflow.

### 3.2 Request and quotation orders
Used for custom bulk requests, corporate catering and social events.
- Customer submits requirements.
- Staff reviews feasibility, date, quantity, location and menu.
- Staff creates and sends a quotation.
- Customer accepts or requests revision.
- Customer pays the required deposit.
- Booking is confirmed only when the configured acceptance and deposit rules are satisfied.
- Remaining balance and fulfilment are tracked separately.

## 4. Target users

### Customer types
- Individual and family customers.
- Corporate organisations and office administrators.
- Event organisers and private event customers.

### Internal roles
- Super Administrator: system-wide configuration and access.
- Business Owner: business oversight, orders, catering, payments and reports.
- Operations Manager: day-to-day order, kitchen and dispatch coordination.
- Order Manager: regular order processing and customer communication.
- Kitchen Staff: preparation tasks and kitchen status updates.
- Dispatch Manager: rider allocation and delivery monitoring.
- Delivery Rider: assigned deliveries and delivery status updates only.
- Catering Manager: catering enquiries, quotations and bookings.
- Accountant: payment records, reconciliation and financial reports.

Role names and permissions are configurable decisions to confirm with the owner before production.

## 5. Functional requirements

### 5.1 Public website
- Responsive homepage and service discovery.
- Menu and product categories.
- Product detail pages with images, descriptions, pricing and options.
- Dedicated soup, breakfast and lunch experiences.
- Corporate and event catering landing pages.
- About, contact, policies and FAQ pages.
- Search and category filtering.
- WhatsApp contact entry point.
- SEO metadata and shareable product pages.

### 5.2 Catalogue management
- Create and edit categories and products.
- Upload product images.
- Configure product type, description, price and availability.
- Configure variants, litre sizes, tray/package sizes and add-ons.
- Configure minimum quantities and preparation lead times.
- Temporarily mark items unavailable.
- Maintain product price and availability history in later iterations.

### 5.3 Soup and bulk ordering
- Minimum standard quantity of 2 litres.
- Configurable litre sizes per soup.
- Configurable proteins and add-on prices.
- Custom quantity request where permitted.
- Special instructions.
- Bulk discounts and minimum lead times.
- Request quotation when an order falls outside standard rules.

### 5.4 Breakfast and lunch trays
- Configurable packages and included items.
- Optional extras and substitutions where allowed.
- Quantity of trays.
- Minimum order quantities.
- Scheduled delivery.
- Dietary and preparation instructions.
- Corporate volume pricing where configured.

### 5.5 Corporate catering
- Organisation and contact information.
- Delivery/venue location.
- Number of people or employees.
- Meal type and frequency.
- Start date and schedule.
- Budget indication.
- Requirements and attachments.
- Quotations, revisions, acceptance, deposits and recurring arrangements.

### 5.6 Event catering
- Event type and date.
- Venue and location.
- Guest estimate.
- Menu preferences and service style.
- Setup/serving requirements.
- Budget indication.
- Attachments and notes.
- Quotation, acceptance, deposit and booking workflow.

### 5.7 Checkout and payments
- Guest checkout and registered checkout.
- Delivery or pickup selection.
- Address and delivery zone validation.
- Server-calculated totals.
- Paystack integration planned.
- Bank transfer/manual verification option if enabled.
- Payment references, receipts, refunds and reconciliation.
- Provider webhooks and server-side verification required.

### 5.8 Delivery
- Abuja delivery coverage and configurable zones.
- Delivery fee rules.
- In-house rider and third-party dispatch support.
- Rider assignment.
- Delivery status history.
- Proof of delivery and failed delivery reasons.
- Customer-facing status tracking.
- Live GPS tracking is a later enhancement, not part of the initial foundation.

### 5.9 Kitchen operations
- Confirmed orders visible to kitchen.
- Preparation queue and due times.
- Item quantities and special instructions.
- Preparation status updates.
- Ready-for-pickup/dispatch status.
- Staff access limited to operational information.

### 5.10 Customer accounts
- Profile and contact details.
- Multiple saved addresses.
- Order history and reorder.
- Catering enquiries and quotations.
- Payment history and receipts.
- Notification preferences.

### 5.11 Administration
- Business overview.
- Orders and order history.
- Product/category management.
- Soup and tray configuration.
- Catering enquiries, quotations and bookings.
- Kitchen queue.
- Delivery management.
- Customer/company records.
- Payment records and reports.
- Staff accounts and permissions.
- Business settings and audit trail.

### 5.12 Notifications
Planned channels: WhatsApp Business API, email and SMS, subject to provider selection and customer consent.
Events include order received, payment verified, order accepted, preparation started, ready, rider assigned, dispatched, delivered, catering enquiry received, quotation sent, deposit received and booking confirmed.

## 6. Non-functional requirements
- Responsive and accessible interfaces.
- Secure authentication and server-enforced authorization.
- Backend-authoritative pricing and payment state.
- Database backups and tested restoration process.
- Structured logs and error monitoring.
- Rate limiting and secure file upload handling.
- SEO-friendly public pages.
- Performance-conscious image delivery.
- Audit history for sensitive administrative and financial actions.
- Data minimisation and appropriate retention policies.

## 7. Out of scope for initial foundation
- Full accounting/ERP.
- Automated ingredient inventory and recipe costing.
- Live GPS fleet tracking.
- Native iOS/Android applications.
- Automated subscription billing.
- AI meal recommendations.

These can be considered after the core ordering and catering workflows are stable.

## 8. Success measures
- Number of completed online orders.
- Checkout conversion rate.
- Catering enquiries and quotation acceptance rate.
- Repeat customer rate.
- On-time fulfilment rate.
- Average order value.
- Corporate recurring customer count.
- Order cancellation and failed delivery rates.
- Payment reconciliation accuracy.
