import { Router } from 'express';
import { prisma } from '../lib/prisma';

export const healthRouter = Router();

// Liveness: confirms that the API process is responding.
healthRouter.get('/', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: "VEE'S TASTE API",
    timestamp: new Date().toISOString(),
  });
});

// Readiness: confirms that the API can reach its database.
healthRouter.get('/ready', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;

    res.status(200).json({
      status: 'ready',
      service: "VEE'S TASTE API",
      checks: {
        database: 'ok',
      },
      timestamp: new Date().toISOString(),
    });
  } catch {
    res.status(503).json({
      status: 'unavailable',
      service: "VEE'S TASTE API",
      checks: {
        database: 'unavailable',
      },
      timestamp: new Date().toISOString(),
    });
  }
});
