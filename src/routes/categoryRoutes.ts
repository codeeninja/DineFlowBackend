import { Router } from 'express';
import * as categoryController from '../controllers/categoryController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateBody, validateParams, validateQuery } from '../middleware/validate';
import {
  restaurantIdParamSchema,
  categoryIdParamSchema,
  createCategorySchema,
  updateCategorySchema,
  deleteCategoryQuerySchema,
  reorderCategoriesSchema,
} from '../validation/menuSchemas';

const router = Router();

router.get(
  '/:id/categories',
  authenticate,
  loadRestaurantContext,
  requirePermission('menu.view'),
  validateParams(restaurantIdParamSchema),
  categoryController.list,
);

router.post(
  '/:id/categories',
  authenticate,
  loadRestaurantContext,
  requirePermission('menu.manage'),
  validateParams(restaurantIdParamSchema),
  validateBody(createCategorySchema),
  categoryController.create,
);

// Must be registered before '/:id/categories/:categoryId' so "reorder" isn't
// swallowed as a :categoryId value.
router.patch(
  '/:id/categories/reorder',
  authenticate,
  loadRestaurantContext,
  requirePermission('menu.manage'),
  validateParams(restaurantIdParamSchema),
  validateBody(reorderCategoriesSchema),
  categoryController.reorder,
);

router.patch(
  '/:id/categories/:categoryId',
  authenticate,
  loadRestaurantContext,
  requirePermission('menu.manage'),
  validateParams(categoryIdParamSchema),
  validateBody(updateCategorySchema),
  categoryController.update,
);

router.delete(
  '/:id/categories/:categoryId',
  authenticate,
  loadRestaurantContext,
  requirePermission('menu.manage'),
  validateParams(categoryIdParamSchema),
  validateQuery(deleteCategoryQuerySchema),
  categoryController.remove,
);

export default router;
