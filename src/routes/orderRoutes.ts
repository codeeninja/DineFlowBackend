import { Router } from 'express';
import * as orderController from '../controllers/orderController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { requireAnyPermission } from '../middleware/requireAnyPermission';
import { validateBody } from '../middleware/validate';
import { createOrderSchema, updateOrderStatusSchema, updateItemKitchenStatusSchema } from '../validation/orderSchemas';

const router = Router();

// Viewable by anyone who can either create orders (waiter/cashier/manager/
// owner) or manage the kitchen (kitchen_staff/manager/owner).
const VIEW_PERMISSIONS = ['orders.create', 'orders.manage', 'kitchen.manage'];

router.get(
  '/:id/orders',
  authenticate,
  loadRestaurantContext,
  requireAnyPermission(VIEW_PERMISSIONS),
  orderController.listOrders,
);

router.get(
  '/:id/orders/:orderId',
  authenticate,
  loadRestaurantContext,
  requireAnyPermission(VIEW_PERMISSIONS),
  orderController.getOrder,
);

router.post(
  '/:id/orders',
  authenticate,
  loadRestaurantContext,
  requirePermission('orders.create'),
  validateBody(createOrderSchema),
  orderController.createOrder,
);

// No single `requirePermission(...)` here on purpose: which permission is
// required depends on the TARGET status of this specific request (see
// orderService.ts's `permissionForStatusTransition` / `updateOrderStatus`,
// which is where this is actually enforced against the real DB-backed
// permission set already resolved onto `req.restaurantContext` by
// `loadRestaurantContext`).
router.patch(
  '/:id/orders/:orderId/status',
  authenticate,
  loadRestaurantContext,
  validateBody(updateOrderStatusSchema),
  orderController.updateOrderStatus,
);

router.patch(
  '/:id/orders/:orderId/items/:itemId/kitchen-status',
  authenticate,
  loadRestaurantContext,
  requirePermission('kitchen.manage'),
  validateBody(updateItemKitchenStatusSchema),
  orderController.updateItemKitchenStatus,
);

export default router;
