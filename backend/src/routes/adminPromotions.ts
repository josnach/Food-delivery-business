import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ADMIN_MANAGER, type AuthenticatedUser } from '../middleware/adminAuth';
import { sendError, sendValidationError } from '../lib/http';


function auditPromotionChange(
  tx: Prisma.TransactionClient,
  action: string,
  promotionId: string,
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
      entityType: 'Promotion',
      entityId: promotionId,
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
export const adminPromotionsRouter = Router();

adminPromotionsRouter.use(ADMIN_MANAGER);

const promotionFields = {
  code: z.string().trim().min(3).max(40)
    .regex(/^[A-Za-z0-9_-]+$/, 'Use only letters, numbers, hyphens and underscores.')
    .transform((value) => value.toUpperCase()),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  discountType: z.enum(['PERCENTAGE', 'FIXED']),
  discountValue: z.number().int().positive(),
  minimumOrderKobo: z.number().int().nonnegative().default(0),
  maximumDiscountKobo: z.number().int().positive().nullable().optional(),
  usageLimit: z.number().int().positive().nullable().optional(),
  startsAt: z.coerce.date().nullable().optional(),
  expiresAt: z.coerce.date().nullable().optional(),
  isActive: z.boolean().default(true),
};

const createPromotionSchema = z.object(promotionFields).superRefine(
  (data, context) => {
    if (data.discountType === 'PERCENTAGE' && data.discountValue > 100) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['discountValue'],
        message: 'Percentage discounts cannot exceed 100.',
      });
    }

    if (
      data.startsAt &&
      data.expiresAt &&
      data.expiresAt <= data.startsAt
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiresAt'],
        message: 'Expiry date must be after the start date.',
      });
    }
  },
);

const updatePromotionSchema = z.object({
  ...promotionFields,
}).partial();

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2002'
  );
}

// Promotion performance report with optional date filtering.
adminPromotionsRouter.get('/report', async (req, res, next) => {
  try {
    const querySchema = z.object({
      startDate: z.string().regex(
        /^\d{4}-\d{2}-\d{2}$/,
        'Start date must use YYYY-MM-DD format.',
      ).optional(),
      endDate: z.string().regex(
        /^\d{4}-\d{2}-\d{2}$/,
        'End date must use YYYY-MM-DD format.',
      ).optional(),
    });

    const parsed = querySchema.safeParse(req.query);

    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const { startDate, endDate } = parsed.data;

    const where: {
      createdAt?: {
        gte?: Date;
        lt?: Date;
      };
    } = {};

    if (startDate) {
      const start = new Date(`${startDate}T00:00:00.000Z`);

      if (Number.isNaN(start.getTime())) {
        sendError(res, 400, 'INVALID_START_DATE', 'Invalid start date.');
        return;
      }

      where.createdAt = {
        ...where.createdAt,
        gte: start,
      };
    }

    if (endDate) {
      const end = new Date(`${endDate}T00:00:00.000Z`);

      if (Number.isNaN(end.getTime())) {
        sendError(res, 400, 'INVALID_END_DATE', 'Invalid end date.');
        return;
      }

      end.setUTCDate(end.getUTCDate() + 1);

      where.createdAt = {
        ...where.createdAt,
        lt: end,
      };
    }

    if (
      startDate &&
      endDate &&
      startDate > endDate
    ) {
      sendError(
        res,
        400,
        'INVALID_DATE_RANGE',
        'End date must not be before start date.',
      );
      return;
    }

    const usages = await prisma.promotionUsage.groupBy({
      by: ['promotionId', 'codeSnapshot'],
      where,
      _count: {
        _all: true,
      },
      _sum: {
        discountKobo: true,
      },
    });

    const promotionIds = [
      ...new Set(usages.map((usage) => usage.promotionId)),
    ];

    const promotions = promotionIds.length
      ? await prisma.promotion.findMany({
          where: {
            id: { in: promotionIds },
          },
          select: {
            id: true,
            name: true,
            discountType: true,
            discountValue: true,
          },
        })
      : [];

    const promotionMap = new Map(
      promotions.map((promotion) => [promotion.id, promotion]),
    );

    const performance = usages.map((usage) => {
      const promotion = promotionMap.get(usage.promotionId);

      return {
        promotionId: usage.promotionId,
        code: usage.codeSnapshot,
        name: promotion?.name ?? usage.codeSnapshot,
        discountType: promotion?.discountType ?? null,
        discountValue: promotion?.discountValue ?? null,
        redemptions: usage._count._all,
        ordersGenerated: usage._count._all,
        totalDiscountKobo: usage._sum.discountKobo ?? 0,
      };
    }).sort(
      (a, b) => b.totalDiscountKobo - a.totalDiscountKobo,
    );

    const summary = performance.reduce(
      (totals, item) => ({
        totalRedemptions: totals.totalRedemptions + item.redemptions,
        totalOrdersGenerated:
          totals.totalOrdersGenerated + item.ordersGenerated,
        totalDiscountKobo:
          totals.totalDiscountKobo + item.totalDiscountKobo,
      }),
      {
        totalRedemptions: 0,
        totalOrdersGenerated: 0,
        totalDiscountKobo: 0,
      },
    );
        // Monthly redemption and discount trends.
    const monthlyUsageRows = await prisma.promotionUsage.findMany({
      where,
      select: {
        createdAt: true,
        discountKobo: true,
      },
    });

    const monthlyMap = new Map<
      string,
      {
        month: string;
        redemptions: number;
        totalDiscountKobo: number;
      }
    >();

    for (const usage of monthlyUsageRows) {
      const month = usage.createdAt.toISOString().slice(0, 7);
      const existing = monthlyMap.get(month);

      if (existing) {
        existing.redemptions += 1;
        existing.totalDiscountKobo += usage.discountKobo;
      } else {
        monthlyMap.set(month, {
          month,
          redemptions: 1,
          totalDiscountKobo: usage.discountKobo,
        });
      }
    }

    const monthlyTrends = [...monthlyMap.values()].sort(
      (a, b) => a.month.localeCompare(b.month),
    );

    // Top five coupons by redemption count.
    const mostUsedPromotions = [...performance]
      .sort((a, b) => b.redemptions - a.redemptions)
      .slice(0, 5);

    // Top five coupons by total discount spending.
    const highestDiscountPromotions = [...performance]
      .sort((a, b) => b.totalDiscountKobo - a.totalDiscountKobo)
      .slice(0, 5);

    res.json({
      data: {
  summary,
  promotions: performance,
  mostUsedPromotions,
  highestDiscountPromotions,
  monthlyTrends,
  filters: {
          startDate: startDate ?? null,
          endDate: endDate ?? null,
        },
      },
    });
  } catch (error) {
    next(error);
  }
});


// List promotions with order and redemption counts.
adminPromotionsRouter.get('/', async (_req, res, next) => {
  try {
    const promotions = await prisma.promotion.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          select: {
            orders: true,
            promotionUsages: true,
          },
        },
      },
    });

    res.json({ data: promotions });
  } catch (error) {
    next(error);
  }
});

// Create a promotion code.
adminPromotionsRouter.post('/', async (req, res, next) => {
  try {
    const body = createPromotionSchema.safeParse(req.body ?? {});

    if (!body.success) {
      sendValidationError(res, body.error);
      return;
    }

    const actor = res.locals.auth as AuthenticatedUser | undefined;

    const promotion = await prisma.$transaction(async (tx) => {
      const created = await tx.promotion.create({
        data: body.data,
      });

      await auditPromotionChange(
        tx,
        'PROMOTION_CREATED',
        created.id,
        {
          code: created.code,
          name: created.name,
          discountType: created.discountType,
          discountValue: created.discountValue,
          isActive: created.isActive,
        },
        actor,
        req.ip,
      );

      return created;
    });

    res.status(201).json({
      data: promotion,
      message: 'Promotion created successfully.',
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      sendError(
        res,
        409,
        'PROMOTION_CODE_EXISTS',
        'A promotion with this code already exists.',
      );
      return;
    }

    next(error);
  }
});

// Edit a promotion or change its active status.
adminPromotionsRouter.patch('/:id', async (req, res, next) => {
  try {
    const id = z.string().trim().min(1).safeParse(req.params.id);

    if (!id.success) {
      sendError(res, 400, 'INVALID_PROMOTION_ID', 'Invalid promotion ID.');
      return;
    }

    const body = updatePromotionSchema.safeParse(req.body ?? {});

    if (!body.success) {
      sendValidationError(res, body.error);
      return;
    }

    const existing = await prisma.promotion.findUnique({
      where: { id: id.data },
    });

    if (!existing) {
      sendError(res, 404, 'PROMOTION_NOT_FOUND', 'Promotion not found.');
      return;
    }

    const merged = {
      discountType: body.data.discountType ?? existing.discountType,
      discountValue: body.data.discountValue ?? existing.discountValue,
      startsAt: body.data.startsAt === undefined
        ? existing.startsAt
        : body.data.startsAt,
      expiresAt: body.data.expiresAt === undefined
        ? existing.expiresAt
        : body.data.expiresAt,
    };

    if (
      merged.discountType === 'PERCENTAGE' &&
      merged.discountValue > 100
    ) {
      sendError(
        res,
        400,
        'INVALID_DISCOUNT_VALUE',
        'Percentage discounts cannot exceed 100.',
      );
      return;
    }

    if (
      merged.startsAt &&
      merged.expiresAt &&
      merged.expiresAt <= merged.startsAt
    ) {
      sendError(
        res,
        400,
        'INVALID_PROMOTION_DATES',
        'Expiry date must be after the start date.',
      );
      return;
    }

    const actor = res.locals.auth as AuthenticatedUser | undefined;

    const promotion = await prisma.$transaction(async (tx) => {
      const updated = await tx.promotion.update({
        where: { id: id.data },
        data: body.data,
      });

      await auditPromotionChange(
        tx,
        'PROMOTION_UPDATED',
        updated.id,
        {
          before: {
            code: existing.code,
            name: existing.name,
            discountType: existing.discountType,
            discountValue: existing.discountValue,
            isActive: existing.isActive,
          },
          after: {
            code: updated.code,
            name: updated.name,
            discountType: updated.discountType,
            discountValue: updated.discountValue,
            isActive: updated.isActive,
          },
        },
        actor,
        req.ip,
      );

      return updated;
    });

    res.json({
      data: promotion,
      message: 'Promotion updated successfully.',
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      sendError(
        res,
        409,
        'PROMOTION_CODE_EXISTS',
        'A promotion with this code already exists.',
      );
      return;
    }

    next(error);
  }
});
