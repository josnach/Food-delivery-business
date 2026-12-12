import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireRoles } from '../middleware/adminAuth';

export const adminPickupsRouter = Router();

adminPickupsRouter.use(requireRoles('ADMIN', 'MANAGER', 'KITCHEN'));

const pickupOrderInclude = {
  items: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      product: {
        select: {
          preparationMins: true,
        },
      },
    },
  },
};

const pickupQuerySchema = z.object({
  search: z.string().trim().max(80).optional(),
});

adminPickupsRouter.get('/', async (req, res, next) => {
  try {
    const parsed = pickupQuerySchema.safeParse(req.query);

    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid pickup queue search.',
        },
      });
      return;
    }

    const { search } = parsed.data;

    const where: Prisma.OrderWhereInput = {
      deliveryMethod: 'PICKUP',
      status: 'READY',
      paymentStatus: { in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'] },
      ...(search
        ? {
            OR: [
              { orderNumber: { contains: search, mode: 'insensitive' } },
              { customerName: { contains: search, mode: 'insensitive' } },
              { customerPhone: { contains: search } },
            ],
          }
        : {}),
    };

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: pickupOrderInclude,
        orderBy: [
          { requestedFor: 'asc' },
          { createdAt: 'asc' },
        ],
        take: 100,
      }),
      prisma.order.count({ where }),
    ]);

    res.json({
      data: orders,
      pagination: {
        total,
        returned: orders.length,
        limit: 100,
      },
    });
  } catch (error) {
    next(error);
  }
});

const pickupHistoryQuerySchema = z.object({
  search: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

adminPickupsRouter.get('/history', async (req, res, next) => {
  try {
    const parsed = pickupHistoryQuerySchema.safeParse(req.query);

    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid pickup history search or pagination.',
        },
      });
      return;
    }

    const { search, page, pageSize } = parsed.data;

    const where: Prisma.OrderWhereInput = {
      deliveryMethod: 'PICKUP',
      status: 'COMPLETED',
      paymentStatus: { in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'] },
      statusHistory: {
        some: {
          toStatus: 'COMPLETED',
          note: 'Customer collected the pickup order.',
        },
      },
      ...(search
        ? {
            OR: [
              { orderNumber: { contains: search, mode: 'insensitive' } },
              { customerName: { contains: search, mode: 'insensitive' } },
              { customerPhone: { contains: search } },
            ],
          }
        : {}),
    };

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: {
          ...pickupOrderInclude,
          statusHistory: {
            where: {
              toStatus: 'COMPLETED',
              note: 'Customer collected the pickup order.',
            },
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              id: true,
              changedBy: true,
              createdAt: true,
              note: true,
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.order.count({ where }),
    ]);

    res.json({
      data: orders,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    });
  } catch (error) {
    next(error);
  }
});
adminPickupsRouter.patch('/:id/picked-up', async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        paymentStatus: true,
        deliveryMethod: true,
      },
    });

    if (!order) {
      res.status(404).json({
        error: {
          code: 'ORDER_NOT_FOUND',
          message: 'The requested order could not be found.',
        },
      });
      return;
    }

    if (order.deliveryMethod !== 'PICKUP') {
      res.status(409).json({
        error: {
          code: 'NOT_PICKUP',
          message: 'Only pickup orders can be marked as picked up.',
        },
      });
      return;
    }

    if (
      order.paymentStatus !== 'SUCCESS' &&
      order.paymentStatus !== 'PARTIALLY_REFUNDED' &&
      order.paymentStatus !== 'REFUNDED'
    ) {
      res.status(409).json({
        error: {
          code: 'PAYMENT_NOT_CONFIRMED',
          message: 'This order cannot be collected until payment is confirmed.',
        },
      });
      return;
    }

    if (order.status !== 'READY') {
      res.status(409).json({
        error: {
          code: 'PICKUP_NOT_READY',
          message: 'Only ready pickup orders can be marked as picked up.',
        },
      });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.order.updateMany({
        where: {
          id: order.id,
          deliveryMethod: 'PICKUP',
          status: 'READY',
          paymentStatus: { in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'] },
        },
        data: {
          status: 'COMPLETED',
        },
      });

      if (result.count !== 1) {
        return null;
      }

      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: 'READY',
          toStatus: 'COMPLETED',
          note: 'Customer collected the pickup order.',
          changedBy: res.locals.auth?.role ?? 'KITCHEN',
          changedByUserId: res.locals.auth?.id ?? null,
        },
      });

      const actor = res.locals.auth;
      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          action: 'ORDER_PICKED_UP',
          entityType: 'Order',
          entityId: order.id,
          ipAddress: req.ip ?? null,
          metadata: {
            from: 'READY',
            to: 'COMPLETED',
            deliveryMethod: 'PICKUP',
            orderNumber: order.orderNumber,
            actorName:
              [actor?.firstName, actor?.lastName].filter(Boolean).join(' ') ||
              (actor?.role === 'ADMIN' ? actor?.email || 'Environment administrator' : 'Unknown staff'),
            actorEmail: actor?.email ?? null,
            actorRole: actor?.role ?? 'UNKNOWN',
          },
        },
      });

      return tx.order.findUnique({
        where: { id: order.id },
        include: pickupOrderInclude,
      });
    }, {
      maxWait: 10000,
      timeout: 20000,
    });

    if (!updated) {
      res.status(409).json({
        error: {
          code: 'PICKUP_ALREADY_UPDATED',
          message: 'This pickup order was updated by another staff member. Refresh the pickup queue.',
        },
      });
      return;
    }

    res.json({ data: updated });
  } catch (error) {
    next(error);
  }
});
