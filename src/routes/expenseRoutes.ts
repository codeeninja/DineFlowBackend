import { Router } from 'express';
import * as expenseController from '../controllers/expenseController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateBody, validateParams } from '../middleware/validate';
import {
  restaurantIdParamSchema,
  expenseIdParamSchema,
  createExpenseSchema,
  updateExpenseSchema,
} from '../validation/inventorySchemas';

const router = Router();
const authed = [authenticate, loadRestaurantContext];

router.get(
  '/:id/expenses',
  ...authed,
  requirePermission('inventory.view'),
  validateParams(restaurantIdParamSchema),
  expenseController.list,
);

router.get(
  '/:id/expenses/:expenseId',
  ...authed,
  requirePermission('inventory.view'),
  validateParams(expenseIdParamSchema),
  expenseController.getOne,
);

router.post(
  '/:id/expenses',
  ...authed,
  requirePermission('inventory.manage'),
  validateParams(restaurantIdParamSchema),
  validateBody(createExpenseSchema),
  expenseController.create,
);

router.patch(
  '/:id/expenses/:expenseId',
  ...authed,
  requirePermission('inventory.manage'),
  validateParams(expenseIdParamSchema),
  validateBody(updateExpenseSchema),
  expenseController.update,
);

router.delete(
  '/:id/expenses/:expenseId',
  ...authed,
  requirePermission('inventory.manage'),
  validateParams(expenseIdParamSchema),
  expenseController.remove,
);

export default router;
