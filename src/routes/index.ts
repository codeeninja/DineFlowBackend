import { Router } from 'express';
import authRoutes from './authRoutes';
import restaurantRoutes from './restaurantRoutes';
import platformRoutes from './platformRoutes';
import categoryRoutes from './categoryRoutes';
import menuItemRoutes from './menuItemRoutes';
import publicMenuRoutes from './publicMenuRoutes';
import floorRoutes from './floorRoutes';
import tableRoutes from './tableRoutes';
import reservationRoutes from './reservationRoutes';

const router = Router();

router.use('/auth', authRoutes);
router.use('/restaurants', restaurantRoutes);
// Mounted alongside restaurantRoutes at the same '/restaurants' prefix - each
// router only defines its own sub-paths (/:id/staff vs /:id/categories vs
// /:id/menu-items vs /:id/floors vs /:id/tables vs /:id/reservations), so
// they compose without conflicting.
router.use('/restaurants', categoryRoutes);
router.use('/restaurants', menuItemRoutes);
router.use('/restaurants', floorRoutes);
router.use('/restaurants', tableRoutes);
router.use('/restaurants', reservationRoutes);
router.use('/platform', platformRoutes);
router.use('/public', publicMenuRoutes);

router.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

export default router;
