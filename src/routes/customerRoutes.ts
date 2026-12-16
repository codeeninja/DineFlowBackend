import { Router } from 'express';
import * as customerController from '../controllers/customerController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateBody, validateParams, validateQuery } from '../middleware/validate';
import {
  restaurantIdParamSchema,
  customerIdParamSchema,
  customerSearchQuerySchema,
  paginationQuerySchema,
  createCustomerSchema,
  updateCustomerSchema,
  createFeedbackSchema,
} from '../validation/customerSchemas';

const router = Router();

// `customers.view` / `customers.manage` - see
// seeders/20261128150004-seed-customers-permissions.js for exactly which
// roles hold each (owner/manager/cashier/waiter; kitchen_staff holds
// neither - this is the real enforcement of "do not expose customer
// information to unauthorized staff").

router.get(
  '/:id/customers',
  authenticate,
  loadRestaurantContext,
  requirePermission('customers.view'),
  validateParams(restaurantIdParamSchema),
  validateQuery(customerSearchQuerySchema),
  customerController.search,
);

router.post(
  '/:id/customers',
  authenticate,
  loadRestaurantContext,
  requirePermission('customers.manage'),
  validateParams(restaurantIdParamSchema),
  validateBody(createCustomerSchema),
  customerController.create,
);

// Registered BEFORE the `/:id/customers/:customerId` route below so
// "export" is never swallowed as a (UUID-validated) :customerId.
router.get(
  '/:id/customers/export',
  authenticate,
  loadRestaurantContext,
  requirePermission('customers.view'),
  validateParams(restaurantIdParamSchema),
  validateQuery(customerSearchQuerySchema),
  customerController.exportCsv,
);

router.get(
  '/:id/customers/:customerId',
  authenticate,
  loadRestaurantContext,
  requirePermission('customers.view'),
  validateParams(customerIdParamSchema),
  customerController.getProfile,
);

router.patch(
  '/:id/customers/:customerId',
  authenticate,
  loadRestaurantContext,
  requirePermission('customers.manage'),
  validateParams(customerIdParamSchema),
  validateBody(updateCustomerSchema),
  customerController.update,
);

router.get(
  '/:id/customers/:customerId/orders',
  authenticate,
  loadRestaurantContext,
  requirePermission('customers.view'),
  validateParams(customerIdParamSchema),
  validateQuery(paginationQuerySchema),
  customerController.listOrders,
);

router.get(
  '/:id/customers/:customerId/feedback',
  authenticate,
  loadRestaurantContext,
  requirePermission('customers.view'),
  validateParams(customerIdParamSchema),
  customerController.listFeedback,
);

router.post(
  '/:id/customers/:customerId/feedback',
  authenticate,
  loadRestaurantContext,
  requirePermission('customers.manage'),
  validateParams(customerIdParamSchema),
  validateBody(createFeedbackSchema),
  customerController.createFeedback,
);

// Every feedback row for the restaurant, including anonymous rows the public
// QR-ordering flow's default no-OTP path produces (no customerId at all) -
// see customerService.listAllRestaurantFeedback.
router.get(
  '/:id/feedback',
  authenticate,
  loadRestaurantContext,
  requirePermission('customers.view'),
  validateParams(restaurantIdParamSchema),
  customerController.listAllFeedback,
);

export default router;
