
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireRoles } from '../middleware/adminAuth';

export const adminReportsRouter = Router();

adminReportsRouter.use(requireRoles('ADMIN', 'MANAGER', 'FINANCE'));

const dateSchema = z.string().regex(
  /^\d{4}-\d{2}-\d{2}$/,
  'Dates must use YYYY-MM-DD format.',
);

function lagosDateString(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return `${values.year}-${values.month}-${values.day}`;
}

function parseLagosDate(value: string): Date {
  return new Date(`${value}T00:00:00+01:00`);
}

function addLagosDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      (24 * 60 * 60 * 1000),
  );
}

function dateKey(value: Date): string {
  return lagosDateString(value);
}

function makeDailyRows(from: string, to: string) {
  const rows: Record<
    string,
    {
      date: string;
      orders: number;
      revenueKobo: number;
      refundsKobo: number;
      netRevenueKobo: number;
    }
  > = {};

  const start = parseLagosDate(from);
  const count = daysBetween(from, to);

  for (let index = 0; index <= count; index += 1) {
    const date = dateKey(addLagosDays(start, index));
    rows[date] = {
      date,
      orders: 0,
      revenueKobo: 0,
      refundsKobo: 0,
      netRevenueKobo: 0,
    };
  }

  return rows;
}

adminReportsRouter.get('/', async (req, res, next) => {
  try {
    const today = lagosDateString();
    const defaultFrom = lagosDateString(
      addLagosDays(parseLagosDate(today), -29),
    );

    const parsed = z.object({
      from: dateSchema.default(defaultFrom),
      to: dateSchema.default(today),
    }).safeParse({
      from: req.query.from ?? defaultFrom,
      to: req.query.to ?? today,
    });

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Please provide valid report dates in YYYY-MM-DD format.',
          details: parsed.error.flatten(),
        },
      });
    }

    const { from, to } = parsed.data;
    const rangeDays = daysBetween(from, to);

    if (
      Number.isNaN(parseLagosDate(from).getTime()) ||
      Number.isNaN(parseLagosDate(to).getTime()) ||
      rangeDays < 0 ||
      rangeDays > 365
    ) {
      return res.status(400).json({
        error: {
          code: 'INVALID_DATE_RANGE',
          message: 'The end date must not precede the start date, and reports are limited to 366 days.',
        },
      });
    }

    const start = parseLagosDate(from);
    const end = addLagosDays(parseLagosDate(to), 1);

    const orderWhere = {
      createdAt: { gte: start, lt: end },
    };

    const collectedPaymentWhere = {
      status: {
        in: ['SUCCESS' as const, 'PARTIALLY_REFUNDED' as const, 'REFUNDED' as const],
      },
      orderId: { not: null },
      verifiedAt: { gte: start, lt: end },
    };

    const refundWhere = {
      processedAt: { gte: start, lt: end },
      payment: {
        is: {
          orderId: { not: null },
        },
      },
    };

    const [
      orderCount,
      completedOrders,
      cancelledOrders,
      orderStatuses,
      outstandingOrders,
      successfulPayments,
      refunds,
      paymentStatuses,
      enquiries,
      enquiryStatuses,
      bookings,
      bookingStatuses,
      dailyOrders,
      bestSellingItems,
    ] = await Promise.all([
      prisma.order.count({ where: orderWhere }),

      prisma.order.count({
        where: { ...orderWhere, status: 'COMPLETED' },
      }),

      prisma.order.count({
        where: { ...orderWhere, status: 'CANCELLED' },
      }),

      prisma.order.groupBy({
        by: ['status'],
        where: orderWhere,
        _count: { _all: true },
      }),

      prisma.order.aggregate({
        where: {
          ...orderWhere,
          status: { not: 'CANCELLED' },
          paymentStatus: {
            in: ['PENDING', 'AWAITING_CONFIRMATION', 'FAILED'],
          },
        },
        _sum: { totalKobo: true },
        _count: { _all: true },
      }),

      prisma.payment.findMany({
        where: collectedPaymentWhere,
        select: {
          amountKobo: true,
          verifiedAt: true,
        },
      }),

      prisma.refund.findMany({
        where: refundWhere,
        select: {
          amountKobo: true,
          processedAt: true,
        },
      }),

      prisma.payment.groupBy({
        by: ['status'],
        where: {
          createdAt: { gte: start, lt: end },
          orderId: { not: null },
        },
        _count: { _all: true },
      }),

      prisma.cateringEnquiry.count({
        where: { createdAt: { gte: start, lt: end } },
      }),

      prisma.cateringEnquiry.groupBy({
        by: ['status'],
        where: { createdAt: { gte: start, lt: end } },
        _count: { _all: true },
      }),

      prisma.cateringBooking.aggregate({
        where: { createdAt: { gte: start, lt: end } },
        _sum: {
          totalKobo: true,
          depositKobo: true,
          balanceKobo: true,
        },
        _count: { _all: true },
      }),

      prisma.cateringBooking.groupBy({
        by: ['status'],
        where: { createdAt: { gte: start, lt: end } },
        _count: { _all: true },
      }),

      prisma.order.findMany({
        where: orderWhere,
        select: { createdAt: true },
      }),

      prisma.orderItem.findMany({
        where: {
          order: {
            is: {
              createdAt: { gte: start, lt: end },
              status: { not: 'CANCELLED' },
              OR: [
                {
                  paymentStatus: {
                    in: ['SUCCESS', 'PARTIALLY_REFUNDED'],
                  },
                },
                {
                  paymentStatus: 'REFUNDED',
                  status: {
                    in: ['PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED'],
                  },
                },
              ],
            },
          },
        },
        select: {
          productNameSnapshot: true,
          variantSnapshot: true,
          quantity: true,
          lineTotalKobo: true,
        },
      }),
    ]);

    const daily = makeDailyRows(from, to);

    for (const order of dailyOrders) {
      const key = dateKey(order.createdAt);
      if (daily[key]) daily[key].orders += 1;
    }

    let revenueKobo = 0;

    for (const payment of successfulPayments) {
      revenueKobo += payment.amountKobo;

      if (payment.verifiedAt) {
        const key = dateKey(payment.verifiedAt);
        if (daily[key]) daily[key].revenueKobo += payment.amountKobo;
      }
    }

    let totalRefundedKobo = 0;

    for (const refund of refunds) {
      totalRefundedKobo += refund.amountKobo;

      const key = dateKey(refund.processedAt);
      if (daily[key]) daily[key].refundsKobo += refund.amountKobo;
    }

    for (const row of Object.values(daily)) {
      row.netRevenueKobo = row.revenueKobo - row.refundsKobo;
    }

    const netRevenueKobo = revenueKobo - totalRefundedKobo;

    const productTotals = new Map<
      string,
      {
        productName: string;
        variant: string | null;
        quantity: number;
        salesKobo: number;
      }
    >();

    for (const item of bestSellingItems) {
      const key = `${item.productNameSnapshot}::${item.variantSnapshot ?? ''}`;
      const existing = productTotals.get(key);

      if (existing) {
        existing.quantity += item.quantity;
        existing.salesKobo += item.lineTotalKobo;
      } else {
        productTotals.set(key, {
          productName: item.productNameSnapshot,
          variant: item.variantSnapshot,
          quantity: item.quantity,
          salesKobo: item.lineTotalKobo,
        });
      }
    }

    const topProducts = Array.from(productTotals.values())
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 10);

    res.json({
      data: {
        dateRange: { from, to },

        sales: {
          revenueKobo,
          grossRevenueKobo: revenueKobo,
          totalRefundedKobo,
          refundCount: refunds.length,
          netRevenueKobo,
          successfulPaymentCount: successfulPayments.length,
          averagePaymentKobo: successfulPayments.length
            ? Math.round(revenueKobo / successfulPayments.length)
            : 0,
        },

        orders: {
          total: orderCount,
          completed: completedOrders,
          cancelled: cancelledOrders,
          outstandingCount: outstandingOrders._count._all,
          outstandingKobo: outstandingOrders._sum.totalKobo ?? 0,
          byStatus: orderStatuses.map((item) => ({
            status: item.status,
            count: item._count._all,
          })),
        },

        payments: {
          byStatus: paymentStatuses.map((item) => ({
            status: item.status,
            count: item._count._all,
          })),
        },

        daily: Object.values(daily),

        topProducts,

        catering: {
          enquiries: enquiries,
          enquiriesByStatus: enquiryStatuses.map((item) => ({
            status: item.status,
            count: item._count._all,
          })),
          bookings: bookings._count._all,
          bookingValueKobo: bookings._sum.totalKobo ?? 0,
          depositsKobo: bookings._sum.depositKobo ?? 0,
          outstandingBalanceKobo: bookings._sum.balanceKobo ?? 0,
          bookingsByStatus: bookingStatuses.map((item) => ({
            status: item.status,
            count: item._count._all,
          })),
        },
      },
    });
  } catch (error) {
    next(error);
  }
});
