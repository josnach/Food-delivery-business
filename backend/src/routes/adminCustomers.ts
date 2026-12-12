import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireRoles } from '../middleware/adminAuth';

export const adminCustomersRouter = Router();

adminCustomersRouter.use(requireRoles('ADMIN', 'MANAGER', 'ORDER_MANAGER'));

const listQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

adminCustomersRouter.get('/', async (req, res, next) => {
  try {
    const parsed = listQuerySchema.safeParse(req.query);

    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'INVALID_QUERY',
          message: 'Invalid customer search or pagination parameters.',
        },
      });
      return;
    }

    const { search, page, pageSize } = parsed.data;

    const where = search
      ? {
          OR: [
            { fullName: { contains: search, mode: 'insensitive' as const } },
            { email: { contains: search, mode: 'insensitive' as const } },
            { phone: { contains: search } },
          ],
        }
      : {};

    const [customers, total] = await Promise.all([
      prisma.customer.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          _count: {
            select: {
              orders: true,
              addresses: true,
            },
          },
          orders: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              createdAt: true,
            },
          },
        },
      }),
      prisma.customer.count({ where }),
    ]);

    const customerIds = customers.map((customer) => customer.id);

    const payments = customerIds.length
      ? await prisma.payment.findMany({
          where: {
            status: {
              in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'],
            },
            order: {
              is: {
                customerId: { in: customerIds },
              },
            },
          },
          select: {
            amountKobo: true,
            refunds: {
              select: {
                amountKobo: true,
              },
            },
            order: {
              select: {
                customerId: true,
              },
            },
          },
        })
      : [];

    const spendingByCustomer = new Map<string, number>();

    for (const payment of payments) {
      const customerId = payment.order?.customerId;

      if (!customerId) continue;

      const refundedKobo = payment.refunds.reduce(
        (total, refund) => total + refund.amountKobo,
        0,
      );

      const netPaymentKobo = Math.max(
        0,
        payment.amountKobo - refundedKobo,
      );

      spendingByCustomer.set(
        customerId,
        (spendingByCustomer.get(customerId) ?? 0) + netPaymentKobo,
      );
    }

    res.json({
      data: customers.map((customer) => ({
        id: customer.id,
        fullName: customer.fullName,
        email: customer.email,
        phone: customer.phone,
        createdAt: customer.createdAt,
        totalOrders: customer._count.orders,
        totalAddresses: customer._count.addresses,
        totalSpentKobo: spendingByCustomer.get(customer.id) ?? 0,
        lastOrderAt: customer.orders[0]?.createdAt ?? null,
      })),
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

adminCustomersRouter.get('/segments', async (req, res, next) => {
  try {
    const querySchema = z.object({
      segment: z.enum([
        'ALL',
        'HIGH_VALUE',
        'FREQUENT',
        'INACTIVE',
        'NEW',
        'NEVER_ORDERED',
      ]).default('ALL'),
      search: z.string().trim().max(100).optional(),
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(25),
    });

    const parsed = querySchema.safeParse(req.query);

    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'INVALID_SEGMENT_QUERY',
          message: 'Invalid customer segment or pagination parameters.',
        },
      });
      return;
    }

    const { segment, search, page, pageSize } = parsed.data;
    const inactiveBefore = new Date(
      Date.now() - 90 * 24 * 60 * 60 * 1000,
    );

    const customers = await prisma.customer.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          select: {
            orders: true,
            addresses: true,
          },
        },
        orders: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            createdAt: true,
          },
        },
      },
    });

    const customerIds = customers.map((customer) => customer.id);

    const payments = customerIds.length
      ? await prisma.payment.findMany({
          where: {
            status: {
              in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'],
            },
            order: {
              is: {
                customerId: { in: customerIds },
              },
            },
          },
          select: {
            amountKobo: true,
            refunds: {
              select: {
                amountKobo: true,
              },
            },
            order: {
              select: {
                customerId: true,
              },
            },
          },
        })
      : [];

    const spendingByCustomer = new Map<string, number>();

    for (const payment of payments) {
      const customerId = payment.order?.customerId;

      if (!customerId) continue;

      const refundedKobo = payment.refunds.reduce(
        (sum, refund) => sum + refund.amountKobo,
        0,
      );

      const netPaymentKobo = Math.max(
        0,
        payment.amountKobo - refundedKobo,
      );

      spendingByCustomer.set(
        customerId,
        (spendingByCustomer.get(customerId) ?? 0) + netPaymentKobo,
      );
    }

    const rows = customers.map((customer) => {
      const totalOrders = customer._count.orders;
      const lastOrderAt = customer.orders[0]?.createdAt ?? null;
      const totalSpentKobo = spendingByCustomer.get(customer.id) ?? 0;

      return {
        id: customer.id,
        fullName: customer.fullName,
        email: customer.email,
        phone: customer.phone,
        createdAt: customer.createdAt,
        totalOrders,
        totalAddresses: customer._count.addresses,
        totalSpentKobo,
        lastOrderAt,
      };
    });

    const counts = {
      ALL: rows.length,
      HIGH_VALUE: rows.filter(
        (customer) => customer.totalSpentKobo >= 50000000,
      ).length,
      FREQUENT: rows.filter(
        (customer) => customer.totalOrders >= 3,
      ).length,
      INACTIVE: rows.filter(
        (customer) =>
          customer.totalOrders > 0 &&
          customer.lastOrderAt !== null &&
          customer.lastOrderAt < inactiveBefore,
      ).length,
      NEW: rows.filter(
        (customer) => customer.totalOrders === 1,
      ).length,
      NEVER_ORDERED: rows.filter(
        (customer) => customer.totalOrders === 0,
      ).length,
    };

    let filtered = rows;

    if (segment === 'HIGH_VALUE') {
      filtered = filtered.filter(
        (customer) => customer.totalSpentKobo >= 50000000,
      );
    } else if (segment === 'FREQUENT') {
      filtered = filtered.filter(
        (customer) => customer.totalOrders >= 3,
      );
    } else if (segment === 'INACTIVE') {
      filtered = filtered.filter(
        (customer) =>
          customer.totalOrders > 0 &&
          customer.lastOrderAt !== null &&
          customer.lastOrderAt < inactiveBefore,
      );
    } else if (segment === 'NEW') {
      filtered = filtered.filter(
        (customer) => customer.totalOrders === 1,
      );
    } else if (segment === 'NEVER_ORDERED') {
      filtered = filtered.filter(
        (customer) => customer.totalOrders === 0,
      );
    }

    if (search) {
      const normalizedSearch = search.toLowerCase();

      filtered = filtered.filter((customer) =>
        customer.fullName.toLowerCase().includes(normalizedSearch) ||
        (customer.email ?? '').toLowerCase().includes(normalizedSearch) ||
        (customer.phone ?? '').includes(search),
      );
    }

    const total = filtered.length;
    const start = (page - 1) * pageSize;

    res.json({
      data: filtered.slice(start, start + pageSize),
      segments: counts,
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
adminCustomersRouter.patch('/:id/preferences', async (req, res, next) => {
  try {
    const preferencesSchema = z.object({
      favoriteFoods: z.string().trim().max(2000).nullable().optional(),
      dietaryRequirements: z.string().trim().max(2000).nullable().optional(),
      deliveryPreferences: z.string().trim().max(2000).nullable().optional(),
      specialOccasions: z.string().trim().max(2000).nullable().optional(),
    }).strict().refine(
      (value) => Object.keys(value).length > 0,
      'At least one preference field is required.',
    );

    const parsed = preferencesSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid customer preferences.',
          details: parsed.error.flatten(),
        },
      });
    }

    const actor = res.locals.auth as {
      id?: string | null;
      firstName?: string | null;
      lastName?: string | null;
      email?: string | null;
      role?: string;
    } | undefined;

    const actorName =
      [actor?.firstName, actor?.lastName].filter(Boolean).join(' ') ||
      actor?.email ||
      'Administrator';

    const actorRole = actor?.role || 'ADMIN';

    const customer = await prisma.$transaction(async (tx) => {
      const updatedCustomer = await tx.customer.update({
        where: { id: req.params.id },
        data: parsed.data,
        select: {
          id: true,
          favoriteFoods: true,
          dietaryRequirements: true,
          deliveryPreferences: true,
          specialOccasions: true,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          action: 'CUSTOMER_PREFERENCES_UPDATED',
          entityType: 'Customer',
          entityId: req.params.id,
          ipAddress: req.ip ?? null,
          metadata: {
            changedFields: Object.keys(parsed.data),
            actorName,
            actorRole,
          },
        },
      });

      return updatedCustomer;
    });

    return res.json({
      data: customer,
      message: 'Customer preferences updated successfully.',
    });
  } catch (error) {
    next(error);
  }
});

adminCustomersRouter.post('/:id/notes', async (req, res, next) => {
  try {
    const noteSchema = z.object({
      content: z.string().trim().min(2).max(2000),
    }).strict();

    const parsed = noteSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Enter a note between 2 and 2000 characters.',
          details: parsed.error.flatten(),
        },
      });
    }

    const actor = res.locals.auth as {
      id?: string | null;
      firstName?: string | null;
      lastName?: string | null;
      email?: string | null;
      role?: string;
    } | undefined;

    const authorName =
      [actor?.firstName, actor?.lastName].filter(Boolean).join(' ') ||
      actor?.email ||
      'Administrator';

    const note = await prisma.$transaction(async (tx) => {
      const created = await tx.customerNote.create({
        data: {
          customerId: req.params.id,
          content: parsed.data.content,
          authorUserId: actor?.id ?? null,
          authorName,
          authorRole: actor?.role || 'ADMIN',
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          action: 'CUSTOMER_NOTE_CREATED',
          entityType: 'CustomerNote',
          entityId: created.id,
          ipAddress: req.ip ?? null,
          metadata: {
            customerId: req.params.id,
            noteId: created.id,
            actorName: authorName,
            actorEmail: actor?.email ?? null,
            actorRole: actor?.role ?? 'UNKNOWN',
          },
        },
      });

      return created;
    });

    return res.status(201).json({
      data: note,
      message: 'Customer note added successfully.',
    });
  } catch (error) {
    next(error);
  }
});
adminCustomersRouter.get('/:id/follow-ups', async (req, res, next) => {
  try {
    const querySchema = z.object({
      status: z.enum(['ALL', 'PENDING', 'COMPLETED', 'CANCELLED', 'OVERDUE']).default('ALL'),
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(25),
    });

    const parsed = querySchema.safeParse(req.query);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'INVALID_QUERY',
          message: 'Invalid follow-up filters or pagination parameters.',
          details: parsed.error.flatten(),
        },
      });
    }

    const { status, page, pageSize } = parsed.data;
    const customerId = req.params.id;

    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { id: true },
    });

    if (!customer) {
      return res.status(404).json({
        error: {
          code: 'CUSTOMER_NOT_FOUND',
          message: 'Customer not found.',
        },
      });
    }

    const now = new Date();

    const where = {
      customerId,
      ...(status === 'OVERDUE'
        ? {
            status: 'PENDING' as const,
            dueAt: { lt: now },
          }
        : status !== 'ALL'
          ? { status }
          : {}),
    };

    const [followUps, total] = await Promise.all([
      prisma.customerFollowUp.findMany({
        where,
        orderBy: status === 'PENDING' || status === 'OVERDUE'
          ? [{ dueAt: 'asc' }, { createdAt: 'desc' }]
          : [{ createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.customerFollowUp.count({ where }),
    ]);

    return res.json({
      data: followUps.map((followUp) => ({
        ...followUp,
        isOverdue: followUp.status === 'PENDING' && followUp.dueAt < now,
      })),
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

adminCustomersRouter.post('/:id/follow-ups', async (req, res, next) => {
  try {
    const bodySchema = z.object({
      reason: z.string().trim().min(2).max(1000),
      dueAt: z.string().datetime({ offset: true }),
    }).strict();

    const parsed = bodySchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Enter a reason and a valid follow-up due date.',
          details: parsed.error.flatten(),
        },
      });
    }

    const actor = res.locals.auth as {
      id?: string | null;
      firstName?: string | null;
      lastName?: string | null;
      email?: string | null;
      role?: string;
    } | undefined;

    const actorName =
      [actor?.firstName, actor?.lastName].filter(Boolean).join(' ') ||
      actor?.email ||
      'Administrator';

    const actorRole = actor?.role || 'ADMIN';
    const dueAt = new Date(parsed.data.dueAt);

    const result = await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({
        where: { id: req.params.id },
        select: { id: true },
      });

      if (!customer) return null;

      const followUp = await tx.customerFollowUp.create({
        data: {
          customerId: customer.id,
          reason: parsed.data.reason,
          dueAt,
          createdByUserId: actor?.id ?? null,
          createdByName: actorName,
          createdByRole: actorRole,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          action: 'CUSTOMER_FOLLOW_UP_CREATED',
          entityType: 'CustomerFollowUp',
          entityId: followUp.id,
          ipAddress: req.ip ?? null,
          metadata: {
            customerId: customer.id,
            reason: followUp.reason,
            dueAt: followUp.dueAt.toISOString(),
            actorName,
            actorRole,
          },
        },
      });

      return followUp;
    });

    if (!result) {
      return res.status(404).json({
        error: {
          code: 'CUSTOMER_NOT_FOUND',
          message: 'Customer not found.',
        },
      });
    }

    return res.status(201).json({
      data: result,
      message: 'Customer follow-up scheduled successfully.',
    });
  } catch (error) {
    next(error);
  }
});

adminCustomersRouter.patch('/:id/follow-ups/:followUpId/complete', async (req, res, next) => {
  try {
    const bodySchema = z.object({
      completionNote: z.string().trim().max(1000).nullable().optional(),
    }).strict();

    const parsed = bodySchema.safeParse(req.body ?? {});

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid follow-up completion note.',
          details: parsed.error.flatten(),
        },
      });
    }

    const actor = res.locals.auth as {
      id?: string | null;
      firstName?: string | null;
      lastName?: string | null;
      email?: string | null;
      role?: string;
    } | undefined;

    const actorName =
      [actor?.firstName, actor?.lastName].filter(Boolean).join(' ') ||
      actor?.email ||
      'Administrator';

    const actorRole = actor?.role || 'ADMIN';

    const result = await prisma.$transaction(async (tx) => {
      const followUp = await tx.customerFollowUp.findFirst({
        where: {
          id: req.params.followUpId,
          customerId: req.params.id,
        },
      });

      if (!followUp) return { kind: 'NOT_FOUND' as const };
      if (followUp.status !== 'PENDING') return { kind: 'NOT_PENDING' as const };

      const completedAt = new Date();

      const updated = await tx.customerFollowUp.update({
        where: { id: followUp.id },
        data: {
          status: 'COMPLETED',
          completedAt,
          completedByUserId: actor?.id ?? null,
          completedByName: actorName,
          completedByRole: actorRole,
          completionNote: parsed.data.completionNote || null,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          action: 'CUSTOMER_FOLLOW_UP_COMPLETED',
          entityType: 'CustomerFollowUp',
          entityId: followUp.id,
          ipAddress: req.ip ?? null,
          metadata: {
            customerId: req.params.id,
            actorName,
            actorRole,
            completionNote: parsed.data.completionNote || null,
          },
        },
      });

      return { kind: 'SUCCESS' as const, data: updated };
    });

    if (result.kind === 'NOT_FOUND') {
      return res.status(404).json({
        error: {
          code: 'FOLLOW_UP_NOT_FOUND',
          message: 'Follow-up not found for this customer.',
        },
      });
    }

    if (result.kind === 'NOT_PENDING') {
      return res.status(409).json({
        error: {
          code: 'FOLLOW_UP_NOT_PENDING',
          message: 'Only pending follow-ups can be completed.',
        },
      });
    }

    return res.json({
      data: result.data,
      message: 'Follow-up marked as completed.',
    });
  } catch (error) {
    next(error);
  }
});

adminCustomersRouter.patch('/:id/follow-ups/:followUpId/cancel', async (req, res, next) => {
  try {
    const actor = res.locals.auth as {
      id?: string | null;
      firstName?: string | null;
      lastName?: string | null;
      email?: string | null;
      role?: string;
    } | undefined;

    const actorName =
      [actor?.firstName, actor?.lastName].filter(Boolean).join(' ') ||
      actor?.email ||
      'Administrator';

    const actorRole = actor?.role || 'ADMIN';

    const result = await prisma.$transaction(async (tx) => {
      const followUp = await tx.customerFollowUp.findFirst({
        where: {
          id: req.params.followUpId,
          customerId: req.params.id,
        },
      });

      if (!followUp) return { kind: 'NOT_FOUND' as const };
      if (followUp.status !== 'PENDING') return { kind: 'NOT_PENDING' as const };

      const updated = await tx.customerFollowUp.update({
        where: { id: followUp.id },
        data: { status: 'CANCELLED' },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          action: 'CUSTOMER_FOLLOW_UP_CANCELLED',
          entityType: 'CustomerFollowUp',
          entityId: followUp.id,
          ipAddress: req.ip ?? null,
          metadata: {
            customerId: req.params.id,
            reason: followUp.reason,
            actorName,
            actorRole,
          },
        },
      });

      return { kind: 'SUCCESS' as const, data: updated };
    });

    if (result.kind === 'NOT_FOUND') {
      return res.status(404).json({
        error: {
          code: 'FOLLOW_UP_NOT_FOUND',
          message: 'Follow-up not found for this customer.',
        },
      });
    }

    if (result.kind === 'NOT_PENDING') {
      return res.status(409).json({
        error: {
          code: 'FOLLOW_UP_NOT_PENDING',
          message: 'Only pending follow-ups can be cancelled.',
        },
      });
    }

    return res.json({
      data: result.data,
      message: 'Follow-up cancelled successfully.',
    });
  } catch (error) {
    next(error);
  }
});
adminCustomersRouter.get('/:id/activity', async (req, res, next) => {
  try {
    const querySchema = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(25),
    });

    const parsed = querySchema.safeParse(req.query);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'INVALID_QUERY',
          message: 'Invalid activity pagination parameters.',
          details: parsed.error.flatten(),
        },
      });
    }

    const { page, pageSize } = parsed.data;
    const customerId = req.params.id;

    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { id: true },
    });

    if (!customer) {
      return res.status(404).json({
        error: {
          code: 'CUSTOMER_NOT_FOUND',
          message: 'Customer not found.',
        },
      });
    }

    const [orders, notes, preferenceLogs, followUps] = await Promise.all([
      prisma.order.findMany({
        where: { customerId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          orderNumber: true,
          createdAt: true,
          statusHistory: {
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              fromStatus: true,
              toStatus: true,
              note: true,
              changedBy: true,
              changedByUserId: true,
              changedByUser: {
                select: { firstName: true, lastName: true, role: true },
              },
              createdAt: true,
            },
          },
          payments: {
            select: {
              id: true,
              amountKobo: true,
              method: true,
              status: true,
              verifiedAt: true,
              refunds: {
                orderBy: { processedAt: 'desc' },
                select: {
                  id: true,
                  amountKobo: true,
                  reason: true,
                  processedAt: true,
                  processedByName: true,
                  processedByRole: true,
                  externalReference: true,
                },
              },
            },
          },
        },
      }),
      prisma.customerNote.findMany({
        where: { customerId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          content: true,
          authorName: true,
          authorRole: true,
          createdAt: true,
        },
      }),
      prisma.auditLog.findMany({
        where: {
          entityType: 'Customer',
          entityId: customerId,
          action: 'CUSTOMER_PREFERENCES_UPDATED',
        },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          action: true,
          metadata: true,
          createdAt: true,
        },
      }),
      prisma.customerFollowUp.findMany({
        where: { customerId },
        select: {
          id: true,
          reason: true,
          dueAt: true,
        },
      }),
    ]);

    const followUpLogs = followUps.length
      ? await prisma.auditLog.findMany({
          where: {
            entityType: 'CustomerFollowUp',
            entityId: { in: followUps.map((followUp) => followUp.id) },
            action: {
              in: [
                'CUSTOMER_FOLLOW_UP_CREATED',
                'CUSTOMER_FOLLOW_UP_COMPLETED',
                'CUSTOMER_FOLLOW_UP_CANCELLED',
              ],
            },
          },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            action: true,
            entityId: true,
            metadata: true,
            createdAt: true,
          },
        })
      : [];

    type CustomerActivityEvent = {
      id: string;
      type: string;
      title: string;
      description: string;
      occurredAt: Date;
      orderId?: string;
      orderNumber?: string;
      amountKobo?: number;
      actorName?: string | null;
      actorRole?: string | null;
    };

    const events: CustomerActivityEvent[] = [];

    for (const order of orders) {
      events.push({
        id: `order-${order.id}`,
        type: 'ORDER_PLACED',
        title: 'Order placed',
        description: `Order ${order.orderNumber} was placed.`,
        occurredAt: order.createdAt,
        orderId: order.id,
        orderNumber: order.orderNumber,
      });

      for (const history of order.statusHistory) {
        events.push({
          id: `status-${history.id}`,
          type: 'ORDER_STATUS_CHANGED',
          title: 'Order status updated',
          description: [
            history.fromStatus
              ? `${history.fromStatus} → ${history.toStatus}`
              : `Initial status: ${history.toStatus}`,
            history.note,
          ].filter(Boolean).join(' — '),
          occurredAt: history.createdAt,
          orderId: order.id,
          orderNumber: order.orderNumber,
          actorName: history.changedByUser
            ? `${history.changedByUser.firstName} ${history.changedByUser.lastName}`.trim()
            : null,
          actorRole: history.changedByUser?.role ?? history.changedBy,
        });
      }

      for (const payment of order.payments) {
        if (payment.verifiedAt) {
          events.push({
            id: `payment-${payment.id}`,
            type: 'PAYMENT_VERIFIED',
            title: 'Payment verified',
            description: `Payment verified${payment.method ? ` via ${payment.method}` : ''}.`,
            occurredAt: payment.verifiedAt,
            orderId: order.id,
            orderNumber: order.orderNumber,
            amountKobo: payment.amountKobo,
          });
        }

        for (const refund of payment.refunds) {
          events.push({
            id: `refund-${refund.id}`,
            type: 'REFUND_PROCESSED',
            title: 'Refund recorded',
            description: [
              refund.reason,
              refund.externalReference
                ? `Reference: ${refund.externalReference}`
                : null,
            ].filter(Boolean).join(' — '),
            occurredAt: refund.processedAt,
            orderId: order.id,
            orderNumber: order.orderNumber,
            amountKobo: refund.amountKobo,
            actorName: refund.processedByName,
            actorRole: refund.processedByRole,
          });
        }
      }
    }

    for (const note of notes) {
      events.push({
        id: `note-${note.id}`,
        type: 'CUSTOMER_NOTE_ADDED',
        title: 'Customer note added',
        description: note.content,
        occurredAt: note.createdAt,
        actorName: note.authorName,
        actorRole: note.authorRole,
      });
    }

    for (const log of preferenceLogs) {
      const metadata =
        log.metadata &&
        typeof log.metadata === 'object' &&
        !Array.isArray(log.metadata)
          ? log.metadata
          : null;

      const changedFields =
        metadata && Array.isArray(metadata.changedFields)
          ? metadata.changedFields.filter(
              (field): field is string => typeof field === 'string',
            )
          : [];

      const actorName =
        metadata && typeof metadata.actorName === 'string'
          ? metadata.actorName
          : null;

      const actorRole =
        metadata && typeof metadata.actorRole === 'string'
          ? metadata.actorRole
          : null;

      events.push({
        id: `preferences-${log.id}`,
        type: 'CUSTOMER_PREFERENCES_UPDATED',
        title: 'Customer preferences updated',
        description: changedFields.length
          ? `Updated: ${changedFields.join(', ')}.`
          : 'Customer preferences were updated.',
        occurredAt: log.createdAt,
        actorName,
        actorRole,
      });
    }

    const followUpsById = new Map(
      followUps.map((followUp) => [followUp.id, followUp]),
    );

    for (const log of followUpLogs) {
      const followUp = followUpsById.get(log.entityId);
      if (!followUp) continue;

      const metadata =
        log.metadata &&
        typeof log.metadata === 'object' &&
        !Array.isArray(log.metadata)
          ? log.metadata
          : null;

      const actorName =
        metadata && typeof metadata.actorName === 'string'
          ? metadata.actorName
          : null;

      const actorRole =
        metadata && typeof metadata.actorRole === 'string'
          ? metadata.actorRole
          : null;

      const isCreated = log.action === 'CUSTOMER_FOLLOW_UP_CREATED';
      const isCompleted = log.action === 'CUSTOMER_FOLLOW_UP_COMPLETED';

      events.push({
        id: `follow-up-${log.id}`,
        type: log.action,
        title: isCreated
          ? 'Follow-up scheduled'
          : isCompleted
            ? 'Follow-up completed'
            : 'Follow-up cancelled',
        description: isCreated
          ? `Due ${followUp.dueAt.toLocaleString()}: ${followUp.reason}`
          : isCompleted
            ? (
                metadata && typeof metadata.completionNote === 'string'
                  ? metadata.completionNote
                  : `Completed follow-up: ${followUp.reason}`
              )
            : `Cancelled follow-up: ${followUp.reason}`,
        occurredAt: log.createdAt,
        actorName,
        actorRole,
      });
    }
    events.sort(
      (a, b) => b.occurredAt.getTime() - a.occurredAt.getTime(),
    );

    const total = events.length;
    const start = (page - 1) * pageSize;
    const data = events.slice(start, start + pageSize);

    return res.json({
      data,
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
adminCustomersRouter.get('/:id', async (req, res, next) => {
  try {
    const customer = await prisma.customer.findUnique({
      where: { id: req.params.id },
      include: {
        addresses: {
          orderBy: { createdAt: 'desc' },
        },
        notes: {
          orderBy: { createdAt: 'desc' },
        },
        orders: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: {
            id: true,
            orderNumber: true,
            status: true,
            paymentStatus: true,
            paymentMethod: true,
            subtotalKobo: true,
            discountKobo: true,
            deliveryFeeKobo: true,
            totalKobo: true,
            deliveryMethod: true,
            deliveryAddress: true,
            deliveryAreaName: true,
            requestedFor: true,
            createdAt: true,
            payments: {
              select: {
                id: true,
                amountKobo: true,
                status: true,
                refunds: {
                  orderBy: { processedAt: 'desc' },
                  select: {
                    id: true,
                    amountKobo: true,
                    reason: true,
                    processedAt: true,
                    processedByName: true,
                    processedByRole: true,
                    externalReference: true,
                  },
                },
              },
            },
            items: {
              select: {
                productNameSnapshot: true,
                variantSnapshot: true,
                quantity: true,
                lineTotalKobo: true,
              },
            },
          },
        },
        _count: {
          select: {
            orders: true,
          },
        },
      },
    });

    if (!customer) {
      res.status(404).json({
        error: {
          code: 'CUSTOMER_NOT_FOUND',
          message: 'Customer not found.',
        },
      });
      return;
    }

    const firstOrder = await prisma.order.findFirst({
      where: { customerId: customer.id },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true },
    });
    const customerPayments = await prisma.payment.findMany({
      where: {
        status: {
          in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'],
        },
        order: {
          is: {
            customerId: customer.id,
          },
        },
      },
      select: {
        orderId: true,
        amountKobo: true,
        refunds: {
          select: {
            amountKobo: true,
          },
        },
      },
    });

    const paidOrderTotals = new Map<string, number>();

    const totalSpentKobo = customerPayments.reduce((total, payment) => {
      const refundedKobo = payment.refunds.reduce(
        (sum, refund) => sum + refund.amountKobo,
        0,
      );

      const netPaymentKobo = Math.max(0, payment.amountKobo - refundedKobo);

      if (payment.orderId && netPaymentKobo > 0) {
        paidOrderTotals.set(
          payment.orderId,
          (paidOrderTotals.get(payment.orderId) ?? 0) + netPaymentKobo,
        );
      }

      return total + netPaymentKobo;
    }, 0);

    const paidOrderCount = paidOrderTotals.size;
    const averageOrderValueKobo =
      paidOrderCount > 0 ? Math.round(totalSpentKobo / paidOrderCount) : 0;

    const firstOrderAt = firstOrder?.createdAt ?? null;
    const lastOrderAt = customer.orders[0]?.createdAt ?? null;

    const elapsedDays = firstOrderAt
      ? Math.max(
          0,
          (Date.now() - firstOrderAt.getTime()) / (1000 * 60 * 60 * 24),
        )
      : 0;

    const monthsSinceFirstOrder = Math.max(1, elapsedDays / 30.4375);
    const ordersPerMonth =
      customer._count.orders > 0
        ? Number((customer._count.orders / monthsSinceFirstOrder).toFixed(1))
        : 0;

    const activityStatus = !lastOrderAt
      ? 'NEVER_ORDERED'
      : Date.now() - lastOrderAt.getTime() <= 90 * 24 * 60 * 60 * 1000
        ? 'ACTIVE'
        : 'INACTIVE';

    const spendingCategory =
      totalSpentKobo >= 50_000_000
        ? 'HIGH_VALUE'
        : totalSpentKobo >= 10_000_000
          ? 'REGULAR'
          : 'EMERGING';

    res.json({
      data: {
        ...customer,
        totalOrders: customer._count.orders,
        totalSpentKobo,
        ordersReturned: customer.orders.length,
        paidOrderCount,
        averageOrderValueKobo,
        ordersPerMonth,
        firstOrderAt,
        lastOrderAt,
        activityStatus,
        spendingCategory,
      },
    });
  } catch (error) {
    next(error);
  }
});
