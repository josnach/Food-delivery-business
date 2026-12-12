
import { Router } from 'express';
import { prisma } from '../lib/prisma';

export const reviewsRouter = Router();

// Public endpoint: only approved customer reviews are displayed.
reviewsRouter.get('/', async (_req, res, next) => {
  try {
    const where = {
      status: 'APPROVED' as const,
    };

    const [summary, reviews] = await Promise.all([
      prisma.productReview.aggregate({
        where,
        _avg: {
          rating: true,
        },
        _count: {
          _all: true,
        },
      }),

      prisma.productReview.findMany({
        where,
        orderBy: {
          createdAt: 'desc',
        },
        take: 12,
        select: {
          id: true,
          rating: true,
          comment: true,
          createdAt: true,
          orderItem: {
            select: {
              productNameSnapshot: true,
            },
          },
        },
      }),
    ]);

    res.json({
      data: {
        averageRating: summary._avg.rating ?? 0,
        reviewCount: summary._count._all,
        reviews: reviews.map((review) => ({
          id: review.id,
          rating: review.rating,
          comment: review.comment,
          productName: review.orderItem.productNameSnapshot,
          createdAt: review.createdAt,
        })),
      },
    });
  } catch (error) {
    next(error);
  }
});
