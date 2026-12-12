
import { Router } from 'express';
import { randomBytes } from 'crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireRoles, type AuthenticatedUser } from '../middleware/adminAuth';


function auditCateringChange(
  tx: Prisma.TransactionClient,
  action: string,
  enquiryId: string,
  metadata: Prisma.InputJsonObject,
  actor: AuthenticatedUser | undefined,
  ipAddress: string | undefined,
) {
  const actorName =
    [actor?.firstName, actor?.lastName].filter(Boolean).join(' ') ||
    (actor?.role === 'ADMIN'
      ? actor?.email || 'Environment administrator'
      : 'Unknown staff');

  return tx.auditLog.create({
    data: {
      actorUserId: actor?.id ?? null,
      action,
      entityType: 'CateringEnquiry',
      entityId: enquiryId,
      ipAddress: ipAddress ?? null,
      metadata: {
        ...metadata,
        actorName,
        actorEmail: actor?.email ?? null,
        actorRole: actor?.role ?? 'UNKNOWN',
      },
    },
  });
}

export const adminCateringRouter = Router();

adminCateringRouter.use(requireRoles('ADMIN', 'MANAGER', 'CATERING'));

const enquiryStatuses = [
  'NEW',
  'UNDER_REVIEW',
  'QUOTED',
  'ACCEPTED',
  'DECLINED',
  'CONVERTED',
  'CLOSED',
] as const;

const manualStatuses = [
  'NEW',
  'UNDER_REVIEW',
  'DECLINED',
  'CLOSED',
] as const;

const cateringTypes = [
  'CORPORATE',
  'SOCIAL_EVENT',
  'CUSTOM_BULK',
] as const;

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(150).optional(),
  status: z.enum(enquiryStatuses).optional(),
  type: z.enum(cateringTypes).optional(),
});

const statusSchema = z.object({
  status: z.enum(manualStatuses),
});

const quotationSchema = z.object({
  totalKobo: z.number().int().positive(),
  depositKobo: z.number().int().min(0),
  validUntil: z.string().datetime().nullable().optional(),
  terms: z.string().trim().max(5000).nullable().optional(),
}).refine(
  (value) => value.depositKobo <= value.totalKobo,
  {
    message: 'The deposit cannot be greater than the quotation total.',
    path: ['depositKobo'],
  },
);

/**
 * Returns the beginning of the current calendar day in Africa/Lagos.
 *
 * The returned Date is a UTC instant representing midnight in Lagos.
 * This avoids relying on the server machine's local timezone.
 */
function getLagosStartOfDay(): Date {
  const now = new Date();

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;

  if (!year || !month || !day) {
    throw new Error('Unable to determine the current Lagos date.');
  }

  return new Date(`${year}-${month}-${day}T00:00:00+01:00`);
}

function makeBookingReference() {
  return `VT-CB-${Date.now().toString(36).toUpperCase()}-${randomBytes(4)
    .toString('hex')
    .toUpperCase()}`;
}

// -----------------------------------------------------------------------------
// SUMMARY
// -----------------------------------------------------------------------------

adminCateringRouter.get('/summary', async (_req, res, next) => {
  try {
    const today = getLagosStartOfDay();

    const [
      total,
      newCount,
      underReview,
      quoted,
      accepted,
      converted,
      upcomingEvents,
      grouped,
    ] = await Promise.all([
      prisma.cateringEnquiry.count(),

      prisma.cateringEnquiry.count({
        where: { status: 'NEW' },
      }),

      prisma.cateringEnquiry.count({
        where: { status: 'UNDER_REVIEW' },
      }),

      prisma.cateringEnquiry.count({
        where: { status: 'QUOTED' },
      }),

      prisma.cateringEnquiry.count({
        where: { status: 'ACCEPTED' },
      }),

      prisma.cateringEnquiry.count({
        where: { status: 'CONVERTED' },
      }),

      prisma.cateringEnquiry.count({
        where: {
          eventDate: { gte: today },
          status: { notIn: ['DECLINED', 'CLOSED'] },
        },
      }),

      prisma.cateringEnquiry.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
    ]);

    res.json({
      data: {
        total,
        new: newCount,
        underReview,
        quoted,
        accepted,
        converted,
        upcomingEvents,
        byStatus: grouped.map((item) => ({
          status: item.status,
          count: item._count._all,
        })),
      },
    });
  } catch (error) {
    next(error);
  }
});

// -----------------------------------------------------------------------------
// PAGINATED ENQUIRY LIST
// -----------------------------------------------------------------------------

adminCateringRouter.get('/', async (req, res, next) => {
  try {
    const parsed = listQuerySchema.safeParse(req.query);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          message: 'Invalid enquiry filters.',
          details: parsed.error.flatten(),
        },
      });
    }

    const { page, pageSize, search, status, type } = parsed.data;

    const where = {
      ...(status ? { status } : {}),
      ...(type ? { type } : {}),
      ...(search
        ? {
            OR: [
              {
                reference: {
                  contains: search,
                  mode: 'insensitive' as const,
                },
              },
              {
                contactName: {
                  contains: search,
                  mode: 'insensitive' as const,
                },
              },
              {
                organisation: {
                  contains: search,
                  mode: 'insensitive' as const,
                },
              },
              {
                email: {
                  contains: search,
                  mode: 'insensitive' as const,
                },
              },
              {
                phone: {
                  contains: search,
                  mode: 'insensitive' as const,
                },
              },
              {
                eventName: {
                  contains: search,
                  mode: 'insensitive' as const,
                },
              },
            ],
          }
        : {}),
    };

    const [data, total] = await Promise.all([
      prisma.cateringEnquiry.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          quotations: {
            orderBy: { version: 'desc' },
            take: 1,
            include: { booking: true },
          },
          _count: {
            select: { quotations: true },
          },
        },
      }),

      prisma.cateringEnquiry.count({ where }),
    ]);

    res.json({
      data,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  } catch (error) {
    next(error);
  }
});

// -----------------------------------------------------------------------------
// FULL ENQUIRY DETAILS AND QUOTATION HISTORY
// -----------------------------------------------------------------------------

adminCateringRouter.get('/:id', async (req, res, next) => {
    try {
      const startedAt = Date.now();
    const enquiry = await prisma.cateringEnquiry.findUnique({
      where: { id: req.params.id },
      include: {
        quotations: {
          orderBy: { version: 'desc' },
          include: { booking: true },
        },
      },
    });
         console.info(
  `[admin-catering] Enquiry details database query: ${Date.now() - startedAt}ms`,
);

    if (!enquiry) {
      return res.status(404).json({
        error: { message: 'Catering enquiry not found.' },
      });
        }


    res.json({ data: enquiry });
  } catch (error) {
    next(error);
  }
});

// -----------------------------------------------------------------------------
// MANUAL ENQUIRY STATUS UPDATE
// -----------------------------------------------------------------------------

adminCateringRouter.patch('/:id/status', async (req, res, next) => {
  try {
    const parsed = statusSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          message: 'Invalid manual enquiry status.',
          details: parsed.error.flatten(),
        },
      });
    }

    const existing = await prisma.cateringEnquiry.findUnique({
      where: { id: req.params.id },
      select: {
        id: true,
        status: true,
      },
    });

    if (!existing) {
      return res.status(404).json({
        error: { message: 'Catering enquiry not found.' },
      });
    }

    if (['ACCEPTED', 'CONVERTED'].includes(existing.status)) {
      return res.status(409).json({
        error: {
          message:
            'Accepted or converted enquiries must be managed through their quotation and booking actions.',
        },
      });
    }

    const actor = res.locals.auth as AuthenticatedUser | undefined;

    const enquiry = await prisma.$transaction(async (tx) => {
      const updated = await tx.cateringEnquiry.update({
        where: { id: req.params.id },
        data: { status: parsed.data.status },
      });

      await auditCateringChange(
        tx,
        'CATERING_STATUS_UPDATED',
        updated.id,
        {
          from: existing.status,
          to: updated.status,
        },
        actor,
        req.ip,
      );

      return updated;
    });

    res.json({
      data: enquiry,
      message: 'Catering enquiry status updated.',
    });
  } catch (error) {
    next(error);
  }
});

// -----------------------------------------------------------------------------
// CREATE A NEW QUOTATION VERSION
// -----------------------------------------------------------------------------

adminCateringRouter.post('/:id/quotations', async (req, res, next) => {
  try {
    const parsed = quotationSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          message: 'Invalid quotation details.',
          details: parsed.error.flatten(),
        },
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      const enquiry = await tx.cateringEnquiry.findUnique({
        where: { id: req.params.id },
        select: {
          id: true,
          status: true,
        },
      });

      if (!enquiry) {
        throw new Error('CATERING_ENQUIRY_NOT_FOUND');
      }

      if (
        ['DECLINED', 'CLOSED', 'CONVERTED', 'ACCEPTED'].includes(
          enquiry.status,
        )
      ) {
        throw new Error('CATERING_ENQUIRY_NOT_OPEN');
      }

      const latest = await tx.cateringQuotation.findFirst({
        where: { enquiryId: enquiry.id },
        orderBy: { version: 'desc' },
        select: { version: true },
      });

      const quotation = await tx.cateringQuotation.create({
        data: {
          enquiryId: enquiry.id,
          version: (latest?.version ?? 0) + 1,
          totalKobo: parsed.data.totalKobo,
          depositKobo: parsed.data.depositKobo,
          validUntil: parsed.data.validUntil
            ? new Date(parsed.data.validUntil)
            : null,
          terms: parsed.data.terms || null,
          status: 'SENT',
        },
      });

      await tx.cateringEnquiry.update({
        where: { id: enquiry.id },
        data: { status: 'QUOTED' },
      });

      const actor = res.locals.auth as AuthenticatedUser | undefined;

      await auditCateringChange(
        tx,
        'CATERING_QUOTATION_CREATED',
        enquiry.id,
        {
          quotationId: quotation.id,
          version: quotation.version,
          totalKobo: quotation.totalKobo,
          depositKobo: quotation.depositKobo,
          validUntil: quotation.validUntil?.toISOString() ?? null,
          previousStatus: enquiry.status,
          newStatus: 'QUOTED',
        },
        actor,
        req.ip,
      );

      return quotation;
    });

    res.status(201).json({
      data: result,
      message: 'Quotation created successfully.',
    });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'CATERING_ENQUIRY_NOT_FOUND') {
        return res.status(404).json({
          error: { message: 'Catering enquiry not found.' },
        });
      }

      if (error.message === 'CATERING_ENQUIRY_NOT_OPEN') {
        return res.status(409).json({
          error: {
            message: 'A new quotation cannot be created for this enquiry.',
          },
        });
      }
    }

    next(error);
  }
});

// -----------------------------------------------------------------------------
// ACCEPT A QUOTATION
// -----------------------------------------------------------------------------

adminCateringRouter.post(
  '/:id/quotations/:quotationId/accept',
  async (req, res, next) => {
    try {
      const result = await prisma.$transaction(async (tx) => {
        const enquiry = await tx.cateringEnquiry.findUnique({
          where: { id: req.params.id },
          select: {
            id: true,
            status: true,
          },
        });

        if (!enquiry) {
          throw new Error('CATERING_ENQUIRY_NOT_FOUND');
        }

        // Only a quoted enquiry can accept a quotation.
        // This prevents accepting a second quotation version.
        if (enquiry.status !== 'QUOTED') {
          throw new Error('CATERING_ENQUIRY_NOT_OPEN');
        }

        const quotation = await tx.cateringQuotation.findFirst({
          where: {
            id: req.params.quotationId,
            enquiryId: enquiry.id,
          },
        });

        if (!quotation) {
          throw new Error('CATERING_QUOTATION_NOT_FOUND');
        }

        if (quotation.status !== 'SENT') {
          throw new Error('CATERING_QUOTATION_NOT_PENDING');
        }

        if (quotation.validUntil && quotation.validUntil < new Date()) {
          throw new Error('CATERING_QUOTATION_EXPIRED');
        }

        const existingBooking = await tx.cateringBooking.findFirst({
          where: {
            quotation: {
              enquiryId: enquiry.id,
            },
          },
          select: { id: true },
        });

        if (existingBooking) {
          throw new Error('CATERING_BOOKING_ALREADY_EXISTS');
        }

        // Atomically claim the enquiry so only one quotation can be accepted.
        const claimed = await tx.cateringEnquiry.updateMany({
          where: {
            id: enquiry.id,
            status: 'QUOTED',
          },
          data: {
            status: 'ACCEPTED',
          },
        });

        if (claimed.count !== 1) {
          throw new Error('CATERING_ENQUIRY_ALREADY_ACCEPTED');
        }

        // Conditionally update the quotation as an additional safeguard.
        const updated = await tx.cateringQuotation.updateMany({
          where: {
            id: quotation.id,
            enquiryId: enquiry.id,
            status: 'SENT',
          },
          data: {
            status: 'ACCEPTED',
          },
        });

        if (updated.count !== 1) {
          throw new Error('CATERING_QUOTATION_NOT_PENDING');
        }


        const actor = res.locals.auth as AuthenticatedUser | undefined;

        await auditCateringChange(
          tx,
          'CATERING_QUOTATION_ACCEPTED',
          enquiry.id,
          {
            quotationId: quotation.id,
            version: quotation.version,
            totalKobo: quotation.totalKobo,
            depositKobo: quotation.depositKobo,
            from: 'QUOTED',
            to: 'ACCEPTED',
          },
          actor,
          req.ip,
        );

        return tx.cateringQuotation.findUnique({
          where: { id: quotation.id },
        });
      });

      res.json({
        data: result,
        message: 'Quotation acceptance recorded successfully.',
      });
    } catch (error) {
      if (error instanceof Error) {
        const errors: Record<string, { status: number; message: string }> = {
          CATERING_ENQUIRY_NOT_FOUND: {
            status: 404,
            message: 'Catering enquiry not found.',
          },
          CATERING_ENQUIRY_NOT_OPEN: {
            status: 409,
            message: 'This enquiry cannot accept a quotation.',
          },
          CATERING_ENQUIRY_ALREADY_ACCEPTED: {
            status: 409,
            message:
              'Another quotation has already been accepted for this enquiry.',
          },
          CATERING_QUOTATION_NOT_FOUND: {
            status: 404,
            message: 'Quotation not found for this enquiry.',
          },
          CATERING_QUOTATION_NOT_PENDING: {
            status: 409,
            message: 'This quotation is no longer awaiting acceptance.',
          },
          CATERING_QUOTATION_EXPIRED: {
            status: 409,
            message: 'This quotation has expired.',
          },
          CATERING_BOOKING_ALREADY_EXISTS: {
            status: 409,
            message: 'A booking already exists for this enquiry.',
          },
        };

        const known = errors[error.message];

        if (known) {
          return res.status(known.status).json({
            error: { message: known.message },
          });
        }
      }

      next(error);
    }
  },
);

// -----------------------------------------------------------------------------
// CONVERT AN ACCEPTED QUOTATION INTO A BOOKING
// -----------------------------------------------------------------------------

adminCateringRouter.post(
  '/:id/quotations/:quotationId/convert',
  async (req, res, next) => {
    try {
      const result = await prisma.$transaction(async (tx) => {
        const enquiry = await tx.cateringEnquiry.findUnique({
          where: { id: req.params.id },
          select: {
            id: true,
            status: true,
            eventDate: true,
          },
        });

        if (!enquiry) {
          throw new Error('CATERING_ENQUIRY_NOT_FOUND');
        }

        if (enquiry.status !== 'ACCEPTED') {
          throw new Error('CATERING_ENQUIRY_NOT_ACCEPTED');
        }

        // Do not create a booking for an event whose Lagos calendar date
        // has already passed. A missing event date remains permissible.
        const today = getLagosStartOfDay();

        if (enquiry.eventDate && enquiry.eventDate < today) {
          throw new Error('CATERING_EVENT_DATE_PASSED');
        }

        const quotation = await tx.cateringQuotation.findFirst({
          where: {
            id: req.params.quotationId,
            enquiryId: enquiry.id,
          },
          include: { booking: true },
        });

        if (!quotation) {
          throw new Error('CATERING_QUOTATION_NOT_FOUND');
        }

        if (quotation.status !== 'ACCEPTED') {
          throw new Error('CATERING_QUOTATION_NOT_ACCEPTED');
        }

        if (quotation.booking) {
          throw new Error('CATERING_BOOKING_ALREADY_EXISTS');
        }

        const existingBooking = await tx.cateringBooking.findFirst({
          where: {
            quotation: {
              enquiryId: enquiry.id,
            },
          },
          select: { id: true },
        });

        if (existingBooking) {
          throw new Error('CATERING_BOOKING_ALREADY_EXISTS');
        }

        // Atomically claim the enquiry before creating its booking.
        const claimed = await tx.cateringEnquiry.updateMany({
          where: {
            id: enquiry.id,
            status: 'ACCEPTED',
          },
          data: {
            status: 'CONVERTED',
          },
        });

        if (claimed.count !== 1) {
          throw new Error('CATERING_BOOKING_ALREADY_EXISTS');
        }

        const booking = await tx.cateringBooking.create({
          data: {
            reference: makeBookingReference(),
            quotationId: quotation.id,
            status: 'PENDING_DEPOSIT',
            eventDate: enquiry.eventDate,
            totalKobo: quotation.totalKobo,
            depositKobo: quotation.depositKobo,
            balanceKobo:
              quotation.totalKobo - quotation.depositKobo,
          },
        });


        const actor = res.locals.auth as AuthenticatedUser | undefined;

        await auditCateringChange(
          tx,
          'CATERING_BOOKING_CONVERTED',
          enquiry.id,
          {
            bookingId: booking.id,
            bookingReference: booking.reference,
            quotationId: quotation.id,
            totalKobo: booking.totalKobo,
            depositKobo: booking.depositKobo,
            balanceKobo: booking.balanceKobo,
            from: 'ACCEPTED',
            to: 'CONVERTED',
          },
          actor,
          req.ip,
        );

        return booking;
      });

      res.status(201).json({
        data: result,
        message: 'Catering booking created successfully.',
      });
    } catch (error) {
      if (error instanceof Error) {
        const errors: Record<string, { status: number; message: string }> = {
          CATERING_ENQUIRY_NOT_FOUND: {
            status: 404,
            message: 'Catering enquiry not found.',
          },
          CATERING_ENQUIRY_NOT_ACCEPTED: {
            status: 409,
            message:
              'The enquiry must have an accepted quotation before conversion.',
          },
          CATERING_EVENT_DATE_PASSED: {
            status: 409,
            message:
              'This event date has already passed. Update the event date before creating a booking.',
          },
          CATERING_QUOTATION_NOT_FOUND: {
            status: 404,
            message: 'Quotation not found for this enquiry.',
          },
          CATERING_QUOTATION_NOT_ACCEPTED: {
            status: 409,
            message:
              'Only an accepted quotation can be converted into a booking.',
          },
          CATERING_BOOKING_ALREADY_EXISTS: {
            status: 409,
            message:
              'A booking already exists for this enquiry or quotation.',
          },
        };

        const known = errors[error.message];

        if (known) {
          return res.status(known.status).json({
            error: { message: known.message },
          });
        }
      }

      next(error);
    }
  },
);
