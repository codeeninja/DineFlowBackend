import { Router } from 'express';
import * as purchaseOrderController from '../controllers/purchaseOrderController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateBody, validateParams } from '../middleware/validate';
import {
  restaurantIdParamSchema,
  purchaseOrderIdParamSchema,
  createPurchaseOrderSchema,
  updatePurchaseOrderStatusSchema,
  receivePurchaseOrderSchema,
} from '../validation/inventorySchemas';

const router = Router();
const authed = [authenticate, loadRestaurantContext];

router.get(
  '/:id/purchase-orders',
  ...authed,
  requirePermission('inventory.view'),
  validateParams(restaurantIdParamSchema),
  purchaseOrderController.list,
);

router.get(
  '/:id/purchase-orders/:poId',
  ...authed,
  requirePermission('inventory.view'),
  validateParams(purchaseOrderIdParamSchema),
  purchaseOrderController.getOne,
);

router.post(
  '/:id/purchase-orders',
  ...authed,
  requirePermission('inventory.manage'),
  validateParams(restaurantIdParamSchema),
  validateBody(createPurchaseOrderSchema),
  purchaseOrderController.create,
);

// Manual state transitions (draft -> ordered, or -> cancelled). "received" is
// NOT reachable here - only POST /:poId/receive below can set it, since
// receiving has stock-incrementing side effects a bare status PATCH must
// never trigger implicitly. See purchaseOrderService.ts.
router.patch(
  '/:id/purchase-orders/:poId/status',
  ...authed,
  requirePermission('inventory.manage'),
  validateParams(purchaseOrderIdParamSchema),
  validateBody(updatePurchaseOrderStatusSchema),
  purchaseOrderController.updateStatus,
);

router.post(
  '/:id/purchase-orders/:poId/receive',
  ...authed,
  requirePermission('inventory.manage'),
  validateParams(purchaseOrderIdParamSchema),
  validateBody(receivePurchaseOrderSchema),
  purchaseOrderController.receive,
);

export default router;
