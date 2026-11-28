import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/ApiError';

/** Must run after `authenticate`. Restricts a route to platform super admins. */
export function requireSuperAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user?.isSuperAdmin) {
    next(ApiError.forbidden('Super admin access required'));
    return;
  }
  next();
}
