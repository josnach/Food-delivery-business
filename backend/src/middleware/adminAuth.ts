import type { Request, RequestHandler } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { prisma } from '../lib/prisma';

const TOKEN_LIFETIME_SECONDS = 8 * 60 * 60;

export const STAFF_ROLES = [
  'MANAGER',
  'ORDER_MANAGER',
  'KITCHEN',
  'DISPATCH',
  'CATERING',
  'FINANCE',
] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

type TokenPayload = {
  sub: string;
  role: string;
  iat: number;
  exp: number;
  ver?: number;
};

export type AuthenticatedUser = {
  id: string | null;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  role: string;
};

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error('JWT_SECRET must be configured with at least 32 characters.');
  }

  return secret;
}

function sign(value: string): string {
  return createHmac('sha256', getJwtSecret())
    .update(value)
    .digest('base64url');
}

function encodeToken(payload: TokenPayload): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
  ).toString('base64url');

  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const unsignedToken = `${header}.${encodedPayload}`;

  return `${unsignedToken}.${sign(unsignedToken)}`;
}

/** Existing environment-configured administrator token. */
export function createAdminToken(): string {
  const now = Math.floor(Date.now() / 1000);

  return encodeToken({
    sub: 'admin',
    role: 'ADMIN',
    iat: now,
    exp: now + TOKEN_LIFETIME_SECONDS,
  });
}

/** Create a token for a database-backed staff account. */
export function createStaffToken(user: {
  id: string;
  role: string;
  tokenVersion: number;
}): string {
  const now = Math.floor(Date.now() / 1000);

  return encodeToken({
    sub: user.id,
    role: user.role,
    ver: user.tokenVersion,
    iat: now,
    exp: now + TOKEN_LIFETIME_SECONDS,
  });
}

/** Create a token for a customer account. */
export function createCustomerToken(user: {
  id: string;
  tokenVersion: number;
}): string {
  const now = Math.floor(Date.now() / 1000);

  return encodeToken({
    sub: user.id,
    role: 'CUSTOMER',
    ver: user.tokenVersion,
    iat: now,
    exp: now + TOKEN_LIFETIME_SECONDS,
  });
}

function verifyToken(token: string): TokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [header, payload, suppliedSignature] = parts;

    const parsedHeader = JSON.parse(
      Buffer.from(header, 'base64url').toString('utf8'),
    );

    if (parsedHeader.alg !== 'HS256' || parsedHeader.typ !== 'JWT') {
      return null;
    }

    const expectedSignature = sign(`${header}.${payload}`);
    const expectedBuffer = Buffer.from(expectedSignature);
    const suppliedBuffer = Buffer.from(suppliedSignature);

    if (
      expectedBuffer.length !== suppliedBuffer.length ||
      !timingSafeEqual(expectedBuffer, suppliedBuffer)
    ) {
      return null;
    }

    const claims = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as TokenPayload;

    const now = Math.floor(Date.now() / 1000);

    if (
      typeof claims.sub !== 'string' ||
      typeof claims.role !== 'string' ||
      !Number.isInteger(claims.exp) ||
      claims.exp <= now ||
      !Number.isInteger(claims.iat) ||
      claims.iat > now
    ) {
      return null;
    }

    return claims;
  } catch {
    return null;
  }
}

function getBearerToken(req: Request): string | null {
  const authorization = req.headers.authorization;

  if (!authorization?.startsWith('Bearer ')) return null;

  const token = authorization.slice(7).trim();
  return token || null;
}

/** Legacy guard: only accepts the environment-configured administrator. */
export const requireAdmin: RequestHandler = (req, res, next) => {
  const token = getBearerToken(req);
  const claims = token ? verifyToken(token) : null;

  if (!claims || claims.sub !== 'admin' || claims.role !== 'ADMIN') {
    res.status(401).json({
      error: {
        code: 'ADMIN_SESSION_INVALID',
        message: 'Your administrator session is invalid or has expired.',
      },
    });
    return;
  }

  res.locals.auth = {
    id: null,
    email: process.env.ADMIN_EMAIL?.trim().toLowerCase() ?? null,
    firstName: null,
    lastName: null,
    role: 'ADMIN',
  } satisfies AuthenticatedUser;

  next();
};

/**
 * Accepts the environment administrator or an active database-backed staff
 * account whose current role and token version match the signed token.
 */
export function requireRoles(...allowedRoles: string[]): RequestHandler {
  return async (req, res, next) => {
    const token = getBearerToken(req);
    const claims = token ? verifyToken(token) : null;

    if (!claims) {
      res.status(401).json({
        error: {
          code: 'SESSION_INVALID',
          message: 'Your session is invalid or has expired. Please sign in again.',
        },
      });
      return;
    }

    // Preserve the existing environment-configured administrator.
    if (claims.sub === 'admin' && claims.role === 'ADMIN') {
      res.locals.auth = {
        id: null,
        email: process.env.ADMIN_EMAIL?.trim().toLowerCase() ?? null,
        firstName: null,
        lastName: null,
        role: 'ADMIN',
      } satisfies AuthenticatedUser;

      if (!allowedRoles.includes('ADMIN')) {
        res.status(403).json({
          error: {
            code: 'INSUFFICIENT_ROLE',
            message: 'You do not have permission to perform this action.',
          },
        });
        return;
      }

      next();
      return;
    }

    try {
      const user = await prisma.user.findUnique({
        where: { id: claims.sub },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          status: true,
          tokenVersion: true,
        },
      });

      if (
        !user ||
        user.status !== 'ACTIVE' ||
        user.role !== claims.role ||
        !Number.isInteger(claims.ver) ||
        claims.ver !== user.tokenVersion
      ) {
        res.status(401).json({
          error: {
            code: 'STAFF_SESSION_REVOKED',
            message: 'Your session is no longer valid. Please sign in again.',
          },
        });
        return;
      }

      if (!allowedRoles.includes(user.role)) {
        res.status(403).json({
          error: {
            code: 'INSUFFICIENT_ROLE',
            message: 'You do not have permission to perform this action.',
          },
        });
        return;
      }

      res.locals.auth = {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
      } satisfies AuthenticatedUser;

      next();
    } catch (error) {
      next(error);
    }
  };
}

export const ADMIN_ONLY = requireRoles('ADMIN');
export const ADMIN_MANAGER = requireRoles('ADMIN', 'MANAGER');

/** Only accepts active customer accounts. */
export const requireCustomer: RequestHandler = async (req, res, next) => {
  const token = getBearerToken(req);
  const claims = token ? verifyToken(token) : null;

  if (!claims || claims.role !== 'CUSTOMER' || claims.sub === 'admin') {
    res.status(401).json({
      error: {
        code: 'CUSTOMER_SESSION_INVALID',
        message: 'Your customer session is invalid or has expired. Please sign in again.',
      },
    });
    return;
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: claims.sub },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        status: true,
        tokenVersion: true,
        customer: {
          select: {
            id: true,
          },
        },
      },
    });

    if (
      !user ||
      user.role !== 'CUSTOMER' ||
      user.status !== 'ACTIVE' ||
      !user.customer ||
      !Number.isInteger(claims.ver) ||
      claims.ver !== user.tokenVersion
    ) {
      res.status(401).json({
        error: {
          code: 'CUSTOMER_SESSION_REVOKED',
          message: 'Your customer session is no longer valid. Please sign in again.',
        },
      });
      return;
    }

    res.locals.customerAuth = {
      userId: user.id,
      customerId: user.customer.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
    };

    next();
  } catch (error) {
    next(error);
  }
};