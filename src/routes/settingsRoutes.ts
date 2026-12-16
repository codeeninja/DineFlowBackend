import { Router } from 'express';
import * as settingsController from '../controllers/settingsController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateBody, validateParams } from '../middleware/validate';
import {
  restaurantIdParamSchema,
  paymentMethodIdParamSchema,
  branchIdParamSchema,
  updateRestaurantProfileSchema,
  updatePaymentMethodSchema,
  createBranchSchema,
  updateBranchSchema,
  updateLoyaltySettingsSchema,
} from '../validation/settingsSchemas';

const router = Router();
const authed = [authenticate, loadRestaurantContext];

// Settings module - own sub-paths (/:id/settings/profile,
// /:id/settings/payment-methods[/:paymentMethodId], /:id/branches[/:branchId]),
// no conflict with the other routers mounted at '/restaurants'. Every route
// is gated by `restaurant.manage` - the pre-existing permission seeded in
// 20260101000001-seed-roles-and-permissions.js, granted to owner (and, as of
// 20261203100001-grant-restaurant-manage-to-manager.js, manager too) - see
// that seeder's comment for why this reuses the existing permission instead
// of introducing a new `settings.manage` key.

router.get(
  '/:id/settings/profile',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(restaurantIdParamSchema),
  settingsController.getProfile,
);

router.patch(
  '/:id/settings/profile',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(restaurantIdParamSchema),
  validateBody(updateRestaurantProfileSchema),
  settingsController.updateProfile,
);

router.get(
  '/:id/settings/payment-methods',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(restaurantIdParamSchema),
  settingsController.listPaymentMethods,
);

router.patch(
  '/:id/settings/payment-methods/:paymentMethodId',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(paymentMethodIdParamSchema),
  validateBody(updatePaymentMethodSchema),
  settingsController.updatePaymentMethod,
);

router.get(
  '/:id/branches',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(restaurantIdParamSchema),
  settingsController.listBranches,
);

router.post(
  '/:id/branches',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(restaurantIdParamSchema),
  validateBody(createBranchSchema),
  settingsController.createBranch,
);

router.patch(
  '/:id/branches/:branchId',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(branchIdParamSchema),
  validateBody(updateBranchSchema),
  settingsController.updateBranch,
);

router.delete(
  '/:id/branches/:branchId',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(branchIdParamSchema),
  settingsController.deleteBranch,
);

// Loyalty program rules (point earning/redemption/expiry config) - own
// top-level sub-path (`/:id/loyalty-settings`, not nested under
// `/:id/settings/...` like profile/payment-methods) per spec, but the same
// `restaurant.manage` gate as the rest of this module. GET/PATCH both
// upsert a default row via settingsService.findOrCreateLoyaltySettings, so
// a restaurant that's never opened the Loyalty tab still gets a sensible
// 200 instead of a 404.
router.get(
  '/:id/loyalty-settings',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(restaurantIdParamSchema),
  settingsController.getLoyaltySettings,
);

router.patch(
  '/:id/loyalty-settings',
  ...authed,
  requirePermission('restaurant.manage'),
  validateParams(restaurantIdParamSchema),
  validateBody(updateLoyaltySettingsSchema),
  settingsController.updateLoyaltySettings,
);

export default router;
