import { Router } from 'express';
import * as platformController from '../controllers/platformController';
import { authenticate } from '../middleware/authenticate';
import { requireSuperAdmin } from '../middleware/requireSuperAdmin';
import { validateBody, validateParams } from '../middleware/validate';
import { createRestaurantSchema, updateRestaurantStatusSchema } from '../validation/platformSchemas';
import { z } from 'zod';

const idParamSchema = z.object({ id: z.string().uuid('Invalid restaurant id') });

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

export default router;
