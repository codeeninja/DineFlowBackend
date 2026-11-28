import { Router } from 'express';
import * as restaurantController from '../controllers/restaurantController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';

const router = Router();

// Placeholder route demonstrating real, DB-backed RBAC + tenant isolation:
// only members of THIS restaurant whose role grants `staff.view` (owner,
// manager) may list its staff.
router.get(
  '/:id/staff',
  authenticate,
  loadRestaurantContext,
  requirePermission('staff.view'),
  restaurantController.getStaff,
);

export default router;
