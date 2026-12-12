
import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireCustomer } from '../middleware/adminAuth';

export const customerCartRouter = Router();

customerCartRouter.use(requireCustomer);

const addItemSchema = z.object({
  productId: z.string().min(1),
  variantId: z.string().min(1).nullable().optional(),
  quantity: z.number().int().min(1).max(100),
});

const updateItemSchema = z.object({
  quantity: z.number().int().min(1).max(100),
});

const mergeSchema = z.object({
  items: z.array(addItemSchema).max(50),
});

type CartAuth = {
  customerId: string;
};

function getCustomerId(res: import('express').Response): string {
  return (res.locals.customerAuth as CartAuth).customerId;
}

function sendError(
  res: any,
  status: number,
  code: string,
  message: string,
) {
  res.status(status).json({
    error: { code, message },
  });
}

async function getOrCreateCart(customerId: string) {
  return prisma.shoppingCart.upsert({
    where: { customerId },
    create: { customerId },
    update: {},
    select: { id: true },
  });
}

async function validateProduct(
  tx: Prisma.TransactionClient,
  productId: string,
  variantId?: string | null,
) {
  const product = await tx.product.findFirst({
    where: {
      id: productId,
      isActive: true,
      category: { isActive: true },
    },
    include: {
      variants: {
        where: variantId
          ? { id: variantId, isActive: true }
          : { isActive: true },
      },
    },
  });

  if (!product) {
    throw new Error('PRODUCT_UNAVAILABLE');
  }

  if (variantId && !product.variants.some((variant) => variant.id === variantId)) {
    throw new Error('VARIANT_UNAVAILABLE');
  }

  return product;
}

async function addCartItem(
  tx: Prisma.TransactionClient,
  cartId: string,
  item: z.infer<typeof addItemSchema>,
) {
  const product = await validateProduct(
    tx,
    item.productId,
    item.variantId,
  );

  if (item.quantity < product.minQuantity) {
    throw new Error('MINIMUM_QUANTITY');
  }

  const variantKey = item.variantId || 'none';

  const existing = await tx.shoppingCartItem.findUnique({
    where: {
      cartId_productId_variantKey: {
        cartId,
        productId: item.productId,
        variantKey,
      },
    },
  });

  const newQuantity = (existing?.quantity ?? 0) + item.quantity;

  if (newQuantity > 100) {
    throw new Error('MAXIMUM_QUANTITY');
  }

  if (existing) {
    await tx.shoppingCartItem.update({
      where: { id: existing.id },
      data: { quantity: newQuantity },
    });
  } else {
    await tx.shoppingCartItem.create({
      data: {
        cartId,
        productId: item.productId,
        variantId: item.variantId || null,
        variantKey,
        quantity: item.quantity,
      },
    });
  }
}

function handleCartError(res: any, error: unknown) {
  const code = error instanceof Error ? error.message : '';

  const errors: Record<string, { status: number; message: string }> = {
    PRODUCT_UNAVAILABLE: {
      status: 400,
      message: 'One or more selected products are no longer available.',
    },
    VARIANT_UNAVAILABLE: {
      status: 400,
      message: 'The selected product option is no longer available.',
    },
    MINIMUM_QUANTITY: {
      status: 400,
      message: 'The quantity is below the product minimum.',
    },
    MAXIMUM_QUANTITY: {
      status: 400,
      message: 'A cart item cannot exceed 100 units.',
    },
  };

  const known = errors[code];

  if (known) {
    sendError(res, known.status, code, known.message);
    return true;
  }

  return false;
}

async function getCartData(cartId: string) {
  const items = await prisma.shoppingCartItem.findMany({
    where: { cartId },
    include: {
      product: {
        include: {
          category: true,
          variants: {
            where: { isActive: true },
            orderBy: { sortOrder: 'asc' },
          },
        },
      },
      variant: true,
    },
    orderBy: { createdAt: 'asc' },
  });

  return items
    .filter((item) =>
      item.product.isActive &&
      item.product.category.isActive &&
      (!item.variantId || item.variant?.isActive),
    )
    .map((item) => ({
      id: item.id,
      productId: item.productId,
      variantId: item.variantId,
      quantity: item.quantity,
      product: item.product,
      variant: item.variant,
    }));
}

/**
 * Get the authenticated customer's persistent cart.
 */
customerCartRouter.get('/', async (_req, res, next) => {
  try {
    const cart = await getOrCreateCart(getCustomerId(res));
    const items = await getCartData(cart.id);

    res.json({ data: { items } });
  } catch (error) {
    next(error);
  }
});

/**
 * Add a product or increment an existing product/variant line.
 */
customerCartRouter.post('/items', async (req, res, next) => {
  const parsed = addItemSchema.safeParse(req.body);

  if (!parsed.success) {
    sendError(res, 400, 'INVALID_CART_ITEM', 'Please provide a valid product and quantity.');
    return;
  }

  try {
    const cart = await getOrCreateCart(getCustomerId(res));

    await prisma.$transaction(async (tx) => {
      await addCartItem(tx, cart.id, parsed.data);
    });

    res.json({
      data: { items: await getCartData(cart.id) },
    });
  } catch (error) {
    if (handleCartError(res, error)) return;
    next(error);
  }
});

/**
 * Merge a guest cart into the authenticated customer's cart.
 * The frontend should clear its guest cart only after this succeeds.
 */
customerCartRouter.post('/merge', async (req, res, next) => {
  const parsed = mergeSchema.safeParse(req.body);

  if (!parsed.success) {
    sendError(res, 400, 'INVALID_CART', 'The guest cart data is invalid.');
    return;
  }

  try {
    const cart = await getOrCreateCart(getCustomerId(res));

    await prisma.$transaction(async (tx) => {
      for (const item of parsed.data.items) {
        await addCartItem(tx, cart.id, item);
      }
    });

    res.json({
      data: { items: await getCartData(cart.id) },
    });
  } catch (error) {
    if (handleCartError(res, error)) return;
    next(error);
  }
});

/**
 * Set the quantity of one item belonging to this customer's cart.
 */
customerCartRouter.patch('/items/:itemId', async (req, res, next) => {
  const parsed = updateItemSchema.safeParse(req.body);

  if (!parsed.success) {
    sendError(res, 400, 'INVALID_QUANTITY', 'Please provide a valid quantity.');
    return;
  }

  try {
    const cart = await getOrCreateCart(getCustomerId(res));

    const item = await prisma.shoppingCartItem.findFirst({
      where: {
        id: req.params.itemId,
        cartId: cart.id,
      },
      include: { product: true },
    });

    if (!item) {
      sendError(res, 404, 'CART_ITEM_NOT_FOUND', 'This cart item could not be found.');
      return;
    }

    if (parsed.data.quantity < item.product.minQuantity) {
      sendError(
        res,
        400,
        'MINIMUM_QUANTITY',
        `This product requires a minimum quantity of ${item.product.minQuantity}.`,
      );
      return;
    }

    await prisma.shoppingCartItem.update({
      where: { id: item.id },
      data: { quantity: parsed.data.quantity },
    });

    res.json({
      data: { items: await getCartData(cart.id) },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Remove one item, but only if it belongs to this customer's cart.
 */
customerCartRouter.delete('/items/:itemId', async (req, res, next) => {
  try {
    const cart = await getOrCreateCart(getCustomerId(res));

    const result = await prisma.shoppingCartItem.deleteMany({
      where: {
        id: req.params.itemId,
        cartId: cart.id,
      },
    });

    if (result.count === 0) {
      sendError(res, 404, 'CART_ITEM_NOT_FOUND', 'This cart item could not be found.');
      return;
    }

    res.json({
      data: { items: await getCartData(cart.id) },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Clear only the authenticated customer's cart.
 */
customerCartRouter.delete('/', async (_req, res, next) => {
  try {
    const cart = await getOrCreateCart(getCustomerId(res));

    await prisma.shoppingCartItem.deleteMany({
      where: { cartId: cart.id },
    });

    res.json({ data: { items: [] } });
  } catch (error) {
    next(error);
  }
});
