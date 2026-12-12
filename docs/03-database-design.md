# VEE'S TASTE — Database Design

**Version:** 1.0

## 1. Database principles
- PostgreSQL is the system of record.
- Prisma manages schema and migrations.
- Monetary values are integer kobo.
- Store timestamps in UTC and render in Africa/Lagos.
- Preserve snapshots of purchased product names, variants and unit prices in order items.
- Do not delete financial records; use reversals/refunds and audit records.
- Use explicit status enums and status-history tables for important workflows.

## 2. Initial entities
| Domain | Entities |
|---|---|
| Identity | User, Role |
| Customers | Customer, Address, Company |
| Catalogue | Category, Product, ProductVariant |
| Orders | Order, OrderItem, OrderStatusHistory |
| Catering | CateringEnquiry, CateringQuotation, CateringBooking |
| Payments | Payment |
| Delivery | Delivery |
| Audit | AuditLog |

## 3. Key relationships
```mermaid
erDiagram
  CUSTOMER ||--o{ ADDRESS : has
  CUSTOMER ||--o{ ORDER : places
  CUSTOMER ||--o{ CATERING_ENQUIRY : submits
  COMPANY ||--o{ CATERING_ENQUIRY : requests
  CATEGORY ||--o{ PRODUCT : contains
  PRODUCT ||--o{ PRODUCT_VARIANT : offers
  ORDER ||--|{ ORDER_ITEM : contains
  PRODUCT ||--o{ ORDER_ITEM : snapshot_source
  ORDER ||--o{ PAYMENT : receives
  ORDER ||--o| DELIVERY : fulfilled_by
  CATERING_ENQUIRY ||--o{ CATERING_QUOTATION : receives
  CATERING_QUOTATION ||--o| CATERING_BOOKING : accepted_as
```

## 4. Pricing and order integrity
- Product and variant prices are stored in kobo.
- Client sends product/variant identifiers and quantities, not trusted totals.
- Backend fetches current prices and computes subtotal, discount, delivery fee and grand total.
- OrderItem stores product name, variant description and unit price snapshots.
- Payment records refer to an order or booking and retain provider references.
- Payment status is only changed after verified provider confirmation or authorised manual reconciliation.

## 5. Planned extensions
- Product add-ons and configurable options.
- Soup litre-size and protein configuration.
- Catering quotation line items and revision history.
- Delivery zones and pricing rules.
- Kitchen tasks and preparation batches.
- Inventory ingredients, recipes and stock movements.
- Notification delivery logs.
- Recurring corporate meal schedules.
