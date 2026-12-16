import { Router } from 'express';
import * as errorLogController from '../controllers/errorLogController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateParams, validateQuery } from '../middleware/validate';
import {
  restaurantIdParamSchema,
  errorLogListQuerySchema,
  errorLogDeleteQuerySchema,
} from '../validation/errorLogSchemas';

const router = Router();
const authed = [authenticate, loadRestaurantContext];

// System Error Monitor - own sub-paths (/:id/error-logs[/stats]), no conflict
// with the other routers mounted at '/restaurants'. Gated by `restaurant.manage`
// - the same owner/manager-level permission settingsRoutes.ts uses for every
// other restaurant-admin-only route (see that file's comment for why this
// reuses the existing permission instead of inventing a new one).

router.get(
  '/:id/error-logs',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(restaurantIdParamSchema),
  validateQuery(errorLogListQuerySchema),
  errorLogController.list,
);

router.get(
  '/:id/error-logs/stats',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(restaurantIdParamSchema),
  errorLogController.stats,
);

router.delete(
  '/:id/error-logs',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(restaurantIdParamSchema),
  validateQuery(errorLogDeleteQuerySchema),
  errorLogController.removeOld,
);

export default router;
