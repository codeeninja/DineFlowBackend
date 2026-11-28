import { Router } from 'express';
import * as ingredientController from '../controllers/ingredientController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateBody, validateParams, validateQuery } from '../middleware/validate';
import {
  restaurantIdParamSchema,
  ingredientIdParamSchema,
  createIngredientSchema,
  updateIngredientSchema,
  adjustStockSchema,
  stockMovementTypeFilterSchema,
} from '../validation/inventorySchemas';

const router = Router();
const authed = [authenticate, loadRestaurantContext];

// Low-stock is its own fixed path, so it MUST be registered before the
// `/:ingredientId` routes below - otherwise Express would try to match
// "low-stock" as an :ingredientId param.
router.get(
  '/:id/ingredients/low-stock',
  ...authed,
  requirePermission('inventory.view'),
  validateParams(restaurantIdParamSchema),
  ingredientController.lowStock,
);

router.get(
  '/:id/ingredients',
  ...authed,
  requirePermission('inventory.view'),
  validateParams(restaurantIdParamSchema),
  ingredientController.list,
);

router.get(
  '/:id/ingredients/:ingredientId',
  ...authed,
  requirePermission('inventory.view'),
  validateParams(ingredientIdParamSchema),
  ingredientController.getOne,
);

router.post(
  '/:id/ingredients',
  ...authed,
  requirePermission('inventory.manage'),
  validateParams(restaurantIdParamSchema),
  validateBody(createIngredientSchema),
  ingredientController.create,
);

router.patch(
  '/:id/ingredients/:ingredientId',
  ...authed,
  requirePermission('inventory.manage'),
  validateParams(ingredientIdParamSchema),
  validateBody(updateIngredientSchema),
  ingredientController.update,
);

router.delete(
  '/:id/ingredients/:ingredientId',
  ...authed,
  requirePermission('inventory.manage'),
  validateParams(ingredientIdParamSchema),
  ingredientController.remove,
);

router.post(
  '/:id/ingredients/:ingredientId/adjust',
  ...authed,
  requirePermission('inventory.manage'),
  validateParams(ingredientIdParamSchema),
  validateBody(adjustStockSchema),
  ingredientController.adjustStock,
);

router.get(
  '/:id/ingredients/:ingredientId/movements',
  ...authed,
  requirePermission('inventory.view'),
  validateParams(ingredientIdParamSchema),
  validateQuery(stockMovementTypeFilterSchema),
  ingredientController.listMovements,
);

export default router;
