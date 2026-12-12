
import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ADMIN_MANAGER, type AuthenticatedUser } from '../middleware/adminAuth';
import { sendError, sendValidationError } from '../lib/http';


function auditReviewChange(
  tx: Prisma.TransactionClient,
  action: string,
  reviewId: string,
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
      entityType: 'ProductReview',
      entityId: reviewId,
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
export const adminReviewsRouter = Router();

adminReviewsRouter.use(ADMIN_MANAGER);

const reviewStatuses = ['PENDING', 'APPROVED', 'REJECTED'] as const;

const updateReviewSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED']),
});

// List customer reviews with optional status filtering.
adminReviewsRouter.get('/', async (req, res, next) => {
  try {
    const statusQuery = z
      .enum(['PENDING', 'APPROVED', 'REJECTED', 'ALL'])
      .optional()
      .safeParse(req.query.status);

    if (!statusQuery.success) {
      sendValidationError(res, statusQuery.error);
      return;
    }

    const status = statusQuery.data ?? 'PENDING';

    const reviews = await prisma.productReview.findMany({
      where:
        status === 'ALL'
          ? {}
          : { status: status as (typeof reviewStatuses)[number] },
      orderBy: {
        createdAt: 'desc',
      },
      select: {
        id: true,
        rating: true,
        comment: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        orderItem: {
          select: {
            productNameSnapshot: true,
            variantSnapshot: true,
            order: {
              select: {
                orderNumber: true,
              },
            },
          },
        },
      },
    });

    res.json({
      data: reviews.map((review) => ({
        id: review.id,
        rating: review.rating,
        comment: review.comment,
        status: review.status,
        createdAt: review.createdAt,
        updatedAt: review.updatedAt,
        productName: review.orderItem.productNameSnapshot,
        variant: review.orderItem.variantSnapshot,
        orderNumber: review.orderItem.order.orderNumber,
      })),
    });
  } catch (error) {
    next(error);
  }
});

// Approve or reject a customer review.
adminReviewsRouter.patch('/:id', async (req, res, next) => {
  try {
    const id = z.string().trim().min(1).safeParse(req.params.id);

    if (!id.success) {
      sendError(res, 400, 'INVALID_REVIEW_ID', 'Invalid review ID.');
      return;
    }

    const body = updateReviewSchema.safeParse(req.body ?? {});

    if (!body.success) {
      sendValidationError(res, body.error);
      return;
    }

    const existing = await prisma.productReview.findUnique({
      where: { id: id.data },
      select: { id: true, status: true },
    });

    if (!existing) {
      sendError(res, 404, 'REVIEW_NOT_FOUND', 'Review not found.');
      return;
    }

    const actor = res.locals.auth as AuthenticatedUser | undefined;

    const review = await prisma.$transaction(async (tx) => {
      const updated = await tx.productReview.update({
        where: { id: id.data },
        data: {
          status: body.data.status,
        },
        select: {
          id: true,
          status: true,
          updatedAt: true,
        },
      });

      await auditReviewChange(
        tx,
        body.data.status === 'APPROVED'
          ? 'REVIEW_APPROVED'
          : 'REVIEW_REJECTED',
        updated.id,
        {
          from: existing.status,
          to: updated.status,
        },
        actor,
        req.ip,
      );

      return updated;
    });

    res.json({
      data: review,
      message:
        body.data.status === 'APPROVED'
          ? 'Review approved successfully.'
          : 'Review rejected successfully.',
    });
  } catch (error) {
    next(error);
  }
});
