import { Restaurant, RestaurantTable, TableSession } from '../models';
import { ApiError } from '../utils/ApiError';
import { createOrder, getOrderByIdPublic } from './orderService';
import { getActiveSessionSummary, findVerifiedParticipant } from './groupOrderService';
import type { CreatePublicOrderInput } from '../validation/orderSchemas';

/**
 * Public, unauthenticated lookup for the QR-ordering landing page:
 * `GET /api/public/tables/:qrToken`. Resolves a table's printed QR token to
 * its restaurant + table info so the client can then fetch the existing
 * public menu endpoint for that restaurant, and reports whether the table
 * already has an active group order (non-PII participant COUNT only) so the
 * client knows whether to show "start a new group" or "table's occupied,
 * join instead" UI - see groupOrderService.ts.
 */
export async function getPublicTableInfo(qrToken: string, participantToken?: string) {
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

  const { activeSession, yourParticipant } = await getActiveSessionSummary(table.id, participantToken);

  return {
    restaurant: { id: restaurant.id, name: restaurant.name, slug: restaurant.slug },
    table: { id: table.id, tableNumber: table.tableNumber, status: table.status },
    activeSession,
    yourParticipant,
  };
}

/**
 * Public, unauthenticated order creation: `POST /api/public/tables/:qrToken/orders`.
 * `restaurantId`/`tableId`/`orderType`/`customerName`/`customerPhone` are
 * NEVER accepted from the client body - they are derived entirely from the
 * qrToken and the already OTP-verified group-order participant identified by
 * `input.participantToken` (see groupOrderService.ts). Unlike the old
 * single-device `guestToken` mechanism this REPLACES, a table can have
 * several verified participants on several devices, each ordering under
 * their own name - a stranger without a working phone number and the
 * correct OTP code can never place one.
 */
export async function createPublicOrder(qrToken: string, input: CreatePublicOrderInput) {
  const table = await RestaurantTable.findOne({ where: { qrToken } });
  if (!table) {
    throw ApiError.notFound('Table not found');
  }
  if (table.status === 'out_of_service') {
    throw ApiError.conflict('This table is currently out of service. Please ask staff for help.');
  }

  const session = await TableSession.findOne({ where: { tableId: table.id, status: 'active' } });
  if (!session) {
    throw ApiError.conflict(
      'This table does not have an active group order yet. Please start or join a group order first.',
    );
  }

  const participant = await findVerifiedParticipant(session.id, input.participantToken);
  if (!participant) {
    throw ApiError.unauthorized(
      "We couldn't verify your device for this table's group order. Please rejoin the group.",
    );
  }

  const order = await createOrder(table.restaurantId, {
    orderType: 'dine_in',
    tableId: table.id,
    tableSessionId: session.id,
    customerName: participant.name,
    customerPhone: participant.phone,
    items: input.items,
    idempotencyKey: input.idempotencyKey,
    createdByUserId: null,
    participantId: participant.id,
    participantName: participant.name,
  });

  return { order };
}

/** Public, unauthenticated order-status lookup for the customer-facing status view. */
export async function getPublicOrder(orderId: string) {
  return getOrderByIdPublic(orderId);
}
