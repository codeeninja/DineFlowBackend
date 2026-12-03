import { Router } from 'express';
import * as menuItemController from '../controllers/menuItemController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateBody, validateParams, validateQuery } from '../middleware/validate';
import {
  restaurantIdParamSchema,
  menuItemIdParamSchema,
  variantIdParamSchema,
  addonIdParamSchema,
  createMenuItemSchema,
  updateMenuItemSchema,
  setAvailabilitySchema,
  menuItemListQuerySchema,
  createVariantSchema,
  updateVariantSchema,
  createAddonSchema,
  updateAddonSchema,
  generateMenuDescriptionSchema,
} from '../validation/menuSchemas';

const router = Router();

const authed = [authenticate, loadRestaurantContext];

router.get(
  '/:id/menu-items',
  ...authed,
  requirePermission('menu.view'),
  validateParams(restaurantIdParamSchema),
  validateQuery(menuItemListQuerySchema),
  menuItemController.list,
);

router.post(
  '/:id/menu-items',
  ...authed,
  requirePermission('menu.manage'),
  validateParams(restaurantIdParamSchema),
  validateBody(createMenuItemSchema),
  menuItemController.create,
);

// AI-assisted description draft (menu.manage). Standalone - no :itemId - so
// it also works from the CREATE dialog, before an item exists. Declared
// before the `:itemId` routes below purely for readability; the literal
// "generate-description" segment never collides with them since no other
// route is a bare POST on '/:id/menu-items/:itemId'.
router.post(
  '/:id/menu-items/generate-description',
  ...authed,
  requirePermission('menu.manage'),
  validateParams(restaurantIdParamSchema),
  validateBody(generateMenuDescriptionSchema),
  menuItemController.generateDescription,
);

router.get(
  '/:id/menu-items/:itemId',
  ...authed,
  requirePermission('menu.view'),
  validateParams(menuItemIdParamSchema),
  menuItemController.getOne,
);

router.patch(
  '/:id/menu-items/:itemId',
  ...authed,
  requirePermission('menu.manage'),
  validateParams(menuItemIdParamSchema),
  validateBody(updateMenuItemSchema),
  menuItemController.update,
);

router.patch(
  '/:id/menu-items/:itemId/availability',
  ...authed,
  requirePermission('menu.manage'),
  validateParams(menuItemIdParamSchema),
  validateBody(setAvailabilitySchema),
  menuItemController.setAvailability,
);

router.delete(
  '/:id/menu-items/:itemId',
  ...authed,
  requirePermission('menu.manage'),
  validateParams(menuItemIdParamSchema),
  menuItemController.remove,
);

// Variants

router.post(
  '/:id/menu-items/:itemId/variants',
  ...authed,
  requirePermission('menu.manage'),
  validateParams(menuItemIdParamSchema),
  validateBody(createVariantSchema),
  menuItemController.addVariant,
);

router.patch(
  '/:id/menu-items/:itemId/variants/:variantId',
  ...authed,
  requirePermission('menu.manage'),
  validateParams(variantIdParamSchema),
  validateBody(updateVariantSchema),
  menuItemController.updateVariant,
);

router.delete(
  '/:id/menu-items/:itemId/variants/:variantId',
  ...authed,
  requirePermission('menu.manage'),
  validateParams(variantIdParamSchema),
  menuItemController.removeVariant,
);

// Addons

router.post(
  '/:id/menu-items/:itemId/addons',
  ...authed,
  requirePermission('menu.manage'),
  validateParams(menuItemIdParamSchema),
  validateBody(createAddonSchema),
  menuItemController.addAddon,
);

router.patch(
  '/:id/menu-items/:itemId/addons/:addonId',
  ...authed,
  requirePermission('menu.manage'),
  validateParams(addonIdParamSchema),
  validateBody(updateAddonSchema),
  menuItemController.updateAddon,
);

router.delete(
  '/:id/menu-items/:itemId/addons/:addonId',
  ...authed,
  requirePermission('menu.manage'),
  validateParams(addonIdParamSchema),
  menuItemController.removeAddon,
);

export default router;
