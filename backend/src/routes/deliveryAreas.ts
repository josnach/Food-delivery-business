import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { sendError, sendValidationError } from '../lib/http';
import { requireRoles } from '../middleware/adminAuth';

/** Public: mounted at /api/delivery-areas */
export const deliveryAreasRouter = Router();

/** Admin: mounted at /api/admin/delivery-areas */
export const adminDeliveryAreasRouter = Router();

const isPrismaError = (error: unknown, code: string) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;

// typicalFeeKobo = null means "fee confirmed by the owner after the order".
const areaSchema = z.object({
  name: z.string().trim().min(2).max(80),
  typicalFeeKobo: z.number().int().min(0).max(100_000_000).nullable().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
});

const areaUpdateSchema = areaSchema.partial();

deliveryAreasRouter.get('/', async (_req, res, next) => {
  try {
    const areas = await prisma.deliveryArea.findMany({
      where: { isActive: true },
      select: { id: true, name: true, typicalFeeKobo: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    res.json({ data: areas });
  } catch (error) {
    next(error);
  }
});



adminDeliveryAreasRouter.get('/', requireRoles('ADMIN', 'MANAGER', 'DISPATCH'), async (_req, res, next) => {
  try {
    const areas = await prisma.deliveryArea.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    res.json({ data: areas });
  } catch (error) {
    next(error);
  }
});

adminDeliveryAreasRouter.post('/', requireRoles('ADMIN', 'MANAGER'), async (req, res, next) => {
  try {
    const parsed = areaSchema.safeParse(req.body);

    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const area = await prisma.deliveryArea.create({ data: parsed.data });

    res.status(201).json({ data: area });
  } catch (error) {
    if (isPrismaError(error, 'P2002')) {
      sendError(res, 409, 'AREA_EXISTS', 'A delivery area with that name already exists.');
      return;
    }
    next(error);
  }
});

adminDeliveryAreasRouter.patch('/:id', requireRoles('ADMIN', 'MANAGER'), async (req, res, next) => {
  try {
    const parsed = areaUpdateSchema.safeParse(req.body);

    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const area = await prisma.deliveryArea.update({
      where: { id: String(req.params.id) },
      data: parsed.data,
    });

    res.json({ data: area });
  } catch (error) {
    if (isPrismaError(error, 'P2002')) {
      sendError(res, 409, 'AREA_EXISTS', 'A delivery area with that name already exists.');
      return;
    }
    if (isPrismaError(error, 'P2025')) {
      sendError(res, 404, 'AREA_NOT_FOUND', 'Delivery area not found.');
      return;
    }
    next(error);
  }
});

// Orders keep a snapshot of the area name, so deleting an area is safe.
adminDeliveryAreasRouter.delete('/:id', requireRoles('ADMIN', 'MANAGER'), async (req, res, next) => {
  try {
    await prisma.deliveryArea.delete({ where: { id: String(req.params.id) } });

    res.json({ data: { id: String(req.params.id) } });
  } catch (error) {
    if (isPrismaError(error, 'P2025')) {
      sendError(res, 404, 'AREA_NOT_FOUND', 'Delivery area not found.');
      return;
    }
    next(error);
  }
});
