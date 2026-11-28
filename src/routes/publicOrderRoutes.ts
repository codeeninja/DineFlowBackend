import { Router } from 'express';
import * as publicOrderController from '../controllers/publicOrderController';
import { validateBody, validateParams } from '../middleware/validate';
import { createPublicOrderSchema, qrTokenParamSchema } from '../validation/orderSchemas';
import { z } from 'zod';

const router = Router();

// All deliberately unauthenticated: this is the customer-facing QR-ordering
// flow (`/order/:qrToken` on the client). restaurantId/tableId are NEVER
// accepted from the client here - every one of these is scoped entirely by
// the qrToken (table lookup) or by the order's own (unguessable) id, never
// by anything the client claims.

router.get('/tables/:qrToken', validateParams(qrTokenParamSchema), publicOrderController.getTableInfo);

router.post(
  '/tables/:qrToken/orders',
  validateParams(qrTokenParamSchema),
  validateBody(createPublicOrderSchema),
  publicOrderController.createOrder,
);

router.get(
  '/orders/:orderId',
  validateParams(z.object({ orderId: z.string().uuid() })),
  publicOrderController.getOrder,
);

export default router;
