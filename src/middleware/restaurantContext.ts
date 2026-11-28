import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/ApiError';
import { Restaurant, RestaurantUser, Role, Permission } from '../models';

export interface RestaurantContext {
  restaurantId: string;
  restaurantUserId: string;
  roleId: string;
  roleName: string;
  permissions: Set<string>;
}

/**
 * Loads the authenticated user's RestaurantUser row (join of User + Restaurant
 * + Role) for the restaurant referenced by the request (`:restaurantId` or
 * `:id` route param). This is the real, DB-backed source of truth for a
 * user's role/permissions within a given tenant - it is NOT derived from the
 * JWT alone, so a valid token for one restaurant can never grant access to
 * another restaurant's data (tenant isolation).
 */
export async function loadRestaurantContext(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(ApiError.unauthorized());
      return;
    }

    const restaurantId = req.params.restaurantId || req.params.id;
    if (!restaurantId) {
      next(ApiError.badRequest('Missing restaurant id in request'));
      return;
    }

    const restaurant = await Restaurant.findByPk(restaurantId);
    if (!restaurant || !restaurant.isActive) {
      next(ApiError.notFound('Restaurant not found'));
      return;
    }

    const membership = await RestaurantUser.findOne({
      where: { restaurantId, userId: req.user.id, isActive: true },
      include: [{ model: Role, as: 'role', include: [{ model: Permission, as: 'permissions' }] }],
    });

    if (!membership) {
      next(ApiError.forbidden('You do not have access to this restaurant'));
      return;
    }

    const role = membership.get('role') as (Role & { permissions?: Permission[] }) | undefined;
    const permissions = new Set<string>((role?.permissions ?? []).map((p) => p.key));

    req.restaurantContext = {
      restaurantId,
      restaurantUserId: membership.id,
      roleId: membership.roleId,
      roleName: role?.name ?? '',
      permissions,
    };

    next();
  } catch (err) {
    next(err);
  }
}
