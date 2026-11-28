import { Router } from 'express';
import * as recipeController from '../controllers/recipeController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateBody, validateParams } from '../middleware/validate';
import { menuItemRecipeParamSchema, setRecipeSchema } from '../validation/inventorySchemas';

// Deliberately its own router (not added to menuItemRoutes.ts/menuItemController.ts)
// so the Menu module's files stay untouched - a menu item's recipe is an
// inventory-side concern, nested under the same `/menu-items/:itemId` path
// for a natural URL but owned entirely by this module.
const router = Router();
const authed = [authenticate, loadRestaurantContext];

router.get(
  '/:id/menu-items/:itemId/recipe',
  ...authed,
  requirePermission('inventory.view'),
  validateParams(menuItemRecipeParamSchema),
  recipeController.get,
);

router.put(
  '/:id/menu-items/:itemId/recipe',
  ...authed,
  requirePermission('inventory.manage'),
  validateParams(menuItemRecipeParamSchema),
  validateBody(setRecipeSchema),
  recipeController.set,
);

export default router;
