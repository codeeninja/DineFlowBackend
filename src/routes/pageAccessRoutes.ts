import { Router } from 'express';
import * as pageAccessController from '../controllers/pageAccessController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateBody, validateParams } from '../middleware/validate';
import {
  restaurantIdParamSchema,
  rolePageAccessParamSchema,
  userPageAccessParamSchema,
  pageAccessPatchBodySchema,
} from '../validation/pageAccessSchemas';

const router = Router();
const authed = [authenticate, loadRestaurantContext];

// Page-level access control (see server/src/constants/pageAccess.ts and
// server/src/services/pageAccessService.ts) - formalizes the dashboard nav
// items already defined in client/src/components/layout/navConfig.ts into a
// fixed set of "pages", with a resolution order of per-user override > per-
// role override > navConfig.ts's existing static default.
//
// `/me` is readable by any authenticated member of the restaurant (it only
// ever returns the CALLER's own resolved access, never anyone else's). The
// matrix/management endpoints reuse `staff.manage` - the same bar as adding
// staff, changing their role, or deactivating them (see the staff routes in
// server/src/routes/restaurantRoutes.ts) - since granting/denying dashboard
// pages is the same class of "who can do what" administration.

router.get('/:id/page-access/me', ...authed, validateParams(restaurantIdParamSchema), pageAccessController.getMyPageAccess);

router.get(
  '/:id/page-access/roles',
  ...authed,
  requirePermission('staff.manage'),
  validateParams(restaurantIdParamSchema),
  pageAccessController.getRoleMatrix,
);

router.patch(
  '/:id/page-access/roles/:roleId',
  ...authed,
  requirePermission('staff.manage'),
  validateParams(rolePageAccessParamSchema),
  validateBody(pageAccessPatchBodySchema),
  pageAccessController.patchRolePageAccess,
);

router.get(
  '/:id/page-access/users/:userId',
  ...authed,
  requirePermission('staff.manage'),
  validateParams(userPageAccessParamSchema),
  pageAccessController.getUserPageAccess,
);

router.patch(
  '/:id/page-access/users/:userId',
  ...authed,
  requirePermission('staff.manage'),
  validateParams(userPageAccessParamSchema),
  validateBody(pageAccessPatchBodySchema),
  pageAccessController.patchUserPageAccess,
);

export default router;
