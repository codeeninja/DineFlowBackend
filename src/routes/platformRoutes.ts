import { Router } from 'express';
import * as platformController from '../controllers/platformController';
import { authenticate } from '../middleware/authenticate';
import { requireSuperAdmin } from '../middleware/requireSuperAdmin';
import { validateBody, validateParams } from '../middleware/validate';
import {
  createRestaurantSchema,
  updateRestaurantStatusSchema,
  createOrganizationSchema,
  updateOrganizationSchema,
} from '../validation/platformSchemas';
import {
  restaurantIdParamSchema as licensesIdParamSchema,
  updateModuleLicensesSchema,
} from '../validation/moduleLicensingSchemas';
import { z } from 'zod';

const idParamSchema = z.object({ id: z.string().uuid('Invalid restaurant id') });
const organizationIdParamSchema = z.object({ id: z.string().uuid('Invalid organization id') });

const router = Router();

// Platform-wide routes: Super Admin tier only, not scoped to any one restaurant.
router.get('/restaurants', authenticate, requireSuperAdmin, platformController.listRestaurants);

router.post(
  '/restaurants',
  authenticate,
  requireSuperAdmin,
  validateBody(createRestaurantSchema),
  platformController.createRestaurant,
);

router.patch(
  '/restaurants/:id',
  authenticate,
  requireSuperAdmin,
  validateParams(idParamSchema),
  validateBody(updateRestaurantStatusSchema),
  platformController.updateRestaurantStatus,
);

// Per-restaurant module licensing (feature toggles) - see
// server/src/constants/moduleLicensing.ts and
// server/src/services/moduleLicensingService.ts.
router.get(
  '/restaurants/:id/licenses',
  authenticate,
  requireSuperAdmin,
  validateParams(licensesIdParamSchema),
  platformController.listModuleLicenses,
);

router.patch(
  '/restaurants/:id/licenses',
  authenticate,
  requireSuperAdmin,
  validateParams(licensesIdParamSchema),
  validateBody(updateModuleLicensesSchema),
  platformController.updateModuleLicenses,
);

// Platform-wide Organization management (companies/brands that can own one
// or more restaurants) - see server/src/services/organizationService.ts.
router.get('/organizations', authenticate, requireSuperAdmin, platformController.listOrganizations);

router.post(
  '/organizations',
  authenticate,
  requireSuperAdmin,
  validateBody(createOrganizationSchema),
  platformController.createOrganization,
);

router.get(
  '/organizations/:id',
  authenticate,
  requireSuperAdmin,
  validateParams(organizationIdParamSchema),
  platformController.getOrganization,
);

router.patch(
  '/organizations/:id',
  authenticate,
  requireSuperAdmin,
  validateParams(organizationIdParamSchema),
  validateBody(updateOrganizationSchema),
  platformController.updateOrganization,
);

export default router;
