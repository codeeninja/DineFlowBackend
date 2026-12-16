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
import orderRoutes from './orderRoutes';
import publicOrderRoutes from './publicOrderRoutes';
import billingRoutes from './billingRoutes';
import supplierRoutes from './supplierRoutes';
import ingredientRoutes from './ingredientRoutes';
import recipeRoutes from './recipeRoutes';
import purchaseOrderRoutes from './purchaseOrderRoutes';
import expenseRoutes from './expenseRoutes';
import customerRoutes from './customerRoutes';
import reportRoutes from './reportRoutes';
import settingsRoutes from './settingsRoutes';
import attendanceRoutes from './attendanceRoutes';
import errorLogRoutes from './errorLogRoutes';
import shortLinkRoutes from './shortLinkRoutes';
import pageAccessRoutes from './pageAccessRoutes';

const router = Router();

router.use('/auth', authRoutes);
router.use('/restaurants', restaurantRoutes);
// Mounted alongside restaurantRoutes at the same '/restaurants' prefix - each
// router only defines its own sub-paths (/:id/staff vs /:id/categories vs
// /:id/menu-items vs /:id/floors vs /:id/tables vs /:id/reservations vs
// /:id/orders), so they compose without conflicting.
router.use('/restaurants', categoryRoutes);
router.use('/restaurants', menuItemRoutes);
router.use('/restaurants', floorRoutes);
router.use('/restaurants', tableRoutes);
router.use('/restaurants', reservationRoutes);
router.use('/restaurants', orderRoutes);
// Own sub-paths (/:id/orders/:orderId/invoice vs /:id/payments vs
// /:id/payments/:paymentId/refund) - composes without conflicting with the
// other routers mounted at '/restaurants' above.
router.use('/restaurants', billingRoutes);
// Inventory module - own sub-paths (/:id/suppliers, /:id/ingredients,
// /:id/menu-items/:itemId/recipe, /:id/purchase-orders, /:id/expenses), no
// conflict with the other routers mounted at '/restaurants' above.
router.use('/restaurants', supplierRoutes);
router.use('/restaurants', ingredientRoutes);
router.use('/restaurants', recipeRoutes);
router.use('/restaurants', purchaseOrderRoutes);
router.use('/restaurants', expenseRoutes);
// Customer CRM module - own sub-paths (/:id/customers, /:id/customers/:customerId,
// /:id/customers/:customerId/orders, /:id/customers/:customerId/feedback), no
// conflict with the other routers mounted at '/restaurants' above.
router.use('/restaurants', customerRoutes);
// Reports & Analytics module - own sub-paths (/:id/reports/...), read-only,
// no conflict with the other routers mounted at '/restaurants' above.
router.use('/restaurants', reportRoutes);
// Settings module - own sub-paths (/:id/settings/profile,
// /:id/settings/payment-methods[/:paymentMethodId], /:id/branches[/:branchId]),
// no conflict with the other routers mounted at '/restaurants' above.
router.use('/restaurants', settingsRoutes);
// Staff Attendance module - own sub-paths (/:id/attendance[/clock-in|clock-out|mark|export]),
// no conflict with the other routers mounted at '/restaurants' above.
router.use('/restaurants', attendanceRoutes);
// System Error Monitor - own sub-paths (/:id/error-logs[/stats]), no conflict
// with the other routers mounted at '/restaurants' above.
router.use('/restaurants', errorLogRoutes);
// Link Manager module - own sub-paths (/:id/links[/stats|/:linkId]), no
// conflict with the other routers mounted at '/restaurants' above. The
// public redirect (`GET /l/:slug`) is NOT here - it's mounted directly on
// the app outside `/api` (see app.ts and publicShortLinkRoutes.ts).
router.use('/restaurants', shortLinkRoutes);
// Page-level access control - own sub-paths (/:id/page-access/me,
// /:id/page-access/roles[/:roleId], /:id/page-access/users/:userId), no
// conflict with the other routers mounted at '/restaurants' above.
router.use('/restaurants', pageAccessRoutes);
router.use('/platform', platformRoutes);
router.use('/public', publicMenuRoutes);
// Mounted alongside publicMenuRoutes at the same '/public' prefix - own
// sub-paths (/tables/:qrToken vs /restaurants/:slugOrId/menu), no conflict.
router.use('/public', publicOrderRoutes);

router.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

export default router;
