import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { ApiError } from '../utils/ApiError';
import { env } from '../config/env';
import { recordError } from '../services/errorLogService';

/**
 * Best-effort restaurant id for the error log row - `loadRestaurantContext`
 * runs on most (but not all) authenticated routes and stashes it on
 * `req.restaurantContext`; fall back to a `:id`/`:restaurantId` route param
 * (set even when that middleware hasn't run yet, e.g. it threw) and finally
 * to null (auth failures, malformed requests to routes with no restaurant
 * param at all).
 */
function resolveRestaurantId(req: Request): string | null {
  return req.restaurantContext?.restaurantId ?? req.params.restaurantId ?? req.params.id ?? null;
}

/**
 * Centralized error handler. Never leaks stack traces, DB internals, or raw
 * error messages from unexpected failures to the client - only ApiError
 * instances (explicit, intentional) and Zod validation errors surface their
 * details; anything else becomes a generic 500 message.
 */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ApiError) {
    // A 500 ApiError is still a real backend bug worth seeing (unlike a
    // 400/404, which is normal client-error traffic) - log it too, but don't
    // let logging it block or risk the actual response.
    if (err.statusCode >= 500) {
      void recordError(req, resolveRestaurantId(req), err.statusCode, err);
    }
    res.status(err.statusCode).json({
      error: { message: err.message, details: err.details },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({ error: { message: 'Validation failed', details: err.flatten() } });
    return;
  }

  // eslint-disable-next-line no-console
  console.error('Unhandled error:', err);

  // Fire-and-forget persistence - `recordError` wraps its own body in
  // try/catch and never rejects, so this can never mask or delay the 500
  // response below.
  void recordError(req, resolveRestaurantId(req), 500, err);

  res.status(500).json({
    error: {
      message: 'Internal server error',
      ...(env.isProduction ? {} : { debug: err instanceof Error ? err.message : String(err) }),
    },
  });
}

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({ error: { message: `Route not found: ${req.method} ${req.originalUrl}` } });
}
