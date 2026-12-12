import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireCustomer } from '../middleware/adminAuth';

export const customerAddressesRouter = Router();

customerAddressesRouter.use(requireCustomer);

function getCustomerId(res: import('express').Response): string {
  const auth = res.locals.customerAuth as { customerId: string };
  return auth.customerId;
}

const addressSchema = z.object({
  label: z.string().trim().max(60).optional().nullable(),
  addressLine: z.string().trim().min(5).max(200),
  area: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  instructions: z.string().trim().max(500).optional().nullable(),
  isDefault: z.boolean().optional().default(false),
});

const addressUpdateSchema = addressSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  { message: 'Provide at least one address field to update.' },
);

customerAddressesRouter.post('/', async (req, res, next) => {
  try {
    const parsed = addressSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'INVALID_ADDRESS',
          message: 'Please check the address details and try again.',
        },
      });
      return;
    }

    const customerId = getCustomerId(res);
    const input = parsed.data;

    const address = await prisma.$transaction(async (tx) => {
      const existingCount = await tx.address.count({
        where: { customerId },
      });

      const makeDefault = input.isDefault || existingCount === 0;

      if (makeDefault) {
        await tx.address.updateMany({
          where: { customerId, isDefault: true },
          data: { isDefault: false },
        });
      }

      return tx.address.create({
        data: {
          customerId,
          label: input.label || null,
          addressLine: input.addressLine,
          area: input.area,
          city: input.city,
          state: input.state,
          instructions: input.instructions || null,
          isDefault: makeDefault,
        },
      });
    });

    res.status(201).json({ data: address });
  } catch (error) {
    next(error);
  }
});

customerAddressesRouter.patch('/:id', async (req, res, next) => {
  try {
    const parsed = addressUpdateSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'INVALID_ADDRESS',
          message: 'Please check the address details and try again.',
        },
      });
      return;
    }

    const customerId = getCustomerId(res);
    const input = parsed.data;

    const existing = await prisma.address.findFirst({
      where: { id: req.params.id, customerId },
      select: { id: true },
    });

    if (!existing) {
      res.status(404).json({
        error: {
          code: 'ADDRESS_NOT_FOUND',
          message: 'This saved address could not be found.',
        },
      });
      return;
    }

    const address = await prisma.$transaction(async (tx) => {
      if (input.isDefault === true) {
        await tx.address.updateMany({
          where: { customerId, isDefault: true },
          data: { isDefault: false },
        });
      }

      return tx.address.update({
        where: { id: existing.id },
        data: input,
      });
    });

    res.json({ data: address });
  } catch (error) {
    next(error);
  }
});

customerAddressesRouter.patch('/:id/default', async (req, res, next) => {
  try {
    const customerId = getCustomerId(res);

    const existing = await prisma.address.findFirst({
      where: { id: req.params.id, customerId },
      select: { id: true },
    });

    if (!existing) {
      res.status(404).json({
        error: {
          code: 'ADDRESS_NOT_FOUND',
          message: 'This saved address could not be found.',
        },
      });
      return;
    }

    const address = await prisma.$transaction(async (tx) => {
      await tx.address.updateMany({
        where: { customerId, isDefault: true },
        data: { isDefault: false },
      });

      return tx.address.update({
        where: { id: existing.id },
        data: { isDefault: true },
      });
    });

    res.json({ data: address });
  } catch (error) {
    next(error);
  }
});

customerAddressesRouter.delete('/:id', async (req, res, next) => {
  try {
    const customerId = getCustomerId(res);

    const existing = await prisma.address.findFirst({
      where: { id: req.params.id, customerId },
      select: { id: true, isDefault: true },
    });

    if (!existing) {
      res.status(404).json({
        error: {
          code: 'ADDRESS_NOT_FOUND',
          message: 'This saved address could not be found.',
        },
      });
      return;
    }

    await prisma.$transaction(async (tx) => {
      await tx.address.delete({
        where: { id: existing.id },
      });

      if (existing.isDefault) {
        const nextDefault = await tx.address.findFirst({
          where: { customerId },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        });

        if (nextDefault) {
          await tx.address.update({
            where: { id: nextDefault.id },
            data: { isDefault: true },
          });
        }
      }
    });

    res.json({ data: { message: 'Address deleted successfully.' } });
  } catch (error) {
    next(error);
  }
});
