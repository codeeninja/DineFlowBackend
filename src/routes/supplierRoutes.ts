import { Router } from 'express';
import * as supplierController from '../controllers/supplierController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateBody, validateParams } from '../middleware/validate';
import {
  restaurantIdParamSchema,
  supplierIdParamSchema,
  createSupplierSchema,
  updateSupplierSchema,
} from '../validation/inventorySchemas';

const router = Router();
const authed = [authenticate, loadRestaurantContext];

router.get(
  '/:id/suppliers',
  ...authed,
  requirePermission('inventory.view'),
  validateParams(restaurantIdParamSchema),
  supplierController.list,
);

router.get(
  '/:id/suppliers/:supplierId',
  ...authed,
  requirePermission('inventory.view'),
  validateParams(supplierIdParamSchema),
  supplierController.getOne,
);

router.post(
  '/:id/suppliers',
  ...authed,
  requirePermission('inventory.manage'),
  validateParams(restaurantIdParamSchema),
  validateBody(createSupplierSchema),
  supplierController.create,
);

router.patch(
  '/:id/suppliers/:supplierId',
  ...authed,
  requirePermission('inventory.manage'),
  validateParams(supplierIdParamSchema),
  validateBody(updateSupplierSchema),
  supplierController.update,
);

router.delete(
  '/:id/suppliers/:supplierId',
  ...authed,
  requirePermission('inventory.manage'),
  validateParams(supplierIdParamSchema),
  supplierController.remove,
);

export default router;
