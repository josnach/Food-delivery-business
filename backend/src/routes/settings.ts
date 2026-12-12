import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { getSettings } from '../lib/settings';
import { sendValidationError } from '../lib/http';
import { requireRoles } from '../middleware/adminAuth';

/** Public: mounted at /api/settings */
export const publicSettingsRouter = Router();

/** Admin: mounted at /api/admin/settings */
export const adminSettingsRouter = Router();

publicSettingsRouter.get('/public', async (_req, res, next) => {
  try {
    const settings = await getSettings();

    res.json({
      data: {
        acceptingOrders: settings.acceptingOrders,
        closedMessage: settings.acceptingOrders ? null : settings.closedMessage,
        whatsappNumber: settings.whatsappNumber,
      },
    });
  } catch (error) {
    next(error);
  }
});

adminSettingsRouter.use(requireRoles('ADMIN', 'MANAGER'));

const nullableText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((value) => (value === '' ? null : value));

const accountNumber = z
  .union([
    z.string().trim().regex(/^\d{10}$/, 'Account number must be 10 digits.'),
    z.literal(''),
    z.null(),
  ])
  .optional()
  .transform((value) => (value === '' ? null : value));

const settingsSchema = z.object({
  acceptingOrders: z.boolean().optional(),
  closedMessage: nullableText(300),
  whatsappNumber: nullableText(30),
  bankName: nullableText(120),
  accountName: nullableText(120),
  accountNumber,
});

adminSettingsRouter.get('/', async (_req, res, next) => {
  try {
    res.json({ data: await getSettings() });
  } catch (error) {
    next(error);
  }
});

adminSettingsRouter.patch('/', async (req, res, next) => {
  try {
    const parsed = settingsSchema.safeParse(req.body);

    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const data = parsed.data;

    const settings = await prisma.businessSettings.upsert({
      where: { id: 1 },
      update: data,
      create: { id: 1, ...data },
    });

    res.json({ data: settings });
  } catch (error) {
    next(error);
  }
});
