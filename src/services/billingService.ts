import { Op, Transaction, UniqueConstraintError } from 'sequelize';
import { sequelize, Order, OrderItem, OrderItemAddon, RestaurantTable, TableSession, Invoice, Payment, Refund } from '../models';
import type { GstBreakdownLine } from '../models/Invoice';
import type { PaymentMethod } from '../models/Payment';
import { ApiError } from '../utils/ApiError';
import { setOrderPaymentStatus, emitOrderStatusChanged } from './orderService';
import * as tableService from './tableService';
import { emitInvoiceGenerated, emitPaymentRecorded, emitRefundProcessed } from '../realtime/billingEvents';
import type { GenerateInvoiceInput, RecordPaymentInput, RefundPaymentInput } from '../validation/billingSchemas';

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Orders eligible to be billed: the kitchen/FOH lifecycle must be at least
 * "served" before money changes hands - a `pending`/`preparing` order has no
 * final, stable item list to bill against. This is the single gate used by
 * BOTH invoice generation and payment recording (see each function below). */
const BILLABLE_ORDER_STATUSES = ['served', 'completed'];

const ORDER_ITEMS_INCLUDE = [
  { model: OrderItem, as: 'items' as const, include: [{ model: OrderItemAddon, as: 'addons' as const }] },
];

const ORDER_INCLUDE_FOR_BILLING = [...ORDER_ITEMS_INCLUDE, { model: RestaurantTable, as: 'table' as const }];

// ---------------------------------------------------------------------------
// Invoice/payment number generation (same locked-counter-row pattern as
// orderService's `nextOrderNumber` - see
// server/src/migrations/20261128150001-create-invoice-number-counters.js
// for why this is a dedicated table rather than a generic one).
// ---------------------------------------------------------------------------

async function nextInvoiceNumber(restaurantId: string, transaction: Transaction): Promise<string> {
  await sequelize.query(
    `INSERT INTO invoice_number_counters (restaurant_id, next_number, created_at, updated_at)
     VALUES (:restaurantId, 1, now(), now())
     ON CONFLICT (restaurant_id) DO NOTHING`,
    { replacements: { restaurantId }, transaction },
  );

  const rows = (await sequelize.query(
    'SELECT next_number FROM invoice_number_counters WHERE restaurant_id = :restaurantId FOR UPDATE',
    { replacements: { restaurantId }, transaction },
  )) as [Array<{ next_number: number }>, unknown];

  const current = rows[0][0].next_number;

  await sequelize.query(
    'UPDATE invoice_number_counters SET next_number = :next, updated_at = now() WHERE restaurant_id = :restaurantId',
    { replacements: { restaurantId, next: current + 1 }, transaction },
  );

  return `INV-${String(current).padStart(5, '0')}`;
}

// ---------------------------------------------------------------------------
// GST breakdown
// ---------------------------------------------------------------------------

/**
 * Groups order items by their (already snapshotted, tamper-proof)
 * `gstRateSnapshot` and produces one CGST+SGST+IGST line per distinct rate.
 *
 * LIMITATION (documented, not silently glossed over): this restaurant
 * platform has no restaurant/customer "place of supply" state data yet, so
 * there is no way to tell an intra-state sale (CGST+SGST) from an
 * inter-state one (IGST) in code. Every line is therefore computed as
 * intra-state (CGST == SGST == half the line's tax) and `igstAmount` is
 * always 0. The field exists so the schema doesn't need another migration
 * once branch/customer state data exists to decide this for real.
 */
function computeGstBreakdown(items: OrderItem[]): GstBreakdownLine[] {
  const taxableByRate = new Map<number, number>();
  for (const item of items) {
    const rate = item.gstRateSnapshot;
    taxableByRate.set(rate, round2((taxableByRate.get(rate) ?? 0) + item.lineTotal));
  }

  return Array.from(taxableByRate.entries())
    .sort(([rateA], [rateB]) => rateA - rateB)
    .map(([gstRate, taxableAmount]) => {
      const totalTax = round2(taxableAmount * (gstRate / 100));
      const cgstAmount = round2(totalTax / 2);
      const sgstAmount = round2(totalTax - cgstAmount); // keeps cgst+sgst exactly == totalTax despite rounding
      return { gstRate, taxableAmount, cgstAmount, sgstAmount, igstAmount: 0 };
    });
}

// ---------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------

function serializeOrderSummary(order: Order) {
  const items = (order.get('items') as OrderItem[] | undefined) ?? [];
  const table = order.get('table') as RestaurantTable | undefined;
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    orderType: order.orderType,
    status: order.status,
    paymentStatus: order.paymentStatus,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    table: table ? { id: table.id, tableNumber: table.tableNumber } : undefined,
    subtotal: order.subtotal,
    taxAmount: order.taxAmount,
    discountAmount: order.discountAmount,
    totalAmount: order.totalAmount,
    items: items.map((item) => {
      const addons = (item.get('addons') as OrderItemAddon[] | undefined) ?? [];
      return {
        id: item.id,
        itemNameSnapshot: item.itemNameSnapshot,
        unitPriceSnapshot: item.unitPriceSnapshot,
        gstRateSnapshot: item.gstRateSnapshot,
        quantity: item.quantity,
        variantNameSnapshot: item.variantNameSnapshot,
        variantPriceDeltaSnapshot: item.variantPriceDeltaSnapshot,
        lineTotal: item.lineTotal,
        addons: addons.map((a) => ({
          addonNameSnapshot: a.addonNameSnapshot,
          addonPriceSnapshot: a.addonPriceSnapshot,
        })),
      };
    }),
  };
}

function serializeInvoice(invoice: Invoice, order?: Order | null) {
  return {
    id: invoice.id,
    orderId: invoice.orderId,
    restaurantId: invoice.restaurantId,
    invoiceNumber: invoice.invoiceNumber,
    subtotal: invoice.subtotal,
    taxAmount: invoice.taxAmount,
    discountAmount: invoice.discountAmount,
    discountType: invoice.discountType,
    discountValue: invoice.discountValue,
    totalAmount: invoice.totalAmount,
    gstBreakdown: invoice.gstBreakdown,
    issuedAt: invoice.issuedAt,
    createdAt: invoice.createdAt,
    updatedAt: invoice.updatedAt,
    order: order ? serializeOrderSummary(order) : undefined,
  };
}

function serializePayment(payment: Payment) {
  const refunds = (payment.get('refunds') as Refund[] | undefined) ?? [];
  return {
    id: payment.id,
    orderId: payment.orderId,
    restaurantId: payment.restaurantId,
    amount: payment.amount,
    method: payment.method,
    status: payment.status,
    razorpayOrderId: payment.razorpayOrderId,
    razorpayPaymentId: payment.razorpayPaymentId,
    paidAt: payment.paidAt,
    refundedAmount: payment.refundedAmount,
    recordedByUserId: payment.recordedByUserId,
    refunds: refunds.map(serializeRefund),
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
  };
}

function serializeRefund(refund: Refund) {
  return {
    id: refund.id,
    paymentId: refund.paymentId,
    amount: refund.amount,
    reason: refund.reason,
    authorizedByUserId: refund.authorizedByUserId,
    status: refund.status,
    createdAt: refund.createdAt,
    updatedAt: refund.updatedAt,
  };
}

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------

/**
 * Deliberately does NOT include items/addons here. Postgres rejects
 * `SELECT ... FOR UPDATE` combined with a LEFT OUTER JOIN on the nullable
 * side ("FOR UPDATE cannot be applied to the nullable side of an outer
 * join") - and OrderItem is a hasMany (LEFT JOIN) off Order. `generateInvoice`
 * needs both the row lock (to serialize concurrent invoice generation, same
 * discipline as orderService's own locked lookups) AND the item list, so it
 * locks the bare Order row here and fetches items via a SEPARATE,
 * lock-free, same-transaction query right after - see `generateInvoice`.
 */
async function findOrderForBillingOrThrow(restaurantId: string, orderId: string, transaction?: Transaction, lock = false) {
  const order = await Order.findOne({
    where: { id: orderId, restaurantId },
    transaction,
    lock: lock ? Transaction.LOCK.UPDATE : undefined,
  });
  if (!order) {
    throw ApiError.notFound('Order not found');
  }
  return order;
}

export async function getInvoice(restaurantId: string, orderId: string) {
  const invoice = await Invoice.findOne({ where: { restaurantId, orderId } });
  if (!invoice) {
    throw ApiError.notFound('No invoice has been generated for this order yet.');
  }
  const order = await Order.findOne({ where: { id: orderId, restaurantId }, include: ORDER_INCLUDE_FOR_BILLING });
  return serializeInvoice(invoice, order);
}

/**
 * Generates (or, on a repeat call, simply returns) the invoice for a single
 * `served`/`completed` order. Idempotent by design - the unique constraint
 * on `invoices.order_id` is the final backstop, same double-check-then-
 * unique-constraint-catch discipline as orderService.createOrder's
 * idempotencyKey handling.
 *
 * SCOPE LIMITATION: split-by-item billing (generating an invoice for only a
 * subset of an order's line items, for splitting a table's bill) is OUT of
 * scope for this pass - doing it properly means spinning sub-orders or
 * partial-invoice line tracking, which is a bigger data-model change than
 * this slice has time for. Only whole-order invoicing is supported; this
 * function does not accept an item-subset parameter at all (see
 * validation/billingSchemas.ts's comment on `generateInvoiceSchema`).
 */
export async function generateInvoice(restaurantId: string, orderId: string, input: GenerateInvoiceInput) {
  const existing = await Invoice.findOne({ where: { restaurantId, orderId } });
  if (existing) {
    return getInvoice(restaurantId, orderId);
  }

  let wasCreated = false;

  try {
    await sequelize.transaction(async (transaction) => {
      const order = await findOrderForBillingOrThrow(restaurantId, orderId, transaction, true);

      // Re-check inside the transaction - the real race two simultaneous
      // "generate invoice" clicks would hit.
      const existingInTx = await Invoice.findOne({ where: { restaurantId, orderId }, transaction });
      if (existingInTx) {
        return;
      }

      if (!BILLABLE_ORDER_STATUSES.includes(order.status)) {
        throw ApiError.badRequest(
          `Cannot generate an invoice for an order with status "${order.status}". The order must be served or completed first.`,
        );
      }

      const items = await OrderItem.findAll({
        where: { orderId: order.id },
        include: [{ model: OrderItemAddon, as: 'addons' }],
        transaction,
      });
      const gstBreakdown = computeGstBreakdown(items);
      const taxAmount = round2(gstBreakdown.reduce((sum, l) => sum + l.cgstAmount + l.sgstAmount + l.igstAmount, 0));
      const subtotal = order.subtotal;

      let discountAmount = 0;
      if (input.discountType && input.discountValue !== undefined) {
        const rawDiscount =
          input.discountType === 'percentage' ? round2((subtotal * input.discountValue) / 100) : input.discountValue;
        // Never trust the client beyond "non-negative" (already enforced by
        // Zod) - clamp so a discount can never exceed the order's subtotal,
        // no matter what was sent (the tamper test this is built for: a
        // client claiming e.g. a 90% or a flat 999999 discount).
        discountAmount = round2(Math.min(Math.max(rawDiscount, 0), subtotal));
      }
      const totalAmount = round2(subtotal + taxAmount - discountAmount);

      const invoiceNumber = await nextInvoiceNumber(restaurantId, transaction);

      await Invoice.create(
        {
          orderId: order.id,
          restaurantId,
          invoiceNumber,
          subtotal,
          taxAmount,
          discountAmount,
          discountType: input.discountType ?? null,
          discountValue: input.discountValue ?? null,
          totalAmount,
          gstBreakdown,
          issuedAt: new Date(),
        },
        { transaction },
      );

      // Keep the order's own totals snapshot in sync with what was actually
      // billed, so every other order view (list, KDS, receipts) agrees with
      // the invoice - additive write; orderService's own code paths never
      // set a non-zero discount today. `taxAmount` is also re-synced to the
      // same figure the invoice uses (summed from gstBreakdown) rather than
      // left at orderService's own aggregation - the two compute the same
      // tax via a different summation order and can differ by a rounding
      // cent on multi-item-same-rate carts; keeping a single authoritative
      // value avoids the order and its invoice silently disagreeing.
      order.discountAmount = discountAmount;
      order.taxAmount = taxAmount;
      order.totalAmount = totalAmount;
      await order.save({ transaction });

      wasCreated = true;
    });
  } catch (err) {
    if (!(err instanceof UniqueConstraintError)) {
      throw err;
    }
    // Lost the race to a concurrent identical request - fall through and
    // return the winner's invoice below.
  }

  const full = await getInvoice(restaurantId, orderId);
  if (wasCreated) {
    emitInvoiceGenerated(restaurantId, full);
  }
  return full;
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

export async function listPayments(restaurantId: string, filters: { orderId?: string } = {}) {
  const where: Record<string, unknown> = { restaurantId };
  if (filters.orderId) where.orderId = filters.orderId;

  const payments = await Payment.findAll({
    where,
    include: [{ model: Refund, as: 'refunds' }],
    order: [['createdAt', 'DESC']],
  });
  return payments.map(serializePayment);
}

async function findPaymentOrThrow(restaurantId: string, paymentId: string, transaction?: Transaction, lock = false) {
  const payment = await Payment.findOne({
    where: { id: paymentId, restaurantId },
    include: [{ model: Refund, as: 'refunds' }],
    transaction,
    lock: lock ? Transaction.LOCK.UPDATE : undefined,
  });
  if (!payment) {
    throw ApiError.notFound('Payment not found');
  }
  return payment;
}

export async function getPayment(restaurantId: string, paymentId: string) {
  const payment = await findPaymentOrThrow(restaurantId, paymentId);
  return serializePayment(payment);
}

/**
 * Razorpay integration status (explicit, same discipline as authService's
 * password-reset email stub - never silently fake success):
 *
 * No real Razorpay keys are configured anywhere in this environment. A real
 * integration would (a) create a Razorpay Order server-side, (b) let the
 * client complete Razorpay's checkout, then (c) verify the HMAC-SHA256
 * signature Razorpay posts to a webhook/verify endpoint before ever marking
 * a payment `completed`. None of that exists here - `cash`/`card`/`upi` are
 * staff physically confirming money changed hands (no third-party signature
 * to verify), so they're recorded as `completed` immediately. `online` is
 * left `pending` with no razorpayPaymentId/Signature - this function does
 * NOT fabricate a verified webhook call. Wiring the real webhook (and its
 * signature check) is future work; building a fake "verify" path that
 * flips `online` payments to `completed` without an actual signature would
 * be worse than not supporting it at all.
 */
function resolveInitialPaymentState(method: PaymentMethod): { status: 'completed' | 'pending'; paidAt: Date | null } {
  if (method === 'online') {
    // eslint-disable-next-line no-console
    console.log('[razorpay:stub] Would create a Razorpay order and await webhook-verified payment confirmation. No real keys are configured - leaving this payment "pending".');
    return { status: 'pending', paidAt: null };
  }
  return { status: 'completed', paidAt: new Date() };
}

/**
 * Records a payment against an order (`served`/`completed` only - same gate
 * as invoice generation). Supports partial/split payments: multiple
 * `completed` payments can accumulate against one order, and the order's
 * `paymentStatus` only flips to `paid` once their sum reaches the order's
 * `totalAmount`. A payment that would push the running total past
 * `totalAmount` is rejected outright (no overpayment/change-due handling in
 * this pass).
 */
export async function recordPayment(restaurantId: string, input: RecordPaymentInput, recordedByUserId: string) {
  const created = await sequelize.transaction(async (transaction) => {
    const order = await Order.findOne({
      where: { id: input.orderId, restaurantId },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!order) {
      throw ApiError.notFound('Order not found');
    }
    if (!BILLABLE_ORDER_STATUSES.includes(order.status)) {
      throw ApiError.badRequest(
        `Cannot record a payment for an order with status "${order.status}". The order must be served or completed first.`,
      );
    }
    if (order.paymentStatus === 'paid') {
      throw ApiError.conflict('This order is already fully paid.');
    }

    // The order row is locked FOR UPDATE above, so two concurrent payment
    // attempts against the SAME order serialize on this lock - this read is
    // safe from a lost-update race.
    const existingPayments = (await Payment.findAll({
      where: { orderId: order.id, status: 'completed' },
      transaction,
    })) as Payment[];
    const alreadyPaid = round2(existingPayments.reduce((sum, p) => sum + p.amount, 0));
    const remaining = round2(order.totalAmount - alreadyPaid);

    if (input.amount > remaining + 0.004) {
      // Small epsilon guards against a DECIMAL(10,2) rounding artifact, not
      // against a real overpayment attempt.
      throw ApiError.badRequest(
        `Payment amount (${input.amount}) exceeds the remaining balance (${remaining}) on this order.`,
      );
    }

    const { status, paidAt } = resolveInitialPaymentState(input.method);

    const payment = await Payment.create(
      {
        orderId: order.id,
        restaurantId,
        amount: input.amount,
        method: input.method,
        status,
        paidAt,
        recordedByUserId,
      },
      { transaction },
    );

    if (status === 'completed') {
      const totalPaid = round2(alreadyPaid + input.amount);
      // order.paymentStatus is already known not to be 'paid' here - the
      // early conflict check above throws before this point otherwise.
      if (totalPaid >= order.totalAmount - 0.004) {
        await setOrderPaymentStatus(order, 'paid', transaction);
      }
    }

    return payment.id;
  });

  const payment = await getPayment(restaurantId, created);
  emitPaymentRecorded(restaurantId, payment);
  // The order's paymentStatus may have changed - reuse the orders module's
  // own live-update event rather than inventing a parallel one.
  const order = await Order.findOne({ where: { id: input.orderId, restaurantId } });
  if (order) {
    emitOrderStatusChanged(restaurantId, { id: order.id, paymentStatus: order.paymentStatus });
    if (order.orderType === 'dine_in' && order.tableId && order.tableSessionId) {
      await maybeCloseFullyPaidTableSession(restaurantId, order.tableId, order.tableSessionId);
    }
  }
  return payment;
}

/**
 * A dine-in table can have several orders against the same session (separate
 * rounds, or several participants in a group order) - paying off ANY ONE of
 * them doesn't mean the table is done. Only once every non-cancelled order on
 * the session is paid (or refunded - nothing further owed either way) does
 * the table actually free up, so this re-checks the whole session rather than
 * just the order that was just paid. Runs after the payment transaction has
 * already committed (same pattern as the emits above) - closeSession does its
 * own locking, and losing a race to a concurrent close (another payment
 * finishing the session first, or staff manually closing it) is a no-op, not
 * an error.
 */
async function maybeCloseFullyPaidTableSession(
  restaurantId: string,
  tableId: string,
  tableSessionId: string,
): Promise<void> {
  const session = await TableSession.findOne({ where: { id: tableSessionId, status: 'active' } });
  if (!session) return;

  const sessionOrders = await Order.findAll({
    where: { tableSessionId, status: { [Op.ne]: 'cancelled' } },
  });
  const allSettled =
    sessionOrders.length > 0 && sessionOrders.every((o) => o.paymentStatus === 'paid' || o.paymentStatus === 'refunded');
  if (!allSettled) return;

  try {
    await tableService.closeSession(restaurantId, tableId, tableSessionId);
  } catch (err) {
    if (!(err instanceof ApiError && err.statusCode === 409)) {
      throw err;
    }
  }
}

// ---------------------------------------------------------------------------
// Refunds
// ---------------------------------------------------------------------------

/**
 * Refunds are authorized synchronously by the caller already holding
 * `billing.manage` (checked by the route) - there is no separate approval
 * queue in this pass, so a successful call always produces a `completed`
 * refund (never `pending`). `rejected`/`pending` remain in the schema/enum
 * for a future approval workflow (e.g. requiring a second approver above a
 * threshold) rather than being dead columns.
 */
export async function refundPayment(restaurantId: string, paymentId: string, input: RefundPaymentInput, authorizedByUserId: string) {
  const createdRefundId = await sequelize.transaction(async (transaction) => {
    const payment = await Payment.findOne({
      where: { id: paymentId, restaurantId },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!payment) {
      throw ApiError.notFound('Payment not found');
    }
    if (payment.status !== 'completed') {
      throw ApiError.badRequest(`Only a completed payment can be refunded (this payment is "${payment.status}").`);
    }

    const remaining = round2(payment.amount - payment.refundedAmount);
    if (input.amount > remaining + 0.004) {
      throw ApiError.badRequest(
        `Refund amount (${input.amount}) exceeds the amount actually paid and not yet refunded (${remaining}).`,
      );
    }

    const refund = await Refund.create(
      {
        paymentId: payment.id,
        amount: input.amount,
        reason: input.reason,
        authorizedByUserId,
        status: 'completed',
      },
      { transaction },
    );

    payment.refundedAmount = round2(payment.refundedAmount + input.amount);
    if (payment.refundedAmount >= payment.amount - 0.004) {
      payment.status = 'refunded';
    }
    await payment.save({ transaction });

    // Recompute the order's paymentStatus from ALL of its payments' net
    // (amount - refundedAmount) rather than just this one payment, so a
    // multi-payment order only flips to "refunded" once every payment
    // against it has been fully refunded - a partial refund on one of
    // several payments leaves the order "paid" (the Order.paymentStatus
    // enum has no partial-refund state; see models/Order.ts).
    const order = await Order.findOne({
      where: { id: payment.orderId, restaurantId },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (order) {
      const allPayments = (await Payment.findAll({
        where: { orderId: order.id, status: ['completed', 'refunded'] },
        transaction,
      })) as Payment[];
      const netReceived = round2(allPayments.reduce((sum, p) => sum + (p.amount - p.refundedAmount), 0));
      if (netReceived <= 0.004 && order.paymentStatus === 'paid') {
        await setOrderPaymentStatus(order, 'refunded', transaction);
      }
    }

    return refund.id;
  });

  const payment = await getPayment(restaurantId, paymentId);
  const refund = payment.refunds.find((r) => r.id === createdRefundId)!;
  emitRefundProcessed(restaurantId, refund);
  const order = await Order.findOne({ where: { id: payment.orderId, restaurantId } });
  if (order) {
    emitOrderStatusChanged(restaurantId, { id: order.id, paymentStatus: order.paymentStatus });
  }
  return { refund, payment };
}
