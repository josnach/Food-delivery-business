import { Router } from 'express';
import {
  CustomerNotificationEventStatus,
  CustomerNotificationEventType,
  Prisma,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireRoles, type AuthenticatedUser } from '../middleware/adminAuth';
import { isNotificationChannelConfigured } from '../lib/notifications';

export const adminNotificationsRouter = Router();

adminNotificationsRouter.use(requireRoles('ADMIN', 'MANAGER'));

const listQuerySchema = z.object({
  search: z.string().trim().max(120).optional().default(''),
  status: z.nativeEnum(CustomerNotificationEventStatus).optional(),
  eventType: z.nativeEnum(CustomerNotificationEventType).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

const retryBodySchema = z.object({
  confirmUncertainDelivery: z.boolean().optional().default(false),
});

adminNotificationsRouter.get('/summary', async (_req, res, next) => {
  try {
    const [
      total,
      notConfigured,
      queued,
      sending,
      sent,
      failed,
      skipped,
      unknown,
    ] = await Promise.all([
      prisma.customerNotificationEvent.count(),
      prisma.customerNotificationEvent.count({
        where: { status: 'NOT_CONFIGURED' },
      }),
      prisma.customerNotificationEvent.count({
        where: { status: 'QUEUED' },
      }),
      prisma.customerNotificationEvent.count({
        where: { status: 'SENDING' },
      }),
      prisma.customerNotificationEvent.count({
        where: { status: 'SENT' },
      }),
      prisma.customerNotificationEvent.count({
        where: { status: 'FAILED' },
      }),
      prisma.customerNotificationEvent.count({
        where: { status: 'SKIPPED' },
      }),
      prisma.customerNotificationEvent.count({
        where: { status: 'UNKNOWN' },
      }),
    ]);

    res.json({
      data: {
        total,
        notConfigured,
        queued,
        sending,
        sent,
        failed,
        skipped,
        unknown,
        configuredChannels: {
          WHATSAPP: isNotificationChannelConfigured('WHATSAPP'),
          EMAIL: isNotificationChannelConfigured('EMAIL'),
          SMS: isNotificationChannelConfigured('SMS'),
        },
      },
    });
  } catch (error) {
    next(error);
  }
});

adminNotificationsRouter.post('/:deliveryId/retry', async (req, res, next) => {
  try {
    const retryBody = retryBodySchema.safeParse(req.body ?? {});

    if (!retryBody.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid notification retry confirmation.',
          details: retryBody.error.flatten(),
        },
      });
    }

    const confirmUncertainDelivery = retryBody.data.confirmUncertainDelivery;

    const deliveryId = z.string().trim().min(1).max(128).safeParse(
      req.params.deliveryId,
    );

    if (!deliveryId.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid notification delivery ID.',
        },
      });
    }

    const delivery = await prisma.customerNotificationDelivery.findUnique({
      where: { id: deliveryId.data },
      include: {
        event: {
          include: {
            order: {
              select: {
                notifyWhatsApp: true,
                notifyEmail: true,
                notifySms: true,
                customerPhone: true,
                customerEmail: true,
              },
            },
          },
        },
      },
    });

    if (!delivery) {
      return res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'Notification delivery was not found.',
        },
      });
    }

    if (!['FAILED', 'NOT_CONFIGURED', 'UNKNOWN'].includes(delivery.status)) {
      return res.status(409).json({
        error: {
          code: 'INVALID_DELIVERY_STATUS',
          message: 'Only failed, unconfigured, or explicitly confirmed uncertain deliveries can be retried.',
        },
      });
    }

    if (delivery.status === 'UNKNOWN' && !confirmUncertainDelivery) {
      return res.status(409).json({
        error: {
          code: 'UNCERTAIN_DELIVERY_CONFIRMATION_REQUIRED',
          message: 'The provider may already have delivered this notification. Review the provider before confirming a retry.',
        },
      });
    }

    const order = delivery.event.order;

    const optedIn =
      delivery.channel === 'WHATSAPP'
        ? order.notifyWhatsApp
        : delivery.channel === 'EMAIL'
          ? order.notifyEmail
          : order.notifySms;

    if (!optedIn) {
      return res.status(403).json({
        error: {
          code: 'CONSENT_REQUIRED',
          message: 'The customer did not opt in to this notification channel.',
        },
      });
    }

    const recipientAvailable =
      delivery.channel === 'EMAIL'
        ? Boolean(order.customerEmail?.trim())
        : Boolean(order.customerPhone.trim());

    if (!recipientAvailable) {
      return res.status(409).json({
        error: {
          code: 'RECIPIENT_UNAVAILABLE',
          message: 'The customer contact information for this channel is unavailable.',
        },
      });
    }

    if (!isNotificationChannelConfigured(delivery.channel)) {
      return res.status(409).json({
        error: {
          code: 'PROVIDER_NOT_CONFIGURED',
          message: 'Configure this notification provider before retrying.',
        },
      });
    }

    const retryActor = res.locals.auth as AuthenticatedUser | undefined;

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.customerNotificationDelivery.updateMany({
        where: {
          id: delivery.id,
          status: {
            in: ['FAILED', 'NOT_CONFIGURED', 'UNKNOWN'],
          },
        },
        data: {
          status: 'QUEUED',
          attempts: 0,
          nextAttemptAt: new Date(),
          lastError: null,
          providerMessageId: null,
          sentAt: null,
        },
      });

      if (updated.count !== 1) {
        return false;
      }

      await tx.customerNotificationEvent.update({
        where: { id: delivery.eventId },
        data: {
          status: 'QUEUED',
          lastError: null,
          sentAt: null,
        },
      });

      const actorName =
        [retryActor?.firstName, retryActor?.lastName].filter(Boolean).join(' ') ||
        (retryActor?.role === 'ADMIN'
          ? retryActor?.email || 'Environment administrator'
          : 'Unknown staff');

      await tx.auditLog.create({
        data: {
          actorUserId: retryActor?.id ?? null,
          action:
            delivery.status === 'UNKNOWN'
              ? 'NOTIFICATION_UNCERTAIN_DELIVERY_RETRY_CONFIRMED'
              : 'NOTIFICATION_DELIVERY_RETRY_QUEUED',
          entityType: 'CustomerNotificationDelivery',
          entityId: delivery.id,
          ipAddress: req.ip ?? null,
          metadata: {
            eventId: delivery.eventId,
            channel: delivery.channel,
            from: delivery.status,
            to: 'QUEUED',
            uncertainOutcomeConfirmed:
              delivery.status === 'UNKNOWN' && confirmUncertainDelivery,
            actorName,
            actorEmail: retryActor?.email ?? null,
            actorRole: retryActor?.role ?? 'UNKNOWN',
          },
        },
      });
      return true;
    });

    if (!result) {
      return res.status(409).json({
        error: {
          code: 'DELIVERY_ALREADY_CHANGED',
          message: 'This delivery has already changed and cannot be retried.',
        },
      });
    }

    return res.json({
      message: 'Notification delivery queued for retry.',
      data: {
        deliveryId: delivery.id,
        channel: delivery.channel,
        status: 'QUEUED',
      },
    });
  } catch (error) {
    next(error);
  }
});

adminNotificationsRouter.get('/', async (req, res, next) => {
  try {
    const parsed = listQuerySchema.safeParse(req.query);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid notification filters.',
          details: parsed.error.flatten(),
        },
      });
    }

    const { search, status, eventType, page, pageSize } = parsed.data;

    const where: Prisma.CustomerNotificationEventWhereInput = {
      ...(status ? { status } : {}),
      ...(eventType ? { eventType } : {}),
      ...(search
        ? {
            OR: [
              { lastError: { contains: search, mode: 'insensitive' } },
              {
                order: {
                  is: {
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
                          mode: 'insensitive',
                        },
                      },
                      {
                        customerEmail: {
                          contains: search,
                          mode: 'insensitive',
                        },
                      },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [events, total] = await Promise.all([
      prisma.customerNotificationEvent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
       include: {
  order: {
    select: {
      id: true,
      orderNumber: true,
      customerName: true,
      customerEmail: true,
      customerPhone: true,
      status: true,
      paymentStatus: true,
    },
  },
  deliveries: {
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      channel: true,
      status: true,
      attempts: true,
      maxAttempts: true,
      lastError: true,
      providerMessageId: true,
      sentAt: true,
      nextAttemptAt: true,
      createdAt: true,
      updatedAt: true,
    },
  },
},
      }),
      prisma.customerNotificationEvent.count({ where }),
    ]);

    res.json({
      data: events,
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
