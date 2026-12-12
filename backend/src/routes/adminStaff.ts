
import { Router, type Response } from 'express';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ADMIN_ONLY, STAFF_ROLES, type AuthenticatedUser } from '../middleware/adminAuth';

export const adminStaffRouter = Router();

adminStaffRouter.use(ADMIN_ONLY);

const createStaffSchema = z.object({
  email: z.string().trim().email().max(180),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  phone: z.string().trim().max(30).nullable().optional(),
  role: z.enum(STAFF_ROLES),
});

const statusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
});

function getActor(res: Response): AuthenticatedUser {
  return res.locals.auth as AuthenticatedUser;
}

function generateTemporaryPassword(): string {
  return randomBytes(24).toString('base64url');
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

adminStaffRouter.get('/', async (_req, res, next) => {
  try {
    const staff = await prisma.user.findMany({
      where: {
        role: { in: [...STAFF_ROLES] },
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        role: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: [
        { status: 'asc' },
        { firstName: 'asc' },
        { lastName: 'asc' },
      ],
    });

    res.json({ data: staff });
  } catch (error) {
    next(error);
  }
});

adminStaffRouter.post('/', async (req, res, next) => {
  const parsed = createStaffSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: 'INVALID_STAFF_DETAILS',
        message: 'Check the staff account details.',
        details: parsed.error.flatten(),
      },
    });
    return;
  }

  try {
    const data = parsed.data;
    const email = data.email.toLowerCase();
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);
    const actor = getActor(res);

    const staff = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          passwordHash,
          firstName: data.firstName,
          lastName: data.lastName,
          phone: data.phone || null,
          role: data.role,
          status: 'ACTIVE',
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true,
          role: true,
          status: true,
          createdAt: true,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: 'STAFF_CREATED',
          entityType: 'User',
          entityId: created.id,
          ipAddress: req.ip ?? null,
          metadata: {
            actorName:
              [actor.firstName, actor.lastName].filter(Boolean).join(' ') ||
              (actor.role === 'ADMIN' ? actor.email || 'Environment administrator' : 'Unknown staff'),
            actorEmail: actor.email,
            actorRole: actor.role,
            email: created.email,
            role: created.role,
          },
        },
      });

      return created;
    });

    res.status(201).json({
      data: {
        staff,
        temporaryPassword,
      },
      message: 'Staff account created. Copy the temporary password now.',
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      res.status(409).json({
        error: {
          code: 'STAFF_EMAIL_EXISTS',
          message: 'An account with this email address already exists.',
        },
      });
      return;
    }

    next(error);
  }
});

adminStaffRouter.patch('/:id/status', async (req, res, next) => {
  const parsed = statusSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: 'INVALID_STAFF_STATUS',
        message: 'Choose ACTIVE or SUSPENDED.',
      },
    });
    return;
  }

  try {
    const existing = await prisma.user.findFirst({
      where: {
        id: req.params.id,
        role: { in: [...STAFF_ROLES] },
      },
      select: {
        id: true,
        email: true,
        status: true,
        role: true,
      },
    });

    if (!existing) {
      res.status(404).json({
        error: {
          code: 'STAFF_NOT_FOUND',
          message: 'Staff account not found.',
        },
      });
      return;
    }

    const actor = getActor(res);
    const nextStatus = parsed.data.status;

    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: existing.id },
        data: { status: nextStatus, tokenVersion: { increment: 1 } },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          status: true,
          updatedAt: true,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: nextStatus === 'SUSPENDED'
            ? 'STAFF_SUSPENDED'
            : 'STAFF_ACTIVATED',
          entityType: 'User',
          entityId: user.id,
          ipAddress: req.ip ?? null,
          metadata: {
            actorName:
              [actor.firstName, actor.lastName].filter(Boolean).join(' ') ||
              (actor.role === 'ADMIN' ? actor.email || 'Environment administrator' : 'Unknown staff'),
            actorEmail: actor.email,
            actorRole: actor.role,
            previousStatus: existing.status,
            newStatus: nextStatus,
            email: user.email,
          },
        },
      });

      return user;
    });

    res.json({
      data: updated,
      message: nextStatus === 'SUSPENDED'
        ? 'Staff account suspended.'
        : 'Staff account activated.',
    });
  } catch (error) {
    next(error);
  }
});

adminStaffRouter.post('/:id/reset-password', async (req, res, next) => {
  try {
    const existing = await prisma.user.findFirst({
      where: {
        id: req.params.id,
        role: { in: [...STAFF_ROLES] },
      },
      select: {
        id: true,
        email: true,
      },
    });

    if (!existing) {
      res.status(404).json({
        error: {
          code: 'STAFF_NOT_FOUND',
          message: 'Staff account not found.',
        },
      });
      return;
    }

    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);
    const actor = getActor(res);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: existing.id },
        data: { passwordHash, tokenVersion: { increment: 1 } },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: 'STAFF_PASSWORD_RESET',
          entityType: 'User',
          entityId: existing.id,
          ipAddress: req.ip ?? null,
          metadata: {
            actorName:
              [actor.firstName, actor.lastName].filter(Boolean).join(' ') ||
              (actor.role === 'ADMIN' ? actor.email || 'Environment administrator' : 'Unknown staff'),
            actorEmail: actor.email,
            actorRole: actor.role,
            email: existing.email,
          },
        },
      });
    });

    res.json({
      data: { temporaryPassword },
      message: 'Password reset. Copy the temporary password now.',
    });
  } catch (error) {
    next(error);
  }
});
