
import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { requireRoles } from '../middleware/adminAuth';

export const adminDashboardRouter = Router();

adminDashboardRouter.use(requireRoles('ADMIN', 'MANAGER'));

/**
 * Calculate the current calendar day in Nigeria (Africa/Lagos).
 * The database stores timestamps in UTC, so convert the Lagos
 * midnight boundaries to Date objects before querying.
 */
function getLagosDayRange(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  ) as Record<string, string>;

  const start = new Date(
    `${parts.year}-${parts.month}-${parts.day}T00:00:00+01:00`,
  );

  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);

  return { start, end };
}

adminDashboardRouter.get('/', async (_req, res, next) => {
  try {
    const { start, end } = getLagosDayRange();

    const [
      todayOrders,
      todayRevenue,
      todayRefunds,
      pendingPayments,
      confirmed,
      preparing,
      ready,
      awaitingDispatch,
      outForDelivery,
      recentOrders,
    ] = await Promise.all([
      // All orders received today, including unpaid orders.
      prisma.order.count({
        where: {
          createdAt: {
            gte: start,
            lt: end,
          },
        },
      }),

      // Gross payments verified today, including payments later refunded.
      prisma.payment.aggregate({
        where: {
          status: {
            in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'],
          },
          orderId: { not: null },
          verifiedAt: {
            gte: start,
            lt: end,
          },
        },
        _sum: {
          amountKobo: true,
        },
      }),

      // Refunds processed today for linked customer orders.
      prisma.refund.aggregate({
        where: {
          processedAt: {
            gte: start,
            lt: end,
          },
          payment: {
            is: {
              orderId: { not: null },
            },
          },
        },
        _sum: {
          amountKobo: true,
        },
      }),

      // Orders whose customers have reported payment for verification.
      prisma.order.count({
        where: {
          paymentStatus: 'AWAITING_CONFIRMATION',
        },
      }),

      // Kitchen workload: paid orders only.
      prisma.order.count({
        where: {
          status: 'CONFIRMED',
          paymentStatus: 'SUCCESS',
        },
      }),

      prisma.order.count({
        where: {
          status: 'PREPARING',
          paymentStatus: {
            in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'],
          },
        },
      }),

      prisma.order.count({
        where: {
          status: 'READY',
          paymentStatus: {
            in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'],
          },
        },
      }),

      // Delivery orders ready for dispatch with a rider assigned.
      prisma.order.count({
        where: {
          deliveryMethod: 'DELIVERY',
          status: {
            in: ['PREPARING', 'READY'],
          },
          paymentStatus: {
            in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'],
          },
          delivery: {
            is: {
              riderName: {
                not: null,
              },
            },
          },
        },
      }),

      prisma.order.count({
        where: {
          deliveryMethod: 'DELIVERY',
          status: 'OUT_FOR_DELIVERY',
          paymentStatus: {
            in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'],
          },
        },
      }),

      // Latest eight orders for the overview.
      prisma.order.findMany({
        orderBy: {
          createdAt: 'desc',
        },
        take: 8,
        select: {
          id: true,
          orderNumber: true,
          customerName: true,
          totalKobo: true,
          status: true,
          paymentStatus: true,
          deliveryMethod: true,
          createdAt: true,
        },
      }),
    ]);

    res.json({
      data: {
        today: {
          orders: todayOrders,
          revenueKobo: todayRevenue._sum.amountKobo ?? 0,
          refundsKobo: todayRefunds._sum.amountKobo ?? 0,
          netRevenueKobo:
            (todayRevenue._sum.amountKobo ?? 0) -
            (todayRefunds._sum.amountKobo ?? 0),
        },
        pendingPayments,
        kitchen: {
          confirmed,
          preparing,
          ready,
          total: confirmed + preparing + ready,
        },
        delivery: {
          awaitingDispatch,
          outForDelivery,
        },
        recentOrders,
      },
    });
  } catch (error) {
    next(error);
  }
});


adminDashboardRouter.get('/follow-ups', async (_req, res, next) => {
  try {
    const now = new Date();
    const horizon = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const [overdueCount, upcomingCount, items] = await Promise.all([
      prisma.customerFollowUp.count({
        where: {
          status: 'PENDING',
          dueAt: { lt: now },
        },
      }),

      prisma.customerFollowUp.count({
        where: {
          status: 'PENDING',
          dueAt: { gte: now, lte: horizon },
        },
      }),

      prisma.customerFollowUp.findMany({
        where: {
          status: 'PENDING',
          dueAt: { lte: horizon },
        },
        orderBy: { dueAt: 'asc' },
        take: 30,
        include: {
          customer: {
            select: {
              id: true,
              fullName: true,
              phone: true,
            },
          },
        },
      }),
    ]);

    res.json({
      data: {
        overdueCount,
        upcomingCount,
        items: items.map((item) => ({
          id: item.id,
          customerId: item.customerId,
          customerName: item.customer.fullName,
          phone: item.customer.phone,
          reason: item.reason,
          dueAt: item.dueAt,
          isOverdue: item.dueAt < now,
        })),
      },
    });
  } catch (error) {
    next(error);
  }
});