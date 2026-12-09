import { z } from 'zod';
import { ORDER_STATUSES, ORDER_TYPES } from '../models/Order';
import { ITEM_KITCHEN_STATUSES } from '../models/OrderItem';

const orderItemAddonInputSchema = z.object({
  addonId: z.string().uuid('A valid addonId is required'),
});

const orderItemInputSchema = z.object({
  menuItemId: z.string().uuid('A valid menuItemId is required'),
  variantId: z.string().uuid().optional(),
  quantity: z.number().int().min(1, 'Quantity must be at least 1').max(50),
  specialInstructions: z.string().trim().max(500).optional().nullable(),
  addons: z.array(orderItemAddonInputSchema).max(20).optional(),
  // Deliberately NOT accepting name/price/gstRate here - the server always
  // looks these up live from the menu and ignores anything client-supplied
  // (see orderService.ts). Any of these keys sent by a client are simply
  // dropped by Zod's default (non-passthrough) object parsing.
});
export type OrderItemInput = z.infer<typeof orderItemInputSchema>;

// Staff-side order creation (POST /api/restaurants/:id/orders). `tableId` is
// deliberately not accepted directly - it is always derived from
// `tableSessionId` (which must belong to this restaurant and be active), so
// a client can never point an order at a table it doesn't have an open
// session on.
export const createOrderSchema = z
  .object({
    orderType: z.enum(ORDER_TYPES),
    tableSessionId: z.string().uuid().optional(),
    customerName: z.string().trim().max(150).optional().nullable(),
    customerPhone: z.string().trim().max(20).optional().nullable(),
    items: z.array(orderItemInputSchema).min(1, 'At least one item is required'),
    idempotencyKey: z.string().trim().min(1).max(100).optional(),
  })
  .refine((data) => data.orderType !== 'dine_in' || !!data.tableSessionId, {
    message: 'tableSessionId is required for dine_in orders',
    path: ['tableSessionId'],
  });
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

// Public, unauthenticated QR order creation (POST /api/public/tables/:qrToken/orders).
// restaurantId/tableId/orderType/customerName/customerPhone are never
// accepted from the client here - they are entirely derived server-side
// from the qrToken and the already OTP-verified group-order participant
// identified by `participantToken` (see publicOrderService.ts's
// `createPublicOrder` and groupOrderService.ts). This REPLACES the old
// single per-session `guestToken` - every participant proves their OWN
// identity, so a second legitimate person at the same table can order from
// their own device.
export const createPublicOrderSchema = z.object({
  items: z.array(orderItemInputSchema).min(1, 'At least one item is required'),
  idempotencyKey: z.string().trim().min(1).max(100).optional(),
  participantToken: z.string().trim().min(10, 'A valid participantToken is required').max(64),
});
export type CreatePublicOrderInput = z.infer<typeof createPublicOrderSchema>;

// ---------------------------------------------------------------------------
// Group ordering (OTP-verified "Invite & Create Group" / "Join a Group
// Order" flow) - see server/src/services/groupOrderService.ts.
// ---------------------------------------------------------------------------

const groupNameSchema = z.string().trim().min(1, 'Name is required').max(150);
const groupPhoneSchema = z
  .string()
  .trim()
  .min(6, 'A valid phone number is required')
  .max(20, 'A valid phone number is required');

export const createGroupSchema = z.object({
  name: groupNameSchema,
  phone: groupPhoneSchema,
});
export type CreateGroupInput = z.infer<typeof createGroupSchema>;

// Quick order: the default, frictionless path (scan and order immediately,
// no phone/OTP) - name is optional, defaults to "Guest" server-side.
export const quickJoinSchema = z.object({
  name: z.string().trim().min(1).max(150).optional(),
});
export type QuickJoinInput = z.infer<typeof quickJoinSchema>;

export const joinGroupSchema = z.object({
  name: groupNameSchema,
  phone: groupPhoneSchema,
  // Only needed for a "join a group order" entry point reached WITHOUT
  // re-scanning this table's own QR code (e.g. a shared link/code) - a join
  // started from the physical qrToken scan already proves table presence,
  // so the client doesn't need to ask for it in that case.
  groupCode: z.string().trim().length(6).optional(),
});
export type JoinGroupInput = z.infer<typeof joinGroupSchema>;

export const verifyOtpSchema = z.object({
  otpRequestId: z.string().uuid('A valid otpRequestId is required'),
  code: z.string().trim().length(6, 'Enter the 6-digit code'),
});
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;

export const tableInfoQuerySchema = z.object({
  // If this device already holds a participantToken for this table's
  // CURRENT session, the landing page can skip straight past
  // create/join-group UI into ordering - see publicOrderService.ts's
  // `getPublicTableInfo`.
  participantToken: z.string().trim().min(10).max(64).optional(),
});
export type TableInfoQuery = z.infer<typeof tableInfoQuerySchema>;

export const updateOrderStatusSchema = z
  .object({
    status: z.enum(ORDER_STATUSES),
    cancelReason: z.string().trim().max(500).optional(),
  })
  .refine((data) => data.status !== 'cancelled' || !!data.cancelReason, {
    message: 'cancelReason is required when cancelling an order',
    path: ['cancelReason'],
  });
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;

export const updateItemKitchenStatusSchema = z.object({
  kitchenStatus: z.enum(ITEM_KITCHEN_STATUSES),
});
export type UpdateItemKitchenStatusInput = z.infer<typeof updateItemKitchenStatusSchema>;

export const orderListQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
});
export type OrderListQuery = z.infer<typeof orderListQuerySchema>;

export const qrTokenParamSchema = z.object({
  qrToken: z.string().trim().min(1),
});

// ---------------------------------------------------------------------------
// Public, unauthenticated single-order actions (bare orderId as the bearer
// token, same precedent as GET /api/public/orders/:orderId - see
// publicOrderService.ts/orderService.ts's `getOrderByIdPublic`).
// ---------------------------------------------------------------------------

export const orderIdParamSchema = z.object({
  orderId: z.string().uuid('A valid orderId is required'),
});
export type OrderIdParam = z.infer<typeof orderIdParamSchema>;

export const orderItemParamSchema = z.object({
  orderId: z.string().uuid('A valid orderId is required'),
  itemId: z.string().uuid('A valid itemId is required'),
});
export type OrderItemParam = z.infer<typeof orderItemParamSchema>;

// Post-serve rating & feedback (POST /api/public/orders/:orderId/feedback).
export const submitOrderFeedbackSchema = z.object({
  rating: z.number().int().min(1, 'Rating must be between 1 and 5').max(5, 'Rating must be between 1 and 5'),
  comment: z.string().trim().max(500).optional().nullable(),
});
export type SubmitOrderFeedbackInput = z.infer<typeof submitOrderFeedbackSchema>;
