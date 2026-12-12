
import { Router } from 'express';
import { OrderStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireRoles } from '../middleware/adminAuth';
import { recordCustomerNotificationEvent } from '../lib/notifications';

export const adminKitchenRouter = Router();

adminKitchenRouter.use(requireRoles('ADMIN', 'MANAGER', 'KITCHEN'));

const KITCHEN_STATUSES: OrderStatus[] = [
  'CONFIRMED',
  'PREPARING',
  'READY',
];



const orderInclude = {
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

const statusQuerySchema = z.object({
  status: z.enum(['ALL', 'CONFIRMED', 'PREPARING', 'READY']).default('ALL'),
  search: z.string().trim().max(80).optional(),
});

const updateStatusSchema = z.object({
  status: z.enum(['PREPARING', 'READY']),
  note: z.string().trim().max(500).optional(),
});

// ---------------------------------------------------------------------------
// Kitchen workload summary
// ---------------------------------------------------------------------------

adminKitchenRouter.get('/summary', async (_req, res, next) => {
  try {
    const [confirmed, preparing, ready] = await Promise.all([
      prisma.order.count({
        where: {
          status: 'CONFIRMED',
          paymentStatus: 'SUCCESS',
        },
      }),
      prisma.order.count({
        where: {
          status: 'PREPARING',
          paymentStatus: { in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'] },
        },
      }),
      prisma.order.count({
        where: {
          status: 'READY',
          paymentStatus: { in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'] },
          deliveryMethod: 'DELIVERY',
        },
      }),
    ]);

    res.json({
      data: {
        confirmed,
        preparing,
        ready,
        total: confirmed + preparing + ready,
      },
    });
  } catch (error) {
    next(error);
  }
});

// ---------------------------------------------------------------------------
// Kitchen order queue
// ---------------------------------------------------------------------------

adminKitchenRouter.get('/', async (req, res, next) => {
  try {
    const parsed = statusQuerySchema.safeParse(req.query);

    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid kitchen queue filters.',
        },
      });
      return;
    }

    const { status, search } = parsed.data;

    const where: Prisma.OrderWhereInput = {
      AND: [
        {
          OR: [
            { status: 'CONFIRMED', paymentStatus: 'SUCCESS' },
            {
              status: { in: ['PREPARING', 'READY'] },
              paymentStatus: { in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'] },
            },
          ],
        },
      ],
      NOT: { deliveryMethod: 'PICKUP', status: 'READY' },
      status: status === 'ALL'
        ? { in: KITCHEN_STATUSES }
        : status,
      ...(search
        ? {
            OR: [
              {
                orderNumber: {
                  contains: search,
                  mode: 'insensitive',
                },
              },
              {
                customerName: {
                  contains: search,
                  mode: 'insensitive',
                },
              },
              {
                customerPhone: {
                  contains: search,
                },
              },
            ],
          }
        : {}),
    };

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: orderInclude,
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

// ---------------------------------------------------------------------------
// Kitchen status updates
// CONFIRMED -> PREPARING -> READY
// ---------------------------------------------------------------------------

adminKitchenRouter.patch('/:id/status', async (req, res, next) => {
  try {
    const parsed = updateStatusSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Choose a valid kitchen status.',
        },
      });
      return;
    }

    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        paymentStatus: true,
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

    if (order.status === 'CONFIRMED' && order.paymentStatus !== 'SUCCESS') {
      res.status(409).json({
        error: {
          code: 'PAYMENT_NOT_CONFIRMED',
          message: 'This order cannot enter preparation until payment is confirmed.',
        },
      });
      return;
    }

    const nextStatus = parsed.data.status;

    const validTransition =
      (order.status === 'CONFIRMED' && nextStatus === 'PREPARING') ||
      (order.status === 'PREPARING' && nextStatus === 'READY');

    if (!validTransition) {
      res.status(409).json({
        error: {
          code: 'INVALID_KITCHEN_TRANSITION',
          message: `This order cannot move from ${order.status} to ${nextStatus}.`,
        },
      });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      // Conditional update prevents two staff members from advancing
      // the same order from an outdated status.
      const result = await tx.order.updateMany({
        where: {
          id: order.id,
          status: order.status,
          paymentStatus: order.status === 'CONFIRMED'
            ? 'SUCCESS'
            : { in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'] },
        },
        data: {
          status: nextStatus,
        },
      });

      if (result.count !== 1) {
        return null;
      }

      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: order.status,
          toStatus: nextStatus,
          note:
            parsed.data.note ||
            (nextStatus === 'PREPARING'
              ? 'Kitchen started preparing this order.'
              : 'Kitchen marked this order as ready.'),
          changedBy: res.locals.auth?.role ?? 'KITCHEN',
          changedByUserId: res.locals.auth?.id ?? null,
        },
      });

      const actor = res.locals.auth;
      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          action: 'KITCHEN_ORDER_STATUS_CHANGED',
          entityType: 'Order',
          entityId: order.id,
          ipAddress: req.ip ?? null,
          metadata: {
            orderNumber: order.orderNumber,
            from: order.status,
            to: nextStatus,
            actorName:
              [actor?.firstName, actor?.lastName].filter(Boolean).join(' ') ||
              (actor?.role === 'ADMIN' ? actor?.email || 'Environment administrator' : 'Unknown staff'),
            actorEmail: actor?.email ?? null,
            actorRole: actor?.role ?? 'UNKNOWN',
          },
        },
      });
              await recordCustomerNotificationEvent(
        tx,
        order.id,
        nextStatus === 'PREPARING'
          ? 'ORDER_PREPARING'
          : 'ORDER_READY',
      );

           return tx.order.findUnique({
        where: { id: order.id },
        include: orderInclude,
      });
    }, {
      maxWait: 10000,
      timeout: 20000,
    });

    if (!updated) {
      res.status(409).json({
        error: {
          code: 'ORDER_UPDATED',
          message: 'This order was updated by another user. Refresh the kitchen queue.',
        },
      });
      return;
    }

    res.json({ data: updated });
  } catch (error) {
    next(error);
  }
});
