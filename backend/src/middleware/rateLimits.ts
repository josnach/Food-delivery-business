﻿﻿import { rateLimit } from 'express-rate-limit';

function createLimiter(
  limit: number,
  windowMs: number,
  code: string,
  message: string,
) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: {
          code,
          message,
        },
      });
    },
  });
}

export const customerLoginLimiter = createLimiter(
  10,
  15 * 60 * 1000,
  'CUSTOMER_LOGIN_RATE_LIMIT',
  'Too many login attempts. Please try again in 15 minutes.',
);

export const adminLoginLimiter = createLimiter(
  5,
  15 * 60 * 1000,
  'ADMIN_LOGIN_RATE_LIMIT',
  'Too many administrator login attempts. Please try again in 15 minutes.',
);

export const customerRegistrationLimiter = createLimiter(
  5,
  60 * 60 * 1000,
  'CUSTOMER_REGISTRATION_RATE_LIMIT',
  'Too many registration attempts. Please try again in one hour.',
);

export const customerVerificationLimiter = createLimiter(
  10,
  15 * 60 * 1000,
  'CUSTOMER_VERIFICATION_RATE_LIMIT',
  'Too many verification attempts. Please try again in 15 minutes.',
);

export const customerResendVerificationLimiter = createLimiter(
  3,
  60 * 60 * 1000,
  'CUSTOMER_RESEND_VERIFICATION_RATE_LIMIT',
  'Too many verification email requests. Please try again in one hour.',
);

export const publicOrderTrackingLimiter = createLimiter(
  60,
  15 * 60 * 1000,
  'PUBLIC_ORDER_TRACKING_RATE_LIMIT',
  'Too many order tracking requests. Please try again in 15 minutes.',
);

export const publicReviewLimiter = createLimiter(
  10,
  60 * 60 * 1000,
  'PUBLIC_REVIEW_RATE_LIMIT',
  'Too many review submissions. Please try again in one hour.',
);

export const publicPaymentClaimLimiter = createLimiter(
  5,
  15 * 60 * 1000,
  'PUBLIC_PAYMENT_CLAIM_RATE_LIMIT',
  'Too many payment claim attempts. Please try again in 15 minutes.',
);
export const customerPasswordResetRequestLimiter = createLimiter(
  3,
  60 * 60 * 1000,
  'CUSTOMER_PASSWORD_RESET_REQUEST_RATE_LIMIT',
  'Too many password reset requests. Please try again in one hour.',
);
export const customerPasswordResetLimiter = createLimiter(
  10,
  15 * 60 * 1000,
  'CUSTOMER_PASSWORD_RESET_RATE_LIMIT',
  'Too many password reset attempts. Please try again in 15 minutes.',
);

export const customerPasswordChangeLimiter = createLimiter(
  5,
  15 * 60 * 1000,
  'CUSTOMER_PASSWORD_CHANGE_RATE_LIMIT',
  'Too many password change attempts. Please try again in 15 minutes.',
);
