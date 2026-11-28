import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/ApiError';

/**
 * Same contract as `requirePermission` (must run after `loadRestaurantContext`,
 * checks the real DB-backed permission set) but passes if the user holds ANY
 * one of the given keys - used for read endpoints that several different
 * roles should be able to view (e.g. the orders list, viewable by anyone who
 * can either create orders or manage the kitchen).
 */
export function requireAnyPermission(permissionKeys: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.restaurantContext) {
      next(ApiError.forbidden());
      return;
    }
    const hasAny = permissionKeys.some((key) => req.restaurantContext!.permissions.has(key));
    if (!hasAny) {
      next(ApiError.forbidden(`Missing one of the required permissions: ${permissionKeys.join(', ')}`));
      return;
    }
    next();
  };
}
