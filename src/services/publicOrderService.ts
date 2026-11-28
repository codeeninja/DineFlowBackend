import { Transaction } from 'sequelize';
import { sequelize, Restaurant, RestaurantTable, TableSession } from '../models';
import type { TableStatus } from '../models/RestaurantTable';
import { ApiError } from '../utils/ApiError';
import { openSessionWithinTransaction } from './tableService';
import { createOrder, getOrderByIdPublic } from './orderService';
import type { CreatePublicOrderInput } from '../validation/orderSchemas';

// Mirrors tableService's private `SESSION_OPENABLE_FROM` - duplicated here
// (rather than importing a private const) so this module only depends on
// tableService's exported, intentionally-reusable
// `openSessionWithinTransaction`, not on its internals. Keep in sync with
// tableService.ts if that list ever changes.
const SESSION_OPENABLE_FROM: TableStatus[] = ['available', 'reserved'];

/**
 * Public, unauthenticated lookup for the QR-ordering landing page:
 * `GET /api/public/tables/:qrToken`. Resolves a table's printed QR token to
 * its restaurant + table info so the client can then fetch the existing
 * public menu endpoint for that restaurant.
 */
export async function getPublicTableInfo(qrToken: string) {
  const table = await RestaurantTable.findOne({
    where: { qrToken },
    include: [{ model: Restaurant, as: 'restaurant' }],
  });
  if (!table) {
    throw ApiError.notFound('Table not found');
  }
  const restaurant = table.get('restaurant') as Restaurant | undefined;
  if (!restaurant || !restaurant.isActive) {
    throw ApiError.notFound('Table not found');
  }

  return {
    restaurant: { id: restaurant.id, name: restaurant.name, slug: restaurant.slug },
    table: { id: table.id, tableNumber: table.tableNumber, status: table.status },
  };
}

/**
 * Ensures a table has an active session to order against, auto-opening one
 * (`openedBy: null`, i.e. customer self-opened) if none exists yet - reusing
 * tableService's own concurrency-safe session-opening logic rather than
 * duplicating it. Locks the table row for the duration of this transaction,
 * so two simultaneous "first order from this table" requests serialize on
 * it exactly like the staff-facing open-session endpoint does.
 */
/**
 * Guards against a different device ordering onto a table someone else is
 * already sitting at (e.g. a photo of the QR code scanned/used from
 * elsewhere): if the table already has an active session, the caller must
 * present the same `guestToken` that was handed back when THAT session was
 * opened - proving it's the same device continuing the same meal, not a
 * stranger. A mismatched or missing token is rejected outright rather than
 * silently joining someone else's order. A brand-new session (table was
 * free) always succeeds and mints a fresh token for the caller to keep.
 */
async function ensureActiveSessionForTable(
  restaurantId: string,
  tableId: string,
  suppliedGuestToken: string | undefined,
): Promise<{ tableSessionId: string; guestToken: string }> {
  return sequelize.transaction(async (transaction) => {
    const table = await RestaurantTable.findOne({
      where: { id: tableId, restaurantId },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!table) {
      throw ApiError.notFound('Table not found');
    }
    if (table.status === 'out_of_service') {
      throw ApiError.conflict('This table is currently out of service. Please ask staff for help.');
    }

    const existingActive = await TableSession.findOne({
      where: { tableId, status: 'active' },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (existingActive) {
      // guestToken is null for a staff-opened session (e.g. a walk-in the
      // host seated manually) - there's no customer device to match, so
      // public ordering against it is never allowed, not even with no token.
      const matches =
        existingActive.guestToken !== null &&
        !!suppliedGuestToken &&
        suppliedGuestToken === existingActive.guestToken;

      if (!matches) {
        throw ApiError.conflict(
          'This table already has an order in progress. If this is your table, please ask a staff member for help.',
        );
      }
      return { tableSessionId: existingActive.id, guestToken: existingActive.guestToken as string };
    }

    if (!SESSION_OPENABLE_FROM.includes(table.status)) {
      throw ApiError.conflict(
        `Cannot start an order: this table is currently "${table.status}". Please ask staff for help.`,
      );
    }

    const { session } = await openSessionWithinTransaction(transaction, restaurantId, tableId, null);
    return { tableSessionId: session.id, guestToken: session.guestToken as string };
  });
}

/**
 * Public, unauthenticated order creation: `POST /api/public/tables/:qrToken/orders`.
 * `restaurantId`/`tableId` are NEVER accepted from the client body - they are
 * derived entirely from the qrToken, which is why this takes `qrToken` (not
 * a restaurantId/tableId pair) as its first argument.
 */
export async function createPublicOrder(qrToken: string, input: CreatePublicOrderInput) {
  const table = await RestaurantTable.findOne({ where: { qrToken } });
  if (!table) {
    throw ApiError.notFound('Table not found');
  }
  if (table.status === 'out_of_service') {
    throw ApiError.conflict('This table is currently out of service. Please ask staff for help.');
  }

  const restaurantId = table.restaurantId;
  const { tableSessionId, guestToken } = await ensureActiveSessionForTable(
    restaurantId,
    table.id,
    input.guestToken,
  );

  const order = await createOrder(restaurantId, {
    orderType: 'dine_in',
    tableId: table.id,
    tableSessionId,
    customerName: input.customerName,
    customerPhone: input.customerPhone,
    items: input.items,
    idempotencyKey: input.idempotencyKey,
    createdByUserId: null,
  });

  // Returned so the client can persist it (e.g. localStorage keyed by
  // qrToken) and send it on every later order from this same browser.
  return { order, guestToken };
}

/** Public, unauthenticated order-status lookup for the customer-facing status view. */
export async function getPublicOrder(orderId: string) {
  return getOrderByIdPublic(orderId);
}
