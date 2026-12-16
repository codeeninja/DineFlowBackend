import { Router } from 'express';
import * as errorLogController from '../controllers/errorLogController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { requireModuleEnabled } from '../middleware/requireModuleEnabled';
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
//
// Also the proof-of-concept route for per-restaurant module licensing (see
// server/src/constants/moduleLicensing.ts and
// server/src/middleware/requireModuleEnabled.ts) - chosen because it's a
// low-risk, clearly optional module to gate behind a plan: disabling it never
// blocks a restaurant's actual order-taking/billing operations, only its own
// error visibility.
const moduleGated = requireModuleEnabled('error_monitor');

router.get(
  '/:id/error-logs',
  ...authed,
  moduleGated,
  requirePermission('restaurant.manage'),
  validateParams(restaurantIdParamSchema),
  validateQuery(errorLogListQuerySchema),
  errorLogController.list,
);

router.get(
  '/:id/error-logs/stats',
  ...authed,
  moduleGated,
  requirePermission('restaurant.manage'),
  validateParams(restaurantIdParamSchema),
  errorLogController.stats,
);

router.delete(
  '/:id/error-logs',
  ...authed,
  moduleGated,
  requirePermission('restaurant.manage'),
  validateParams(restaurantIdParamSchema),
  validateQuery(errorLogDeleteQuerySchema),
  errorLogController.removeOld,
);

export default router;
