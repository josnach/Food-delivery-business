# VEE'S TASTE — Web Platform

Premium food ordering, delivery and catering platform for VEE'S TASTE, Abuja, Nigeria.

## Current delivery

This repository is the initial application foundation. It includes:
- Product requirements and technical documentation.
- React + TypeScript + Vite customer-facing website.
- Initial admin dashboard shell.
- Express + TypeScript API with health and product endpoints.
- Prisma/PostgreSQL schema foundation.
- Environment examples and local development instructions.

**Important:** Payment processing, production authentication, live rider tracking, WhatsApp/SMS delivery, and complete order/catering workflows are not yet implemented. They are explicitly staged in the roadmap and must not be treated as production-ready.

## Requirements
- Node.js 20+
- npm 10+
- PostgreSQL 15+

## Setup

```bash
npm install
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Configure `DATABASE_URL` in `backend/.env`, then:

```bash
npm run db:generate
npm run db:migrate
npm run dev
```

Frontend: http://localhost:5173
Backend: http://localhost:4000/api/health

## Workspace commands

```bash
npm run dev
npm run build
npm run typecheck
npm run db:generate
npm run db:migrate
npm run db:studio
```

## Project structure

```text
vees-taste-platform/
  docs/
    01-product-requirements.md
    02-system-design.md
    03-database-design.md
    04-workflows-and-acceptance.md
    05-roadmap-and-decisions.md
  frontend/
    src/
      components/
      pages/
      lib/
      styles/
  backend/
    prisma/schema.prisma
    src/
      routes/
      lib/
```

## Branding
The supplied VEE'S TASTE logo is the source of truth. The initial digital palette is an approximation:
- Gold: `#B88632`
- Warm ivory: `#F5F0E7`
- Deep green: `#173B2D`
- Charcoal: `#29251F`
- Champagne: `#D8C6A3`

Replace `frontend/public/brand/vees-taste-logo.png` with the clean original logo asset before launch. Do not recreate or distort the logo.

## Development principles
- All prices are integer kobo in APIs and the database.
- The backend is authoritative for totals, discounts, delivery fees and payment state.
- Order items retain a snapshot of product names and prices at purchase time.
- Payment success must be verified server-side with the payment provider.
- Customer, staff and administrator permissions must be enforced by the API.
- Do not expose secrets in frontend environment variables.
