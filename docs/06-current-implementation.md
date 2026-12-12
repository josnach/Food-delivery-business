# VEE'S TASTE — Current Implementation Notes

**Updated:** 28 November 2026

## Implemented foundation

- Public React + TypeScript website with premium gold, ivory and deep-green styling.
- Initial admin dashboard shell at `/admin` (not yet authenticated or connected to live operational data).
- Express API with security headers, CORS configuration, JSON request limits and health endpoint.
- Public product list and product detail endpoints backed by Prisma.
- Catering enquiry API: `POST /api/catering/enquiries`.
- Responsive corporate, social-event and custom bulk-order enquiry form on the public website.

## Catering enquiry API contract

`POST /api/catering/enquiries`

Example request:

```json
{
  "type": "CORPORATE",
  "contactName": "Ada Example",
  "organisation": "Example Limited",
  "email": "ada@example.com",
  "phone": "08000000000",
  "eventName": "Quarterly staff lunch",
  "eventDate": "2026-12-15T11:00:00.000Z",
  "guestCount": 45,
  "venueAddress": "Wuse 2, Abuja",
  "requirements": "Lunch packs for 45 staff, with vegetarian options."
}
```

`type` accepts `CORPORATE`, `SOCIAL_EVENT` or `CUSTOM_BULK`. `contactName`, valid email, phone and requirements are required. Event date, organisation, event name, guest count and venue are optional.

Successful response: HTTP `201`, containing a generated enquiry reference and creation timestamp. Validation failures return HTTP `400`. The API stores enquiries with status `NEW` for staff review.

## Local setup

From the project root:

```bash
npm install
```

Copy `backend/.env.example` to `backend/.env`, set a PostgreSQL `DATABASE_URL`, then run:

```bash
npm run db:generate
npm run db:migrate
npm run dev
```

Frontend: `http://localhost:5173`
API health: `http://localhost:4000/api/health`

## Important limitations

- The catalogue currently has no owner-approved menu data or seed products. The homepage food cards are visual sample content and are not a live orderable catalogue.
- No online checkout or payment collection is enabled.
- The admin dashboard is a presentation shell, not a secured staff portal.
- No automatic email, SMS or WhatsApp notification is sent after enquiry submission.
- Prices, delivery zones, fees, pickup details and preparation schedules must be supplied by the business before checkout is activated.
- Replace the brand placeholder with the owner's clean logo file; do not recreate the logo from text.
