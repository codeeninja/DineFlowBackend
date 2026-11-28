import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/ApiError';

/**
 * Must run after `loadRestaurantContext`. Checks the permission key against
 * the real permission set resolved from the role_permissions table for the
 * user's role in this restaurant - never a hardcoded role-name string compare.
 */
export function requirePermission(permissionKey: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.restaurantContext) {
      next(ApiError.forbidden());
      return;
    }
    if (!req.restaurantContext.permissions.has(permissionKey)) {
      next(ApiError.forbidden(`Missing required permission: ${permissionKey}`));
      return;
    }
    next();
  };
}
