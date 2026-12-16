import { Router } from 'express';
import * as reportController from '../controllers/reportController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateQuery } from '../middleware/validate';
import {
  bestSellersQuerySchema,
  itemWiseSalesQuerySchema,
  reportDateRangeQuerySchema,
} from '../validation/reportSchemas';

const router = Router();

// Reports & Analytics module - every route here is read-only aggregation
// over data owned by Orders/Billing/Inventory, gated uniformly by
// `reports.view` (seeded to owner/manager only - see
// server/src/seeders/20260101000001-seed-roles-and-permissions.js). Own
// sub-paths (/:id/reports/...), no conflict with the other routers mounted
// at '/restaurants' in routes/index.ts.
const dateRangeGuard = [
  authenticate,
  loadRestaurantContext,
  requirePermission('reports.view'),
  validateQuery(reportDateRangeQuerySchema),
];

router.get('/:id/reports/daily-sales', ...dateRangeGuard, reportController.dailySales);
router.get('/:id/reports/daily-sales/export', ...dateRangeGuard, reportController.dailySalesExport);

router.get('/:id/reports/sales-by-category', ...dateRangeGuard, reportController.salesByCategory);
router.get('/:id/reports/sales-by-category/export', ...dateRangeGuard, reportController.salesByCategoryExport);

router.get(
  '/:id/reports/best-sellers',
  authenticate,
  loadRestaurantContext,
  requirePermission('reports.view'),
  validateQuery(bestSellersQuerySchema),
  reportController.bestSellers,
);

router.get('/:id/reports/payment-method-breakdown', ...dateRangeGuard, reportController.paymentMethodBreakdown);
router.get('/:id/reports/payment-status-breakdown', ...dateRangeGuard, reportController.paymentStatusBreakdown);
router.get('/:id/reports/order-channel-breakdown', ...dateRangeGuard, reportController.orderChannelBreakdown);
router.get('/:id/reports/order-type-split', ...dateRangeGuard, reportController.orderTypeSplit);
router.get('/:id/reports/table-occupancy', ...dateRangeGuard, reportController.tableOccupancy);
router.get('/:id/reports/order-cancellation-analysis', ...dateRangeGuard, reportController.orderCancellationAnalysis);
router.get('/:id/reports/inventory-consumption', ...dateRangeGuard, reportController.inventoryConsumption);

const itemWiseSalesGuard = [
  authenticate,
  loadRestaurantContext,
  requirePermission('reports.view'),
  validateQuery(itemWiseSalesQuerySchema),
];

router.get('/:id/reports/item-wise-sales', ...itemWiseSalesGuard, reportController.itemWiseSales);
router.get('/:id/reports/item-wise-sales/export', ...itemWiseSalesGuard, reportController.itemWiseSalesExport);
router.get(
  '/:id/reports/item-wise-sales/export-excel',
  ...itemWiseSalesGuard,
  reportController.itemWiseSalesExportExcel,
);

export default router;
