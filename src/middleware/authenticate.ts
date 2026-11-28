import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/ApiError';
import { verifyAccessToken } from '../utils/jwt';

/**
 * Verifies the JWT access token sent in the Authorization header
 * (`Bearer <token>`) and attaches the authenticated user's id to the request.
 * Does NOT by itself check restaurant membership or role - see
 * `loadRestaurantContext` / `requirePermission` for that.
 */
export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    next(ApiError.unauthorized('Missing or malformed Authorization header'));
    return;
  }

  const token = header.slice('Bearer '.length).trim();

  try {
    const payload = verifyAccessToken(token);
    req.user = { id: payload.sub, isSuperAdmin: payload.isSuperAdmin };
    next();
  } catch {
    next(ApiError.unauthorized('Invalid or expired access token'));
  }
}
