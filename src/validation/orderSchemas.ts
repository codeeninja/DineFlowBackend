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
// restaurantId/tableId/orderType are never accepted from the client - they
// are entirely derived server-side from the qrToken (see orderService.ts's
// `createPublicOrder`).
export const createPublicOrderSchema = z.object({
  customerName: z.string().trim().max(150).optional().nullable(),
  customerPhone: z.string().trim().max(20).optional().nullable(),
  items: z.array(orderItemInputSchema).min(1, 'At least one item is required'),
  idempotencyKey: z.string().trim().min(1).max(100).optional(),
  // Proves this request comes from the same device that opened this table's
  // current session (see publicOrderService.ts's ensureActiveSessionForTable)
  // - required to add to an already-active table, not needed when the table
  // is free and a new session is about to be opened.
  guestToken: z.string().trim().max(64).optional(),
});
export type CreatePublicOrderInput = z.infer<typeof createPublicOrderSchema>;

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
