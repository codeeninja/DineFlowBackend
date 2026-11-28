import { Router } from 'express';
import * as floorController from '../controllers/floorController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateBody } from '../middleware/validate';
import { createFloorSchema, updateFloorSchema } from '../validation/tableSchemas';

const router = Router();

router.get(
  '/:id/floors',
  authenticate,
  loadRestaurantContext,
  requirePermission('tables.view'),
  floorController.listFloors,
);

router.post(
  '/:id/floors',
  authenticate,
  loadRestaurantContext,
  requirePermission('tables.manage'),
  validateBody(createFloorSchema),
  floorController.createFloor,
);

router.patch(
  '/:id/floors/:floorId',
  authenticate,
  loadRestaurantContext,
  requirePermission('tables.manage'),
  validateBody(updateFloorSchema),
  floorController.updateFloor,
);

router.delete(
  '/:id/floors/:floorId',
  authenticate,
  loadRestaurantContext,
  requirePermission('tables.manage'),
  floorController.deleteFloor,
);

export default router;
