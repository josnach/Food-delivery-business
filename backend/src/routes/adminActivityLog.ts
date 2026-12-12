import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireRoles } from '../middleware/adminAuth';

export const adminActivityLogRouter = Router();

adminActivityLogRouter.use(requireRoles('ADMIN', 'MANAGER'));

const listQuerySchema = z.object({
  search: z.string().trim().max(120).optional().default(''),
  action: z.string().trim().max(120).optional().default(''),
  entityType: z.string().trim().max(80).optional().default(''),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

function metadataString(
  metadata: Prisma.JsonValue | null,
  key: string,
): string | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return null;
  }

  const value = (metadata as Prisma.JsonObject)[key];
  return typeof value === 'string' ? value : null;
}

adminActivityLogRouter.get('/', async (req, res, next) => {
  try {
    const parsed = listQuerySchema.safeParse(req.query);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid activity log filters.',
          details: parsed.error.flatten(),
        },
      });
    }

    const { search, action, entityType, page, pageSize } = parsed.data;

    const where: Prisma.AuditLogWhereInput = {
      ...(action
        ? { action: { contains: action, mode: 'insensitive' } }
        : {}),
      ...(entityType
        ? { entityType: { equals: entityType, mode: 'insensitive' } }
        : {}),
      ...(search
        ? {
            OR: [
              { action: { contains: search, mode: 'insensitive' } },
              { entityType: { contains: search, mode: 'insensitive' } },
              { entityId: { contains: search, mode: 'insensitive' } },
              { actorUserId: { contains: search, mode: 'insensitive' } },
              { ipAddress: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.auditLog.count({ where }),
    ]);

    const actorIds = [
      ...new Set(
        logs
          .map((log) => log.actorUserId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];

    const users = actorIds.length
      ? await prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            role: true,
          },
        })
      : [];

    const usersById = new Map(users.map((user) => [user.id, user]));

    const data = logs.map((log) => {
      const user = log.actorUserId
        ? usersById.get(log.actorUserId)
        : undefined;

      const actorNameFromMetadata = metadataString(
        log.metadata,
        'actorName',
      );

      const actorEmailFromMetadata = metadataString(
        log.metadata,
        'actorEmail',
      );

      const actorRoleFromMetadata = metadataString(
        log.metadata,
        'actorRole',
      );

      const databaseName = user
        ? [user.firstName, user.lastName].filter(Boolean).join(' ')
        : '';

      const isEnvironmentAdministrator =
        !log.actorUserId &&
        (actorRoleFromMetadata?.toUpperCase() === 'ADMIN' ||
          actorNameFromMetadata === 'Environment administrator' ||
          Boolean(actorEmailFromMetadata));

      const actorName = databaseName ||
        actorNameFromMetadata ||
        actorEmailFromMetadata ||
        (log.actorUserId
          ? 'Former or unavailable staff account'
          : 'Unknown actor');

      return {
        id: log.id,
        actorUserId: log.actorUserId,
        actorName: isEnvironmentAdministrator && !databaseName
          ? 'Environment Administrator'
          : actorName,
        actorEmail: user?.email ?? actorEmailFromMetadata ?? null,
        actorRole: user?.role ?? actorRoleFromMetadata ??
          (isEnvironmentAdministrator ? 'ADMIN' : 'UNKNOWN'),
        isEnvironmentAdministrator,
        action: log.action,
        entityType: log.entityType,
        entityId: log.entityId,
        ipAddress: log.ipAddress,
        metadata: log.metadata,
        createdAt: log.createdAt,
      };
    });

    return res.json({
      data,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    });
  } catch (error) {
    next(error);
  }
});
