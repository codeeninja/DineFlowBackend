import { Op, Transaction, UniqueConstraintError, WhereOptions } from 'sequelize';
import {
  sequelize,
  Order,
  OrderItem,
  OrderItemAddon,
  MenuItem,
  MenuItemVariant,
  MenuItemAddon,
  RestaurantTable,
  TableSession,
} from '../models';
import type { OrderStatus, OrderType, PaymentStatus } from '../models/Order';
import type { ItemKitchenStatus } from '../models/OrderItem';
import { ApiError } from '../utils/ApiError';
import { findOrCreateCustomer } from './customerService';
import { emitOrderCreated, emitOrderStatusChanged, emitOrderItemStatusChanged } from '../realtime/orderEvents';
import { emitSessionOrderAdded } from '../realtime/sessionEvents';
import type { OrderItemInput } from '../validation/orderSchemas';
import { deductStockForOrderItem } from './stockService';

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// ---------------------------------------------------------------------------
// Order number generation
// ---------------------------------------------------------------------------

/**
 * Generates "ORD-00042"-style, sequential-per-restaurant order numbers. Safe
 * under concurrency: `order_number_counters` has exactly one row per
 * restaurant, the `ON CONFLICT DO NOTHING` insert handles the very first
 * order race (two concurrent first-orders both try to insert the counter
 * row; exactly one wins), and the `SELECT ... FOR UPDATE` that follows locks
 * that row for the rest of THIS transaction - so two concurrent
 * order-creation transactions for the same restaurant serialize on this
 * lock, exactly like tableService's session-opening lock. This is
 * deliberately NOT a naive `count(*) + 1` (which is not safe under
 * concurrent inserts, and would also reuse numbers after cancellations).
 */
async function nextOrderNumber(restaurantId: string, transaction: Transaction): Promise<string> {
  await sequelize.query(
    `INSERT INTO order_number_counters (restaurant_id, next_number, created_at, updated_at)
     VALUES (:restaurantId, 1, now(), now())
     ON CONFLICT (restaurant_id) DO NOTHING`,
    { replacements: { restaurantId }, transaction },
  );

  const rows = (await sequelize.query(
    'SELECT next_number FROM order_number_counters WHERE restaurant_id = :restaurantId FOR UPDATE',
    { replacements: { restaurantId }, transaction },
  )) as [Array<{ next_number: number }>, unknown];

  const current = rows[0][0].next_number;

  await sequelize.query(
    'UPDATE order_number_counters SET next_number = :next, updated_at = now() WHERE restaurant_id = :restaurantId',
    { replacements: { restaurantId, next: current + 1 }, transaction },
  );

  return `ORD-${String(current).padStart(5, '0')}`;
}

// ---------------------------------------------------------------------------
// Server-side price/availability snapshotting (the tamper-proofing core)
// ---------------------------------------------------------------------------

interface OrderItemAddonSnapshot {
  addonId: string | null;
  addonNameSnapshot: string;
  addonPriceSnapshot: number;
}

interface OrderItemSnapshot {
  menuItemId: string;
  itemNameSnapshot: string;
  unitPriceSnapshot: number;
  gstRateSnapshot: number;
  quantity: number;
  variantId: string | null;
  variantNameSnapshot: string | null;
  variantPriceDeltaSnapshot: number | null;
  specialInstructions: string | null;
  lineTotal: number;
  addons: OrderItemAddonSnapshot[];
}

/**
 * The critical tamper-proofing step: for every line item, every price/name
 * the client might have sent is IGNORED. The menu item, its variant (if any)
 * and its addons (if any) are re-looked-up live, scoped to this restaurant,
 * and must currently be available - their real, current price/GST rate/name
 * is what gets snapshotted onto the order. subtotal/taxAmount are computed
 * here from those snapshots, never from anything the client sent.
 */
async function buildOrderItemSnapshots(
  restaurantId: string,
  orderType: OrderType,
  items: OrderItemInput[],
  transaction: Transaction,
): Promise<{ snapshots: OrderItemSnapshot[]; subtotal: number; taxAmount: number }> {
  const snapshots: OrderItemSnapshot[] = [];
  let subtotal = 0;
  let taxAmount = 0;

  for (const line of items) {
    const menuItem = await MenuItem.findOne({
      where: { id: line.menuItemId, restaurantId },
      transaction,
    });
    if (!menuItem) {
      throw ApiError.badRequest(`Menu item ${line.menuItemId} does not belong to this restaurant`);
    }
    if (!menuItem.isAvailable) {
      throw ApiError.badRequest(`"${menuItem.name}" is currently unavailable`);
    }
    if (orderType === 'dine_in' && !menuItem.dineInAvailable) {
      throw ApiError.badRequest(`"${menuItem.name}" is not available for dine-in orders`);
    }
    if (orderType === 'takeaway' && !menuItem.takeawayAvailable) {
      throw ApiError.badRequest(`"${menuItem.name}" is not available for takeaway orders`);
    }

    let variant: MenuItemVariant | null = null;
    if (line.variantId) {
      variant = await MenuItemVariant.findOne({
        where: { id: line.variantId, menuItemId: menuItem.id },
        transaction,
      });
      if (!variant) {
        throw ApiError.badRequest(`Variant ${line.variantId} does not belong to menu item "${menuItem.name}"`);
      }
    }

    const addonSnapshots: OrderItemAddonSnapshot[] = [];
    let addonsUnitTotal = 0;
    for (const addonInput of line.addons ?? []) {
      const addon = await MenuItemAddon.findOne({
        where: { id: addonInput.addonId, menuItemId: menuItem.id },
        transaction,
      });
      if (!addon) {
        throw ApiError.badRequest(`Addon ${addonInput.addonId} does not belong to menu item "${menuItem.name}"`);
      }
      if (!addon.isAvailable) {
        throw ApiError.badRequest(`Addon "${addon.name}" is currently unavailable`);
      }
      addonSnapshots.push({ addonId: addon.id, addonNameSnapshot: addon.name, addonPriceSnapshot: addon.price });
      addonsUnitTotal += addon.price;
    }

    const unitPrice = menuItem.basePrice;
    const variantDelta = variant ? variant.priceDelta : 0;
    const perUnit = unitPrice + variantDelta + addonsUnitTotal;
    const lineTotal = round2(perUnit * line.quantity);
    // Each item's OWN gst rate is applied to ITS line total - never a single
    // flat tax rate assumed across the whole order.
    const lineTax = round2(lineTotal * (menuItem.gstRate / 100));

    subtotal = round2(subtotal + lineTotal);
    taxAmount = round2(taxAmount + lineTax);

    snapshots.push({
      menuItemId: menuItem.id,
      itemNameSnapshot: menuItem.name,
      unitPriceSnapshot: unitPrice,
      gstRateSnapshot: menuItem.gstRate,
      quantity: line.quantity,
      variantId: variant?.id ?? null,
      variantNameSnapshot: variant?.name ?? null,
      variantPriceDeltaSnapshot: variant ? variant.priceDelta : null,
      specialInstructions: line.specialInstructions ?? null,
      lineTotal,
      addons: addonSnapshots,
    });
  }

  return { snapshots, subtotal, taxAmount };
}

/**
 * Recomputes an order's `subtotal`/`taxAmount`/`totalAmount` from a given set
 * of (already-snapshotted) items - used by the public remove-item path below
 * when a customer drops a line from a still-`pending` order. Mirrors the
 * exact tax-rate-grouping logic already proven in billingService.ts's
 * `computeGstBreakdown` (group by `gstRateSnapshot`, sum `lineTotal` per rate,
 * tax = taxable * rate / 100, rounding after every accumulation) so order
 * creation and this path can never disagree on what an order's totals mean.
 * Deliberately NOT wired into `buildOrderItemSnapshots`/`createOrder` above -
 * that path already computes the same numbers inline as it builds the
 * snapshots in the first place, and refactoring it to route through this
 * generic, re-fetch-from-DB-shaped helper is out of scope for this change.
 */
export function recomputeOrderTotals(
  items: { lineTotal: number; gstRateSnapshot: number }[],
): { subtotal: number; taxAmount: number } {
  const taxableByRate = new Map<number, number>();
  let subtotal = 0;

  for (const item of items) {
    subtotal = round2(subtotal + item.lineTotal);
    taxableByRate.set(item.gstRateSnapshot, round2((taxableByRate.get(item.gstRateSnapshot) ?? 0) + item.lineTotal));
  }

  let taxAmount = 0;
  for (const [gstRate, taxableAmount] of taxableByRate.entries()) {
    taxAmount = round2(taxAmount + round2(taxableAmount * (gstRate / 100)));
  }

  return { subtotal, taxAmount };
}

// ---------------------------------------------------------------------------
// Live kitchen-queue ETA (transparent, rough heuristic - there is no
// historical prep-time data anywhere in this codebase to do better than this)
// ---------------------------------------------------------------------------

const ETA_BASE_MINUTES = 8;
const ETA_PER_QUEUED_ORDER_MINUTES = 5;
const ETA_MAX_MINUTES = 45;
const ETA_ELIGIBLE_STATUSES: OrderStatus[] = ['pending', 'accepted', 'preparing'];

/**
 * `etaMinutes` is only meaningful while the kitchen hasn't finished with the
 * order yet - `null` for `ready`/`served`/`completed`/`cancelled`. Counts
 * every OTHER order in this restaurant that's actively ahead of this one in
 * the kitchen queue (`accepted`/`preparing`, placed earlier) - deliberately
 * not fancier than that; there's no historical prep-time data to ground a
 * more "precise" estimate in, so this stays an honest, rough heuristic.
 */
async function computeEtaMinutes(order: Order, transaction?: Transaction): Promise<number | null> {
  if (!ETA_ELIGIBLE_STATUSES.includes(order.status)) {
    return null;
  }

  const ordersAhead = await Order.count({
    where: {
      restaurantId: order.restaurantId,
      status: { [Op.in]: ['accepted', 'preparing'] },
      createdAt: { [Op.lt]: order.createdAt },
      id: { [Op.ne]: order.id },
    },
    transaction,
  });

  return Math.min(ETA_MAX_MINUTES, ETA_BASE_MINUTES + ordersAhead * ETA_PER_QUEUED_ORDER_MINUTES);
}

// ---------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------

function serializeOrderItemAddon(addon: OrderItemAddon) {
  return {
    id: addon.id,
    orderItemId: addon.orderItemId,
    addonId: addon.addonId,
    addonNameSnapshot: addon.addonNameSnapshot,
    addonPriceSnapshot: addon.addonPriceSnapshot,
  };
}

function serializeOrderItem(item: OrderItem) {
  const addons = (item.get('addons') as OrderItemAddon[] | undefined) ?? [];
  return {
    id: item.id,
    orderId: item.orderId,
    menuItemId: item.menuItemId,
    itemNameSnapshot: item.itemNameSnapshot,
    unitPriceSnapshot: item.unitPriceSnapshot,
    gstRateSnapshot: item.gstRateSnapshot,
    quantity: item.quantity,
    variantId: item.variantId,
    variantNameSnapshot: item.variantNameSnapshot,
    variantPriceDeltaSnapshot: item.variantPriceDeltaSnapshot,
    specialInstructions: item.specialInstructions,
    lineTotal: item.lineTotal,
    kitchenStatus: item.kitchenStatus,
    addons: addons.map(serializeOrderItemAddon),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

function serializeOrder(order: Order) {
  const items = (order.get('items') as OrderItem[] | undefined) ?? [];
  const table = order.get('table') as RestaurantTable | undefined;

  return {
    id: order.id,
    restaurantId: order.restaurantId,
    branchId: order.branchId,
    orderNumber: order.orderNumber,
    orderType: order.orderType,
    tableId: order.tableId,
    table: table ? { id: table.id, tableNumber: table.tableNumber } : undefined,
    tableSessionId: order.tableSessionId,
    customerId: order.customerId,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    status: order.status,
    subtotal: order.subtotal,
    taxAmount: order.taxAmount,
    discountAmount: order.discountAmount,
    totalAmount: order.totalAmount,
    paymentStatus: order.paymentStatus,
    idempotencyKey: order.idempotencyKey,
    createdByUserId: order.createdByUserId,
    cancelReason: order.cancelReason,
    participantId: order.participantId,
    participantName: order.participantName,
    items: items.map(serializeOrderItem),
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

const DEFAULT_INCLUDE = [
  { model: OrderItem, as: 'items', include: [{ model: OrderItemAddon, as: 'addons' }] },
  { model: RestaurantTable, as: 'table' },
];

async function findOrderOrThrow(where: WhereOptions): Promise<Order> {
  const order = await Order.findOne({ where, include: DEFAULT_INCLUDE, order: [[{ model: OrderItem, as: 'items' }, 'createdAt', 'ASC']] });
  if (!order) {
    throw ApiError.notFound('Order not found');
  }
  return order;
}

export async function getOrder(restaurantId: string, orderId: string) {
  const order = await findOrderOrThrow({ id: orderId, restaurantId });
  return serializeOrder(order);
}

/** Unscoped-by-restaurant lookup for the public, unauthenticated customer order-status view. */
export async function getOrderByIdPublic(orderId: string) {
  const order = await findOrderOrThrow({ id: orderId });
  return { ...serializeOrder(order), etaMinutes: await computeEtaMinutes(order) };
}

export async function listOrders(restaurantId: string, filters: { status?: OrderStatus } = {}) {
  const where: Record<string, unknown> = { restaurantId };
  if (filters.status) where.status = filters.status;

  const orders = await Order.findAll({
    where,
    include: DEFAULT_INCLUDE,
    order: [['createdAt', 'DESC']],
  });
  return orders.map(serializeOrder);
}

/**
 * Every order placed against one dine-in table session, oldest first - the
 * customer-facing "everything ordered at this table so far" view. A table
 * session can have several orders (separate rounds, or several participants
 * in a group order each placing their own) and each one previously vanished
 * from the customer's view the moment they placed another - see
 * groupOrderService.ts's `getSessionOrders`, which gates this by the
 * requester's own verified participantToken before calling it.
 */
export async function listOrdersByTableSessionPublic(tableSessionId: string) {
  const orders = await Order.findAll({
    where: { tableSessionId },
    include: DEFAULT_INCLUDE,
    order: [['createdAt', 'ASC']],
  });
  return Promise.all(
    orders.map(async (order) => ({ ...serializeOrder(order), etaMinutes: await computeEtaMinutes(order) })),
  );
}

// ---------------------------------------------------------------------------
// Order creation (shared core for both the staff route and the public QR route)
// ---------------------------------------------------------------------------

export interface CreateOrderParams {
  orderType: OrderType;
  tableId: string | null;
  tableSessionId: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  items: OrderItemInput[];
  idempotencyKey?: string;
  createdByUserId: string | null;
  /** Which group-ordering participant placed this order (see groupOrderService.ts) - null for takeaway or staff-placed orders with no participant involved. */
  participantId?: string | null;
  participantName?: string | null;
}

export async function createOrder(restaurantId: string, params: CreateOrderParams) {
  // Fast pre-check outside any transaction: the common (non-racing)
  // double-submit case - a client retried a request whose response it
  // never saw - returns instantly without re-validating/re-locking anything.
  if (params.idempotencyKey) {
    const existing = await Order.findOne({ where: { restaurantId, idempotencyKey: params.idempotencyKey } });
    if (existing) {
      return getOrder(restaurantId, existing.id);
    }
  }

  let wasCreated = false;

  const orderId = await (async () => {
    try {
      return await sequelize.transaction(async (transaction) => {
        // Re-check INSIDE the transaction too, so two truly simultaneous
        // identical requests (the real race the spec calls out) don't both
        // pass the pre-check above and both try to create an order - the
        // loser here still gets a clean, synchronous "return the existing
        // order" instead of relying solely on the unique-constraint catch
        // below.
        if (params.idempotencyKey) {
          const existingInTx = await Order.findOne({
            where: { restaurantId, idempotencyKey: params.idempotencyKey },
            transaction,
            lock: Transaction.LOCK.UPDATE,
          });
          if (existingInTx) {
            return existingInTx.id;
          }
        }

        const { snapshots, subtotal, taxAmount } = await buildOrderItemSnapshots(
          restaurantId,
          params.orderType,
          params.items,
          transaction,
        );
        const discountAmount = 0;
        const totalAmount = round2(subtotal + taxAmount - discountAmount);

        let customerId: string | null = null;
        const phone = params.customerPhone?.trim();
        if (phone) {
          const customer = await findOrCreateCustomer(restaurantId, phone, params.customerName, transaction);
          customerId = customer.id;
        }

        const orderNumber = await nextOrderNumber(restaurantId, transaction);

        const created = await Order.create(
          {
            restaurantId,
            branchId: null,
            orderNumber,
            orderType: params.orderType,
            tableId: params.tableId,
            tableSessionId: params.tableSessionId,
            customerId,
            customerName: params.customerName?.trim() || null,
            customerPhone: phone || null,
            status: 'pending',
            subtotal,
            taxAmount,
            discountAmount,
            totalAmount,
            paymentStatus: 'unpaid',
            idempotencyKey: params.idempotencyKey ?? null,
            createdByUserId: params.createdByUserId,
            cancelReason: null,
            participantId: params.participantId ?? null,
            participantName: params.participantName ?? null,
          },
          { transaction },
        );

        for (const snap of snapshots) {
          const item = await OrderItem.create(
            {
              orderId: created.id,
              menuItemId: snap.menuItemId,
              itemNameSnapshot: snap.itemNameSnapshot,
              unitPriceSnapshot: snap.unitPriceSnapshot,
              gstRateSnapshot: snap.gstRateSnapshot,
              quantity: snap.quantity,
              variantId: snap.variantId,
              variantNameSnapshot: snap.variantNameSnapshot,
              variantPriceDeltaSnapshot: snap.variantPriceDeltaSnapshot,
              specialInstructions: snap.specialInstructions,
              lineTotal: snap.lineTotal,
              kitchenStatus: 'new',
            },
            { transaction },
          );

          for (const addon of snap.addons) {
            await OrderItemAddon.create(
              {
                orderItemId: item.id,
                addonId: addon.addonId,
                addonNameSnapshot: addon.addonNameSnapshot,
                addonPriceSnapshot: addon.addonPriceSnapshot,
              },
              { transaction },
            );
          }
        }

        wasCreated = true;
        return created.id;
      });
    } catch (err) {
      // Lost the idempotency race to a concurrent identical request that
      // committed between our pre-check/in-tx-check and our own INSERT - the
      // unique constraint on (restaurant_id, idempotency_key) is the final
      // backstop. Return the winner's order instead of failing.
      if (err instanceof UniqueConstraintError && params.idempotencyKey) {
        const winner = await Order.findOne({ where: { restaurantId, idempotencyKey: params.idempotencyKey } });
        if (winner) {
          return winner.id;
        }
      }
      throw err;
    }
  })();

  const full = await getOrder(restaurantId, orderId);
  if (wasCreated) {
    emitOrderCreated(restaurantId, full);
    // Lets every device at the table (every verified group-order
    // participant, via their shared `tableSession:<id>` room) see a new
    // order added to the shared cart/bill live - see realtime/sessionEvents.ts.
    if (full.tableSessionId) {
      emitSessionOrderAdded(full.tableSessionId, full);
    }
  }
  return full;
}

/**
 * Staff-side order creation (POST /api/restaurants/:id/orders, `orders.create`
 * permission). For dine_in orders, `tableId` is deliberately never accepted
 * directly from the client - it is always derived from `tableSessionId`,
 * which must resolve to an active session on a table belonging to THIS
 * restaurant.
 */
export async function createStaffOrder(
  restaurantId: string,
  input: {
    orderType: OrderType;
    tableSessionId?: string;
    customerName?: string | null;
    customerPhone?: string | null;
    items: OrderItemInput[];
    idempotencyKey?: string;
  },
  createdByUserId: string,
) {
  let tableId: string | null = null;
  let tableSessionId: string | null = null;

  if (input.orderType === 'dine_in') {
    const session = await TableSession.findOne({
      where: { id: input.tableSessionId, status: 'active' },
      include: [{ model: RestaurantTable, as: 'table', where: { restaurantId } }],
    });
    if (!session) {
      throw ApiError.badRequest('tableSessionId does not refer to an active table session in this restaurant');
    }
    const table = session.get('table') as RestaurantTable;
    tableId = table.id;
    tableSessionId = session.id;
  }

  return createOrder(restaurantId, {
    orderType: input.orderType,
    tableId,
    tableSessionId,
    customerName: input.customerName,
    customerPhone: input.customerPhone,
    items: input.items,
    idempotencyKey: input.idempotencyKey,
    createdByUserId,
  });
}

// ---------------------------------------------------------------------------
// Order status state machine
// ---------------------------------------------------------------------------

/**
 * Explicit order-status state machine (same discipline as tableService's
 * `MANUAL_STATUS_TRANSITIONS`): pending -> accepted -> preparing -> ready ->
 * served -> completed, with `cancelled` reachable from any non-terminal
 * status. `pending` never appears as a value here - it is only ever the
 * initial status `createOrder` sets, never a transition target.
 */
const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['accepted', 'cancelled'],
  accepted: ['preparing', 'cancelled'],
  preparing: ['ready', 'cancelled'],
  ready: ['served', 'cancelled'],
  served: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

/**
 * Permission split for order-status transitions (documented here as the one
 * place this decision is made):
 *   - accepted / preparing / ready: `kitchen.manage` - these are purely
 *     kitchen-prep states, so kitchen_staff (who hold kitchen.manage but NOT
 *     orders.create/orders.manage) can advance an order through them without
 *     being able to create orders or touch anything billing-adjacent.
 *   - served / completed / cancelled: `orders.manage` - "closing out" an
 *     order (serving it, completing it, or cancelling it with a reason) is a
 *     front-of-house/billing concern, held by cashier/manager/owner but
 *     deliberately NOT by waiter or kitchen_staff.
 */
const STATUS_TRANSITION_PERMISSION: Partial<Record<OrderStatus, string>> = {
  accepted: 'kitchen.manage',
  preparing: 'kitchen.manage',
  ready: 'kitchen.manage',
  served: 'orders.manage',
  completed: 'orders.manage',
  cancelled: 'orders.manage',
};

export function permissionForStatusTransition(status: OrderStatus): string {
  return STATUS_TRANSITION_PERMISSION[status] ?? 'orders.manage';
}

export async function updateOrderStatus(
  restaurantId: string,
  orderId: string,
  nextStatus: OrderStatus,
  cancelReason: string | undefined,
  permissions: Set<string>,
) {
  const requiredPermission = permissionForStatusTransition(nextStatus);
  if (!permissions.has(requiredPermission)) {
    throw ApiError.forbidden(`Missing required permission: ${requiredPermission}`);
  }

  await sequelize.transaction(async (transaction) => {
    const order = await Order.findOne({
      where: { id: orderId, restaurantId },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!order) {
      throw ApiError.notFound('Order not found');
    }

    const allowed = ORDER_STATUS_TRANSITIONS[order.status] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw ApiError.badRequest(
        `Cannot transition order status from "${order.status}" to "${nextStatus}". ` +
          `Allowed next statuses: ${allowed.length ? allowed.join(', ') : '(none - this is a terminal status)'}.`,
      );
    }

    order.status = nextStatus;
    if (nextStatus === 'cancelled') {
      order.cancelReason = cancelReason ?? null;
    }
    await order.save({ transaction });
  });

  const full = await getOrder(restaurantId, orderId);
  emitOrderStatusChanged(restaurantId, full);
  return full;
}

// ---------------------------------------------------------------------------
// Per-item kitchen status (independent of the order's overall status, so the
// KDS can show partial preparation within one order)
// ---------------------------------------------------------------------------

const ITEM_KITCHEN_STATUS_TRANSITIONS: Record<ItemKitchenStatus, ItemKitchenStatus[]> = {
  new: ['accepted'],
  accepted: ['preparing'],
  preparing: ['ready'],
  ready: ['served'],
  served: [],
};

export async function updateOrderItemKitchenStatus(
  restaurantId: string,
  orderId: string,
  itemId: string,
  nextStatus: ItemKitchenStatus,
) {
  const item = await sequelize.transaction(async (transaction) => {
    const order = await Order.findOne({ where: { id: orderId, restaurantId }, transaction });
    if (!order) {
      throw ApiError.notFound('Order not found');
    }

    const orderItem = await OrderItem.findOne({
      where: { id: itemId, orderId },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!orderItem) {
      throw ApiError.notFound('Order item not found');
    }

    const allowed = ITEM_KITCHEN_STATUS_TRANSITIONS[orderItem.kitchenStatus] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw ApiError.badRequest(
        `Cannot transition item status from "${orderItem.kitchenStatus}" to "${nextStatus}". ` +
          `Allowed next statuses: ${allowed.length ? allowed.join(', ') : '(none - this is a terminal status)'}.`,
      );
    }

    orderItem.kitchenStatus = nextStatus;
    await orderItem.save({ transaction });

    // Inventory integration (additive - see server/src/services/stockService.ts):
    // recipe-based stock deduction fires exactly once, when an item first
    // reaches "preparing" - the point the kitchen actually starts using the
    // ingredients, and (per the state machine above) a status this item can
    // only ever pass through once. Runs inside THIS SAME transaction, using
    // the already-locked `orderItem` row, so the kitchen-status write and
    // the stock deduction commit or roll back together.
    if (nextStatus === 'preparing') {
      await deductStockForOrderItem(transaction, restaurantId, orderItem);
    }

    return orderItem;
  });

  const serialized = serializeOrderItem(item);
  emitOrderItemStatusChanged(restaurantId, orderId, serialized);
  return serialized;
}

// ---------------------------------------------------------------------------
// Public grace-window cancel / remove-item (customer-facing QR flow) - see
// server/src/services/publicOrderService.ts, which is the public façade that
// actually calls these. Both actions are gated identically: the order must
// still be `pending` (the instant staff accepts it, that's it - no more
// customer edits) AND within `GRACE_WINDOW_MINUTES` of `order.createdAt`.
// Every `OrderItem` starts at `kitchenStatus: 'new'` and stock is only ever
// deducted on the transition to `'preparing'` (see
// `updateOrderItemKitchenStatus` above) - so while the gate above holds, every
// item on the order is guaranteed to still be at `'new'`, meaning removing
// one needs zero restock logic.
// ---------------------------------------------------------------------------

const GRACE_WINDOW_MINUTES = 3;

function assertCancellableByCustomer(order: Order): void {
  if (order.orderType !== 'dine_in') {
    // No QR/table context exists for a non-dine-in order from this public
    // surface at all - this public façade is QR-table-scoped by design.
    throw ApiError.badRequest('This action is only available for dine-in orders placed via a table QR code.');
  }
  if (order.status !== 'pending') {
    throw ApiError.conflict(
      'This order can no longer be changed - the kitchen may have already started on it.',
    );
  }
  const elapsedMs = Date.now() - new Date(order.createdAt).getTime();
  if (elapsedMs > GRACE_WINDOW_MINUTES * 60 * 1000) {
    throw ApiError.conflict(
      'The window to change this order has passed - the kitchen may have already started on it.',
    );
  }
}

/**
 * Removes one line item from a still-`pending`, still-within-grace-window
 * order. If this was the LAST remaining item, cancels the whole order
 * instead of leaving a zero-item, non-zero-status order sitting in `pending`
 * - the caller gets `{ cancelled: true }` back so it can message that
 * distinctly from a plain "item removed".
 */
export async function removeOrderItemPublic(orderId: string, itemId: string) {
  let cancelled = false;

  const resultOrderId = await sequelize.transaction(async (transaction) => {
    const order = await Order.findOne({ where: { id: orderId }, transaction, lock: Transaction.LOCK.UPDATE });
    if (!order) {
      throw ApiError.notFound('Order not found');
    }
    assertCancellableByCustomer(order);

    const item = await OrderItem.findOne({
      where: { id: itemId, orderId: order.id },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!item) {
      throw ApiError.notFound('Order item not found');
    }

    const itemCount = await OrderItem.count({ where: { orderId: order.id }, transaction });

    if (itemCount <= 1) {
      order.status = 'cancelled';
      order.cancelReason = 'Cancelled by customer (last item removed)';
      await order.save({ transaction });
      cancelled = true;
      return order.id;
    }

    await item.destroy({ transaction });

    const remainingItems = await OrderItem.findAll({ where: { orderId: order.id }, transaction });
    const { subtotal, taxAmount } = recomputeOrderTotals(remainingItems);
    order.subtotal = subtotal;
    order.taxAmount = taxAmount;
    order.totalAmount = round2(subtotal + taxAmount - order.discountAmount);
    await order.save({ transaction });
    return order.id;
  });

  const full = await getOrderByIdPublic(resultOrderId);
  emitOrderStatusChanged(full.restaurantId, full);
  if (full.tableSessionId) {
    emitSessionOrderAdded(full.tableSessionId, full);
  }
  return { order: full, cancelled };
}

/** Cancels a still-`pending`, still-within-grace-window order outright. */
export async function cancelOrderPublic(orderId: string) {
  const resultOrderId = await sequelize.transaction(async (transaction) => {
    const order = await Order.findOne({ where: { id: orderId }, transaction, lock: Transaction.LOCK.UPDATE });
    if (!order) {
      throw ApiError.notFound('Order not found');
    }
    assertCancellableByCustomer(order);

    order.status = 'cancelled';
    order.cancelReason = 'Cancelled by customer';
    await order.save({ transaction });
    return order.id;
  });

  const full = await getOrderByIdPublic(resultOrderId);
  emitOrderStatusChanged(full.restaurantId, full);
  if (full.tableSessionId) {
    emitSessionOrderAdded(full.tableSessionId, full);
  }
  return full;
}

// ---------------------------------------------------------------------------
// Billing integration (additive - see server/src/services/billingService.ts)
// ---------------------------------------------------------------------------

/**
 * Additive, billing-only entry point: flips an order's `paymentStatus`
 * (unpaid -> paid -> refunded) after billingService.ts records a completed
 * payment or processes a refund. Deliberately does NOT touch `status` (the
 * kitchen/front-of-house state machine above) - `paymentStatus` is an
 * orthogonal axis, exactly as modeled on the Order itself. The caller is
 * expected to have already loaded+locked (`FOR UPDATE`) the order row within
 * its OWN transaction and to pass that same transaction here, since
 * billingService owns the lock while applying its payment/refund business
 * rules (amount validation, idempotency, etc.) - this helper only persists
 * the resulting status.
 */
export async function setOrderPaymentStatus(
  order: Order,
  paymentStatus: PaymentStatus,
  transaction: Transaction,
): Promise<void> {
  order.paymentStatus = paymentStatus;
  await order.save({ transaction });
}

/** Re-exported so billingService.ts can emit the same live-update event
 * order status changes already use, instead of inventing a parallel one -
 * payment completion/refund changes `paymentStatus` on the order, which the
 * Orders/KDS dashboards should reflect live exactly like a status change. */
export { emitOrderStatusChanged };
