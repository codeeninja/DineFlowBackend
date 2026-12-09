import { Router } from 'express';
import * as publicOrderController from '../controllers/publicOrderController';
import * as groupOrderController from '../controllers/groupOrderController';
import { validateBody, validateParams, validateQuery } from '../middleware/validate';
import { otpRateLimiter } from '../middleware/rateLimiters';
import {
  createPublicOrderSchema,
  qrTokenParamSchema,
  tableInfoQuerySchema,
  createGroupSchema,
  joinGroupSchema,
  verifyOtpSchema,
  quickJoinSchema,
  orderIdParamSchema,
  orderItemParamSchema,
  submitOrderFeedbackSchema,
} from '../validation/orderSchemas';
import { z } from 'zod';

const router = Router();

// All deliberately unauthenticated: this is the customer-facing QR-ordering
// flow (`/order/:qrToken` on the client). restaurantId/tableId are NEVER
// accepted from the client here - every one of these is scoped entirely by
// the qrToken (table lookup) or by the order's own (unguessable) id, never
// by anything the client claims.

router.get(
  '/tables/:qrToken',
  validateParams(qrTokenParamSchema),
  validateQuery(tableInfoQuerySchema),
  publicOrderController.getTableInfo,
);

// Quick order: the DEFAULT path - scan and order immediately, no name/phone/
// OTP required. Opens a new session if the table's free, or joins the
// table's existing session instantly if someone's already ordering there -
// either way with no verification step. "Invite & Create Group" below is an
// OPTIONAL upgrade for a party that wants to formally add other phones.
router.post(
  '/tables/:qrToken/group/quick',
  validateParams(qrTokenParamSchema),
  validateBody(quickJoinSchema),
  groupOrderController.quickJoinOrStart,
);

// OTP-verified "Invite & Create Group" / "Join a Group Order" flow - see
// server/src/services/groupOrderService.ts. `otpRateLimiter` is a per-IP
// backstop; the per-phone-per-table resend cooldown and per-request attempt
// cap are enforced inside groupOrderService itself.
router.post(
  '/tables/:qrToken/group/create',
  otpRateLimiter,
  validateParams(qrTokenParamSchema),
  validateBody(createGroupSchema),
  groupOrderController.startCreateGroup,
);

router.post(
  '/tables/:qrToken/group/verify',
  otpRateLimiter,
  validateParams(qrTokenParamSchema),
  validateBody(verifyOtpSchema),
  groupOrderController.verifyCreateGroup,
);

router.post(
  '/tables/:qrToken/group/join',
  otpRateLimiter,
  validateParams(qrTokenParamSchema),
  validateBody(joinGroupSchema),
  groupOrderController.startJoinGroup,
);

router.post(
  '/tables/:qrToken/group/verify-join',
  otpRateLimiter,
  validateParams(qrTokenParamSchema),
  validateBody(verifyOtpSchema),
  groupOrderController.verifyJoinGroup,
);

// Participant NAMES only (never phone numbers), gated behind the
// requester's own valid participantToken - the "X people at this table"
// live group view. See groupOrderService.ts's `getParticipantRoster`.
router.get(
  '/tables/:qrToken/group/participants',
  validateParams(qrTokenParamSchema),
  validateQuery(z.object({ participantToken: z.string().trim().min(10).max(64) })),
  groupOrderController.getParticipants,
);

// Every order placed so far at this table's active session - see
// groupOrderController.getSessionOrders / groupOrderService.getSessionOrders.
router.get(
  '/tables/:qrToken/group/orders',
  validateParams(qrTokenParamSchema),
  validateQuery(z.object({ participantToken: z.string().trim().min(10).max(64) })),
  groupOrderController.getSessionOrders,
);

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

// Post-serve rating & feedback - same bare-orderId-as-bearer-token precedent
// as the GET above. See publicOrderService.ts's `submitOrderFeedbackPublic`.
router.post(
  '/orders/:orderId/feedback',
  validateParams(orderIdParamSchema),
  validateBody(submitOrderFeedbackSchema),
  publicOrderController.submitFeedback,
);

// Grace-window cancel of a just-placed order, or removal of one line item -
// see orderService.ts's `removeOrderItemPublic`/`cancelOrderPublic` for the
// `pending` + GRACE_WINDOW_MINUTES gating.
router.delete(
  '/orders/:orderId/items/:itemId',
  validateParams(orderItemParamSchema),
  publicOrderController.removeOrderItem,
);

router.post(
  '/orders/:orderId/cancel',
  validateParams(orderIdParamSchema),
  publicOrderController.cancelOrder,
);

export default router;
