
import { Router, type Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import {
  createAdminToken,
  createStaffToken,
  requireRoles,
  STAFF_ROLES,
} from '../middleware/adminAuth';
import { adminLoginLimiter } from '../middleware/rateLimits';

export const adminRouter = Router();

const loginSchema = z.object({
  email: z.string().trim().email().max(180),
  password: z.string().min(1).max(200),
});

function safeCompare(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);

  if (left.length !== right.length) return false;

  return timingSafeEqual(left, right);
}

function invalidCredentials(res: Response): void {
  res.status(401).json({
    error: {
      code: 'INVALID_CREDENTIALS',
      message: 'The email or password is incorrect.',
    },
  });
}

adminRouter.post('/login', adminLoginLimiter, async (req, res, next) => {
  const parsed = loginSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: 'INVALID_LOGIN',
        message: 'Enter a valid email address and password.',
      },
    });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const password = parsed.data.password;

  // Prefer bcrypt for the environment-configured administrator.
  const configuredEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const configuredPasswordHash = process.env.ADMIN_PASSWORD_HASH?.trim();

  if (configuredEmail && configuredPasswordHash) {
    const emailMatches = safeCompare(email, configuredEmail);
    const passwordMatches = await bcrypt.compare(password, configuredPasswordHash);



    if (emailMatches && passwordMatches) {
      try {
        const token = createAdminToken();

        res.json({
          data: {
            token,
            user: {
              email: configuredEmail,
              role: 'ADMIN',
              firstName: 'Administrator',
              lastName: '',
            },
            expiresIn: 8 * 60 * 60,
          },
        });
        return;
      } catch (error) {
        console.error('Admin token creation failed:', error);
        res.status(503).json({
          error: {
            code: 'ADMIN_AUTH_UNAVAILABLE',
            message: 'Administrator authentication is not configured correctly.',
          },
        });
        return;
      }
    }
  }

  try {
    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        firstName: true,
        lastName: true,
        role: true,
        status: true,
        tokenVersion: true,
      },
    });

    // Only explicitly approved staff roles may use the staff login.
    if (
      !user ||
      user.status !== 'ACTIVE' ||
      !(STAFF_ROLES as readonly string[]).includes(user.role)
    ) {
      invalidCredentials(res);
      return;
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);

    if (!passwordMatches) {
      invalidCredentials(res);
      return;
    }

    const token = createStaffToken({
      id: user.id,
      role: user.role,
      tokenVersion: user.tokenVersion,
    });

    res.json({
      data: {
        token,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: user.role,
        },
        expiresIn: 8 * 60 * 60,
      },
    });
  } catch (error) {
    next(error);
  }
});

adminRouter.get(
  '/me',
  requireRoles('ADMIN', ...STAFF_ROLES),
  (_req, res) => {
    res.json({
      data: res.locals.auth,
    });
  },
);
