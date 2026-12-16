import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/ApiError';
import { isModuleEnabled } from '../services/moduleLicensingService';
import { MODULE_DEFINITIONS, ModuleKey } from '../constants/moduleLicensing';

/**
 * Gates a restaurant-scoped route behind per-restaurant module licensing
 * (see server/src/constants/moduleLicensing.ts and
 * server/src/services/moduleLicensingService.ts). Must run after
 * `loadRestaurantContext` (it reads `req.restaurantContext.restaurantId`).
 *
 * This is currently wired into exactly one route tree as a proof of concept -
 * see server/src/routes/errorLogRoutes.ts - and is otherwise ready for other
 * feature modules to adopt the same way, one route file at a time.
 */
export function requireModuleEnabled(moduleKey: ModuleKey) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.restaurantContext) {
        next(ApiError.unauthorized());
        return;
      }

      const enabled = await isModuleEnabled(req.restaurantContext.restaurantId, moduleKey);
      if (!enabled) {
        next(
          ApiError.forbidden(
            `The ${MODULE_DEFINITIONS[moduleKey].label} module is not enabled for your restaurant. Contact your administrator.`,
          ),
        );
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
