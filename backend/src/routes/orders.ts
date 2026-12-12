import { Router, type Response } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import type { FeeStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { getSettings } from '../lib/settings';
import { RuleError, sendError, sendValidationError } from '../lib/http';
import { recordCustomerNotificationEvent } from '../lib/notifications';
import { requireCustomer } from '../middleware/adminAuth';
import { publicReviewLimiter, publicPaymentClaimLimiter, publicOrderTrackingLimiter } from '../middleware/rateLimits';

type OrderWithItems = Prisma.OrderGetPayload<{
  include: { items: true };
}>;

function checkoutRequestHash(data: z.infer<typeof orderSchema>): string {
  return createHash('sha256')
    .update(JSON.stringify(data))
    .digest('hex');
}

function sendOrderResponse(
  res: Response,
  order: OrderWithItems,
  statusCode = 201,
) {
  res.status(statusCode).json({
    data: {
      id: order.id,
      orderNumber: order.orderNumber,
      publicToken: order.publicToken,
      status: order.status,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      currency: order.currency,
      subtotalKobo: order.subtotalKobo,
      discountKobo: order.discountKobo,
      promotionCode: order.promotionCode,
      deliveryFeeKobo: order.deliveryFeeKobo,
      deliveryFeeStatus: order.deliveryFeeStatus,
      totalKobo: order.totalKobo,
      deliveryMethod: order.deliveryMethod,
      deliveryAreaName: order.deliveryAreaName,
      createdAt: order.createdAt,
      items: order.items,
    },
    message:
      order.status === 'AWAITING_FEE'
        ? 'Your order has been received. We will confirm the delivery fee shortly.'
        : 'Your order has been received successfully.',
  });
}
export const ordersRouter = Router();

const orderSchema = z
  .object({
    customerName: z.string().trim().min(2).max(120),
    customerEmail: z.string().trim().email().max(180).optional().nullable(),
   customerPhone: z.string().trim().min(7).max(30),
// Customer must explicitly opt in. All channels default to false.
notifyEmail: z.boolean().optional().default(false),
deliveryMethod: z.enum(['DELIVERY', 'PICKUP']),
    deliveryAddress: z.string().trim().max(500).optional().nullable(),
    // Pick a listed area, or type one when the area is not on the list.
    deliveryAreaId: z.string().min(1).optional().nullable(),
    deliveryAreaName: z.string().trim().max(120).optional().nullable(),
    paymentMethod: z.enum(['BANK_TRANSFER', 'CASH_ON_DELIVERY']),
    requestedFor: z.string().datetime().optional().nullable(),
      customerNote: z.string().trim().max(2000).optional().nullable(),
    promotionCode: z.string().trim().max(40).optional().nullable(),
    items: z
      .array(
        z.object({
          productId: z.string().min(1),
          variantId: z.string().min(1).optional().nullable(),
          quantity: z.number().int().min(1).max(100),
        }),
      )
      .min(1)
      .max(50),
  })
    .superRefine((data, ctx) => {
      if (data.notifyEmail && !data.customerEmail?.trim()) {
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    path: ['customerEmail'],
    message: 'An email address is required to receive email order updates.',
  });
}
    if (data.deliveryMethod === 'DELIVERY') {
      if (!data.deliveryAddress?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['deliveryAddress'],
          message: 'A delivery address is required.',
        });
      }

      if (!data.deliveryAreaId && !data.deliveryAreaName?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['deliveryAreaName'],
          message: 'Choose your delivery area or enter it.',
        });
      }
    }

    const keys = data.items.map((item) => `${item.productId}:${item.variantId ?? ''}`);

    if (new Set(keys).size !== keys.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['items'],
        message: 'Duplicate order items are not allowed.',
      });
    }
  });

type OrderInput = z.infer<typeof orderSchema>;

function formatMoney(kobo: number): string {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(kobo / 100);
}
function formatLeadTime(minutes: number): string {
  if (minutes >= 1440 && minutes % 1440 === 0) {
    const days = minutes / 1440;
    return `${days} day${days === 1 ? '' : 's'}`;
  }

  if (minutes >= 60) {
    const hours = Math.ceil(minutes / 60);
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }

  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

/** Prices every line on the server. Client-supplied prices are never trusted. */
async function priceItems(items: OrderInput['items']) {
  const products = await prisma.product.findMany({
    where: {
      id: { in: [...new Set(items.map((item) => item.productId))] },
      isActive: true,
      category: { isActive: true },
    },
    include: { variants: { where: { isActive: true } } },
  });

  const productMap = new Map(products.map((product) => [product.id, product]));
  const orderItems: Prisma.OrderItemCreateWithoutOrderInput[] = [];
  let subtotalKobo = 0;
  let longestPrepMins = 0;

  for (const item of items) {
    const product = productMap.get(item.productId);

    if (!product) {
      throw new RuleError(400, 'PRODUCT_UNAVAILABLE', 'One or more selected products are no longer available.');
    }

    if (item.quantity < product.minQuantity) {
      throw new RuleError(
        400,
        'MINIMUM_QUANTITY',
        `${product.name} requires a minimum quantity of ${product.minQuantity}.`,
      );
    }

    let unitPriceKobo = product.basePriceKobo;
    let variantSnapshot: string | null = null;
    let variantId: string | null = null;

    if (item.variantId) {
      const variant = product.variants.find((candidate) => candidate.id === item.variantId);

      if (!variant) {
        throw new RuleError(400, 'VARIANT_UNAVAILABLE', `The selected option for ${product.name} is unavailable.`);
      }

      unitPriceKobo = variant.priceKobo;
      variantSnapshot = variant.name;
      variantId = variant.id;
    }

    const lineTotalKobo = unitPriceKobo * item.quantity;

    if (!Number.isSafeInteger(lineTotalKobo)) {
      throw new RuleError(400, 'INVALID_ORDER_TOTAL', 'The order contains an invalid quantity or price.');
    }

    subtotalKobo += lineTotalKobo;
    longestPrepMins = Math.max(longestPrepMins, product.preparationMins ?? 0);

    orderItems.push({
      product: { connect: { id: product.id } },
      ...(variantId ? { variant: { connect: { id: variantId } } } : {}),
      productNameSnapshot: product.name,
      variantSnapshot,
      unitPriceKobo,
      quantity: item.quantity,
      lineTotalKobo,
    });
  }

  if (!Number.isSafeInteger(subtotalKobo)) {
    throw new RuleError(400, 'INVALID_ORDER_TOTAL', 'The order total is too large.');
  }

  return { orderItems, subtotalKobo, longestPrepMins };
}

function calculatePromotionDiscount(
  promotion: {
    discountType: string;
    discountValue: number;
    minimumOrderKobo: number;
    maximumDiscountKobo: number | null;
  },
  subtotalKobo: number,
): number {
  if (subtotalKobo < promotion.minimumOrderKobo) {
    throw new RuleError(
      400,
      'PROMOTION_MINIMUM_NOT_MET',
      `This promotion requires a minimum order of ${formatMoney(promotion.minimumOrderKobo)}.`,
    );
  }

  let discountKobo = 0;

  if (promotion.discountType === 'PERCENTAGE') {
    discountKobo = Math.floor(
      (subtotalKobo * promotion.discountValue) / 100,
    );
  } else if (promotion.discountType === 'FIXED') {
    discountKobo = promotion.discountValue;
  } else {
    throw new RuleError(
      400,
      'INVALID_PROMOTION',
      'This promotion is not configured correctly.',
    );
  }

  if (promotion.maximumDiscountKobo !== null) {
    discountKobo = Math.min(
      discountKobo,
      promotion.maximumDiscountKobo,
    );
  }

  return Math.min(discountKobo, subtotalKobo);
}
/**
 * Delivery fee rules:
 * - Pickup: no fee.
 * - Listed area with a typical fee: that fee is applied.
 * - Listed area without a fee, or an area typed by the customer: the fee is
 *   PENDING and the owner sets it after the order is placed.
 */
async function resolveDelivery(data: OrderInput) {
  let deliveryFeeKobo = 0;
  let deliveryFeeStatus: FeeStatus = 'SET';
  let deliveryAreaId: string | null = null;
  let deliveryAreaName: string | null = null;

  if (data.deliveryMethod === 'DELIVERY') {
    if (data.deliveryAreaId) {
      const area = await prisma.deliveryArea.findFirst({
        where: { id: data.deliveryAreaId, isActive: true },
      });

      if (!area) {
        throw new RuleError(400, 'AREA_UNAVAILABLE', 'The selected delivery area is not available.');
      }

      deliveryAreaId = area.id;
      deliveryAreaName = area.name;

      if (area.typicalFeeKobo !== null) {
        deliveryFeeKobo = area.typicalFeeKobo;
      } else {
        deliveryFeeStatus = 'PENDING';
      }
    } else {
      deliveryAreaName = data.deliveryAreaName?.trim() || null;
      deliveryFeeStatus = 'PENDING';
    }
  }

  return { deliveryFeeKobo, deliveryFeeStatus, deliveryAreaId, deliveryAreaName };
}

const promotionValidationSchema = z.object({
  code: z.string().trim().min(1).max(40),
  items: z.array(
    z.object({
      productId: z.string().min(1),
      variantId: z.string().min(1).optional().nullable(),
      quantity: z.number().int().min(1).max(100),
    }),
  ).min(1).max(50),
});

ordersRouter.post('/promotion/validate', async (req, res, next) => {
  try {
    const parsed = promotionValidationSchema.safeParse(req.body);

    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const code = parsed.data.code.trim().toUpperCase();

    const { subtotalKobo } = await priceItems(parsed.data.items);

    const promotion = await prisma.promotion.findUnique({
      where: { code },
    });

    if (!promotion || !promotion.isActive) {
      sendError(
        res,
        400,
        'PROMOTION_INVALID',
        'This promotion code is invalid or inactive.',
      );
      return;
    }

    const now = new Date();

    if (promotion.startsAt && promotion.startsAt > now) {
      sendError(
        res,
        400,
        'PROMOTION_NOT_STARTED',
        'This promotion is not available yet.',
      );
      return;
    }

    if (promotion.expiresAt && promotion.expiresAt < now) {
      sendError(
        res,
        400,
        'PROMOTION_EXPIRED',
        'This promotion has expired.',
      );
      return;
    }

    if (
      promotion.usageLimit !== null &&
      promotion.usageCount >= promotion.usageLimit
    ) {
      sendError(
        res,
        400,
        'PROMOTION_LIMIT_REACHED',
        'This promotion has reached its usage limit.',
      );
      return;
    }

    const discountKobo = calculatePromotionDiscount(
      promotion,
      subtotalKobo,
    );

    res.json({
      data: {
        valid: true,
        code: promotion.code,
        name: promotion.name,
        discountType: promotion.discountType,
        discountValue: promotion.discountValue,
        subtotalKobo,
        discountKobo,
        discountedSubtotalKobo: subtotalKobo - discountKobo,
      },
      message: 'Promotion applied successfully.',
    });
  } catch (error) {
    if (error instanceof RuleError) {
      sendError(res, error.status, error.code, error.message);
      return;
    }

    next(error);
  }
});

ordersRouter.post(
  '/',
  requireCustomer,
  async (req, res, next) => {
    let checkoutRequestKey: string | null = null;
    let requestHash: string | null = null;
  try {
    const parsed = orderSchema.safeParse(req.body);

    if (!parsed.success) {
      sendValidationError(res, parsed.error, 'Please review your order details.');
      return;
    }

    const data = parsed.data;

    const idempotencyHeader = req.header('Idempotency-Key');

    if (idempotencyHeader !== undefined) {
      const keyResult = z.string().uuid().safeParse(idempotencyHeader);

      if (!keyResult.success) {
        sendError(
          res,
          400,
          'INVALID_IDEMPOTENCY_KEY',
          'The checkout request key is invalid. Please refresh your checkout and try again.',
        );
        return;
      }

      checkoutRequestKey = keyResult.data;
      requestHash = checkoutRequestHash(data);

      const existingOrder = await prisma.order.findUnique({
        where: { checkoutRequestKey },
        include: { items: true },
      });

      if (existingOrder) {
        if (existingOrder.checkoutRequestHash !== requestHash) {
          sendError(
            res,
            409,
            'IDEMPOTENCY_KEY_REUSED',
            'This checkout request key was already used for different order details. Please refresh your checkout and try again.',
          );
          return;
        }

        sendOrderResponse(res, existingOrder, 200);
        return;
      }
    }

    const settings = await getSettings();

    if (!settings.acceptingOrders) {
      sendError(
        res,
        503,
        'ORDERS_PAUSED',
        settings.closedMessage?.trim() || 'We are not taking new orders right now. Please check back soon.',
      );
      return;
    }

    const { orderItems, subtotalKobo, longestPrepMins } = await priceItems(data.items);

    if (data.requestedFor) {
      // One minute of grace for clock differences between devices and server.
      const earliest = Date.now() + longestPrepMins * 60_000 - 60_000;

      if (new Date(data.requestedFor).getTime() < earliest) {
        throw new RuleError(
          400,
          'LEAD_TIME_TOO_SHORT',
          longestPrepMins > 0
            ? `These items need at least ${formatLeadTime(longestPrepMins)} notice. Please choose a later time.`
            : 'Please choose a time that is not in the past.',
        );
      }
    }

    const { deliveryFeeKobo, deliveryFeeStatus, deliveryAreaId, deliveryAreaName } =
          await resolveDelivery(data);

        const promotionCode = data.promotionCode?.trim().toUpperCase() || null;

let promotion = null;
let discountKobo = 0;

if (promotionCode) {
  promotion = await prisma.promotion.findUnique({
    where: { code: promotionCode },
  });

  if (!promotion || !promotion.isActive) {
    throw new RuleError(
      400,
      'PROMOTION_INVALID',
      'This promotion code is invalid or inactive.',
    );
  }

  const now = new Date();

  if (promotion.startsAt && promotion.startsAt > now) {
    throw new RuleError(
      400,
      'PROMOTION_NOT_STARTED',
      'This promotion is not available yet.',
    );
  }

  if (promotion.expiresAt && promotion.expiresAt < now) {
    throw new RuleError(
      400,
      'PROMOTION_EXPIRED',
      'This promotion has expired.',
    );
  }

  if (
    promotion.usageLimit !== null &&
    promotion.usageCount >= promotion.usageLimit
  ) {
    throw new RuleError(
      400,
      'PROMOTION_LIMIT_REACHED',
      'This promotion has reached its usage limit.',
    );
  }

  discountKobo = calculatePromotionDiscount(promotion, subtotalKobo);
}

// Discounts apply to food items only, never to delivery fees.
const discountedSubtotalKobo = subtotalKobo - discountKobo;
const totalKobo = discountedSubtotalKobo + deliveryFeeKobo;

    const status = deliveryFeeStatus === 'PENDING' ? 'AWAITING_FEE' : 'RECEIVED';

    const orderNumber = `VT-ORD-${Date.now().toString(36).toUpperCase()}-${randomBytes(3)
      .toString('hex')
      .toUpperCase()}`;

      const order = await prisma.$transaction(async (tx) => {
              // Revalidate and reserve the promotion inside the order transaction.
      if (promotion) {
        const currentPromotion = await tx.promotion.findUnique({
          where: { id: promotion.id },
        });

        const now = new Date();

        if (!currentPromotion || !currentPromotion.isActive) {
          throw new RuleError(
            400,
            'PROMOTION_INVALID',
            'This promotion is no longer available.',
          );
        }

        if (
          currentPromotion.startsAt &&
          currentPromotion.startsAt > now
        ) {
          throw new RuleError(
            400,
            'PROMOTION_NOT_STARTED',
            'This promotion is not available yet.',
          );
        }

        if (
          currentPromotion.expiresAt &&
          currentPromotion.expiresAt < now
        ) {
          throw new RuleError(
            400,
            'PROMOTION_EXPIRED',
            'This promotion has expired.',
          );
        }

        discountKobo = calculatePromotionDiscount(
          currentPromotion,
          subtotalKobo,
        );

        const reservation = await tx.promotion.updateMany({
          where: {
            id: currentPromotion.id,
            isActive: true,
            ...(currentPromotion.usageLimit !== null
              ? { usageCount: { lt: currentPromotion.usageLimit } }
              : {}),
          },
          data: {
            usageCount: { increment: 1 },
          },
        });

        if (reservation.count !== 1) {
          throw new RuleError(
            409,
            'PROMOTION_LIMIT_REACHED',
            'This promotion has reached its usage limit.',
          );
        }
      }
      const customerAuth = res.locals.customerAuth as
        | { customerId: string }
        | undefined;

      let customer = customerAuth
        ? await tx.customer.findUnique({
            where: { id: customerAuth.customerId },
          })
        : await tx.customer.findFirst({
            where: {
              OR: [
                { phone: data.customerPhone },
                ...(data.customerEmail ? [{ email: data.customerEmail }] : []),
              ],
            },
          });

      if (customerAuth) {
        if (!customer) {
          throw new RuleError(
            401,
            'CUSTOMER_ACCOUNT_NOT_FOUND',
            'Your customer account could not be verified. Please sign in again.',
          );
        }
      } else if (customer) {
        customer = await tx.customer.update({
          where: { id: customer.id },
          data: {
            fullName: data.customerName,
            phone: data.customerPhone,
            ...(data.customerEmail ? { email: data.customerEmail } : {}),
          },
        });
      } else {
        customer = await tx.customer.create({
          data: {
            fullName: data.customerName,
            phone: data.customerPhone,
            email: data.customerEmail || null,
          },
        });
      }

        const created = await tx.order.create({
        data: {
          orderNumber,
          ...(checkoutRequestKey
            ? {
                checkoutRequestKey,
                checkoutRequestHash: requestHash,
              }
            : {}),
          customerId: customer.id,
          customerName: data.customerName,
          customerEmail: data.customerEmail || null,
          customerPhone: data.customerPhone,
// Snapshot the customer's explicit communication preferences.
notifyWhatsApp: false,
            notifyEmail: data.notifyEmail,
            notifySms: false,
status,
          currency: 'NGN',
        subtotalKobo,
        discountKobo,
        promotionId: promotion?.id ?? null,
        promotionCode: promotion?.code ?? null,
       deliveryFeeKobo,
       deliveryFeeStatus,
       totalKobo,
          deliveryMethod: data.deliveryMethod,
          deliveryAddress: data.deliveryMethod === 'DELIVERY' ? data.deliveryAddress?.trim() : null,
          deliveryAreaId,
          deliveryAreaName,
          paymentMethod: data.paymentMethod,
          paymentStatus: 'PENDING',
          requestedFor: data.requestedFor ? new Date(data.requestedFor) : null,
          customerNote: data.customerNote || null,
          items: { create: orderItems },
          statusHistory: {
            create: {
              toStatus: status,
              note:
                status === 'AWAITING_FEE'
                  ? 'Order placed by customer. Delivery fee to be confirmed by the owner.'
                  : 'Order placed by customer.',
              changedBy: 'CUSTOMER',
            },
          },
        },
        include: { items: true },
        });

                  if (promotion) {
          await tx.promotionUsage.create({
            data: {
              promotionId: promotion.id,
              orderId: created.id,
              codeSnapshot: promotion.code,
              discountKobo,
            },
          });
        }
         await recordCustomerNotificationEvent(
          tx,
          created.id,
          'ORDER_PLACED',
        );

        return created;
      }, {
        maxWait: 10000,
        timeout: 20000,
      });

    sendOrderResponse(res, order);
  } catch (error) {
    if (
      checkoutRequestKey &&
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    ) {
      try {
        const existingOrder = await prisma.order.findUnique({
          where: { checkoutRequestKey },
          include: { items: true },
        });

        if (existingOrder) {
          if (existingOrder.checkoutRequestHash !== requestHash) {
            sendError(
              res,
              409,
              'IDEMPOTENCY_KEY_REUSED',
              'This checkout request key was already used for different order details.',
            );
            return;
          }

          sendOrderResponse(res, existingOrder, 200);
          return;
        }
      } catch (lookupError) {
        next(lookupError);
        return;
      }
    }

    if (error instanceof RuleError) {
      sendError(res, error.status, error.code, error.message);
      return;
    }
    next(error);
  }
});

// ---------------------------------------------------------------------------
// Public order tracking (the secret token in the link is the only credential)
// ---------------------------------------------------------------------------

const tokenSchema = z
  .string()
  .trim()
  .min(16)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);

ordersRouter.get('/track/:token', publicOrderTrackingLimiter, async (req, res, next) => {
  try {
    const token = tokenSchema.safeParse(req.params.token);

    if (!token.success) {
      sendError(res, 404, 'ORDER_NOT_FOUND', 'We could not find that order.');
      return;
    }

    const order = await prisma.order.findUnique({
  where: { publicToken: token.data },
  include: {
    items: {
      include: {
        review: true,
      },
    },
    delivery: true,
    statusHistory: {
      orderBy: { createdAt: 'asc' },
      select: {
        toStatus: true,
        createdAt: true,
      },
    },
  },
});

    if (!order) {
      sendError(res, 404, 'ORDER_NOT_FOUND', 'We could not find that order.');
      return;
    }

    const settings = await getSettings();

  const showBankDetails =
  order.paymentMethod === 'BANK_TRANSFER' &&
  order.paymentStatus !== 'SUCCESS' &&
  order.status !== 'CANCELLED';

    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Referrer-Policy', 'no-referrer');

    res.json({
      data: {
        orderNumber: order.orderNumber,
        status: order.status,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        deliveryMethod: order.deliveryMethod,
        deliveryAddress: order.deliveryAddress,
        deliveryAreaName: order.deliveryAreaName,
        deliveryFeeStatus: order.deliveryFeeStatus,
        subtotalKobo: order.subtotalKobo,
        deliveryFeeKobo: order.deliveryFeeKobo,
        totalKobo: order.totalKobo,
        requestedFor: order.requestedFor,
        createdAt: order.createdAt,

      items: order.items.map((item) => ({
  id: item.id,
  name: item.productNameSnapshot,
  variant: item.variantSnapshot,
  quantity: item.quantity,
  unitPriceKobo: item.unitPriceKobo,
  lineTotalKobo: item.lineTotalKobo,
  review: item.review
    ? {
        rating: item.review.rating,
        comment: item.review.comment,
        status: item.review.status,
        createdAt: item.review.createdAt,
      }
    : null,
})),

        statusHistory: order.statusHistory.map((entry) => ({
          status: entry.toStatus,
          note: null,
          changedAt: entry.createdAt,
        })),

        delivery: order.delivery
          ? {
              status: order.delivery.status,
              deliveredAt: order.delivery.deliveredAt,
            }
          : null,


        bankDetails: showBankDetails
          ? {
              bankName: settings.bankName,
              accountName: settings.accountName,
              accountNumber: settings.accountNumber,
              paymentReference: order.orderNumber,
            }
          : null,

        whatsappNumber: settings.whatsappNumber,
      },
    });
  } catch (error) {
    next(error);
  }
});
const productReviewSchema = z.object({
  orderItemId: z.string().trim().min(1),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(5).max(1000),
});

ordersRouter.post('/track/:token/reviews', publicReviewLimiter, async (req, res, next) => {
  try {
    const token = tokenSchema.safeParse(req.params.token);

    if (!token.success) {
      sendError(res, 404, 'ORDER_NOT_FOUND', 'We could not find that order.');
      return;
    }

    const body = productReviewSchema.safeParse(req.body ?? {});

    if (!body.success) {
      sendValidationError(res, body.error);
      return;
    }

    const order = await prisma.order.findUnique({
      where: { publicToken: token.data },
      select: {
        id: true,
        status: true,
        items: {
          select: {
            id: true,
            productId: true,
          },
        },
      },
    });

    if (!order) {
      sendError(res, 404, 'ORDER_NOT_FOUND', 'We could not find that order.');
      return;
    }

    if (order.status !== 'COMPLETED') {
      sendError(
        res,
        409,
        'ORDER_NOT_COMPLETED',
        'You can only review items after your order has been completed.',
      );
      return;
    }

    const orderItem = order.items.find(
      (item) => item.id === body.data.orderItemId,
    );

    if (!orderItem) {
      sendError(
        res,
        404,
        'ORDER_ITEM_NOT_FOUND',
        'This item does not belong to the order.',
      );
      return;
    }

    const review = await prisma.productReview.create({
      data: {
        orderItemId: orderItem.id,
        productId: orderItem.productId,
        rating: body.data.rating,
        comment: body.data.comment,
        status: 'PENDING',
      },
      select: {
        id: true,
        rating: true,
        status: true,
        createdAt: true,
      },
    });

    res.status(201).json({
      data: review,
      message: 'Thank you! Your review has been submitted for approval.',
    });
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    ) {
      sendError(
        res,
        409,
        'REVIEW_ALREADY_SUBMITTED',
        'You have already submitted a review for this item.',
      );
      return;
    }

    next(error);
  }
});

const paymentClaimSchema = z.object({
  customerReference: z.string().trim().max(120).optional().nullable(),
});

// The customer says "I've paid". The owner still has to confirm it.
ordersRouter.post('/track/:token/payment-claim', publicPaymentClaimLimiter, async (req, res, next) => {
  try {
    const token = tokenSchema.safeParse(req.params.token);

    if (!token.success) {
      sendError(res, 404, 'ORDER_NOT_FOUND', 'We could not find that order.');
      return;
    }

    const body = paymentClaimSchema.safeParse(req.body ?? {});

    if (!body.success) {
      sendValidationError(res, body.error);
      return;
    }

    const order = await prisma.order.findUnique({ where: { publicToken: token.data } });

    if (!order) {
      sendError(res, 404, 'ORDER_NOT_FOUND', 'We could not find that order.');
      return;
    }

    if (order.paymentMethod !== 'BANK_TRANSFER') {
      sendError(res, 409, 'NOT_BANK_TRANSFER', 'This order is not paid by bank transfer.');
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
        'The delivery fee has not been confirmed yet. Please wait for the final total before paying.',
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
        'This order has a recorded refund. Contact VEE’S TASTE for assistance with a replacement payment.',
      );
      return;
    }

    if (order.paymentStatus === 'SUCCESS') {
      sendError(res, 409, 'ALREADY_PAID', 'Payment for this order has already been confirmed.');
      return;
    }

    const claimResult = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "Order"
        WHERE "id" = ${order.id}
        FOR UPDATE
      `;

      const currentOrder = await tx.order.findUnique({
        where: { id: order.id },
      });

      if (!currentOrder) return { error: 'ORDER_NOT_FOUND' as const };
      if (currentOrder.paymentMethod !== 'BANK_TRANSFER') return { error: 'NOT_BANK_TRANSFER' as const };
      if (currentOrder.status === 'CANCELLED') return { error: 'ORDER_CANCELLED' as const };
      if (currentOrder.deliveryFeeStatus === 'PENDING') return { error: 'FEE_PENDING' as const };
      if (
        currentOrder.paymentStatus === 'PARTIALLY_REFUNDED' ||
        currentOrder.paymentStatus === 'REFUNDED'
      ) {
        return { error: 'PAYMENT_REFUNDED' as const };
      }

      if (currentOrder.paymentStatus === 'SUCCESS') return { error: 'ALREADY_PAID' as const };

      const existing = await tx.payment.findFirst({
        where: {
          orderId: currentOrder.id,
          status: 'AWAITING_CONFIRMATION',
        },
        orderBy: { createdAt: 'desc' },
      });

      if (existing) {
        await tx.payment.update({
          where: { id: existing.id },
          data: {
            amountKobo: currentOrder.totalKobo,
            customerReference: body.data.customerReference || null,
            claimedAt: new Date(),
          },
        });
      } else {
        await tx.payment.create({
          data: {
            orderId: currentOrder.id,
            provider: 'MANUAL',
            method: 'BANK_TRANSFER',
            amountKobo: currentOrder.totalKobo,
            status: 'AWAITING_CONFIRMATION',
            customerReference: body.data.customerReference || null,
            claimedAt: new Date(),
          },
        });
      }

      await tx.order.update({
        where: { id: currentOrder.id },
        data: { paymentStatus: 'AWAITING_CONFIRMATION' },
      });

      return { error: null };
    }, {
      maxWait: 10000,
      timeout: 20000,
    });

    if (claimResult.error) {
      const errors = {
        ORDER_NOT_FOUND: [404, 'ORDER_NOT_FOUND', 'We could not find that order.'],
        NOT_BANK_TRANSFER: [409, 'NOT_BANK_TRANSFER', 'This order is not paid by bank transfer.'],
        ORDER_CANCELLED: [409, 'ORDER_CANCELLED', 'This order has been cancelled.'],
        FEE_PENDING: [409, 'FEE_PENDING', 'The delivery fee has not been confirmed yet. Please wait for the final total before paying.'],
        PAYMENT_REFUNDED: [409, 'PAYMENT_REFUNDED', 'This order has a recorded refund. Contact VEE’S TASTE for assistance with a replacement payment.'],
        ALREADY_PAID: [409, 'ALREADY_PAID', 'Payment for this order has already been confirmed.'],
      } as const;

      const [status, code, message] = errors[claimResult.error];
      sendError(res, status, code, message);
      return;
    }

    res.json({
      data: { paymentStatus: 'AWAITING_CONFIRMATION' },
      message: 'Thank you. We will confirm your payment shortly.',
    });
  } catch (error) {
    next(error);
  }
});
