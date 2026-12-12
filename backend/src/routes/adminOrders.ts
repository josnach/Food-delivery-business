
import { Router, type RequestHandler } from 'express';
import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { sendError, sendValidationError } from '../lib/http';
import { requireRoles, type AuthenticatedUser } from '../middleware/adminAuth';
import { recordCustomerNotificationEvent } from '../lib/notifications';

/** Mounted at /api/admin/orders */
export const adminOrdersRouter = Router();



// Allowed manual status moves. AWAITING_FEE is only left by setting the fee.
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING_PAYMENT: ['RECEIVED', 'CANCELLED'],
  AWAITING_FEE: ['CANCELLED'],
  RECEIVED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['OUT_FOR_DELIVERY', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

const isClosed = (status: OrderStatus) =>
  status === 'COMPLETED' || status === 'CANCELLED';

function audit(
  tx: Prisma.TransactionClient,
  action: string,
  orderId: string,
  metadata: Prisma.InputJsonObject,
  actor: AuthenticatedUser | undefined,
  ipAddress: string | undefined,
) {
  const actorName =
    [actor?.firstName, actor?.lastName].filter(Boolean).join(' ') ||
    (actor?.role === 'ADMIN' ? actor?.email || 'Environment administrator' : 'Unknown staff');

  return tx.auditLog.create({
    data: {
      actorUserId: actor?.id ?? null,
      action,
      entityType: 'Order',
      entityId: orderId,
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

const notFound = (res: Parameters<typeof sendError>[0]) =>
  sendError(res, 404, 'ORDER_NOT_FOUND', 'Order not found.');

// ---------------------------------------------------------------------------
// Board data
// ---------------------------------------------------------------------------

adminOrdersRouter.get('/summary', requireRoles('ADMIN', 'MANAGER', 'ORDER_MANAGER'), async (_req, res, next) => {
  try {
    const [rows, paymentsAwaitingConfirmation] = await Promise.all([
      prisma.order.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      prisma.order.count({
        where: { paymentStatus: 'AWAITING_CONFIRMATION' },
      }),
    ]);

    const byStatus = Object.fromEntries(
      rows.map((row) => [row.status, row._count._all]),
    );

    res.json({
      data: {
        byStatus,
        paymentsAwaitingConfirmation,
      },
    });
  } catch (error) {
    next(error);
  }
});

// Delivery metrics are calculated across ALL delivery orders,
// independently of the currently displayed page.
adminOrdersRouter.get('/delivery-summary', requireRoles('ADMIN', 'MANAGER', 'DISPATCH'), async (_req, res, next) => {
  try {
    const deliveryWhere: Prisma.OrderWhereInput = {
      deliveryMethod: 'DELIVERY',
    };

    const activeWhere: Prisma.OrderWhereInput = {
      ...deliveryWhere,
      status: {
        notIn: ['COMPLETED', 'CANCELLED'],
      },
    };

    const [rows, awaitingDispatch, unassigned] = await Promise.all([
      prisma.order.groupBy({
        by: ['status'],
        where: deliveryWhere,
        _count: { _all: true },
      }),

      prisma.order.count({
        where: {
          ...deliveryWhere,
          status: {
            in: ['PREPARING', 'READY'],
          },
          delivery: {
            is: {
              riderName: { not: null },
            },
          },
        },
      }),

      prisma.order.count({
        where: {
          ...activeWhere,
          OR: [
            { delivery: { is: null } },
            { delivery: { is: { riderName: null } } },
          ],
        },
      }),
    ]);

    const byStatus = Object.fromEntries(
      rows.map((row) => [row.status, row._count._all]),
    );

    res.json({
      data: {
        awaitingDispatch,
        outForDelivery: byStatus.OUT_FOR_DELIVERY ?? 0,
        delivered: byStatus.COMPLETED ?? 0,
        unassigned,
      },
    });
  } catch (error) {
    next(error);
  }
});

// ---------------------------------------------------------------------------
// Orders list and pagination
// ---------------------------------------------------------------------------

const listQuerySchema = z.object({
  status: z.nativeEnum(OrderStatus).optional(),
  paymentStatus: z.nativeEnum(PaymentStatus).optional(),
  deliveryMethod: z.enum(['DELIVERY', 'PICKUP']).optional(),
  search: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

adminOrdersRouter.get('/', requireRoles('ADMIN', 'MANAGER', 'ORDER_MANAGER', 'DISPATCH'), async (req, res, next) => {
  try {
    const query = listQuerySchema.safeParse(req.query);

    if (!query.success) {
      sendValidationError(res, query.error);
      return;
    }

    const {
      status,
      paymentStatus,
      deliveryMethod,
      search,
      page,
      pageSize,
    } = query.data;

    // All filters are applied at database level before pagination.
    const where: Prisma.OrderWhereInput = {
      ...(status ? { status } : {}),
      ...(paymentStatus ? { paymentStatus } : {}),
      ...(deliveryMethod ? { deliveryMethod } : {}),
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
              {
                deliveryAddress: {
                  contains: search,
                  mode: 'insensitive',
                },
              },
              {
                deliveryAreaName: {
                  contains: search,
                  mode: 'insensitive',
                },
              },
              {
                delivery: {
                  is: {
                    riderName: {
                      contains: search,
                      mode: 'insensitive',
                    },
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          items: {
            select: {
              productNameSnapshot: true,
              variantSnapshot: true,
              quantity: true,
            },
          },
          delivery: {
            select: {
              riderName: true,
              riderPhone: true,
              status: true,
            },
          },
        },
      }),

      prisma.order.count({ where }),
    ]);

    res.json({
      data: orders,
      pagination: {
        page,
        pageSize,
        total,
      },
    });
  } catch (error) {
    next(error);
  }
});

// ---------------------------------------------------------------------------
// Single order details
// ---------------------------------------------------------------------------

adminOrdersRouter.get('/:id', requireRoles('ADMIN', 'MANAGER', 'ORDER_MANAGER'), async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: String(req.params.id) },
      include: {
        items: true,
        payments: {
          orderBy: { createdAt: 'desc' },
        },
        delivery: true,
        statusHistory: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!order) {
      notFound(res);
      return;
    }

    const riderAuditLogs = await prisma.auditLog.findMany({
      where: {
        entityType: 'Order',
        entityId: order.id,
        action: {
          in: ['ORDER_RIDER_ASSIGNED', 'ORDER_RIDER_REASSIGNED'],
        },
      },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        actorUserId: true,
        action: true,
        metadata: true,
        createdAt: true,
      },
    });

    const actorIds = [
      ...new Set(
        riderAuditLogs
          .map((entry) => entry.actorUserId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];

    const actors = actorIds.length
      ? await prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: {
            id: true,
            firstName: true,
            lastName: true,
          },
        })
      : [];

    const actorsById = new Map(
      actors.map((actor) => [actor.id, actor]),
    );

    const riderAuditHistory = riderAuditLogs.map((entry) => {
      const actor = entry.actorUserId
        ? actorsById.get(entry.actorUserId)
        : undefined;

      const metadata =
        entry.metadata &&
        typeof entry.metadata === 'object' &&
        !Array.isArray(entry.metadata)
          ? entry.metadata as Prisma.JsonObject
          : {};

      const metadataActorName =
        typeof metadata.actorName === 'string'
          ? metadata.actorName
          : null;

      const databaseActorName = actor
        ? [actor.firstName, actor.lastName].filter(Boolean).join(' ')
        : '';

      return {
        id: entry.id,
        action: entry.action,
        metadata: entry.metadata,
        actorName:
          databaseActorName ||
          metadataActorName ||
          (entry.actorUserId
            ? 'Former or unavailable staff account'
            : 'Unknown actor'),
        createdAt: entry.createdAt,
      };
    });

    res.json({
      data: {
        ...order,
        riderAuditHistory,
      },
    });
  } catch (error) {
    next(error);
  }
});

// ---------------------------------------------------------------------------
// Delivery fee
// ---------------------------------------------------------------------------

const feeSchema = z.object({
  feeKobo: z.number().int().min(0).max(100_000_000),
});

adminOrdersRouter.post('/:id/delivery-fee', requireRoles('ADMIN', 'MANAGER'), async (req, res, next) => {
  try {
    const body = feeSchema.safeParse(req.body);

    if (!body.success) {
      sendValidationError(res, body.error);
      return;
    }

    const { feeKobo } = body.data;

    const feeResult = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "Order"
        WHERE "id" = ${String(req.params.id)}
        FOR UPDATE
      `;

      const currentOrder = await tx.order.findUnique({
        where: { id: String(req.params.id) },
      });

      if (!currentOrder) {
        return { error: 'ORDER_NOT_FOUND' as const };
      }

      if (currentOrder.deliveryMethod !== 'DELIVERY') {
        return { error: 'NOT_DELIVERY' as const };
      }

      if (isClosed(currentOrder.status)) {
        return { error: 'ORDER_CLOSED' as const };
      }

      if (
        currentOrder.paymentStatus === 'SUCCESS' ||
        currentOrder.paymentStatus === 'PARTIALLY_REFUNDED' ||
        currentOrder.paymentStatus === 'REFUNDED'
      ) {
        return { error: 'ALREADY_PAID' as const };
      }

      if (currentOrder.paymentStatus === 'AWAITING_CONFIRMATION') {
        return { error: 'PAYMENT_CLAIMED' as const };
      }

      const totalKobo =
        currentOrder.subtotalKobo - currentOrder.discountKobo + feeKobo;

      const nextStatus: OrderStatus =
        currentOrder.status === 'AWAITING_FEE'
          ? 'RECEIVED'
          : currentOrder.status;

      const result = await tx.order.update({
        where: { id: currentOrder.id },
        data: {
          deliveryFeeKobo: feeKobo,
          deliveryFeeStatus: 'SET',
          totalKobo,
          status: nextStatus,
        },
      });

      if (nextStatus !== currentOrder.status) {
        await tx.orderStatusHistory.create({
          data: {
            orderId: currentOrder.id,
            fromStatus: currentOrder.status,
            toStatus: nextStatus,
            note: 'Delivery fee confirmed by the owner.',
            changedBy: res.locals.auth?.role ?? 'ADMIN',
            changedByUserId: res.locals.auth?.id ?? null,
          },
        });
      }

      await audit(tx, 'ORDER_DELIVERY_FEE_SET', currentOrder.id, {
        previousFeeKobo: currentOrder.deliveryFeeKobo,
        feeKobo,
        totalKobo,
      }, res.locals.auth, req.ip);

      return { error: null, data: result };
    }, {
      maxWait: 10000,
      timeout: 20000,
    });

    if (feeResult.error) {
      const errors = {
        ORDER_NOT_FOUND: [404, 'ORDER_NOT_FOUND', 'Order not found.'],
        NOT_DELIVERY: [409, 'NOT_DELIVERY', 'This order is for pickup, so it has no delivery fee.'],
        ORDER_CLOSED: [409, 'ORDER_CLOSED', 'This order is already closed.'],
        ALREADY_PAID: [409, 'ALREADY_PAID', 'Payment is already confirmed or refunded, so the fee can no longer change.'],
        PAYMENT_CLAIMED: [409, 'PAYMENT_CLAIMED', 'The customer has reported a payment. Confirm or reject it before changing the fee.'],
      } as const;

      const [status, code, message] = errors[feeResult.error];
      sendError(res, status, code, message);
      return;
    }

    res.json({ data: feeResult.data });
  } catch (error) {
    next(error);
  }
});

// ---------------------------------------------------------------------------
// Payments (manual confirmation)
// ---------------------------------------------------------------------------

adminOrdersRouter.post('/:id/payment/confirm', requireRoles('ADMIN', 'MANAGER', 'FINANCE'), async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: String(req.params.id) },
    });

    if (!order) {
      notFound(res);
      return;
    }

    if (order.status === 'CANCELLED') {
      sendError(res, 409, 'ORDER_CANCELLED', 'This order has been cancelled.');
      return;
    }

    if (order.deliveryFeeStatus === 'PENDING') {
      sendError(
        res,
        409,
        'FEE_PENDING',
        'Set the delivery fee before confirming payment.',
      );
      return;
    }

    if (!order.paymentMethod) {
      sendError(
        res,
        409,
        'PAYMENT_METHOD_MISSING',
        'This order has no payment method recorded.',
      );
      return;
    }

    if (
      order.paymentStatus === 'PARTIALLY_REFUNDED' ||
      order.paymentStatus === 'REFUNDED'
    ) {
      sendError(
        res,
        409,
        'PAYMENT_REFUNDED',
        'This order has a recorded refund. Use the replacement-payment process instead.',
      );
      return;
    }

    if (order.paymentStatus === 'SUCCESS') {
      sendError(
        res,
        409,
        'ALREADY_PAID',
        'Payment for this order is already confirmed.',
      );
      return;
    }

    const confirmationResult = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "Order"
        WHERE "id" = ${order.id}
        FOR UPDATE
      `;

      const currentOrder = await tx.order.findUnique({
        where: { id: order.id },
      });

      if (!currentOrder) return { error: 'ORDER_NOT_FOUND' as const };
      if (currentOrder.status === 'CANCELLED') return { error: 'ORDER_CANCELLED' as const };
      if (currentOrder.deliveryFeeStatus === 'PENDING') return { error: 'FEE_PENDING' as const };
      if (!currentOrder.paymentMethod) return { error: 'PAYMENT_METHOD_MISSING' as const };
      if (
        currentOrder.paymentStatus === 'PARTIALLY_REFUNDED' ||
        currentOrder.paymentStatus === 'REFUNDED'
      ) {
        return { error: 'PAYMENT_REFUNDED' as const };
      }

      if (currentOrder.paymentStatus === 'SUCCESS') return { error: 'ALREADY_PAID' as const };

      const claimed = await tx.payment.findFirst({
        where: {
          orderId: currentOrder.id,
          status: 'AWAITING_CONFIRMATION',
        },
        orderBy: { createdAt: 'desc' },
      });

      const now = new Date();

      if (claimed) {
        await tx.payment.update({
          where: { id: claimed.id },
          data: {
            status: 'SUCCESS',
            amountKobo: currentOrder.totalKobo,
            verifiedAt: now,
            confirmedBy: res.locals.auth?.id ?? res.locals.auth?.email ?? 'ADMIN',
          },
        });
      } else {
        await tx.payment.create({
          data: {
            orderId: currentOrder.id,
            provider: 'MANUAL',
            method: currentOrder.paymentMethod,
            amountKobo: currentOrder.totalKobo,
            status: 'SUCCESS',
            verifiedAt: now,
            confirmedBy: res.locals.auth?.id ?? res.locals.auth?.email ?? 'ADMIN',
          },
        });
      }

      const result = await tx.order.update({
        where: { id: currentOrder.id },
        data: { paymentStatus: 'SUCCESS' },
      });

      await audit(tx, 'ORDER_PAYMENT_CONFIRMED', currentOrder.id, {
        method: currentOrder.paymentMethod,
        amountKobo: currentOrder.totalKobo,
        hadCustomerClaim: Boolean(claimed),
      }, res.locals.auth, req.ip);

      await recordCustomerNotificationEvent(
        tx,
        currentOrder.id,
        'PAYMENT_CONFIRMED',
      );

      return { error: null, data: result };
    }, {
      maxWait: 10000,
      timeout: 20000,
    });

    if (confirmationResult.error) {
      const errors = {
        ORDER_NOT_FOUND: [404, 'ORDER_NOT_FOUND', 'We could not find that order.'],
        ORDER_CANCELLED: [409, 'ORDER_CANCELLED', 'This order has been cancelled.'],
        FEE_PENDING: [409, 'FEE_PENDING', 'Set the delivery fee before confirming payment.'],
        PAYMENT_METHOD_MISSING: [409, 'PAYMENT_METHOD_MISSING', 'This order has no payment method recorded.'],
        PAYMENT_REFUNDED: [409, 'PAYMENT_REFUNDED', 'This order has a recorded refund. Use the replacement-payment process instead.'],
        ALREADY_PAID: [409, 'ALREADY_PAID', 'Payment for this order is already confirmed.'],
      } as const;

      const [status, code, message] = errors[confirmationResult.error];
      sendError(res, status, code, message);
      return;
    }

    res.json({ data: confirmationResult.data });
  } catch (error) {
    next(error);
  }
});

// Use when a reported transfer cannot be found in the bank account.
adminOrdersRouter.post('/:id/payment/reject', requireRoles('ADMIN', 'MANAGER', 'FINANCE'), async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: String(req.params.id) },
    });

    if (!order) {
      notFound(res);
      return;
    }

    if (order.paymentStatus !== 'AWAITING_CONFIRMATION') {
      sendError(
        res,
        409,
        'NO_PAYMENT_CLAIM',
        'There is no reported payment to reject on this order.',
      );
      return;
    }

    const rejectionResult = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "Order"
        WHERE "id" = ${order.id}
        FOR UPDATE
      `;

      const currentOrder = await tx.order.findUnique({
        where: { id: order.id },
      });

      if (!currentOrder) return { error: 'ORDER_NOT_FOUND' as const };
      if (currentOrder.paymentStatus !== 'AWAITING_CONFIRMATION') {
        return { error: 'NO_PAYMENT_CLAIM' as const };
      }

      await tx.payment.updateMany({
        where: {
          orderId: currentOrder.id,
          status: 'AWAITING_CONFIRMATION',
        },
        data: { status: 'FAILED' },
      });

      const result = await tx.order.update({
        where: { id: currentOrder.id },
        data: { paymentStatus: 'PENDING' },
      });

      await audit(tx, 'ORDER_PAYMENT_REJECTED', currentOrder.id, {
        totalKobo: currentOrder.totalKobo,
      }, res.locals.auth, req.ip);

      return { error: null, data: result };
    }, {
      maxWait: 10000,
      timeout: 20000,
    });

    if (rejectionResult.error) {
      if (rejectionResult.error === 'ORDER_NOT_FOUND') {
        sendError(res, 404, 'ORDER_NOT_FOUND', 'We could not find that order.');
      } else {
        sendError(
          res,
          409,
          'NO_PAYMENT_CLAIM',
          'There is no reported payment to reject on this order.',
        );
      }
      return;
    }

    res.json({ data: rejectionResult.data });
  } catch (error) {
    next(error);
  }
});

// ---------------------------------------------------------------------------
// Third-party rider
// ---------------------------------------------------------------------------

const riderSchema = z.object({
  riderName: z.string().trim().min(2).max(120),
  riderPhone: z.string().trim().min(7).max(30),
  providerName: z.string().trim().max(120).optional().nullable(),
  reason: z.string().trim().max(1000).optional().nullable(),
});

adminOrdersRouter.post('/:id/rider', requireRoles('ADMIN', 'MANAGER', 'DISPATCH'), async (req, res, next) => {
  try {
    const body = riderSchema.safeParse(req.body);

    if (!body.success) {
      sendValidationError(res, body.error);
      return;
    }

    const order = await prisma.order.findUnique({
      where: { id: String(req.params.id) },
    });

    if (!order) {
      notFound(res);
      return;
    }

    if (order.deliveryMethod !== 'DELIVERY') {
      sendError(
        res,
        409,
        'NOT_DELIVERY',
        'This order is for pickup, so it needs no rider.',
      );
      return;
    }

    if (isClosed(order.status)) {
      sendError(res, 409, 'ORDER_CLOSED', 'This order is already closed.');
      return;
    }

    const existingDelivery = await prisma.delivery.findUnique({
      where: { orderId: order.id },
    });

    const riderChanged =
      Boolean(existingDelivery?.riderName) &&
      (
        existingDelivery?.riderName?.trim() !== body.data.riderName.trim() ||
        existingDelivery?.riderPhone?.trim() !== body.data.riderPhone.trim()
      );

    const isReassignment =
      order.status === 'OUT_FOR_DELIVERY' && riderChanged;

    const reassignmentReason = body.data.reason?.trim() || '';

    if (isReassignment && reassignmentReason.length < 5) {
      sendError(
        res,
        400,
        'REASSIGNMENT_REASON_REQUIRED',
        'Provide a reason of at least 5 characters before replacing a rider on an active delivery.',
      );
      return;
    }

    const fields = {
      providerType: 'THIRD_PARTY',
      providerName: body.data.providerName || null,
      riderName: body.data.riderName,
      riderPhone: body.data.riderPhone,
    };

    const delivery = await prisma.$transaction(async (tx) => {
      const existing = await tx.delivery.findUnique({
        where: { orderId: order.id },
      });

      const result = await tx.delivery.upsert({
        where: { orderId: order.id },
        create: {
          orderId: order.id,
          ...fields,
          status: 'ASSIGNED',
        },
        // Keep the current delivery status when only the rider details change.
        update: {
          ...fields,
          ...(existing?.status === 'UNASSIGNED'
            ? { status: 'ASSIGNED' }
            : {}),
        },
      });

      await audit(
        tx,
        isReassignment ? 'ORDER_RIDER_REASSIGNED' : 'ORDER_RIDER_ASSIGNED',
        order.id,
        {
          previousRider: isReassignment
            ? {
                name: existingDelivery?.riderName ?? null,
                phone: existingDelivery?.riderPhone ?? null,
              }
            : null,
          newRider: {
            name: body.data.riderName,
            phone: body.data.riderPhone,
          },
          riderName: body.data.riderName,
          riderPhone: body.data.riderPhone,
          reason: isReassignment ? reassignmentReason : null,
        },
        res.locals.auth,
        req.ip,
      );

      return result;
    });

    res.json({ data: delivery });
  } catch (error) {
    next(error);
  }
});

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

const statusSchema = z.object({
  status: z.nativeEnum(OrderStatus),
  note: z.string().trim().max(500).optional().nullable(),
});


/**
 * Order status permissions:
 * ADMIN/MANAGER: all valid transitions.
 * ORDER_MANAGER: receive, confirm or cancel orders.
 * DISPATCH: send delivery orders out and mark them completed.
 */
const authorizeOrderStatusChange: RequestHandler = (req, res, next) => {
  const role = res.locals.auth?.role;
  const targetStatus = req.body?.status;

  const allowed =
    role === 'ADMIN' ||
    role === 'MANAGER' ||
    (
      role === 'ORDER_MANAGER' &&
      ['RECEIVED', 'CONFIRMED', 'CANCELLED'].includes(targetStatus)
    ) ||
    (
      role === 'DISPATCH' &&
      ['OUT_FOR_DELIVERY', 'COMPLETED'].includes(targetStatus)
    );

  if (!allowed) {
    res.status(403).json({
      error: {
        code: 'INSUFFICIENT_ROLE',
        message: 'You do not have permission to make this order status change.',
      },
    });
    return;
  }

  next();
};

adminOrdersRouter.patch('/:id/status', requireRoles('ADMIN', 'MANAGER', 'ORDER_MANAGER', 'DISPATCH'), authorizeOrderStatusChange, async (req, res, next) => {
  try {
    const body = statusSchema.safeParse(req.body);

    if (!body.success) {
      sendValidationError(res, body.error);
      return;
    }

    const order = await prisma.order.findUnique({
      where: { id: String(req.params.id) },
      include: { delivery: true },
    });

    if (!order) {
      notFound(res);
      return;
    }

    const to = body.data.status;

    if (!TRANSITIONS[order.status].includes(to)) {
      sendError(
        res,
        409,
        'INVALID_TRANSITION',
        `An order that is ${order.status} cannot be moved to ${to}.`,
      );
      return;
    }

    // New preparation and dispatch require successful payment.
    // Delivery already in progress may be completed after a refund.
    const requiresSuccessfulPayment: OrderStatus[] = [
      'PREPARING',
      'READY',
      'OUT_FOR_DELIVERY',
    ];

    const deliveryCompletionPaymentAllowed =
      to === 'COMPLETED' &&
      order.deliveryMethod === 'DELIVERY' &&
      ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(order.paymentStatus);

    if (
      (requiresSuccessfulPayment.includes(to) &&
        order.paymentStatus !== 'SUCCESS') ||
      (to === 'COMPLETED' &&
        order.deliveryMethod === 'DELIVERY' &&
        !deliveryCompletionPaymentAllowed)
    ) {
      sendError(
        res,
        409,
        'PAYMENT_NOT_CONFIRMED',
        'Confirm payment before preparation or dispatch. Delivery already in progress may be completed after a refund.',
      );
      return;
    }

    // Pickup completion must use the dedicated collection endpoint,
    // which verifies readiness and payment before recording collection.
    if (
      to === 'COMPLETED' &&
      order.deliveryMethod === 'PICKUP'
    ) {
      sendError(
        res,
        409,
        'USE_PICKUP_COMPLETION',
        'Pickup orders must be completed through the pickup collection workflow.',
      );
      return;
    }

    if (to === 'OUT_FOR_DELIVERY') {
      if (order.deliveryMethod !== 'DELIVERY') {
        sendError(
          res,
          409,
          'NOT_DELIVERY',
          'Pickup orders cannot be sent out for delivery.',
        );
        return;
      }

      if (!order.delivery?.riderName) {
        sendError(
          res,
          409,
          'RIDER_REQUIRED',
          'Assign a rider before sending the order out.',
        );
        return;
      }
    }

    if (
      to === 'COMPLETED' &&
      order.deliveryMethod === 'DELIVERY' &&
      order.status !== 'OUT_FOR_DELIVERY'
    ) {
      sendError(
        res,
        409,
        'NOT_DISPATCHED',
        'Mark the order as out for delivery before completing it.',
      );
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const paymentCondition =
        to === 'COMPLETED' && order.deliveryMethod === 'DELIVERY'
          ? { in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'] as PaymentStatus[] }
          : requiresSuccessfulPayment.includes(to)
            ? 'SUCCESS'
            : undefined;

      const updateResult = await tx.order.updateMany({
        where: {
          id: order.id,
          status: order.status,
          ...(paymentCondition !== undefined
            ? { paymentStatus: paymentCondition }
            : {}),
        },
        data: { status: to },
      });

      if (updateResult.count !== 1) {
        return null;
      }

      const result = await tx.order.findUnique({
        where: { id: order.id },
      });

      if (!result) {
        return null;
      }

      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: order.status,
          toStatus: to,
          note: body.data.note || null,
          changedBy: res.locals.auth?.role ?? 'ADMIN',
          changedByUserId: res.locals.auth?.id ?? null,
        },
      });

      if (to === 'OUT_FOR_DELIVERY') {
        await tx.delivery.update({
          where: { orderId: order.id },
          data: { status: 'OUT_FOR_DELIVERY' },
        });
      } else if (to === 'COMPLETED' && order.deliveryMethod === 'DELIVERY') {
        await tx.delivery.updateMany({
          where: { orderId: order.id },
          data: {
            status: 'DELIVERED',
            deliveredAt: new Date(),
          },
        });
      } else if (to === 'CANCELLED') {
        await tx.delivery.updateMany({
          where: { orderId: order.id },
          data: { status: 'CANCELLED' },
        });
      }
            const notificationEventByStatus = {
        PREPARING: 'ORDER_PREPARING',
        READY: 'ORDER_READY',
        OUT_FOR_DELIVERY: 'ORDER_DISPATCHED',
        COMPLETED: 'ORDER_DELIVERED',
      } as const;

      const notificationEvent =
        to === 'COMPLETED' && order.deliveryMethod !== 'DELIVERY'
          ? undefined
          : notificationEventByStatus[
              to as keyof typeof notificationEventByStatus
            ];

      if (notificationEvent) {
        await recordCustomerNotificationEvent(
          tx,
          order.id,
          notificationEvent,
        );
      }

      await audit(tx, 'ORDER_STATUS_CHANGED', order.id, {
        from: order.status,
        to,
      }, res.locals.auth, req.ip);

          return result;
    }, {
      maxWait: 10000,
      timeout: 20000,
    });

    if (!updated) {
      sendError(
        res,
        409,
        'ORDER_CHANGED',
        'The order or its payment status changed while this update was being processed. Refresh and try again.',
      );
      return;
    }

    res.json({ data: updated });
  } catch (error) {
    next(error);
  }
});
