
import { Router } from 'express';
import { PaymentMethod, PaymentStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireRoles } from '../middleware/adminAuth';

export const adminPaymentsRouter = Router();

adminPaymentsRouter.use(requireRoles('ADMIN', 'MANAGER', 'FINANCE'));

const listQuerySchema = z.object({
  search: z.string().trim().max(120).optional().default(''),
  status: z.nativeEnum(PaymentStatus).optional(),
  method: z.nativeEnum(PaymentMethod).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

// Payment overview
adminPaymentsRouter.get('/summary', async (_req, res, next) => {
  try {
    const [
      totalPayments,
      successfulPayments,
      pendingPayments,
      awaitingConfirmation,
      failedPayments,
      refundedPayments,
      collectedPayments,
      grossCollected,
      totalRefunds,
    ] = await Promise.all([
      prisma.payment.count(),
      prisma.payment.count({ where: { status: 'SUCCESS' } }),
      prisma.payment.count({ where: { status: 'PENDING' } }),
      prisma.payment.count({ where: { status: 'AWAITING_CONFIRMATION' } }),
      prisma.payment.count({ where: { status: 'FAILED' } }),
      prisma.payment.count({
        where: {
          status: { in: ['REFUNDED', 'PARTIALLY_REFUNDED'] },
        },
      }),
      prisma.payment.count({
        where: {
          status: {
            in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'],
          },
        },
      }),
      prisma.payment.aggregate({
        where: {
          status: {
            in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'],
          },
        },
        _sum: { amountKobo: true },
      }),
      prisma.refund.aggregate({
        _sum: { amountKobo: true },
      }),
    ]);

    const grossCollectedAmountKobo =
      grossCollected._sum.amountKobo ?? 0;

    const totalRefundedAmountKobo =
      totalRefunds._sum.amountKobo ?? 0;

    const netCollectedAmountKobo =
      grossCollectedAmountKobo - totalRefundedAmountKobo;

    res.json({
      data: {
        totalPayments,
        successfulPayments,
        pendingPayments,
        awaitingConfirmation,
        failedPayments,
        refundedPayments,
        collectedPayments,
        grossCollectedAmountKobo,
        totalRefundedAmountKobo,
        netCollectedAmountKobo,

        // Retained for compatibility with existing frontend consumers.
        successfulAmountKobo: grossCollectedAmountKobo,
      },
    });
  } catch (error) {
    next(error);
  }
});

// Record a refund against a successful payment.
// This records a refund already processed externally; it does not transfer money.
adminPaymentsRouter.post('/:paymentId/refunds', async (req, res, next) => {
  try {
    const refundBodySchema = z.object({
      amountKobo: z.number().int().positive().max(2147483647),
      reason: z.string().trim().min(3).max(500),
      externalReference: z.string().trim().max(120).nullable().optional(),
    });

    const parsed = refundBodySchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid refund details.',
          details: parsed.error.flatten(),
        },
      });
    }

    const paymentId = req.params.paymentId;
    const { amountKobo, reason, externalReference } = parsed.data;

    const actor = res.locals.auth as {
      id?: string | null;
      firstName?: string;
      lastName?: string;
      email?: string;
      role?: string;
    } | undefined;

    const processedByName =
      [actor?.firstName, actor?.lastName].filter(Boolean).join(' ') ||
      actor?.email ||
      'Administrator';

    const processedByRole = actor?.role || 'ADMIN';

    const result = await prisma.$transaction(
      async (tx) => {
        // Read the linked order ID before locking, following the
        // Order -> Payment lock order used by payment confirmation.
        const initialPayment = await tx.payment.findUnique({
          where: { id: paymentId },
        });

        if (!initialPayment) {
          return { kind: 'not_found' as const };
        }

        if (initialPayment.orderId) {
          await tx.$queryRaw<Array<{ id: string }>>`
            SELECT "id"
            FROM "Order"
            WHERE "id" = ${initialPayment.orderId}
            FOR UPDATE
          `;
        }

        // Lock the payment row to prevent concurrent over-refunding.
        await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id"
          FROM "Payment"
          WHERE "id" = ${paymentId}
          FOR UPDATE
        `;

        const payment = await tx.payment.findUnique({
          where: { id: paymentId },
        });

        if (!payment) {
          return { kind: 'not_found' as const };
        }

        if (
          payment.status !== PaymentStatus.SUCCESS &&
          payment.status !== PaymentStatus.PARTIALLY_REFUNDED
        ) {
          return { kind: 'not_refundable' as const };
        }

        if (payment.amountKobo <= 0) {
          return { kind: 'invalid_amount' as const };
        }

        const previousRefunds = await tx.refund.aggregate({
          where: { paymentId },
          _sum: { amountKobo: true },
        });

        const previousRefundedAmountKobo =
          previousRefunds._sum.amountKobo ?? 0;

        const remainingBeforeRefund =
          payment.amountKobo - previousRefundedAmountKobo;

        if (amountKobo > remainingBeforeRefund) {
          return {
            kind: 'exceeds_balance' as const,
            remainingRefundableAmountKobo: Math.max(
              0,
              remainingBeforeRefund
            ),
          };
        }

        const totalRefundedAmountKobo =
          previousRefundedAmountKobo + amountKobo;

        const remainingRefundableAmountKobo =
          payment.amountKobo - totalRefundedAmountKobo;

        const fullyRefunded =
          totalRefundedAmountKobo === payment.amountKobo;

        const refund = await tx.refund.create({
          data: {
            paymentId,
            amountKobo,
            reason,
            externalReference: externalReference || null,
            processedByUserId: actor?.id ?? null,
            processedByName,
            processedByRole,
          },
        });

        const updatedPayment = await tx.payment.update({
          where: { id: paymentId },
          data: {
            status: fullyRefunded
              ? PaymentStatus.REFUNDED
              : PaymentStatus.PARTIALLY_REFUNDED,
          },
          include: {
            refunds: {
              orderBy: { processedAt: 'desc' },
            },
          },
        });

        // Recalculate the order payment status from all linked payments.
        if (payment.orderId) {
          const linkedPayments = await tx.payment.findMany({
            where: { orderId: payment.orderId },
            select: {
              status: true,
              amountKobo: true,
              refunds: {
                select: { amountKobo: true },
              },
            },
          });

          const successfulPaymentStatuses: PaymentStatus[] = [
            PaymentStatus.SUCCESS,
            PaymentStatus.PARTIALLY_REFUNDED,
            PaymentStatus.REFUNDED,
          ];

          const orderGrossPaidKobo = linkedPayments.reduce(
            (sum, linkedPayment) =>
              successfulPaymentStatuses.includes(linkedPayment.status)
                ? sum + linkedPayment.amountKobo
                : sum,
            0
          );

          const orderRefundedKobo = linkedPayments.reduce(
            (sum, linkedPayment) =>
              successfulPaymentStatuses.includes(linkedPayment.status)
                ? sum + linkedPayment.refunds.reduce(
                    (refundSum, refund) => refundSum + refund.amountKobo,
                    0
                  )
                : sum,
            0
          );

          const orderNetRetainedKobo =
            orderGrossPaidKobo - orderRefundedKobo;

          let orderPaymentStatus: PaymentStatus;

          if (orderGrossPaidKobo > 0 && orderNetRetainedKobo <= 0) {
            orderPaymentStatus = PaymentStatus.REFUNDED;
          } else if (orderRefundedKobo > 0) {
            orderPaymentStatus = PaymentStatus.PARTIALLY_REFUNDED;
          } else if (orderGrossPaidKobo > 0) {
            orderPaymentStatus = PaymentStatus.SUCCESS;
          } else if (linkedPayments.some(
            ({ status }) => status === PaymentStatus.AWAITING_CONFIRMATION
          )) {
            orderPaymentStatus = PaymentStatus.AWAITING_CONFIRMATION;
          } else if (linkedPayments.some(
            ({ status }) => status === PaymentStatus.PENDING
          )) {
            orderPaymentStatus = PaymentStatus.PENDING;
          } else {
            orderPaymentStatus = PaymentStatus.FAILED;
          }

          await tx.order.update({
            where: { id: payment.orderId },
            data: { paymentStatus: orderPaymentStatus },
          });
        }

        await tx.auditLog.create({
          data: {
            actorUserId: actor?.id ?? null,
            action: 'PAYMENT_REFUND_RECORDED',
            entityType: 'Refund',
            entityId: refund.id,
            ipAddress: req.ip ?? null,
            metadata: {
              paymentId,
              amountKobo,
              reason,
              externalReference: externalReference || null,
              originalAmountKobo: payment.amountKobo,
              previousRefundedAmountKobo,
              totalRefundedAmountKobo,
              remainingRefundableAmountKobo,
            },
          },
        });

        return {
          kind: 'success' as const,
          refund,
          payment: updatedPayment,
          originalAmountKobo: payment.amountKobo,
          previousRefundedAmountKobo,
          totalRefundedAmountKobo,
          remainingRefundableAmountKobo,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      }
    );

    if (result.kind === 'not_found') {
      return res.status(404).json({
        error: {
          code: 'PAYMENT_NOT_FOUND',
          message: 'Payment not found.',
        },
      });
    }

    if (result.kind === 'not_refundable') {
      return res.status(409).json({
        error: {
          code: 'PAYMENT_NOT_REFUNDABLE',
          message: 'Only successful or partially refunded payments can be refunded.',
        },
      });
    }

    if (result.kind === 'invalid_amount') {
      return res.status(409).json({
        error: {
          code: 'INVALID_PAYMENT_AMOUNT',
          message: 'This payment has an invalid original amount.',
        },
      });
    }

    if (result.kind === 'exceeds_balance') {
      return res.status(409).json({
        error: {
          code: 'REFUND_EXCEEDS_REMAINING_AMOUNT',
          message: 'The refund exceeds the remaining refundable amount.',
          remainingRefundableAmountKobo:
            result.remainingRefundableAmountKobo,
        },
      });
    }

    return res.status(201).json({
      message: 'Refund recorded successfully.',
      data: {
        refund: result.refund,
        payment: result.payment,
        originalAmountKobo: result.originalAmountKobo,
        previousRefundedAmountKobo:
          result.previousRefundedAmountKobo,
        totalRefundedAmountKobo:
          result.totalRefundedAmountKobo,
        remainingRefundableAmountKobo:
          result.remainingRefundableAmountKobo,
      },
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2034'
    ) {
      return res.status(409).json({
        error: {
          code: 'REFUND_CONFLICT',
          message: 'Another payment operation conflicted with this refund. Please retry.',
        },
      });
    }

    next(error);
  }
});

// Searchable, filterable payment register
adminPaymentsRouter.get('/', async (req, res, next) => {
  try {
    const parsed = listQuerySchema.safeParse(req.query);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid payment filters.',
          details: parsed.error.flatten(),
        },
      });
    }

    const { search, status, method, page, pageSize } = parsed.data;

    const where: Prisma.PaymentWhereInput = {
      ...(status ? { status } : {}),
      ...(method ? { method } : {}),
      ...(search
        ? {
            OR: [
              { providerReference: { contains: search, mode: 'insensitive' } },
              { customerReference: { contains: search, mode: 'insensitive' } },
              { provider: { contains: search, mode: 'insensitive' } },
              {
                order: {
                  is: {
                    OR: [
                      { orderNumber: { contains: search, mode: 'insensitive' } },
                      { customerName: { contains: search, mode: 'insensitive' } },
                      { customerPhone: { contains: search, mode: 'insensitive' } },
                      { customerEmail: { contains: search, mode: 'insensitive' } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [payments, total] = await Promise.all([
      prisma.payment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          refunds: {
            orderBy: { processedAt: 'desc' },
          },
          order: {
            select: {
              id: true,
              orderNumber: true,
              customerName: true,
              customerEmail: true,
              customerPhone: true,
              totalKobo: true,
              paymentStatus: true,
              status: true,
            },
          },
        },
      }),
      prisma.payment.count({ where }),
    ]);

    res.json({
      data: payments,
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
