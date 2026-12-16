import { Op, Transaction, WhereOptions } from 'sequelize';
import { Customer, CustomerFeedback, Order } from '../models';
import { ApiError } from '../utils/ApiError';
import { reconcileLoyaltyForCustomer } from './loyaltyService';
import { toCsv } from './reportService';
import type {
  CreateCustomerInput,
  CreateFeedbackInput,
  CustomerSearchQuery,
  PaginationQuery,
  UpdateCustomerInput,
} from '../validation/customerSchemas';

/**
 * Repeat-customer lookup by phone, scoped per restaurant (see docs/erd.md -
 * Customer is restaurant-scoped for now). Used by orderService when a
 * customerPhone is supplied: finds the existing Customer row for a repeat
 * visitor, or creates one, so future modules (loyalty, order history by
 * customer) have a stable id to hang off - without ever blocking an order on
 * it (customerName/customerPhone are always also snapshotted directly onto
 * the Order itself, independent of whether a Customer row exists).
 */
export async function findOrCreateCustomer(
  restaurantId: string,
  phone: string,
  name: string | null | undefined,
  transaction: Transaction,
): Promise<Customer> {
  const existing = await Customer.findOne({
    where: { restaurantId, phone },
    transaction,
    lock: Transaction.LOCK.UPDATE,
  });
  if (existing) {
    // Keep the name reasonably fresh if the customer gave a new one, without
    // ever overwriting a known name with a blank.
    if (name && name.trim() && existing.name !== name.trim()) {
      existing.name = name.trim();
      await existing.save({ transaction });
    }
    return existing;
  }

  return Customer.create(
    {
      restaurantId,
      phone,
      name: name?.trim() || 'Guest',
      email: null,
    },
    { transaction },
  );
}

// ---------------------------------------------------------------------------
// Customer CRM (manual staff-facing search/CRUD + profile aggregation, on
// top of the automatic find-or-create above). Access to every function below
// is gated by the `customers.view` / `customers.manage` permissions at the
// route layer (see routes/customerRoutes.ts) - this is the enforcement point
// for the spec's "do not expose customer information to unauthorized staff"
// requirement. kitchen_staff (and the `customer` role) hold neither
// permission, so they get a 403 on every one of these routes - zero
// visibility into customer PII, order history, spend, loyalty or feedback.
// ---------------------------------------------------------------------------

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// ---------------------------------------------------------------------------
// Loyalty tier (Guest CRM) - a PURELY COMPUTED value derived from the
// existing `loyaltyPoints` balance at read time. Deliberately not a stored
// column / no migration: every tier recomputes correctly the instant
// loyaltyPoints changes, with nothing to ever fall out of sync.
// Thresholds: Bronze is the default (0-499 pts), Silver is 500-1999 pts,
// Gold/VIP is 2000+ pts.
// ---------------------------------------------------------------------------

export type CustomerTier = 'bronze' | 'silver' | 'gold';

const TIER_THRESHOLDS = {
  silver: 500,
  gold: 2000,
} as const;

export function computeLoyaltyTier(loyaltyPoints: number): CustomerTier {
  if (loyaltyPoints >= TIER_THRESHOLDS.gold) return 'gold';
  if (loyaltyPoints >= TIER_THRESHOLDS.silver) return 'silver';
  return 'bronze';
}

function tierWhereClause(tier: CustomerTier): WhereOptions {
  if (tier === 'bronze') return { loyaltyPoints: { [Op.lt]: TIER_THRESHOLDS.silver } };
  if (tier === 'silver') {
    return { loyaltyPoints: { [Op.gte]: TIER_THRESHOLDS.silver, [Op.lt]: TIER_THRESHOLDS.gold } };
  }
  return { loyaltyPoints: { [Op.gte]: TIER_THRESHOLDS.gold } };
}

/**
 * Customer ids (restaurant-scoped) with at least `minVisits` orders -
 * backs the "Repeat (2+ Visits)" filter. A lightweight grouped COUNT over
 * `orders`, not a new denormalized counter column, consistent with how
 * `totalSpend`/`totalOrders` are already live-aggregated in
 * `getCustomerProfile` below rather than cached on the Customer row.
 */
async function customerIdsWithMinVisits(restaurantId: string, minVisits: number): Promise<string[]> {
  const rows = (await Order.findAll({
    attributes: ['customerId'],
    where: { restaurantId, customerId: { [Op.ne]: null } },
    group: ['customerId'],
    having: Order.sequelize!.where(Order.sequelize!.fn('COUNT', Order.sequelize!.col('id')), {
      [Op.gte]: minVisits,
    }),
    raw: true,
  })) as unknown as Array<{ customerId: string }>;
  return rows.map((r) => r.customerId);
}

/** Shared restaurant-scoped filter builder for both `searchCustomers` (the
 * paginated list) and `exportCustomersCsv` (the unpaginated CSV export) -
 * so the export always respects exactly the same search/tier/minVisits
 * filters as whatever the staff member currently has applied on screen. */
async function buildCustomerWhere(restaurantId: string, query: CustomerSearchQuery): Promise<WhereOptions> {
  const term = query.q?.trim();
  const conditions: WhereOptions[] = [{ restaurantId }];

  if (term) {
    conditions.push({ [Op.or]: [{ name: { [Op.iLike]: `%${term}%` } }, { phone: { [Op.iLike]: `%${term}%` } }] });
  }
  if (query.tier) {
    conditions.push(tierWhereClause(query.tier));
  }
  if (query.minVisits) {
    const ids = await customerIdsWithMinVisits(restaurantId, query.minVisits);
    conditions.push({ id: { [Op.in]: ids } });
  }

  return { [Op.and]: conditions };
}

function parsePagination(query: PaginationQuery) {
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20));
  return { page, pageSize, offset: (page - 1) * pageSize, limit: pageSize };
}

function serializeCustomer(customer: Customer) {
  return {
    id: customer.id,
    restaurantId: customer.restaurantId,
    phone: customer.phone,
    name: customer.name,
    email: customer.email,
    loyaltyPoints: customer.loyaltyPoints,
    tier: computeLoyaltyTier(customer.loyaltyPoints),
    preferences: customer.preferences,
    notes: customer.notes,
    createdAt: customer.createdAt,
    updatedAt: customer.updatedAt,
  };
}

function serializeFeedback(feedback: CustomerFeedback) {
  return {
    id: feedback.id,
    restaurantId: feedback.restaurantId,
    customerId: feedback.customerId,
    orderId: feedback.orderId,
    rating: feedback.rating,
    comment: feedback.comment,
    createdAt: feedback.createdAt,
    updatedAt: feedback.updatedAt,
  };
}

async function findOwnedCustomer(restaurantId: string, customerId: string): Promise<Customer> {
  const customer = await Customer.findOne({ where: { id: customerId, restaurantId } });
  if (!customer) {
    throw ApiError.notFound('Customer not found');
  }
  return customer;
}

/**
 * Partial-match search by name OR phone, restaurant-scoped, paginated -
 * plus the Guest CRM filters: `tier` (bronze/silver/gold, computed from
 * loyaltyPoints) and `minVisits` (repeat-guest filter, a live order count).
 */
export async function searchCustomers(restaurantId: string, query: CustomerSearchQuery) {
  const { page, pageSize, offset, limit } = parsePagination(query);
  const where = await buildCustomerWhere(restaurantId, query);

  const { rows, count } = await Customer.findAndCountAll({
    where,
    order: [['createdAt', 'DESC']],
    offset,
    limit,
  });

  return {
    customers: rows.map(serializeCustomer),
    pagination: { page, pageSize, total: count, totalPages: Math.max(1, Math.ceil(count / pageSize)) },
  };
}

/**
 * CSV export of the customer directory, respecting the exact same
 * search/tier/minVisits filters as `searchCustomers` above (unpaginated -
 * every matching row). Gated by the same `customers.view` permission at the
 * route layer; reuses `reportService.toCsv` rather than a second CSV
 * formatter.
 */
export async function exportCustomersCsv(restaurantId: string, query: CustomerSearchQuery): Promise<string> {
  const where = await buildCustomerWhere(restaurantId, query);
  const rows = await Customer.findAll({ where, order: [['createdAt', 'DESC']] });

  return toCsv(
    ['Name', 'Phone', 'Email', 'Loyalty Points', 'Tier', 'Notes', 'Created At'],
    rows.map((c) => [
      c.name,
      c.phone,
      c.email ?? '',
      c.loyaltyPoints,
      computeLoyaltyTier(c.loyaltyPoints),
      c.notes ?? '',
      c.createdAt ? new Date(c.createdAt).toISOString() : '',
    ]),
  );
}

/**
 * Full profile: basic info (incl. loyalty balance, notes, preferences - all
 * PII-gated by the route's `customers.view` permission), plus computed
 * aggregates. `totalSpend` is a LIVE aggregate query over completed+paid
 * orders (deliberately not a denormalized counter - see docs/erd.md), scoped
 * to both this restaurant AND this customer. Order history itself is
 * paginated separately via `listCustomerOrders` below, not embedded here.
 */
export async function getCustomerProfile(restaurantId: string, customerId: string) {
  const customer = await findOwnedCustomer(restaurantId, customerId);

  // Self-healing loyalty reconciliation (see loyaltyService.ts) - catches up
  // on any completed+paid orders that haven't been awarded points yet before
  // we read the balance back out.
  await reconcileLoyaltyForCustomer(restaurantId, customerId);
  await customer.reload();

  const totalSpendRaw = await Order.sum('totalAmount', {
    where: { restaurantId, customerId, status: 'completed', paymentStatus: 'paid' },
  });
  const totalOrders = await Order.count({ where: { restaurantId, customerId } });

  return {
    customer: serializeCustomer(customer),
    totalSpend: round2(Number(totalSpendRaw) || 0),
    totalOrders,
  };
}

/** Manual staff-facing creation of a customer profile (not via order placement). */
export async function createCustomerProfile(restaurantId: string, input: CreateCustomerInput) {
  const existing = await Customer.findOne({ where: { restaurantId, phone: input.phone } });
  if (existing) {
    throw ApiError.conflict('A customer with this phone number already exists for this restaurant');
  }

  const customer = await Customer.create({
    restaurantId,
    phone: input.phone,
    name: input.name,
    email: input.email ?? null,
    preferences: input.preferences ?? null,
    notes: input.notes ?? null,
  });

  return serializeCustomer(customer);
}

export async function updateCustomerProfile(restaurantId: string, customerId: string, input: UpdateCustomerInput) {
  const customer = await findOwnedCustomer(restaurantId, customerId);

  if (input.phone !== undefined && input.phone !== customer.phone) {
    const existing = await Customer.findOne({ where: { restaurantId, phone: input.phone } });
    if (existing && existing.id !== customerId) {
      throw ApiError.conflict('Another customer already uses this phone number');
    }
    customer.phone = input.phone;
  }
  if (input.name !== undefined) customer.name = input.name;
  if (input.email !== undefined) customer.email = input.email;
  if (input.preferences !== undefined) customer.preferences = input.preferences;
  if (input.notes !== undefined) customer.notes = input.notes;

  await customer.save();
  return serializeCustomer(customer);
}

/** Paginated order history for one customer, scoped to this restaurant. */
export async function listCustomerOrders(restaurantId: string, customerId: string, query: PaginationQuery) {
  await findOwnedCustomer(restaurantId, customerId);
  const { page, pageSize, offset, limit } = parsePagination(query);

  const { rows, count } = await Order.findAndCountAll({
    where: { restaurantId, customerId },
    order: [['createdAt', 'DESC']],
    offset,
    limit,
    attributes: ['id', 'orderNumber', 'orderType', 'status', 'paymentStatus', 'totalAmount', 'createdAt'],
  });

  return {
    orders: rows.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      orderType: order.orderType,
      status: order.status,
      paymentStatus: order.paymentStatus,
      totalAmount: order.totalAmount,
      createdAt: order.createdAt,
    })),
    pagination: { page, pageSize, total: count, totalPages: Math.max(1, Math.ceil(count / pageSize)) },
  };
}

export async function listCustomerFeedback(restaurantId: string, customerId: string) {
  await findOwnedCustomer(restaurantId, customerId);
  const rows = await CustomerFeedback.findAll({
    where: { restaurantId, customerId },
    order: [['createdAt', 'DESC']],
  });
  return rows.map(serializeFeedback);
}

/**
 * Every feedback row for the restaurant, newest first - including the
 * anonymous rows the public QR-ordering flow's default "quick scan and
 * order" path produces (no customerId at all; see
 * `createAnonymousOrderFeedback` below). Without this, anonymous feedback -
 * which is the COMMON case, not the exception - would have nowhere to be
 * seen at all, since `listCustomerFeedback` above requires an existing,
 * owned customer to look it up by.
 */
export async function listAllRestaurantFeedback(restaurantId: string, limit = 100) {
  const rows = await CustomerFeedback.findAll({
    where: { restaurantId },
    include: [
      { model: Customer, as: 'customer', attributes: ['id', 'name', 'phone'] },
      { model: Order, as: 'order', attributes: ['id', 'orderNumber'] },
    ],
    order: [['createdAt', 'DESC']],
    limit,
  });
  return rows.map((row) => {
    const customer = row.get('customer') as Customer | undefined;
    const order = row.get('order') as Order | undefined;
    return {
      ...serializeFeedback(row),
      customerName: customer?.name ?? null,
      orderNumber: order?.orderNumber ?? null,
    };
  });
}

export async function createCustomerFeedback(restaurantId: string, customerId: string, input: CreateFeedbackInput) {
  await findOwnedCustomer(restaurantId, customerId);

  if (input.orderId) {
    const order = await Order.findOne({ where: { id: input.orderId, restaurantId, customerId } });
    if (!order) {
      throw ApiError.badRequest('orderId does not refer to an order by this customer in this restaurant');
    }
  }

  const feedback = await CustomerFeedback.create({
    restaurantId,
    customerId,
    orderId: input.orderId ?? null,
    rating: input.rating,
    comment: input.comment ?? null,
  });

  return serializeFeedback(feedback);
}

/**
 * Idempotency check for the public post-serve feedback endpoint (see
 * publicOrderService.ts) - there's no unique constraint on `order_id` here
 * (multiple feedback rows per order are allowed by the CRM-facing
 * `createCustomerFeedback` above), so the public flow pre-checks via this
 * lookup and simply returns whatever's already there instead of creating a
 * duplicate.
 */
export async function findFeedbackByOrderId(orderId: string) {
  const feedback = await CustomerFeedback.findOne({ where: { orderId } });
  return feedback ? serializeFeedback(feedback) : null;
}

/**
 * Feedback for an order with no resolved `customerId` - the common case for
 * the default "quick scan and order" QR flow, which never collects a phone
 * number (no OTP step), so `createOrder` never has anything to resolve a
 * `Customer` from (see orderService.ts's `createOrder`: `customerId` stays
 * null whenever `customerPhone` is empty). `createCustomerFeedback` above
 * requires an EXISTING owned customer and can't be reused here - this writes
 * the feedback row directly with `customerId: null` (the column already
 * allows it) rather than fabricating a placeholder Customer record with no
 * real identifying info to key on.
 */
export async function createAnonymousOrderFeedback(restaurantId: string, orderId: string, input: CreateFeedbackInput) {
  const feedback = await CustomerFeedback.create({
    restaurantId,
    customerId: null,
    orderId,
    rating: input.rating,
    comment: input.comment ?? null,
  });
  return serializeFeedback(feedback);
}
