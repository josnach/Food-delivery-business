import type { Response } from 'express';
import type { ZodError } from 'zod';

export function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
  details?: unknown,
): void {
  res.status(status).json({
    error: { code, message, ...(details === undefined ? {} : { details }) },
  });
}

export function sendValidationError(
  res: Response,
  error: ZodError,
  message = 'Please review the details you entered.',
): void {
  sendError(res, 400, 'VALIDATION_ERROR', message, error.flatten());
}

/** Thrown inside route helpers for expected business-rule failures. */
export class RuleError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'RuleError';
  }
}
