# VEE'S TASTE — Workflows and Acceptance Criteria

**Version:** 1.0

## 1. Standard order workflow
1. Customer browses available catalogue items.
2. Customer selects product, variant, add-ons and quantity.
3. Customer chooses pickup or delivery.
4. Backend validates availability and recalculates all amounts.
5. Customer confirms order and selects a payment method.
6. Payment is verified server-side.
7. Order is accepted into the operational queue.
8. Kitchen prepares the order.
9. Order becomes ready for pickup or dispatch.
10. Delivery is assigned when applicable.
11. Order is marked completed after fulfilment.

### Acceptance criteria
- Unavailable products cannot be ordered.
- Quantity and minimum-order rules are enforced by the backend.
- Client-calculated totals are never trusted.
- Duplicate checkout submissions do not create duplicate orders.
- An unverified payment cannot mark an order as paid.
- Every status transition is timestamped and attributable.

## 2. Soup order workflow
- Customer selects a soup.
- Available litre sizes and prices are shown.
- Customer selects proteins and extras.
- Backend calculates price from configured rules.
- If request is outside standard limits, customer can submit a quotation request.
- Preparation lead time and delivery/pickup options are validated.

### Acceptance criteria
- Standard soup ordering starts at 2 litres.
- Each soup can have its own enabled sizes and prices.
- Protein and add-on charges are included in server-calculated totals.
- Custom requests are not automatically priced unless a valid pricing rule exists.

## 3. Catering workflow
1. Customer submits corporate or event enquiry.
2. Catering staff reviews date, guest count, location and requirements.
3. Staff creates a quotation with expiry and terms.
4. Customer accepts or requests revision.
5. Required deposit is recorded and verified.
6. Booking is confirmed under configured business rules.
7. Preparation and service are scheduled.
8. Final balance and completion are recorded.

### Acceptance criteria
- An enquiry is not automatically a booking.
- A quotation can be revised while retaining prior versions.
- Booking confirmation follows configured acceptance/deposit rules.
- Date conflicts and unavailable capacity are flagged for staff review.
- Deposit and balance are separately visible.

## 4. Delivery workflow
- Delivery method is selected at checkout.
- Delivery fee is calculated using configured zone/rule.
- Dispatch manager assigns an in-house rider or records third-party provider.
- Rider updates assigned delivery status.
- Proof of delivery or failure reason is recorded.
- Customer sees appropriate status updates.

## 5. Operational safety rules
- Kitchen staff cannot access finance administration.
- Riders can access only assigned deliveries and required customer delivery details.
- Customers can access only their own orders, addresses, payments and catering records.
- Administrative permission checks must be enforced by the API, not just hidden navigation.
