import { QueryTypes } from 'sequelize';
import { sequelize } from '../models';
import { ApiError } from '../utils/ApiError';
import type { BestSellersQuery, ItemWiseSalesQuery, ReportDateRangeQuery } from '../validation/reportSchemas';

// ---------------------------------------------------------------------------
// Reports & Analytics - read-only aggregation over data owned by the Orders
// (stable/committed), Billing (Payment) and Inventory (Ingredient/
// StockMovement) modules. This module never writes to any of those tables -
// it only queries them, scoped by restaurant_id on every single query (never
// trusting anything the client sends beyond the already-RBAC-checked
// restaurantId route param) so one tenant's numbers can never leak into
// another's report.
//
// Raw, parameterized `sequelize.query` (rather than the ORM's association
// `include`/`group`) is used throughout for the multi-table aggregations
// below - Sequelize's `group` + nested-association `include` combination is
// fragile for anything beyond a single level, and a plain SQL GROUP BY is far
// easier to read/verify is correct here. Every query uses named
// `:replacements`, never string concatenation, so there is no SQL injection
// surface despite being raw SQL.
// ---------------------------------------------------------------------------

function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function fmt(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export interface ResolvedRange {
  startDate: string;
  endDate: string;
  startTs: Date;
  endTs: Date;
  /** Every individual calendar day (UTC) between startDate and endDate, inclusive. */
  days: string[];
}

/**
 * Turns the validated {range, start, end} query into concrete UTC day
 * boundaries. "Today" is UTC-today (this platform has no per-restaurant
 * timezone field yet - see models/Restaurant.ts - so every date-based report
 * across the app, e.g. reservationService's `?date=` filter, already uses
 * UTC day boundaries; this follows the same convention rather than inventing
 * a new one).
 */
export function resolveDateRange(query: ReportDateRangeQuery): ResolvedRange {
  const now = new Date();
  const todayStr = fmt(now);
  let startDate: string;
  let endDate: string;

  switch (query.range) {
    case 'today':
      startDate = todayStr;
      endDate = todayStr;
      break;
    case 'yesterday': {
      const y = new Date(now);
      y.setUTCDate(y.getUTCDate() - 1);
      startDate = fmt(y);
      endDate = fmt(y);
      break;
    }
    case 'last7days': {
      const s = new Date(now);
      s.setUTCDate(s.getUTCDate() - 6);
      startDate = fmt(s);
      endDate = todayStr;
      break;
    }
    case 'last30days': {
      const s = new Date(now);
      s.setUTCDate(s.getUTCDate() - 29);
      startDate = fmt(s);
      endDate = todayStr;
      break;
    }
    case 'custom':
    default:
      startDate = query.start!;
      endDate = query.end!;
      break;
  }

  if (startDate > endDate) {
    throw ApiError.badRequest('The range start date must be on or before the end date.');
  }

  const startTs = new Date(`${startDate}T00:00:00.000Z`);
  const endTs = new Date(`${endDate}T23:59:59.999Z`);

  const days: string[] = [];
  const cursor = new Date(startTs);
  // Cap at ~1 year so a mistyped custom range (e.g. wrong year) can't blow up
  // the day-by-day breakdown array or the query cost.
  while (fmt(cursor) <= endDate && days.length <= 366) {
    days.push(fmt(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  if (days.length > 366) {
    throw ApiError.badRequest('Date range too large - maximum 366 days.');
  }

  return { startDate, endDate, startTs, endTs, days };
}

// ---------------------------------------------------------------------------
// 1. Daily sales
// ---------------------------------------------------------------------------

/**
 * Revenue definition (documented, applied consistently across every revenue
 * figure in this module): every non-cancelled order's `totalAmount`, counted
 * on the order's `createdAt` date - regardless of its current kitchen/FOH
 * status. A `pending`/`preparing` order already represents a committed sale
 * (the customer ordered it, tax/discount were computed server-side at
 * creation - see orderService.ts), so excluding anything short of
 * "completed" would understate same-day sales for a still-busy service.
 * `cancelled` orders are excluded everywhere (see order-cancellation-analysis
 * for their own dedicated breakdown).
 */
export async function getDailySales(restaurantId: string, range: ResolvedRange) {
  const rows = await sequelize.query<{ date: string; order_count: string; revenue: string }>(
    `SELECT to_char(created_at, 'YYYY-MM-DD') AS date,
            COUNT(*) AS order_count,
            COALESCE(SUM(total_amount), 0) AS revenue
     FROM orders
     WHERE restaurant_id = :restaurantId
       AND status != 'cancelled'
       AND created_at >= :start AND created_at <= :end
     GROUP BY date`,
    { replacements: { restaurantId, start: range.startTs, end: range.endTs }, type: QueryTypes.SELECT },
  );

  const byDate = new Map(rows.map((r) => [r.date, { orderCount: Number(r.order_count), revenue: round2(Number(r.revenue)) }]));
  const breakdown = range.days.map((date) => {
    const entry = byDate.get(date) ?? { orderCount: 0, revenue: 0 };
    return { date, orderCount: entry.orderCount, revenue: entry.revenue };
  });

  const totalOrders = breakdown.reduce((sum, d) => sum + d.orderCount, 0);
  const totalRevenue = round2(breakdown.reduce((sum, d) => sum + d.revenue, 0));
  const averageOrderValue = totalOrders > 0 ? round2(totalRevenue / totalOrders) : 0;

  return {
    range: { startDate: range.startDate, endDate: range.endDate },
    totalRevenue,
    totalOrders,
    averageOrderValue,
    breakdown,
  };
}

// ---------------------------------------------------------------------------
// 2. Sales by category
// ---------------------------------------------------------------------------

/**
 * Joins order_items -> orders (for the tenant/date/status filter) and
 * order_items -> menu_items -> categories for the grouping key. Both FKs are
 * RESTRICT (see migrations 20261128130004-create-order-items.js and
 * 20260101000009-create-menu-items.js), so a referenced MenuItem/Category can
 * never have been hard-deleted out from under a historical order item - a
 * plain INNER JOIN is always safe here, no orphan-row handling needed.
 *
 * LIMITATION (documented): this groups by the menu item's CURRENT category
 * assignment, not whatever category it was in at the time of the order (no
 * category snapshot exists on order_items - only name/price/gst are
 * snapshotted there). Re-categorizing a menu item shifts its historical
 * revenue into its new category on this report.
 */
export async function getSalesByCategory(restaurantId: string, range: ResolvedRange) {
  const rows = await sequelize.query<{ category_id: string; category_name: string; revenue: string; quantity: string }>(
    `SELECT c.id AS category_id, c.name AS category_name,
            COALESCE(SUM(oi.line_total), 0) AS revenue,
            COALESCE(SUM(oi.quantity), 0) AS quantity
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     JOIN menu_items mi ON mi.id = oi.menu_item_id
     JOIN categories c ON c.id = mi.category_id
     WHERE o.restaurant_id = :restaurantId
       AND o.status != 'cancelled'
       AND o.created_at >= :start AND o.created_at <= :end
     GROUP BY c.id, c.name
     ORDER BY revenue DESC`,
    { replacements: { restaurantId, start: range.startTs, end: range.endTs }, type: QueryTypes.SELECT },
  );

  const categories = rows.map((r) => ({
    categoryId: r.category_id,
    categoryName: r.category_name,
    revenue: round2(Number(r.revenue)),
    quantity: Number(r.quantity),
  }));
  const totalRevenue = round2(categories.reduce((sum, c) => sum + c.revenue, 0));

  return {
    range: { startDate: range.startDate, endDate: range.endDate },
    totalRevenue,
    categories: categories.map((c) => ({
      ...c,
      sharePct: totalRevenue > 0 ? round2((c.revenue / totalRevenue) * 100) : 0,
    })),
  };
}

// ---------------------------------------------------------------------------
// 3. Best / worst sellers
// ---------------------------------------------------------------------------

export async function getBestAndWorstSellers(restaurantId: string, range: ResolvedRange, query: BestSellersQuery) {
  const rows = await sequelize.query<{ menu_item_id: string; item_name: string; quantity_sold: string; revenue: string }>(
    `SELECT mi.id AS menu_item_id, mi.name AS item_name,
            COALESCE(SUM(oi.quantity), 0) AS quantity_sold,
            COALESCE(SUM(oi.line_total), 0) AS revenue
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     JOIN menu_items mi ON mi.id = oi.menu_item_id
     WHERE o.restaurant_id = :restaurantId
       AND o.status != 'cancelled'
       AND o.created_at >= :start AND o.created_at <= :end
     GROUP BY mi.id, mi.name`,
    { replacements: { restaurantId, start: range.startTs, end: range.endTs }, type: QueryTypes.SELECT },
  );

  const items = rows.map((r) => ({
    menuItemId: r.menu_item_id,
    itemName: r.item_name,
    quantitySold: Number(r.quantity_sold),
    revenue: round2(Number(r.revenue)),
  }));

  const sortKey = query.sortBy === 'revenue' ? 'revenue' : 'quantitySold';
  const sorted = [...items].sort((a, b) => b[sortKey] - a[sortKey]);
  const bestSellers = sorted.slice(0, query.limit);
  const worstSellers = [...sorted].reverse().slice(0, query.limit);

  return {
    range: { startDate: range.startDate, endDate: range.endDate },
    sortBy: query.sortBy,
    limit: query.limit,
    bestSellers,
    worstSellers,
  };
}

// ---------------------------------------------------------------------------
// 4. Payment method breakdown (Billing module's Payment model)
// ---------------------------------------------------------------------------

export async function getPaymentMethodBreakdown(restaurantId: string, range: ResolvedRange) {
  const rows = await sequelize.query<{
    method: string;
    payment_count: string;
    gross_amount: string;
    refunded_amount: string;
  }>(
    `SELECT method,
            COUNT(*) AS payment_count,
            COALESCE(SUM(amount), 0) AS gross_amount,
            COALESCE(SUM(refunded_amount), 0) AS refunded_amount
     FROM payments
     WHERE restaurant_id = :restaurantId
       AND status IN ('completed', 'refunded')
       AND paid_at >= :start AND paid_at <= :end
     GROUP BY method
     ORDER BY gross_amount DESC`,
    { replacements: { restaurantId, start: range.startTs, end: range.endTs }, type: QueryTypes.SELECT },
  );

  const methods = rows.map((r) => {
    const grossAmount = round2(Number(r.gross_amount));
    const refundedAmount = round2(Number(r.refunded_amount));
    return {
      method: r.method,
      paymentCount: Number(r.payment_count),
      grossAmount,
      refundedAmount,
      netRevenue: round2(grossAmount - refundedAmount),
    };
  });
  const totalNetRevenue = round2(methods.reduce((sum, m) => sum + m.netRevenue, 0));
  const totalPaymentCount = methods.reduce((sum, m) => sum + m.paymentCount, 0);

  return {
    range: { startDate: range.startDate, endDate: range.endDate },
    totalNetRevenue,
    totalPaymentCount,
    // % split of paid orders by method (by payment count, not amount - a
    // ₹5 cash tip and a ₹5000 card bill should each count as one payment
    // here; `netRevenue`/`totalNetRevenue` already gives the amount-based
    // view for anyone who wants that instead).
    methods: methods.map((m) => ({
      ...m,
      sharePct: totalPaymentCount > 0 ? round2((m.paymentCount / totalPaymentCount) * 100) : 0,
    })),
  };
}

// ---------------------------------------------------------------------------
// 4b. Payment status breakdown (Order.paymentStatus - stable/committed)
// ---------------------------------------------------------------------------

/**
 * Unlike the revenue-oriented reports above, this (and the channel/order-type
 * splits below) deliberately does NOT exclude cancelled orders - it describes
 * the billing-state distribution of every order placed in the range,
 * cancelled ones included (a cancelled order can still be sitting at
 * `unpaid` or have been `refunded`), not a revenue figure.
 */
export async function getPaymentStatusBreakdown(restaurantId: string, range: ResolvedRange) {
  const rows = await sequelize.query<{ payment_status: string; order_count: string; revenue: string }>(
    `SELECT payment_status,
            COUNT(*) AS order_count,
            COALESCE(SUM(total_amount), 0) AS revenue
     FROM orders
     WHERE restaurant_id = :restaurantId
       AND created_at >= :start AND created_at <= :end
     GROUP BY payment_status
     ORDER BY order_count DESC`,
    { replacements: { restaurantId, start: range.startTs, end: range.endTs }, type: QueryTypes.SELECT },
  );

  const totalOrders = rows.reduce((sum, r) => sum + Number(r.order_count), 0);
  const statuses = rows.map((r) => {
    const orderCount = Number(r.order_count);
    return {
      paymentStatus: r.payment_status,
      orderCount,
      revenue: round2(Number(r.revenue)),
      sharePct: totalOrders > 0 ? round2((orderCount / totalOrders) * 100) : 0,
    };
  });

  return {
    range: { startDate: range.startDate, endDate: range.endDate },
    totalOrders,
    statuses,
  };
}

// ---------------------------------------------------------------------------
// 4c. Order channel breakdown (derived - Order has no dedicated "channel"
// column; see comment below)
// ---------------------------------------------------------------------------

/**
 * "Channel" signal: `Order.createdByUserId` is the real, existing field that
 * distinguishes the two ways an order enters this system -
 *  - staff-placed: `orderService.createOrder` always stamps the acting
 *    staff member's user id onto `createdByUserId` (see orderService.ts).
 *  - public QR self-order: `publicOrderService.ts` (the no-auth, customer
 *    facing ordering flow) explicitly sets `createdByUserId: null` - there
 *    is no logged-in staff user to attribute it to.
 * No new column is introduced - this just derives the split from that
 * already-meaningful, existing signal.
 */
export async function getOrderChannelBreakdown(restaurantId: string, range: ResolvedRange) {
  const rows = await sequelize.query<{ channel: string; order_count: string; revenue: string }>(
    `SELECT CASE WHEN created_by_user_id IS NULL THEN 'qr_self_order' ELSE 'staff_placed' END AS channel,
            COUNT(*) AS order_count,
            COALESCE(SUM(total_amount), 0) AS revenue
     FROM orders
     WHERE restaurant_id = :restaurantId
       AND created_at >= :start AND created_at <= :end
     GROUP BY channel
     ORDER BY order_count DESC`,
    { replacements: { restaurantId, start: range.startTs, end: range.endTs }, type: QueryTypes.SELECT },
  );

  const totalOrders = rows.reduce((sum, r) => sum + Number(r.order_count), 0);
  const channels = rows.map((r) => {
    const orderCount = Number(r.order_count);
    return {
      channel: r.channel as 'qr_self_order' | 'staff_placed',
      orderCount,
      revenue: round2(Number(r.revenue)),
      sharePct: totalOrders > 0 ? round2((orderCount / totalOrders) * 100) : 0,
    };
  });

  return {
    range: { startDate: range.startDate, endDate: range.endDate },
    totalOrders,
    channels,
  };
}

// ---------------------------------------------------------------------------
// 4d. Order type split (Order.orderType - already an existing column)
// ---------------------------------------------------------------------------

export async function getOrderTypeSplit(restaurantId: string, range: ResolvedRange) {
  const rows = await sequelize.query<{ order_type: string; order_count: string; revenue: string }>(
    `SELECT order_type,
            COUNT(*) AS order_count,
            COALESCE(SUM(total_amount), 0) AS revenue
     FROM orders
     WHERE restaurant_id = :restaurantId
       AND created_at >= :start AND created_at <= :end
     GROUP BY order_type
     ORDER BY order_count DESC`,
    { replacements: { restaurantId, start: range.startTs, end: range.endTs }, type: QueryTypes.SELECT },
  );

  const totalOrders = rows.reduce((sum, r) => sum + Number(r.order_count), 0);
  const orderTypes = rows.map((r) => {
    const orderCount = Number(r.order_count);
    return {
      orderType: r.order_type,
      orderCount,
      revenue: round2(Number(r.revenue)),
      sharePct: totalOrders > 0 ? round2((orderCount / totalOrders) * 100) : 0,
    };
  });

  return {
    range: { startDate: range.startDate, endDate: range.endDate },
    totalOrders,
    orderTypes,
  };
}

// ---------------------------------------------------------------------------
// 5. Table occupancy (TableSession - stable/committed)
// ---------------------------------------------------------------------------

/**
 * Occupancy rate LIMITATION (documented): there is no restaurant
 * operating-hours model yet, so "occupancy rate" is computed against the
 * FULL wall-clock duration of the selected range (24h/day), not actual
 * business hours - a restaurant open 6 hours/day will show a low rate here
 * even on a fully-booked day. Revisit once operating hours exist.
 */
export async function getTableOccupancy(restaurantId: string, range: ResolvedRange) {
  const rows = await sequelize.query<{
    table_id: string;
    table_number: string;
    floor_id: string;
    floor_name: string;
    session_count: string;
    total_seconds: string;
  }>(
    `SELECT t.id AS table_id, t.table_number, f.id AS floor_id, f.name AS floor_name,
            COUNT(ts.id) AS session_count,
            COALESCE(SUM(
              EXTRACT(EPOCH FROM (
                LEAST(COALESCE(ts.closed_at, now()), :end) - GREATEST(ts.opened_at, :start)
              ))
            ), 0) AS total_seconds
     FROM restaurant_tables t
     JOIN floors f ON f.id = t.floor_id
     LEFT JOIN table_sessions ts
       ON ts.table_id = t.id
      AND ts.opened_at <= :end
      AND (ts.closed_at IS NULL OR ts.closed_at >= :start)
     WHERE t.restaurant_id = :restaurantId
     GROUP BY t.id, t.table_number, f.id, f.name
     ORDER BY total_seconds DESC`,
    { replacements: { restaurantId, start: range.startTs, end: range.endTs }, type: QueryTypes.SELECT },
  );

  const rangeSeconds = Math.max(1, (range.endTs.getTime() - range.startTs.getTime()) / 1000);

  const tables = rows.map((r) => {
    const sessionCount = Number(r.session_count);
    const totalSeconds = Math.max(0, Number(r.total_seconds));
    const avgSessionMinutes = sessionCount > 0 ? round2(totalSeconds / sessionCount / 60) : 0;
    const occupancyRatePct = round2(Math.min(100, (totalSeconds / rangeSeconds) * 100));
    return {
      tableId: r.table_id,
      tableNumber: r.table_number,
      floorId: r.floor_id,
      floorName: r.floor_name,
      sessionCount,
      avgSessionMinutes,
      occupancyRatePct,
    };
  });

  const totalSessions = tables.reduce((sum, t) => sum + t.sessionCount, 0);
  const overallAvgSessionMinutes =
    totalSessions > 0
      ? round2(tables.reduce((sum, t) => sum + t.avgSessionMinutes * t.sessionCount, 0) / totalSessions)
      : 0;
  const busiestTables = [...tables].sort((a, b) => b.sessionCount - a.sessionCount).slice(0, 5);

  return {
    range: { startDate: range.startDate, endDate: range.endDate },
    totalSessions,
    overallAvgSessionMinutes,
    tables,
    busiestTables,
  };
}

// ---------------------------------------------------------------------------
// 6. Order cancellation analysis (Order - stable/committed)
// ---------------------------------------------------------------------------

export async function getOrderCancellationAnalysis(restaurantId: string, range: ResolvedRange) {
  const [totalRow] = await sequelize.query<{ total: string }>(
    `SELECT COUNT(*) AS total FROM orders
     WHERE restaurant_id = :restaurantId AND created_at >= :start AND created_at <= :end`,
    { replacements: { restaurantId, start: range.startTs, end: range.endTs }, type: QueryTypes.SELECT },
  );

  const reasonRows = await sequelize.query<{ cancel_reason: string | null; count: string }>(
    `SELECT cancel_reason, COUNT(*) AS count
     FROM orders
     WHERE restaurant_id = :restaurantId
       AND status = 'cancelled'
       AND created_at >= :start AND created_at <= :end
     GROUP BY cancel_reason
     ORDER BY count DESC`,
    { replacements: { restaurantId, start: range.startTs, end: range.endTs }, type: QueryTypes.SELECT },
  );

  const totalOrders = Number(totalRow?.total ?? 0);
  const reasonBreakdown = reasonRows.map((r) => ({
    reason: r.cancel_reason ?? '(no reason given)',
    count: Number(r.count),
  }));
  const cancelledCount = reasonBreakdown.reduce((sum, r) => sum + r.count, 0);
  const cancellationRatePct = totalOrders > 0 ? round2((cancelledCount / totalOrders) * 100) : 0;

  return {
    range: { startDate: range.startDate, endDate: range.endDate },
    totalOrders,
    cancelledCount,
    cancellationRatePct,
    reasonBreakdown,
  };
}

// ---------------------------------------------------------------------------
// 7. Inventory consumption (Inventory module's Ingredient/StockMovement
// models - only queried once they exist in server/src/models/index.ts).
// ---------------------------------------------------------------------------

export async function getInventoryConsumption(restaurantId: string, range: ResolvedRange) {
  const rows = await sequelize.query<{
    ingredient_id: string;
    ingredient_name: string;
    unit: string;
    quantity_used: string;
    cost_per_unit: string | null;
  }>(
    `SELECT i.id AS ingredient_id, i.name AS ingredient_name, i.unit, i.cost_per_unit,
            COALESCE(SUM(-sm.quantity), 0) AS quantity_used
     FROM stock_movements sm
     JOIN ingredients i ON i.id = sm.ingredient_id
     WHERE sm.restaurant_id = :restaurantId
       AND sm.type = 'sale_deduction'
       AND sm.created_at >= :start AND sm.created_at <= :end
     GROUP BY i.id, i.name, i.unit, i.cost_per_unit
     ORDER BY quantity_used DESC`,
    { replacements: { restaurantId, start: range.startTs, end: range.endTs }, type: QueryTypes.SELECT },
  );

  const ingredients = rows.map((r) => {
    const quantityUsed = round2(Number(r.quantity_used));
    const costPerUnit = r.cost_per_unit === null ? null : Number(r.cost_per_unit);
    return {
      ingredientId: r.ingredient_id,
      ingredientName: r.ingredient_name,
      unit: r.unit,
      quantityUsed,
      estimatedCost: costPerUnit === null ? null : round2(quantityUsed * costPerUnit),
    };
  });

  return {
    range: { startDate: range.startDate, endDate: range.endDate },
    ingredients,
  };
}

// ---------------------------------------------------------------------------
// 8. Item-wise sales (paginated/searchable - order_items / menu_items)
// ---------------------------------------------------------------------------

async function queryItemWiseSales(
  restaurantId: string,
  range: ResolvedRange,
  search: string | undefined,
  limit: number,
  offset: number,
) {
  const searchPattern = search && search.trim() ? `%${search.trim()}%` : null;
  const rows = await sequelize.query<{
    menu_item_id: string;
    item_name: string;
    quantity_sold: string;
    order_count: string;
    revenue: string;
  }>(
    `SELECT mi.id AS menu_item_id, mi.name AS item_name,
            COALESCE(SUM(oi.quantity), 0) AS quantity_sold,
            COUNT(DISTINCT oi.order_id) AS order_count,
            COALESCE(SUM(oi.line_total), 0) AS revenue
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     JOIN menu_items mi ON mi.id = oi.menu_item_id
     WHERE o.restaurant_id = :restaurantId
       AND o.status != 'cancelled'
       AND o.created_at >= :start AND o.created_at <= :end
       AND (:searchPattern::text IS NULL OR mi.name ILIKE :searchPattern)
     GROUP BY mi.id, mi.name
     ORDER BY revenue DESC
     LIMIT :limit OFFSET :offset`,
    {
      replacements: { restaurantId, start: range.startTs, end: range.endTs, searchPattern, limit, offset },
      type: QueryTypes.SELECT,
    },
  );

  return rows.map((r) => ({
    menuItemId: r.menu_item_id,
    itemName: r.item_name,
    quantitySold: Number(r.quantity_sold),
    orderCount: Number(r.order_count),
    revenue: round2(Number(r.revenue)),
  }));
}

async function countItemWiseSales(restaurantId: string, range: ResolvedRange, search: string | undefined) {
  const searchPattern = search && search.trim() ? `%${search.trim()}%` : null;
  const [row] = await sequelize.query<{ total: string }>(
    `SELECT COUNT(*) AS total FROM (
       SELECT mi.id
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       JOIN menu_items mi ON mi.id = oi.menu_item_id
       WHERE o.restaurant_id = :restaurantId
         AND o.status != 'cancelled'
         AND o.created_at >= :start AND o.created_at <= :end
         AND (:searchPattern::text IS NULL OR mi.name ILIKE :searchPattern)
       GROUP BY mi.id
     ) sub`,
    { replacements: { restaurantId, start: range.startTs, end: range.endTs, searchPattern }, type: QueryTypes.SELECT },
  );
  return Number(row?.total ?? 0);
}

export async function getItemWiseSales(restaurantId: string, range: ResolvedRange, query: ItemWiseSalesQuery) {
  const page = query.page;
  const pageSize = query.pageSize;
  const offset = (page - 1) * pageSize;

  const [items, total] = await Promise.all([
    queryItemWiseSales(restaurantId, range, query.search, pageSize, offset),
    countItemWiseSales(restaurantId, range, query.search),
  ]);

  return {
    range: { startDate: range.startDate, endDate: range.endDate },
    search: query.search && query.search.trim() ? query.search.trim() : null,
    pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    items,
  };
}

// Export cap (not a UI page size) - a sane ceiling so a restaurant with an
// enormous menu/range can't turn a CSV/Excel export into an unbounded query;
// 5000 rows is already far beyond any real restaurant's menu size.
const ITEM_WISE_SALES_EXPORT_CAP = 5000;

/** Every matching item-wise-sales row for the range/search (ignoring the
 * on-screen pagination) - used by both export formats below. */
export async function getItemWiseSalesForExport(restaurantId: string, range: ResolvedRange, search?: string) {
  return queryItemWiseSales(restaurantId, range, search, ITEM_WISE_SALES_EXPORT_CAP, 0);
}

// ---------------------------------------------------------------------------
// CSV export helpers
// ---------------------------------------------------------------------------

function csvEscape(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvEscape).join(','));
  }
  // Trailing CRLF per RFC 4180; also what every spreadsheet app expects.
  return lines.join('\r\n') + '\r\n';
}

export function dailySalesToCsv(report: Awaited<ReturnType<typeof getDailySales>>): string {
  return toCsv(
    ['Date', 'Order Count', 'Revenue'],
    report.breakdown.map((d) => [d.date, d.orderCount, d.revenue]),
  );
}

export function salesByCategoryToCsv(report: Awaited<ReturnType<typeof getSalesByCategory>>): string {
  return toCsv(
    ['Category', 'Quantity Sold', 'Revenue', 'Share %'],
    report.categories.map((c) => [c.categoryName, c.quantity, c.revenue, c.sharePct]),
  );
}

export function itemWiseSalesToCsv(items: Awaited<ReturnType<typeof getItemWiseSalesForExport>>): string {
  return toCsv(
    ['Item', 'Quantity Sold', 'Order Count', 'Revenue'],
    items.map((i) => [i.itemName, i.quantitySold, i.orderCount, i.revenue]),
  );
}

// ---------------------------------------------------------------------------
// Excel export helper
// ---------------------------------------------------------------------------

function excelXmlEscape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Minimal, dependency-free "Excel" export using the SpreadsheetML 2003 XML
 * format - NOT a CSV file renamed to .xls. Excel opens this natively via the
 * `<?mso-application progid="Excel.Sheet"?>` processing instruction, and it
 * preserves numeric cell typing (so a revenue column sums/sorts correctly as
 * soon as it's opened), which a plain CSV can't express. No xlsx/exceljs
 * dependency existed anywhere in this codebase at the time this was written
 * (checked both package.json files and node_modules), so this was built
 * fresh rather than bolted onto a library that isn't installed - if another
 * module adds a real xlsx dependency later, this can be swapped out, but it
 * isn't worth adding a binary-zip-writing dependency just for this feature.
 */
export function toExcelXml(sheetName: string, headers: string[], rows: (string | number)[][]): string {
  const headerRow = `<Row>${headers
    .map((h) => `<Cell><Data ss:Type="String">${excelXmlEscape(h)}</Data></Cell>`)
    .join('')}</Row>`;
  const bodyRows = rows
    .map((row) => {
      const cells = row
        .map((v) =>
          typeof v === 'number' && Number.isFinite(v)
            ? `<Cell><Data ss:Type="Number">${v}</Data></Cell>`
            : `<Cell><Data ss:Type="String">${excelXmlEscape(String(v ?? ''))}</Data></Cell>`,
        )
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('');
  return (
    `<?xml version="1.0"?>\n` +
    `<?mso-application progid="Excel.Sheet"?>\n` +
    `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">` +
    `<Worksheet ss:Name="${excelXmlEscape(sheetName)}"><Table>${headerRow}${bodyRows}</Table></Worksheet>` +
    `</Workbook>`
  );
}

export function itemWiseSalesToExcelXml(items: Awaited<ReturnType<typeof getItemWiseSalesForExport>>): string {
  return toExcelXml(
    'Item-wise sales',
    ['Item', 'Quantity Sold', 'Order Count', 'Revenue'],
    items.map((i) => [i.itemName, i.quantitySold, i.orderCount, i.revenue]),
  );
}
