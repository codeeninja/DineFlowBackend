import { Router } from 'express';
import * as billingController from '../controllers/billingController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateBody } from '../middleware/validate';
import { generateInvoiceSchema, recordPaymentSchema, refundPaymentSchema } from '../validation/billingSchemas';

const router = Router();

// Permission choice (documented here, the one place this decision is made):
// EVERY billing route - reads and writes alike - is gated by `billing.manage`
// alone, unlike orders (which has a separate, wider `requireAnyPermission`
// read gate for kitchen_staff/waiter). Billing is financial data; per the
// seeded permission matrix (server/src/seeders/20260101000001-...js),
// `billing.manage` is held only by owner/manager/cashier - the roles that
// should see bills, payments and refunds at all. kitchen_staff and waiter
// hold `orders.create`/`kitchen.manage` but NOT `billing.manage`, and
// deliberately get no visibility into billing, consistent with the orders
// module's own split (kitchen-prep states vs "closing out"/billing-adjacent
// states use different permissions there too).
router.get(
  '/:id/orders/:orderId/invoice',
  authenticate,
  loadRestaurantContext,
  requirePermission('billing.manage'),
  billingController.getInvoice,
);

router.post(
  '/:id/orders/:orderId/invoice',
  authenticate,
  loadRestaurantContext,
  requirePermission('billing.manage'),
  validateBody(generateInvoiceSchema),
  billingController.generateInvoice,
);

router.get(
  '/:id/payments',
  authenticate,
  loadRestaurantContext,
  requirePermission('billing.manage'),
  billingController.listPayments,
);

router.get(
  '/:id/payments/:paymentId',
  authenticate,
  loadRestaurantContext,
  requirePermission('billing.manage'),
  billingController.getPayment,
);

router.post(
  '/:id/payments',
  authenticate,
  loadRestaurantContext,
  requirePermission('billing.manage'),
  validateBody(recordPaymentSchema),
  billingController.recordPayment,
);

router.post(
  '/:id/payments/:paymentId/refund',
  authenticate,
  loadRestaurantContext,
  requirePermission('billing.manage'),
  validateBody(refundPaymentSchema),
  billingController.refundPayment,
);

export default router;
