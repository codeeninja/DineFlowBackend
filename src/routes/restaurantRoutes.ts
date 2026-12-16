import { Router } from 'express';
import * as restaurantController from '../controllers/restaurantController';
import * as customRoleController from '../controllers/customRoleController';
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
import {
  restaurantIdParamSchema as customRoleRestaurantIdParamSchema,
  customRoleIdParamSchema,
  createCustomRoleSchema,
  updateCustomRoleSchema,
} from '../validation/customRoleSchemas';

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

// Available roles for assigning to a staff member via the routes above:
// the platform's manageable system roles (owner/customer excluded, same as
// MANAGEABLE_ROLE_NAMES) plus this restaurant's own custom roles. Gated by
// `staff.manage` - the add/edit staff UI that consumes this is itself gated
// the same way.
router.get(
  '/:id/assignable-roles',
  authenticate,
  loadRestaurantContext,
  requirePermission('staff.manage'),
  validateParams(customRoleRestaurantIdParamSchema),
  customRoleController.listAssignableRoles,
);

// Custom Roles: let a restaurant owner compose the platform's existing
// permission set into their own named roles. Gated by `staff.manage` - the
// same owner-only permission the rest of this file already uses for
// anything that changes who-can-do-what in a restaurant (see
// server/src/services/customRoleService.ts for the business rules: system
// roles are immutable/undeletable, names can't collide, a role with active
// staff can't be deleted).
router.get(
  '/:id/permissions-catalog',
  authenticate,
  loadRestaurantContext,
  requirePermission('staff.manage'),
  validateParams(customRoleRestaurantIdParamSchema),
  customRoleController.getPermissionsCatalog,
);

router.get(
  '/:id/custom-roles',
  authenticate,
  loadRestaurantContext,
  requirePermission('staff.manage'),
  validateParams(customRoleRestaurantIdParamSchema),
  customRoleController.listCustomRoles,
);

router.post(
  '/:id/custom-roles',
  authenticate,
  loadRestaurantContext,
  requirePermission('staff.manage'),
  validateParams(customRoleRestaurantIdParamSchema),
  validateBody(createCustomRoleSchema),
  customRoleController.createCustomRole,
);

router.patch(
  '/:id/custom-roles/:roleId',
  authenticate,
  loadRestaurantContext,
  requirePermission('staff.manage'),
  validateParams(customRoleIdParamSchema),
  validateBody(updateCustomRoleSchema),
  customRoleController.updateCustomRole,
);

router.delete(
  '/:id/custom-roles/:roleId',
  authenticate,
  loadRestaurantContext,
  requirePermission('staff.manage'),
  validateParams(customRoleIdParamSchema),
  customRoleController.deleteCustomRole,
);

export default router;
