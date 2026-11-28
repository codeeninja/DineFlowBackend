import { Router } from 'express';
import * as platformController from '../controllers/platformController';
import { authenticate } from '../middleware/authenticate';
import { requireSuperAdmin } from '../middleware/requireSuperAdmin';

const router = Router();

// Platform-wide route: Super Admin tier only, not scoped to any one restaurant.
router.get('/restaurants', authenticate, requireSuperAdmin, platformController.listRestaurants);

export default router;
