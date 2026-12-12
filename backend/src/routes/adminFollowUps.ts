import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireRoles } from '../middleware/adminAuth';

export const adminFollowUpsRouter = Router();

// This endpoint exposes only the information staff need to follow up.
// It does not grant access to customer records or follow-up editing.
adminFollowUpsRouter.use(
  requireRoles(
    'ADMIN',
    'MANAGER',
    'ORDER_MANAGER',
    'KITCHEN',
    'DISPATCH',
    'CATERING',
    'FINANCE',
  ),
);

adminFollowUpsRouter.get('/', async (req, res, next) => {
  try {
    const querySchema = z.object({
      status: z.enum([
        'ALL',
        'PENDING',
        'COMPLETED',
        'CANCELLED',
        'OVERDUE',
      ]).default('PENDING'),
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(50),
    });

    const parsed = querySchema.safeParse(req.query);

    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'INVALID_QUERY',
          message: 'Invalid follow-up filter or pagination parameters.',
        },
      });
      return;
    }

    const { status, page, pageSize } = parsed.data;
    const now = new Date();

    const where: Prisma.CustomerFollowUpWhereInput = {};

    if (status === 'OVERDUE') {
      where.status = 'PENDING';
      where.dueAt = { lt: now };
    } else if (status !== 'ALL') {
      where.status = status;
    }

    const [total, items] = await Promise.all([
      prisma.customerFollowUp.count({ where }),
      prisma.customerFollowUp.findMany({
        where,
        orderBy: [
          { status: 'asc' },
          { dueAt: 'asc' },
        ],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          customer: {
            select: {
              fullName: true,
              phone: true,
            },
          },
        },
      }),
    ]);

    res.json({
      data: {
        total,
        page,
        pageSize,
        items: items.map((item) => ({
          id: item.id,
          customerName: item.customer.fullName,
          phone: item.customer.phone,
          reason: item.reason,
          dueAt: item.dueAt,
          status: item.status,
          isOverdue: item.status === 'PENDING' && item.dueAt < now,
          createdByName: item.createdByName,
          createdAt: item.createdAt,
          completedAt: item.completedAt,
          completedByName: item.completedByName,
          completionNote: item.completionNote,
        })),
      },
    });
  } catch (error) {
    next(error);
  }
});
