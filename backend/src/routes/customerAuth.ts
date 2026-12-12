﻿﻿﻿﻿
import { Router } from 'express';
import bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { sendTransactionalEmail } from '../lib/mailer';
import {
  createCustomerToken,
  requireCustomer,
} from '../middleware/adminAuth';
import {
  customerPasswordResetLimiter,
  customerPasswordChangeLimiter,
  customerPasswordResetRequestLimiter,
  customerLoginLimiter,
  customerRegistrationLimiter,
  customerResendVerificationLimiter,
  customerVerificationLimiter,
} from '../middleware/rateLimits';

export const customerAuthRouter = Router();

const TOKEN_EXPIRY_MINUTES = 30;

const registerSchema = z.object({
  firstName: z.string().trim().min(2).max(80),
  lastName: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(180),
  phone: z.string().trim().min(7).max(30).optional().nullable(),
  password: z.string().min(8).max(100),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(180),
  password: z.string().min(1).max(100),
});

const verificationSchema = z.object({
  token: z.string().min(32).max(200),
});

const emailSchema = z.object({
  email: z.string().trim().email().max(180),
});

const profileUpdateSchema = z.object({
  firstName: z.string().trim().min(2).max(80),
  lastName: z.string().trim().min(2).max(80),
  phone: z.string().trim().max(30).nullable().optional(),
}).superRefine((value, context) => {
  if (value.phone && value.phone.length > 0 && value.phone.length < 7) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['phone'],
      message: 'Phone number must contain at least 7 characters.',
    });
  }
});

function hashVerificationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };

    return entities[character];
  });
}

function getVerificationUrl(token: string): string {
  const configuredUrl =
    process.env.FRONTEND_URL ||
    process.env.FRONTEND_ORIGIN?.split(',')[0]?.trim() ||
    'http://localhost:5173';

  const url = new URL('/verify-email', configuredUrl);
  url.searchParams.set('token', token);

  return url.toString();
}

async function createVerificationToken(userId: string): Promise<string> {
  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = hashVerificationToken(rawToken);
  const expiresAt = new Date(
    Date.now() + TOKEN_EXPIRY_MINUTES * 60 * 1000,
  );

  await prisma.$transaction(async (tx) => {
    await tx.emailVerificationToken.updateMany({
      where: {
        userId,
        usedAt: null,
      },
      data: {
        usedAt: new Date(),
      },
    });

    await tx.emailVerificationToken.create({
      data: {
        userId,
        tokenHash,
        expiresAt,
      },
    });
  });

  return rawToken;
}

async function sendVerificationEmail(
  email: string,
  firstName: string,
  token: string,
): Promise<void> {
  const verificationUrl = getVerificationUrl(token);
  const safeName = escapeHtml(firstName);
  const safeUrl = escapeHtml(verificationUrl);

  await sendTransactionalEmail({
    to: email,
    subject: 'Verify your VEEâ€™S TASTE customer account',
    text: [
      `Hello ${firstName},`,
      '',
      'Thank you for creating a VEEâ€™S TASTE customer account.',
      'Please verify your email address using the link below:',
      verificationUrl,
      '',
      `This link expires in ${TOKEN_EXPIRY_MINUTES} minutes.`,
      'If you did not create this account, you can ignore this email.',
    ].join('\n'),
    html: `
      <div style="font-family:Arial,sans-serif;color:#26352d;max-width:560px;margin:auto;padding:28px">
        <h2 style="color:#173b2d">Welcome to VEEâ€™S TASTE</h2>
        <p>Hello ${safeName},</p>
        <p>Thank you for creating your customer account.</p>
        <p>Please verify your email address to activate your account.</p>
        <p style="margin:28px 0">
          <a href="${safeUrl}"
             style="background:#173b2d;color:#fff;padding:14px 24px;text-decoration:none;border-radius:6px;display:inline-block">
            Verify my email
          </a>
        </p>
        <p>This verification link expires in ${TOKEN_EXPIRY_MINUTES} minutes.</p>
        <p style="font-size:13px;color:#68736c">
          If you did not create this account, you can ignore this email.
        </p>
        <p>VEEâ€™S TASTE<br/>Delicious taste you can trust always.</p>
      </div>
    `,
  });
}


const passwordResetRequestSchema = z.object({
  email: z.string().trim().email().max(180),
});

function getPasswordResetUrl(token: string): string {
  const configuredUrl =
    process.env.FRONTEND_URL ||
    process.env.FRONTEND_ORIGIN?.split(',')[0]?.trim() ||
    'http://localhost:5173';

  const url = new URL('/reset-password', configuredUrl);
  url.searchParams.set('token', token);
  return url.toString();
}

async function sendPasswordResetEmail(
  email: string,
  firstName: string,
  token: string,
): Promise<void> {
  const resetUrl = getPasswordResetUrl(token);
  const safeName = escapeHtml(firstName);
  const safeUrl = escapeHtml(resetUrl);

  await sendTransactionalEmail({
    to: email,
    subject: 'Reset your VEE’S TASTE password',
    text: [
      `Hello ${firstName},`,
      '',
      'We received a request to reset your VEE’S TASTE customer account password.',
      'Use the link below to choose a new password:',
      resetUrl,
      '',
      `This link expires in ${TOKEN_EXPIRY_MINUTES} minutes and can only be used once.`,
      'If you did not request this change, you can ignore this email.',
    ].join('\n'),
    html: `<div style="font-family:Arial,sans-serif;color:#26352d;max-width:560px;margin:auto;padding:28px"><h2 style="color:#173b2d">Password reset</h2><p>Hello ${safeName},</p><p>We received a request to reset your VEE’S TASTE customer account password.</p><p><a href="${safeUrl}" style="background:#173b2d;color:#fff;padding:14px 24px;text-decoration:none;border-radius:6px;display:inline-block">Reset my password</a></p><p>This link expires in ${TOKEN_EXPIRY_MINUTES} minutes and can only be used once.</p><p style="font-size:13px;color:#68736c">If you did not request this change, you can ignore this email.</p><p>VEE’S TASTE<br/>Delicious taste you can trust always.</p></div>`,
  });
}

const passwordResetCompleteSchema = z.object({
  token: z.string().trim().regex(/^[a-f0-9]{64}$/i),
  password: z.string().min(8).max(100),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(100),
  newPassword: z.string().min(8).max(100),
}).superRefine((value, context) => {
  if (value.currentPassword === value.newPassword) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['newPassword'],
      message: 'Your new password must be different from your current password.',
    });
  }
});
function genericRegistrationResponse(res: import('express').Response): void {
  res.status(202).json({
    data: {
      message:
        'If this email can be registered, you will receive instructions to verify your account. You can also request a new verification email.',
    },
  });
}


/**
 * Request a customer password reset.
 * The response does not reveal whether an email address has an account.
 */
customerAuthRouter.post(
  '/password-reset/request',
  customerPasswordChangeLimiter,
  customerPasswordResetRequestLimiter,
  async (req, res, next) => {
    const parsed = passwordResetRequestSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'INVALID_EMAIL',
          message: 'Enter a valid email address.',
        },
      });
      return;
    }

    const genericMessage =
      'If an eligible customer account exists for this email, password reset instructions will be sent.';

    try {
      const email = parsed.data.email.toLowerCase();

      const user = await prisma.user.findUnique({
        where: { email },
        select: {
          id: true,
          email: true,
          firstName: true,
          role: true,
          status: true,
          emailVerifiedAt: true,
          customer: {
            select: { id: true },
          },
        },
      });

      if (
        !user ||
        user.role !== 'CUSTOMER' ||
        user.status !== 'ACTIVE' ||
        !user.emailVerifiedAt ||
        !user.customer
      ) {
        res.status(202).json({ data: { message: genericMessage } });
        return;
      }

      const rawToken = randomBytes(32).toString('hex');
      const tokenHash = hashVerificationToken(rawToken);
      const expiresAt = new Date(
        Date.now() + TOKEN_EXPIRY_MINUTES * 60 * 1000,
      );

      await prisma.$transaction(async (tx) => {
        await tx.passwordResetToken.updateMany({
          where: {
            userId: user.id,
            usedAt: null,
          },
          data: {
            usedAt: new Date(),
          },
        });

        await tx.passwordResetToken.create({
          data: {
            userId: user.id,
            tokenHash,
            expiresAt,
          },
        });
      });

      try {
        await sendPasswordResetEmail(
          user.email,
          user.firstName,
          rawToken,
        );
      } catch (emailError) {
        console.error('Customer password reset email could not be sent:', emailError);

        try {
          await prisma.passwordResetToken.updateMany({
            where: {
              tokenHash,
              usedAt: null,
            },
            data: {
              usedAt: new Date(),
            },
          });
        } catch (invalidateError) {
          console.error('Could not invalidate unsent password reset token:', invalidateError);
        }
      }

      res.status(202).json({ data: { message: genericMessage } });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * Complete a customer password reset using a single-use email token.
 */
customerAuthRouter.post(
  '/password-reset/complete',
  customerPasswordResetLimiter,
  async (req, res, next) => {
    const parsed = passwordResetCompleteSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'INVALID_RESET_DETAILS',
          message: 'Provide a valid reset token and a password of at least 8 characters.',
        },
      });
      return;
    }

    try {
      const tokenHash = hashVerificationToken(parsed.data.token);
      const now = new Date();

      const resetRecord = await prisma.passwordResetToken.findUnique({
        where: { tokenHash },
        include: {
          user: {
            select: {
              id: true,
              role: true,
              status: true,
              emailVerifiedAt: true,
              customer: {
                select: { id: true },
              },
            },
          },
        },
      });

      if (
        !resetRecord ||
        resetRecord.usedAt ||
        resetRecord.expiresAt <= now ||
        resetRecord.user.role !== 'CUSTOMER' ||
        resetRecord.user.status !== 'ACTIVE' ||
        !resetRecord.user.emailVerifiedAt ||
        !resetRecord.user.customer
      ) {
        res.status(400).json({
          error: {
            code: 'INVALID_OR_EXPIRED_RESET_TOKEN',
            message: 'This password reset link is invalid or has expired. Please request a new one.',
          },
        });
        return;
      }

      const passwordHash = await bcrypt.hash(parsed.data.password, 12);

      const completed = await prisma.$transaction(async (tx) => {
        // Claim the token atomically so concurrent requests cannot reuse it.
        const claimed = await tx.passwordResetToken.updateMany({
          where: {
            id: resetRecord.id,
            usedAt: null,
            expiresAt: { gt: now },
          },
          data: {
            usedAt: now,
          },
        });

        if (claimed.count !== 1) {
          return false;
        }

        // Re-check account eligibility inside the transaction.
        const currentUser = await tx.user.findUnique({
          where: { id: resetRecord.userId },
          select: {
            role: true,
            status: true,
            emailVerifiedAt: true,
            customer: {
              select: { id: true },
            },
          },
        });

        if (
          !currentUser ||
          currentUser.role !== 'CUSTOMER' ||
          currentUser.status !== 'ACTIVE' ||
          !currentUser.emailVerifiedAt ||
          !currentUser.customer
        ) {
          return false;
        }

        await tx.user.update({
          where: { id: resetRecord.userId },
          data: {
            passwordHash,
            tokenVersion: { increment: 1 },
          },
        });

        // Invalidate any other outstanding reset links for this account.
        await tx.passwordResetToken.updateMany({
          where: {
            userId: resetRecord.userId,
            usedAt: null,
          },
          data: {
            usedAt: now,
          },
        });

        return true;
      });

      if (!completed) {
        res.status(400).json({
          error: {
            code: 'INVALID_OR_EXPIRED_RESET_TOKEN',
            message: 'This password reset link is invalid or has expired. Please request a new one.',
          },
        });
        return;
      }

      res.status(200).json({
        data: {
          message: 'Your password has been reset successfully. Please sign in again.',
        },
      });
    } catch (error) {
      next(error);
    }
  },
);
/**
 * Register a new customer.
 * The account remains INVITED until the email address is verified.
 */
customerAuthRouter.post('/register', customerRegistrationLimiter, async (req, res, next) => {
  const parsed = registerSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: 'INVALID_REGISTRATION',
        message:
          'Enter your first name, last name, a valid email address, and a password of at least 8 characters.',
      },
    });
    return;
  }

  const data = parsed.data;
  const email = data.email.toLowerCase();

  try {
    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existingUser) {
      genericRegistrationResponse(res);
      return;
    }

    const passwordHash = await bcrypt.hash(data.password, 12);

    const user = await prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          email,
          passwordHash,
          firstName: data.firstName,
          lastName: data.lastName,
          phone: data.phone || null,
          role: 'CUSTOMER',
          status: 'INVITED',
          emailVerifiedAt: null,
          customer: {
            create: {
              fullName: `${data.firstName} ${data.lastName}`.trim(),
              email,
              phone: data.phone || null,
            },
          },
        },
        select: {
          id: true,
          firstName: true,
          email: true,
        },
      });

      const rawToken = randomBytes(32).toString('hex');

      await tx.emailVerificationToken.create({
        data: {
          userId: createdUser.id,
          tokenHash: hashVerificationToken(rawToken),
          expiresAt: new Date(
            Date.now() + TOKEN_EXPIRY_MINUTES * 60 * 1000,
          ),
        },
      });

      return {
        ...createdUser,
        rawToken,
      };
    });

    try {
      await sendVerificationEmail(
        user.email,
        user.firstName,
        user.rawToken,
      );
    } catch (emailError) {
      console.error('Customer verification email could not be sent:', emailError);
    }

    genericRegistrationResponse(res);
  } catch (error) {
    // Handle a concurrent registration attempt for the same email.
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    ) {
      genericRegistrationResponse(res);
      return;
    }

    next(error);
  }
});

/**
 * Verify an email address and activate the customer account.
 */
customerAuthRouter.post('/verify-email', customerVerificationLimiter, async (req, res, next) => {
  const parsed = verificationSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: 'INVALID_VERIFICATION_TOKEN',
        message: 'The verification link is invalid or incomplete.',
      },
    });
    return;
  }

  try {
    const tokenHash = hashVerificationToken(parsed.data.token);
    const now = new Date();

    const result = await prisma.$transaction(async (tx) => {
      const verification = await tx.emailVerificationToken.findUnique({
        where: { tokenHash },
        include: {
          user: {
            select: {
              id: true,
              role: true,
              status: true,
              emailVerifiedAt: true,
            },
          },
        },
      });

      if (
        !verification ||
        verification.usedAt ||
        verification.expiresAt <= now ||
        verification.user.role !== 'CUSTOMER' ||
        verification.user.emailVerifiedAt
      ) {
        return null;
      }

      const claimed = await tx.emailVerificationToken.updateMany({
        where: {
          id: verification.id,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: {
          usedAt: now,
        },
      });

      if (claimed.count !== 1) {
        return null;
      }

      const activated = await tx.user.updateMany({
        where: {
          id: verification.userId,
          role: 'CUSTOMER',
          status: 'INVITED',
          emailVerifiedAt: null,
        },
        data: {
          status: 'ACTIVE',
          emailVerifiedAt: now,
        },
      });

      if (activated.count !== 1) {
        throw new Error('Customer account could not be activated.');
      }

      await tx.emailVerificationToken.updateMany({
        where: {
          userId: verification.userId,
          usedAt: null,
        },
        data: {
          usedAt: now,
        },
      });

      return { userId: verification.userId };
    });

    if (!result) {
      res.status(400).json({
        error: {
          code: 'VERIFICATION_LINK_EXPIRED',
          message:
            'This verification link is invalid, expired, or has already been used. Request a new verification email.',
        },
      });
      return;
    }

    res.json({
      data: {
        message:
          'Your email address has been verified. You can now sign in to your customer account.',
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Resend email verification.
 * The response is deliberately generic to prevent email enumeration.
 */
customerAuthRouter.post('/resend-verification', customerResendVerificationLimiter, async (req, res, next) => {
  const parsed = emailSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: 'INVALID_EMAIL',
        message: 'Enter a valid email address.',
      },
    });
    return;
  }

  try {
    const email = parsed.data.email.toLowerCase();

    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        firstName: true,
        role: true,
        status: true,
        emailVerifiedAt: true,
      },
    });

    if (
      !user ||
      user.role !== 'CUSTOMER' ||
      user.status !== 'INVITED' ||
      user.emailVerifiedAt
    ) {
      res.json({
        data: {
          message:
            'If an unverified customer account exists for this email, a new verification link will be sent.',
        },
      });
      return;
    }

    const token = await createVerificationToken(user.id);

    try {
      await sendVerificationEmail(user.email, user.firstName, token);
    } catch (emailError) {
      console.error('Verification email resend failed:', emailError);
    }

    res.json({
      data: {
        message:
          'If an unverified customer account exists for this email, a new verification link will be sent.',
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Customer login.
 */
customerAuthRouter.post('/login', customerLoginLimiter, async (req, res, next) => {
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

  try {
    const email = parsed.data.email.toLowerCase();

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
        emailVerifiedAt: true,
        tokenVersion: true,
        customer: {
          select: { id: true },
        },
      },
    });

    if (
      !user ||
      user.role !== 'CUSTOMER' ||
      !user.customer
    ) {
      res.status(401).json({
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'The email or password is incorrect.',
        },
      });
      return;
    }

    const passwordMatches = await bcrypt.compare(
      parsed.data.password,
      user.passwordHash,
    );

    if (!passwordMatches) {
      res.status(401).json({
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'The email or password is incorrect.',
        },
      });
      return;
    }

    if (!user.emailVerifiedAt || user.status !== 'ACTIVE') {
      res.status(403).json({
        error: {
          code: 'EMAIL_NOT_VERIFIED',
          message:
            'Please verify your email address before signing in. You can request another verification email.',
        },
      });
      return;
    }

    const token = createCustomerToken({
      id: user.id,
      tokenVersion: user.tokenVersion,
    });

    res.json({
      data: {
        token,
        expiresIn: 8 * 60 * 60,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: 'CUSTOMER',
        },
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Return the currently authenticated customer.
 */

/**
 * Change the password for the currently authenticated customer.
 */
customerAuthRouter.patch(
  '/change-password',
  requireCustomer,
  customerPasswordChangeLimiter,
  async (req, res, next) => {
    const auth = res.locals.customerAuth as {
      userId: string;
    };

    const parsed = changePasswordSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'INVALID_PASSWORD_DETAILS',
          message: 'Enter your current password and a new password of at least 8 characters.',
        },
      });
      return;
    }

    try {
      const user = await prisma.user.findUnique({
        where: { id: auth.userId },
        select: {
          id: true,
          passwordHash: true,
          role: true,
          status: true,
        },
      });

      if (!user || user.role !== 'CUSTOMER' || user.status !== 'ACTIVE') {
        res.status(401).json({
          error: {
            code: 'CUSTOMER_ACCOUNT_UNAVAILABLE',
            message: 'Your customer account is unavailable. Please sign in again.',
          },
        });
        return;
      }

      const currentPasswordMatches = await bcrypt.compare(
        parsed.data.currentPassword,
        user.passwordHash,
      );

      if (!currentPasswordMatches) {
        res.status(400).json({
          error: {
            code: 'INVALID_CURRENT_PASSWORD',
            message: 'Your current password is incorrect.',
          },
        });
        return;
      }

      const passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);

      await prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          tokenVersion: { increment: 1 },
        },
      });

      res.status(200).json({
        data: {
          message: 'Your password has been changed. Please sign in again.',
        },
      });
    } catch (error) {
      next(error);
    }
  },
);
customerAuthRouter.patch('/me', requireCustomer, async (req, res, next) => {
  try {
    const auth = res.locals.customerAuth as {
      userId: string;
      customerId: string;
    };

    const parsed = profileUpdateSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'INVALID_PROFILE',
          message: parsed.error.issues[0]?.message || 'Please check your profile details.',
        },
      });
      return;
    }

    const firstName = parsed.data.firstName;
    const lastName = parsed.data.lastName;
    const phone = parsed.data.phone?.trim() || null;

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: auth.userId },
        data: {
          firstName,
          lastName,
          phone,
        },
      });

      await tx.customer.update({
        where: { id: auth.customerId },
        data: {
          fullName: `${firstName} ${lastName}`.trim(),
          phone,
        },
      });
    });

    res.json({
      data: {
        message: 'Your profile has been updated successfully.',
      },
    });
  } catch (error) {
    next(error);
  }
});
customerAuthRouter.get('/me', requireCustomer, async (_req, res, next) => {
  try {
    const auth = res.locals.customerAuth as {
      userId: string;
      customerId: string;
    };

    const user = await prisma.user.findUnique({
      where: { id: auth.userId },
      select: {
        id: true,
        email: true,
        emailVerifiedAt: true,
        firstName: true,
        lastName: true,
        phone: true,
        customer: {
          select: {
            id: true,
            fullName: true,
            addresses: {
              orderBy: [
                { isDefault: 'desc' },
                { createdAt: 'desc' },
              ],
            },
          },
        },
      },
    });

    if (!user || !user.customer) {
      res.status(404).json({
        error: {
          code: 'CUSTOMER_NOT_FOUND',
          message: 'Your customer account could not be found.',
        },
      });
      return;
    }

    res.json({ data: user });
  } catch (error) {
    next(error);
  }
});

/**
 * Logout invalidates all active sessions for this customer account.
 */
/**
 * Return only orders belonging to the authenticated customer account.
 */
customerAuthRouter.get('/orders', requireCustomer, async (_req, res, next) => {
  try {
    const auth = res.locals.customerAuth as {
      customerId: string;
    };

    const orders = await prisma.order.findMany({
      where: {
        customerId: auth.customerId,
      },
      orderBy: {
        createdAt: 'desc',
      },
      select: {
        id: true,
        orderNumber: true,
        publicToken: true,
        status: true,
        paymentStatus: true,
        subtotalKobo: true,
        discountKobo: true,
        deliveryFeeKobo: true,
        deliveryFeeStatus: true,
        totalKobo: true,
        deliveryMethod: true,
        deliveryAddress: true,
        deliveryAreaName: true,
        requestedFor: true,
        createdAt: true,
        items: {
          select: {
            id: true,
            productNameSnapshot: true,
            variantSnapshot: true,
            quantity: true,
            unitPriceKobo: true,
            lineTotalKobo: true,
          },
        },
      },
    });

    res.json({ data: orders });
  } catch (error) {
    next(error);
  }
});
customerAuthRouter.post('/logout', requireCustomer, async (_req, res, next) => {
  try {
    const auth = res.locals.customerAuth as {
      userId: string;
    };

    await prisma.user.update({
      where: { id: auth.userId },
      data: {
        tokenVersion: { increment: 1 },
      },
    });

    res.json({
      data: {
        message: 'You have been signed out successfully.',
      },
    });
  } catch (error) {
    next(error);
  }
});
