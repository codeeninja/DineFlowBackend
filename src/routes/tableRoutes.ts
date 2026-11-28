import { Router } from 'express';
import * as tableController from '../controllers/tableController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateBody } from '../middleware/validate';
import { createTableSchema, updateTableSchema, updateTableStatusSchema } from '../validation/tableSchemas';

const router = Router();

// Structural CRUD over floors/tables - owner & manager only.
router.get(
  '/:id/tables',
  authenticate,
  loadRestaurantContext,
  requirePermission('tables.view'),
  tableController.listTables,
);

router.get(
  '/:id/tables/:tableId',
  authenticate,
  loadRestaurantContext,
  requirePermission('tables.view'),
  tableController.getTable,
);

router.post(
  '/:id/tables',
  authenticate,
  loadRestaurantContext,
  requirePermission('tables.manage'),
  validateBody(createTableSchema),
  tableController.createTable,
);

router.patch(
  '/:id/tables/:tableId',
  authenticate,
  loadRestaurantContext,
  requirePermission('tables.manage'),
  validateBody(updateTableSchema),
  tableController.updateTable,
);

router.delete(
  '/:id/tables/:tableId',
  authenticate,
  loadRestaurantContext,
  requirePermission('tables.manage'),
  tableController.deleteTable,
);

// Day-to-day operational actions (seating, cleaning, taking a table out of
// service) - granted by `tables.view`, which owner/manager/waiter/cashier
// all hold (see 20261128120001-seed-tables-reservations-permissions.js).
router.patch(
  '/:id/tables/:tableId/status',
  authenticate,
  loadRestaurantContext,
  requirePermission('tables.view'),
  validateBody(updateTableStatusSchema),
  tableController.updateTableStatus,
);

router.get(
  '/:id/tables/:tableId/qr',
  authenticate,
  loadRestaurantContext,
  requirePermission('tables.view'),
  tableController.getQrInfo,
);

router.get(
  '/:id/tables/:tableId/sessions',
  authenticate,
  loadRestaurantContext,
  requirePermission('tables.view'),
  tableController.listSessions,
);

router.post(
  '/:id/tables/:tableId/sessions',
  authenticate,
  loadRestaurantContext,
  requirePermission('tables.view'),
  tableController.openSession,
);

router.patch(
  '/:id/tables/:tableId/sessions/:sessionId/close',
  authenticate,
  loadRestaurantContext,
  requirePermission('tables.view'),
  tableController.closeSession,
);

export default router;
