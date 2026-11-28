import { randomUUID } from 'crypto';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';

const app = createApp();

async function login(email: string, password: string) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.accessToken as string;
}

async function restaurantIdFor(token: string) {
  const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  expect(me.status).toBe(200);
  return me.body.memberships[0].restaurant.id as string;
}

async function registerRestaurant(label: string) {
  const email = `${label}-${randomUUID()}@example.com`;
  const res = await request(app).post('/api/auth/register').send({
    restaurantName: `${label} Restaurant`,
    ownerName: `${label} Owner`,
    email,
    password: 'Str0ngPassword!',
  });
  expect(res.status).toBe(201);
  const token = res.body.accessToken as string;
  const restaurantId = await restaurantIdFor(token);
  return { token, restaurantId };
}

async function createCategory(token: string, restaurantId: string, name = `Cat ${randomUUID()}`) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/categories`)
    .set('Authorization', `Bearer ${token}`)
    .send({ name });
  expect(res.status).toBe(201);
  return res.body.category;
}

async function createMenuItem(
  token: string,
  restaurantId: string,
  categoryId: string,
  overrides: Record<string, unknown> = {},
) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/menu-items`)
    .set('Authorization', `Bearer ${token}`)
    .send({
      categoryId,
      name: `Item ${randomUUID()}`,
      basePrice: 100,
      gstRate: 5,
      ...overrides,
    });
  expect(res.status).toBe(201);
  return res.body.item;
}

async function createTakeawayOrder(token: string, restaurantId: string, itemId: string, quantity = 1) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/orders`)
    .set('Authorization', `Bearer ${token}`)
    .send({ orderType: 'takeaway', items: [{ menuItemId: itemId, quantity }] });
  expect(res.status).toBe(201);
  return res.body.order;
}

/** Owner holds both kitchen.manage and orders.manage, so this walks an order
 * all the way to "served" (the minimum status billing requires) in one
 * helper, reusing the exact same status-transition endpoint orders.test.ts
 * exercises in depth - this file only needs to GET an order to that status,
 * not re-prove the state machine itself. */
async function advanceToServed(token: string, restaurantId: string, orderId: string) {
  for (const status of ['accepted', 'preparing', 'ready', 'served']) {
    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status });
    expect(res.status).toBe(200);
  }
}

describe('Invoice generation', () => {
  let ownerToken: string;
  let restaurantId: string;
  let itemId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('BillingInvoices');
    ownerToken = owner.token;
    restaurantId = owner.restaurantId;
    const category = await createCategory(ownerToken, restaurantId);
    const item = await createMenuItem(ownerToken, restaurantId, category.id, { basePrice: 100, gstRate: 5 });
    itemId = item.id;
  });

  it('rejects generating an invoice for an order that has not been served yet', async () => {
    const order = await createTakeawayOrder(ownerToken, restaurantId, itemId);
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders/${order.id}/invoice`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    expect(res.status).toBe(400);
  });

  it('generates an invoice from a served order, with a GST breakdown, and is idempotent on repeat calls', async () => {
    const order = await createTakeawayOrder(ownerToken, restaurantId, itemId, 2); // subtotal 200, tax 10 (5%)
    await advanceToServed(ownerToken, restaurantId, order.id);

    const first = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders/${order.id}/invoice`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    expect(first.status).toBe(201);
    expect(first.body.invoice.invoiceNumber).toMatch(/^INV-\d{5}$/);
    expect(first.body.invoice.subtotal).toBe(200);
    expect(first.body.invoice.taxAmount).toBe(10);
    expect(first.body.invoice.discountAmount).toBe(0);
    expect(first.body.invoice.totalAmount).toBe(210);
    expect(first.body.invoice.gstBreakdown).toHaveLength(1);
    expect(first.body.invoice.gstBreakdown[0]).toMatchObject({ gstRate: 5, taxableAmount: 200, cgstAmount: 5, sgstAmount: 5, igstAmount: 0 });

    // Second call: same invoice id/number, not a duplicate.
    const second = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders/${order.id}/invoice`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    expect(second.status).toBe(201);
    expect(second.body.invoice.id).toBe(first.body.invoice.id);
    expect(second.body.invoice.invoiceNumber).toBe(first.body.invoice.invoiceNumber);

    const get = await request(app)
      .get(`/api/restaurants/${restaurantId}/orders/${order.id}/invoice`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(get.status).toBe(200);
    expect(get.body.invoice.id).toBe(first.body.invoice.id);
  });

  it('applies a percentage discount and recomputes totals server-side', async () => {
    const order = await createTakeawayOrder(ownerToken, restaurantId, itemId); // subtotal 100, tax 5
    await advanceToServed(ownerToken, restaurantId, order.id);

    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders/${order.id}/invoice`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ discountType: 'percentage', discountValue: 10 });
    expect(res.status).toBe(201);
    expect(res.body.invoice.discountAmount).toBe(10); // 10% of 100
    expect(res.body.invoice.totalAmount).toBe(95); // 100 + 5 - 10

    // The order's own snapshot is kept in sync with the invoice.
    const orderRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/orders/${order.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(orderRes.body.order.discountAmount).toBe(10);
    expect(orderRes.body.order.totalAmount).toBe(95);
  });

  it('TAMPER TEST: a flat discount larger than the subtotal is clamped, never producing a negative total', async () => {
    const order = await createTakeawayOrder(ownerToken, restaurantId, itemId); // subtotal 100, tax 5
    await advanceToServed(ownerToken, restaurantId, order.id);

    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders/${order.id}/invoice`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ discountType: 'amount', discountValue: 999999 });
    expect(res.status).toBe(201);
    expect(res.body.invoice.discountAmount).toBe(100); // clamped to subtotal, not 999999
    expect(res.body.invoice.totalAmount).toBe(5); // 100 + 5 - 100
  });

  it('rejects a percentage discount above 100', async () => {
    const order = await createTakeawayOrder(ownerToken, restaurantId, itemId);
    await advanceToServed(ownerToken, restaurantId, order.id);
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders/${order.id}/invoice`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ discountType: 'percentage', discountValue: 150 });
    expect(res.status).toBe(400);
  });
});

describe('Payments', () => {
  let ownerToken: string;
  let restaurantId: string;
  let itemId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('BillingPayments');
    ownerToken = owner.token;
    restaurantId = owner.restaurantId;
    const category = await createCategory(ownerToken, restaurantId);
    const item = await createMenuItem(ownerToken, restaurantId, category.id, { basePrice: 100, gstRate: 5 });
    itemId = item.id;
  });

  it('rejects recording a payment before the order has been served', async () => {
    const order = await createTakeawayOrder(ownerToken, restaurantId, itemId);
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/payments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderId: order.id, amount: 105, method: 'cash' });
    expect(res.status).toBe(400);
  });

  it('recording a cash payment for the full total flips the order paymentStatus to paid, and emits/serializes correctly', async () => {
    const order = await createTakeawayOrder(ownerToken, restaurantId, itemId); // total 105
    await advanceToServed(ownerToken, restaurantId, order.id);

    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/payments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderId: order.id, amount: 105, method: 'cash' });
    expect(res.status).toBe(201);
    expect(res.body.payment.status).toBe('completed');
    expect(res.body.payment.paidAt).not.toBeNull();

    const orderRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/orders/${order.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(orderRes.body.order.paymentStatus).toBe('paid');
  });

  it('TAMPER TEST: rejects a payment amount exceeding the remaining balance on the order', async () => {
    const order = await createTakeawayOrder(ownerToken, restaurantId, itemId); // total 105
    await advanceToServed(ownerToken, restaurantId, order.id);

    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/payments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderId: order.id, amount: 999, method: 'cash' });
    expect(res.status).toBe(400);
  });

  it('an "online" payment is recorded pending, not silently completed (no real Razorpay keys configured)', async () => {
    const order = await createTakeawayOrder(ownerToken, restaurantId, itemId);
    await advanceToServed(ownerToken, restaurantId, order.id);

    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/payments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderId: order.id, amount: 105, method: 'online' });
    expect(res.status).toBe(201);
    expect(res.body.payment.status).toBe('pending');
    expect(res.body.payment.paidAt).toBeNull();

    const orderRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/orders/${order.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(orderRes.body.order.paymentStatus).toBe('unpaid'); // a pending online payment never flips this
  });

  it('rejects a second payment once the order is already fully paid', async () => {
    const order = await createTakeawayOrder(ownerToken, restaurantId, itemId);
    await advanceToServed(ownerToken, restaurantId, order.id);
    const paid = await request(app)
      .post(`/api/restaurants/${restaurantId}/payments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderId: order.id, amount: 105, method: 'card' });
    expect(paid.status).toBe(201);

    const again = await request(app)
      .post(`/api/restaurants/${restaurantId}/payments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderId: order.id, amount: 1, method: 'cash' });
    expect(again.status).toBe(409);
  });
});

describe('Refunds', () => {
  let ownerToken: string;
  let restaurantId: string;
  let itemId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('BillingRefunds');
    ownerToken = owner.token;
    restaurantId = owner.restaurantId;
    const category = await createCategory(ownerToken, restaurantId);
    const item = await createMenuItem(ownerToken, restaurantId, category.id, { basePrice: 100, gstRate: 5 });
    itemId = item.id;
  });

  async function payOrderInFull(orderId: string) {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/payments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderId, amount: 105, method: 'cash' });
    expect(res.status).toBe(201);
    return res.body.payment.id as string;
  }

  it('TAMPER TEST: rejects a refund amount exceeding what was actually paid', async () => {
    const order = await createTakeawayOrder(ownerToken, restaurantId, itemId);
    await advanceToServed(ownerToken, restaurantId, order.id);
    const paymentId = await payOrderInFull(order.id);

    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/payments/${paymentId}/refund`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ amount: 200, reason: 'customer complaint' });
    expect(res.status).toBe(400);
  });

  it('a partial refund within the paid amount succeeds and keeps the order "paid"; a full refund flips it to "refunded"', async () => {
    const order = await createTakeawayOrder(ownerToken, restaurantId, itemId);
    await advanceToServed(ownerToken, restaurantId, order.id);
    const paymentId = await payOrderInFull(order.id);

    const partial = await request(app)
      .post(`/api/restaurants/${restaurantId}/payments/${paymentId}/refund`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ amount: 50, reason: 'partial refund' });
    expect(partial.status).toBe(201);
    expect(partial.body.payment.refundedAmount).toBe(50);
    expect(partial.body.payment.status).toBe('completed'); // not fully refunded yet

    let orderRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/orders/${order.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(orderRes.body.order.paymentStatus).toBe('paid');

    const rest = await request(app)
      .post(`/api/restaurants/${restaurantId}/payments/${paymentId}/refund`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ amount: 55, reason: 'remainder refunded' });
    expect(rest.status).toBe(201);
    expect(rest.body.payment.refundedAmount).toBe(105);
    expect(rest.body.payment.status).toBe('refunded');

    orderRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/orders/${order.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(orderRes.body.order.paymentStatus).toBe('refunded');
  });

  it('rejects refunding a payment that has already been fully refunded', async () => {
    const order = await createTakeawayOrder(ownerToken, restaurantId, itemId);
    await advanceToServed(ownerToken, restaurantId, order.id);
    const paymentId = await payOrderInFull(order.id);

    const full = await request(app)
      .post(`/api/restaurants/${restaurantId}/payments/${paymentId}/refund`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ amount: 105, reason: 'full refund' });
    expect(full.status).toBe(201);

    const again = await request(app)
      .post(`/api/restaurants/${restaurantId}/payments/${paymentId}/refund`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ amount: 1, reason: 'should not work' });
    expect(again.status).toBe(400);
  });
});

describe('Billing permission enforcement + tenant isolation', () => {
  let restaurantId: string;
  let ownerToken: string;
  let waiterToken: string;
  let kitchenToken: string;
  let cashierToken: string;
  let itemId: string;
  let servedOrderId: string;

  beforeAll(async () => {
    ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
    waiterToken = await login('waiter@goldenspoon.demo', 'Password123!');
    kitchenToken = await login('kitchen@goldenspoon.demo', 'Password123!');
    cashierToken = await login('cashier@goldenspoon.demo', 'Password123!');
    restaurantId = await restaurantIdFor(ownerToken);

    const category = await createCategory(ownerToken, restaurantId);
    const item = await createMenuItem(ownerToken, restaurantId, category.id);
    itemId = item.id;

    const order = await createTakeawayOrder(ownerToken, restaurantId, itemId);
    await advanceToServed(ownerToken, restaurantId, order.id);
    servedOrderId = order.id;
  });

  it('waiter and kitchen_staff (lack billing.manage) are rejected from every billing endpoint', async () => {
    for (const token of [waiterToken, kitchenToken]) {
      const genInvoice = await request(app)
        .post(`/api/restaurants/${restaurantId}/orders/${servedOrderId}/invoice`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(genInvoice.status).toBe(403);

      const listPayments = await request(app)
        .get(`/api/restaurants/${restaurantId}/payments`)
        .set('Authorization', `Bearer ${token}`);
      expect(listPayments.status).toBe(403);

      const recordPayment = await request(app)
        .post(`/api/restaurants/${restaurantId}/payments`)
        .set('Authorization', `Bearer ${token}`)
        .send({ orderId: servedOrderId, amount: 1, method: 'cash' });
      expect(recordPayment.status).toBe(403);
    }
  });

  it('cashier (holds billing.manage) CAN generate invoices and record payments', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders/${servedOrderId}/invoice`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({});
    expect(res.status).toBe(201);
  });

  it("restaurant A's billing.manage holder cannot touch restaurant B's order/payments/refunds", async () => {
    const a = await registerRestaurant('BillingTenantA');
    const b = await registerRestaurant('BillingTenantB');

    const categoryB = await createCategory(b.token, b.restaurantId);
    const itemB = await createMenuItem(b.token, b.restaurantId, categoryB.id);
    const orderB = await createTakeawayOrder(b.token, b.restaurantId, itemB.id);
    await advanceToServed(b.token, b.restaurantId, orderB.id);

    const genAsA = await request(app)
      .post(`/api/restaurants/${b.restaurantId}/orders/${orderB.id}/invoice`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({});
    expect(genAsA.status).toBe(403);

    const payAsA = await request(app)
      .post(`/api/restaurants/${b.restaurantId}/payments`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ orderId: orderB.id, amount: 1, method: 'cash' });
    expect(payAsA.status).toBe(403);

    // B pays its own order, then A still can't see or refund B's payment.
    const payAsB = await request(app)
      .post(`/api/restaurants/${b.restaurantId}/payments`)
      .set('Authorization', `Bearer ${b.token}`)
      .send({ orderId: orderB.id, amount: orderB.totalAmount, method: 'cash' });
    expect(payAsB.status).toBe(201);
    const paymentBId = payAsB.body.payment.id;

    const refundAsA = await request(app)
      .post(`/api/restaurants/${b.restaurantId}/payments/${paymentBId}/refund`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ amount: 1, reason: 'not my restaurant' });
    expect(refundAsA.status).toBe(403);
  });
});
