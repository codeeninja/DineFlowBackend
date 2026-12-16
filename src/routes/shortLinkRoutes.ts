import { Router } from 'express';
import * as shortLinkController from '../controllers/shortLinkController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateBody, validateParams } from '../middleware/validate';
import {
  restaurantIdParamSchema,
  linkIdParamSchema,
  createShortLinkSchema,
  updateShortLinkSchema,
} from '../validation/shortLinkSchemas';

const router = Router();
const authed = [authenticate, loadRestaurantContext];

// Link Manager (branded short links for marketing use) - own sub-paths
// (/:id/links, /:id/links/stats, /:id/links/:linkId), no conflict with the
// other routers mounted at '/restaurants'. Gated behind `restaurant.manage`,
// the same permission the Settings module reuses for marketing/settings-
// adjacent features (see settingsRoutes.ts's comment) rather than
// introducing a new permission key.

router.get(
  '/:id/links',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(restaurantIdParamSchema),
  shortLinkController.list,
);

router.get(
  '/:id/links/stats',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(restaurantIdParamSchema),
  shortLinkController.stats,
);

router.post(
  '/:id/links',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(restaurantIdParamSchema),
  validateBody(createShortLinkSchema),
  shortLinkController.create,
);

router.patch(
  '/:id/links/:linkId',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(linkIdParamSchema),
  validateBody(updateShortLinkSchema),
  shortLinkController.update,
);

router.delete(
  '/:id/links/:linkId',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(linkIdParamSchema),
  shortLinkController.remove,
);

export default router;
