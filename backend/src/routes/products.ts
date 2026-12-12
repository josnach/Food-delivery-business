import { Router } from 'express';
import { prisma } from '../lib/prisma';

export const productsRouter = Router();

productsRouter.get('/', async (req, res, next) => {
  try {
    const categorySlug = typeof req.query.category === 'string' ? req.query.category : undefined;
    const products = await prisma.product.findMany({
      where: {
  isActive: true,
  category: {
    isActive: true,
    ...(categorySlug ? { slug: categorySlug } : {}),
  },
},
      include: { category: true, variants: { where: { isActive: true }, orderBy: { sortOrder: 'asc' } } },
      orderBy: [{ isFeatured: 'desc' }, { name: 'asc' }],
    });
    res.json({ data: products });
  } catch (error) {
    next(error);
  }
});

productsRouter.get('/:slug', async (req, res, next) => {
  try {
    const product = await prisma.product.findFirst({
      where: { slug: req.params.slug, isActive: true },
      include: { category: true, variants: { where: { isActive: true }, orderBy: { sortOrder: 'asc' } } },
    });
    if (!product) {
      res.status(404).json({ error: { code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' } });
      return;
    }
    res.json({ data: product });
  } catch (error) {
    next(error);
  }
});
