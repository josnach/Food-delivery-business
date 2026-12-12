
import { Router } from 'express';
import { z } from 'zod';
import { Prisma, ProductType } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { requireRoles, type AuthenticatedUser } from '../middleware/adminAuth';

export const adminCatalogRouter = Router();

adminCatalogRouter.use(requireRoles('ADMIN', 'MANAGER'));
function auditCatalogChange(
  tx: Prisma.TransactionClient,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Prisma.InputJsonObject,
  actor: AuthenticatedUser | undefined,
  ipAddress: string | undefined,
) {
  const actorName =
    [actor?.firstName, actor?.lastName].filter(Boolean).join(' ') ||
    (actor?.role === 'ADMIN'
      ? actor?.email || 'Environment administrator'
      : 'Unknown staff');

  return tx.auditLog.create({
    data: {
      actorUserId: actor?.id ?? null,
      action,
      entityType,
      entityId,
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

const slugify = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const categorySchema = z.object({
  name: z.string().trim().min(2).max(100),
  slug: z.string().trim().max(120).optional(),
  imageUrl: z.string().trim().url().nullable().optional().or(z.literal('')),
  sortOrder: z.number().int().min(0).max(10000).optional(),
  isActive: z.boolean().optional(),
});

const variantSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).nullable().optional(),
  quantityValue: z.number().positive().nullable().optional(),
  quantityUnit: z.string().trim().max(30).nullable().optional(),
  priceKobo: z.number().int().min(0).max(1000000000),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
});

const productSchema = z.object({
  categoryId: z.string().min(1),
  name: z.string().trim().min(2).max(150),
  slug: z.string().trim().max(180).optional(),
  description: z.string().trim().max(3000).nullable().optional(),
  type: z.nativeEnum(ProductType),
  imageUrl: z.string().trim().url().nullable().optional().or(z.literal('')),
  basePriceKobo: z.number().int().min(0).max(1000000000),
  minQuantity: z.number().int().min(1).max(1000).optional(),
  preparationMins: z.number().int().min(0).max(10080).nullable().optional(),
  isActive: z.boolean().optional(),
  isFeatured: z.boolean().optional(),
  variants: z.array(variantSchema).max(50).optional(),
});

function cleanUrl(value: string | null | undefined) {
  return value ? value : null;
}




// CATEGORY MANAGEMENT

adminCatalogRouter.get('/categories', async (_req, res, next) => {
  try {
    const categories = await prisma.category.findMany({
      include: { _count: { select: { products: true } } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    res.json({ data: categories });
  } catch (error) {
    next(error);
  }
});

adminCatalogRouter.post('/categories', async (req, res, next) => {
  try {
    const parsed = categorySchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'INVALID_CATEGORY', message: 'Check the category details.', details: parsed.error.flatten() },
      });
      return;
    }

    const data = parsed.data;
    const slug = slugify(data.slug || data.name);

    if (!slug) {
      res.status(400).json({
        error: { code: 'INVALID_SLUG', message: 'Enter a valid category name.' },
      });
      return;
    }

    const actor = res.locals.auth as AuthenticatedUser | undefined;

    const category = await prisma.$transaction(async (tx) => {
      const created = await tx.category.create({
        data: {
          name: data.name,
          slug,
          imageUrl: cleanUrl(data.imageUrl),
          sortOrder: data.sortOrder ?? 0,
          isActive: data.isActive ?? true,
        },
      });

      await auditCatalogChange(
        tx,
        'CATEGORY_CREATED',
        'Category',
        created.id,
        {
          name: created.name,
          slug: created.slug,
          isActive: created.isActive,
        },
        actor,
        req.ip,
      );

      return created;
    });

    res.status(201).json({ data: category, message: 'Category created.' });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      res.status(409).json({
        error: { code: 'CATEGORY_SLUG_EXISTS', message: 'A category with this slug already exists.' },
      });
      return;
    }
    next(error);
  }
});
adminCatalogRouter.patch('/categories/:id', async (req, res, next) => {
  try {
    const parsed = categorySchema.partial().safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'INVALID_CATEGORY', message: 'Check the category details.', details: parsed.error.flatten() },
      });
      return;
    }

    const existing = await prisma.category.findUnique({
      where: { id: req.params.id },
    });

    if (!existing) {
      res.status(404).json({
        error: { code: 'CATEGORY_NOT_FOUND', message: 'Category not found.' },
      });
      return;
    }

    const data = parsed.data;
    const actor = res.locals.auth as AuthenticatedUser | undefined;

    const category = await prisma.$transaction(async (tx) => {
      const updated = await tx.category.update({
        where: { id: existing.id },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.slug !== undefined || data.name !== undefined
            ? { slug: slugify(data.slug || data.name || existing.name) }
            : {}),
          ...(data.imageUrl !== undefined ? { imageUrl: cleanUrl(data.imageUrl) } : {}),
          ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
          ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        },
      });

      await auditCatalogChange(
        tx,
        'CATEGORY_UPDATED',
        'Category',
        updated.id,
        {
          before: {
            name: existing.name,
            slug: existing.slug,
            isActive: existing.isActive,
            sortOrder: existing.sortOrder,
          },
          after: {
            name: updated.name,
            slug: updated.slug,
            isActive: updated.isActive,
            sortOrder: updated.sortOrder,
          },
        },
        actor,
        req.ip,
      );

      return updated;
    });

    res.json({ data: category, message: 'Category updated.' });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      res.status(409).json({
        error: { code: 'CATEGORY_SLUG_EXISTS', message: 'A category with this slug already exists.' },
      });
      return;
    }
    next(error);
  }
});

// PRODUCT MANAGEMENT

adminCatalogRouter.get('/products', async (_req, res, next) => {
  try {
    const products = await prisma.product.findMany({
      include: {
        category: true,
        variants: { orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] },
      },
      orderBy: [{ createdAt: 'desc' }],
    });

    res.json({ data: products });
  } catch (error) {
    next(error);
  }
});

adminCatalogRouter.post('/products', async (req, res, next) => {
  try {
    const parsed = productSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'INVALID_PRODUCT', message: 'Check the product details.', details: parsed.error.flatten() },
      });
      return;
    }

    const data = parsed.data;
    const category = await prisma.category.findUnique({
      where: { id: data.categoryId },
    });

    if (!category) {
      res.status(400).json({
        error: { code: 'INVALID_CATEGORY', message: 'Select an existing category.' },
      });
      return;
    }

    const slug = slugify(data.slug || data.name);
    if (!slug) {
      res.status(400).json({
        error: { code: 'INVALID_SLUG', message: 'Enter a valid product name.' },
      });
      return;
    }

    const actor = res.locals.auth as AuthenticatedUser | undefined;

    const product = await prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          categoryId: data.categoryId,
          name: data.name,
          slug,
          description: data.description ?? null,
          type: data.type,
          imageUrl: cleanUrl(data.imageUrl),
          basePriceKobo: data.basePriceKobo,
          minQuantity: data.minQuantity ?? 1,
          preparationMins: data.preparationMins ?? null,
          isActive: data.isActive ?? true,
          isFeatured: data.isFeatured ?? false,
          variants: {
            create: (data.variants ?? []).map((variant, index) => ({
              name: variant.name,
              description: variant.description ?? null,
              quantityValue: variant.quantityValue ?? null,
              quantityUnit: variant.quantityUnit ?? null,
              priceKobo: variant.priceKobo,
              isActive: variant.isActive ?? true,
              sortOrder: variant.sortOrder ?? index,
            })),
          },
        },
        include: { category: true, variants: { orderBy: { sortOrder: 'asc' } } },
      });

      await auditCatalogChange(
        tx,
        'PRODUCT_CREATED',
        'Product',
        created.id,
        {
          name: created.name,
          slug: created.slug,
          categoryId: created.categoryId,
          type: created.type,
          basePriceKobo: created.basePriceKobo,
          isActive: created.isActive,
          isFeatured: created.isFeatured,
          variantCount: created.variants.length,
        },
        actor,
        req.ip,
      );

      return created;
    });

    res.status(201).json({ data: product, message: 'Product created.' });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      res.status(409).json({
        error: { code: 'PRODUCT_SLUG_EXISTS', message: 'A product with this slug already exists.' },
      });
      return;
    }
    next(error);
  }
});

adminCatalogRouter.patch('/products/:id', async (req, res, next) => {
  try {
    const parsed = productSchema.partial().safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'INVALID_PRODUCT', message: 'Check the product details.', details: parsed.error.flatten() },
      });
      return;
    }

    const existing = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: { variants: true },
    });

    if (!existing) {
      res.status(404).json({
        error: { code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' },
      });
      return;
    }

    const data = parsed.data;

    if (data.categoryId) {
      const category = await prisma.category.findUnique({
        where: { id: data.categoryId },
      });

      if (!category) {
        res.status(400).json({
          error: { code: 'INVALID_CATEGORY', message: 'Select an existing category.' },
        });
        return;
      }
    }

    const nextSlug = data.slug !== undefined || data.name !== undefined
      ? slugify(data.slug || data.name || existing.name)
      : existing.slug;

    if (!nextSlug) {
      res.status(400).json({
        error: { code: 'INVALID_SLUG', message: 'Enter a valid product name.' },
      });
      return;
    }

    const product = await prisma.$transaction(async (tx) => {
      const updated = await tx.product.update({
        where: { id: existing.id },
        data: {
          ...(data.categoryId !== undefined ? { categoryId: data.categoryId } : {}),
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.slug !== undefined || data.name !== undefined ? { slug: nextSlug } : {}),
          ...(data.description !== undefined ? { description: data.description } : {}),
          ...(data.type !== undefined ? { type: data.type } : {}),
          ...(data.imageUrl !== undefined ? { imageUrl: cleanUrl(data.imageUrl) } : {}),
          ...(data.basePriceKobo !== undefined ? { basePriceKobo: data.basePriceKobo } : {}),
          ...(data.minQuantity !== undefined ? { minQuantity: data.minQuantity } : {}),
          ...(data.preparationMins !== undefined ? { preparationMins: data.preparationMins } : {}),
          ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
          ...(data.isFeatured !== undefined ? { isFeatured: data.isFeatured } : {}),
        },
      });

      if (data.variants !== undefined) {
        const existingIds = new Set(existing.variants.map((variant) => variant.id));

        for (const variant of data.variants) {
          if (variant.id && !existingIds.has(variant.id)) {
            throw new Error('A variant does not belong to this product.');
          }
        }

        await tx.productVariant.updateMany({
          where: { productId: existing.id },
          data: { isActive: false },
        });

        for (let index = 0; index < data.variants.length; index += 1) {
          const variant = data.variants[index];

          const variantData = {
            name: variant.name,
            description: variant.description ?? null,
            quantityValue: variant.quantityValue ?? null,
            quantityUnit: variant.quantityUnit ?? null,
            priceKobo: variant.priceKobo,
            isActive: variant.isActive ?? true,
            sortOrder: variant.sortOrder ?? index,
          };

          if (variant.id) {
            await tx.productVariant.update({
              where: { id: variant.id },
              data: variantData,
            });
          } else {
            await tx.productVariant.create({
              data: {
                ...variantData,
                productId: existing.id,
              },
            });
          }
        }
      }

      const result = await tx.product.findUniqueOrThrow({
        where: { id: updated.id },
        include: {
          category: true,
          variants: { orderBy: { sortOrder: 'asc' } },
        },
      });

      await auditCatalogChange(
        tx,
        'PRODUCT_UPDATED',
        'Product',
        result.id,
        {
          before: {
            name: existing.name,
            slug: existing.slug,
            categoryId: existing.categoryId,
            type: existing.type,
            basePriceKobo: existing.basePriceKobo,
            isActive: existing.isActive,
            isFeatured: existing.isFeatured,
            variantCount: existing.variants.length,
          },
          after: {
            name: result.name,
            slug: result.slug,
            categoryId: result.categoryId,
            type: result.type,
            basePriceKobo: result.basePriceKobo,
            isActive: result.isActive,
            isFeatured: result.isFeatured,
            variantCount: result.variants.length,
          },
        },
        res.locals.auth as AuthenticatedUser | undefined,
        req.ip,
      );

      return result;
    });

    res.json({ data: product, message: 'Product updated.' });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      res.status(409).json({
        error: { code: 'PRODUCT_SLUG_EXISTS', message: 'A product with this slug already exists.' },
      });
      return;
    }

    if (error instanceof Error && error.message === 'A variant does not belong to this product.') {
      res.status(400).json({
        error: { code: 'INVALID_VARIANT', message: error.message },
      });
      return;
    }

    next(error);
  }
});

// Soft-delete: preserve historical order references and snapshots.
adminCatalogRouter.delete('/products/:id', async (req, res, next) => {
  try {
    const existing = await prisma.product.findUnique({
      where: { id: req.params.id },
      select: { id: true },
    });

    if (!existing) {
      res.status(404).json({
        error: { code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' },
      });
      return;
    }

    const actor = res.locals.auth as AuthenticatedUser | undefined;

    await prisma.$transaction(async (tx) => {
      const updated = await tx.product.update({
        where: { id: existing.id },
        data: { isActive: false },
      });

      await auditCatalogChange(
        tx,
        'PRODUCT_DEACTIVATED',
        'Product',
        updated.id,
        {
          name: updated.name,
          slug: updated.slug,
          wasActive: true,
          isActive: updated.isActive,
        },
        actor,
        req.ip,
      );
    });

    res.json({ message: 'Product deactivated.' });
  } catch (error) {
    next(error);
  }
});
