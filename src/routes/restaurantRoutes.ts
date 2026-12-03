import { Router } from 'express';
import * as restaurantController from '../controllers/restaurantController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateBody, validateParams } from '../middleware/validate';
import {
  restaurantIdParamSchema,
  staffUserIdParamSchema,
  createStaffSchema,
  updateStaffSchema,
} from '../validation/staffSchemas';

const router = Router();

// Real, DB-backed RBAC + tenant isolation: only members of THIS restaurant
// whose role grants `staff.view` (owner, manager, per
// seeders/20260101000001-seed-roles-and-permissions.js) may list its staff.
router.get(
  '/:id/staff',
  authenticate,
  loadRestaurantContext,
  requirePermission('staff.view'),
  restaurantController.getStaff,
);

// Adding/editing/removing staff is gated by `staff.manage`, the SAME
// permission the GET route's own seed data already carves out specifically
// for this ("Invite, edit and remove staff members") - per the current seed
// grants that is owner-only (manager holds `staff.view` but not
// `staff.manage`), so a manager can see the roster but not add to or edit it.
// We reuse this existing permission rather than inventing a narrower one.
router.post(
  '/:id/staff',
  authenticate,
  loadRestaurantContext,
  requirePermission('staff.manage'),
  validateParams(restaurantIdParamSchema),
  validateBody(createStaffSchema),
  restaurantController.addStaff,
);

router.patch(
  '/:id/staff/:userId',
  authenticate,
  loadRestaurantContext,
  requirePermission('staff.manage'),
  validateParams(staffUserIdParamSchema),
  validateBody(updateStaffSchema),
  restaurantController.updateStaff,
);

export default router;
