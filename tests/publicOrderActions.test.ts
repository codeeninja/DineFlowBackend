import { randomUUID } from 'crypto';
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { Order } from '../src/models';

const app = createApp();

// ---------------------------------------------------------------------------
// Shared setup helpers - same conventions as orders.test.ts (registerRestaurant
// / createFloor / createTable / createCategory / createMenuItem), plus small
// public-flow-specific helpers for quick-joining a table and placing an order
// through the real, unauthenticated QR-ordering endpoints.
// ---------------------------------------------------------------------------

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
  const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  expect(me.status).toBe(200);
  const restaurantId = me.body.memberships[0].restaurant.id as string;
  return { token, restaurantId };
}

async function createFloor(token: string, restaurantId: string) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/floors`)
    .set('Authorization', `Bearer ${token}`)
    .send({ name: `Floor ${randomUUID()}` });
  expect(res.status).toBe(201);
  return res.body.floor;
}

async function createTable(token: string, restaurantId: string, floorId: string) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/tables`)
    .set('Authorization', `Bearer ${token}`)
    .send({ floorId, tableNumber: `T-${randomUUID()}`, capacity: 4 });
  expect(res.status).toBe(201);
  return res.body.table as { id: string; qrToken: string };
}

async function createCategory(token: string, restaurantId: string) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/categories`)
    .set('Authorization', `Bearer ${token}`)
    .send({ name: `Cat ${randomUUID()}` });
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

async function quickJoin(qrToken: string) {
  const res = await request(app).post(`/api/public/tables/${qrToken}/group/quick`).send({});
  expect(res.status).toBe(201);
  return res.body as { tableSessionId: string; participantToken: string };
}

async function placePublicOrder(
  qrToken: string,
  participantToken: string,
  items: { menuItemId: string; quantity: number }[],
) {
  const res = await request(app)
    .post(`/api/public/tables/${qrToken}/orders`)
    .send({ participantToken, items });
  expect(res.status).toBe(201);
  return res.body.order;
}

async function setupTableWithCategory(label: string) {
  const owner = await registerRestaurant(label);
  const floor = await createFloor(owner.token, owner.restaurantId);
  const table = await createTable(owner.token, owner.restaurantId, floor.id);
  const category = await createCategory(owner.token, owner.restaurantId);
  return { owner, table, category };
}

async function backdateOrder(orderId: string, minutesAgo: number) {
  await Order.update(
    { createdAt: new Date(Date.now() - minutesAgo * 60 * 1000) },
    { where: { id: orderId }, silent: true },
  );
}

// ---------------------------------------------------------------------------
// Feature 1: post-serve feedback
// ---------------------------------------------------------------------------

describe('Public feedback: POST /api/public/orders/:orderId/feedback', () => {
  it('rejects feedback before the order has been served', async () => {
    const { owner, table, category } = await setupTableWithCategory('FeedbackGate');
    const item = await createMenuItem(owner.token, owner.restaurantId, category.id);
    const { participantToken } = await quickJoin(table.qrToken);
    const order = await placePublicOrder(table.qrToken, participantToken, [{ menuItemId: item.id, quantity: 1 }]);

    const res = await request(app).post(`/api/public/orders/${order.id}/feedback`).send({ rating: 5 });
    expect(res.status).toBe(400);
  });

  it('rejects an out-of-range rating', async () => {
    const { owner, table, category } = await setupTableWithCategory('FeedbackValidation');
    const item = await createMenuItem(owner.token, owner.restaurantId, category.id);
    const { participantToken } = await quickJoin(table.qrToken);
    const order = await placePublicOrder(table.qrToken, participantToken, [{ menuItemId: item.id, quantity: 1 }]);
    await Order.update({ status: 'served' }, { where: { id: order.id } });

    const res = await request(app).post(`/api/public/orders/${order.id}/feedback`).send({ rating: 6 });
    expect(res.status).toBe(400);
  });

  it('is idempotent: a second submission returns the SAME feedback row instead of creating a duplicate', async () => {
    const { owner, table, category } = await setupTableWithCategory('FeedbackIdempotency');
    const item = await createMenuItem(owner.token, owner.restaurantId, category.id);
    const { participantToken } = await quickJoin(table.qrToken);
    const order = await placePublicOrder(table.qrToken, participantToken, [{ menuItemId: item.id, quantity: 1 }]);
    await Order.update({ status: 'served' }, { where: { id: order.id } });

    const first = await request(app)
      .post(`/api/public/orders/${order.id}/feedback`)
      .send({ rating: 4, comment: 'Great food' });
    expect(first.status).toBe(200);
    expect(first.body.feedback.rating).toBe(4);
    expect(first.body.feedback.orderId).toBe(order.id);

    const second = await request(app)
      .post(`/api/public/orders/${order.id}/feedback`)
      .send({ rating: 1, comment: 'changed my mind' });
    expect(second.status).toBe(200);
    // Same row - the SECOND call's rating/comment never got applied, the
    // first submission wins and no duplicate was created.
    expect(second.body.feedback.id).toBe(first.body.feedback.id);
    expect(second.body.feedback.rating).toBe(4);
  });

  it('also accepts feedback for a "completed" order', async () => {
    const { owner, table, category } = await setupTableWithCategory('FeedbackCompleted');
    const item = await createMenuItem(owner.token, owner.restaurantId, category.id);
    const { participantToken } = await quickJoin(table.qrToken);
    const order = await placePublicOrder(table.qrToken, participantToken, [{ menuItemId: item.id, quantity: 1 }]);
    await Order.update({ status: 'completed' }, { where: { id: order.id } });

    const res = await request(app).post(`/api/public/orders/${order.id}/feedback`).send({ rating: 3 });
    expect(res.status).toBe(200);
    expect(res.body.feedback.rating).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Feature 2: live kitchen-queue ETA
// ---------------------------------------------------------------------------

describe('Public ETA: etaMinutes on the session-orders list', () => {
  it('computes ETA_BASE_MINUTES + ordersAhead * ETA_PER_QUEUED_ORDER_MINUTES, counting only accepted/preparing orders placed earlier', async () => {
    const { owner, table, category } = await setupTableWithCategory('EtaQueueCount');
    const item = await createMenuItem(owner.token, owner.restaurantId, category.id);
    const { participantToken } = await quickJoin(table.qrToken);

    // Placed first - becomes "accepted" (counts).
    const orderA = await placePublicOrder(table.qrToken, participantToken, [{ menuItemId: item.id, quantity: 1 }]);
    // Placed second - becomes "preparing" (counts).
    const orderB = await placePublicOrder(table.qrToken, participantToken, [{ menuItemId: item.id, quantity: 1 }]);
    // Placed third - left "pending" (does NOT count - not yet in the active kitchen queue).
    await placePublicOrder(table.qrToken, participantToken, [{ menuItemId: item.id, quantity: 1 }]);
    // Placed last - this is the order whose ETA we check.
    const target = await placePublicOrder(table.qrToken, participantToken, [{ menuItemId: item.id, quantity: 1 }]);

    await Order.update({ status: 'accepted' }, { where: { id: orderA.id } });
    await Order.update({ status: 'preparing' }, { where: { id: orderB.id } });

    const res = await request(app)
      .get(`/api/public/tables/${table.qrToken}/group/orders`)
      .query({ participantToken });
    expect(res.status).toBe(200);

    const targetOut = res.body.orders.find((o: { id: string }) => o.id === target.id);
    expect(targetOut).toBeDefined();
    // 2 orders ahead (orderA + orderB) - the still-pending one doesn't count.
    expect(targetOut.etaMinutes).toBe(8 + 2 * 5);
  });

  it('caps etaMinutes at ETA_MAX_MINUTES', async () => {
    const { owner, table, category } = await setupTableWithCategory('EtaCap');
    const item = await createMenuItem(owner.token, owner.restaurantId, category.id);
    const { participantToken } = await quickJoin(table.qrToken);

    // 10 orders ahead would be 8 + 50 = 58, which must be capped at 45.
    for (let i = 0; i < 10; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const o = await placePublicOrder(table.qrToken, participantToken, [{ menuItemId: item.id, quantity: 1 }]);
      // eslint-disable-next-line no-await-in-loop
      await Order.update({ status: 'preparing' }, { where: { id: o.id } });
    }
    const target = await placePublicOrder(table.qrToken, participantToken, [{ menuItemId: item.id, quantity: 1 }]);

    const res = await request(app)
      .get(`/api/public/tables/${table.qrToken}/group/orders`)
      .query({ participantToken });
    expect(res.status).toBe(200);
    const targetOut = res.body.orders.find((o: { id: string }) => o.id === target.id);
    expect(targetOut.etaMinutes).toBe(45);
  });

  it('omits etaMinutes (null) once the order is past preparing', async () => {
    const { owner, table, category } = await setupTableWithCategory('EtaOmitted');
    const item = await createMenuItem(owner.token, owner.restaurantId, category.id);
    const { participantToken } = await quickJoin(table.qrToken);
    const order = await placePublicOrder(table.qrToken, participantToken, [{ menuItemId: item.id, quantity: 1 }]);

    for (const status of ['ready', 'served', 'completed']) {
      // eslint-disable-next-line no-await-in-loop
      await Order.update({ status }, { where: { id: order.id } });
      // eslint-disable-next-line no-await-in-loop
      const res = await request(app).get(`/api/public/orders/${order.id}`);
      expect(res.status).toBe(200);
      expect(res.body.order.etaMinutes).toBeNull();
    }
  });
});

// ---------------------------------------------------------------------------
// Feature 3: grace-window cancel / remove-item
// ---------------------------------------------------------------------------

describe('Public grace-window actions: remove-item and cancel', () => {
  it('removing a non-last item recomputes totals correctly against a multi-GST-rate-group cart', async () => {
    const { owner, table, category } = await setupTableWithCategory('GraceMultiGst');
    const itemA = await createMenuItem(owner.token, owner.restaurantId, category.id, { basePrice: 100, gstRate: 5 });
    const itemB = await createMenuItem(owner.token, owner.restaurantId, category.id, { basePrice: 50, gstRate: 12 });
    const { participantToken } = await quickJoin(table.qrToken);

    const order = await placePublicOrder(table.qrToken, participantToken, [
      { menuItemId: itemA.id, quantity: 2 }, // lineTotal 200, tax 10 (5%)
      { menuItemId: itemB.id, quantity: 1 }, // lineTotal 50, tax 6 (12%)
    ]);
    expect(order.subtotal).toBe(250);
    expect(order.taxAmount).toBe(16);
    expect(order.totalAmount).toBe(266);

    const itemBLine = order.items.find((i: { menuItemId: string }) => i.menuItemId === itemB.id);

    const res = await request(app).delete(`/api/public/orders/${order.id}/items/${itemBLine.id}`);
    expect(res.status).toBe(200);
    expect(res.body.cancelled).toBe(false);
    expect(res.body.order.items).toHaveLength(1);
    expect(res.body.order.subtotal).toBe(200);
    expect(res.body.order.taxAmount).toBe(10);
    expect(res.body.order.totalAmount).toBe(210);
    expect(res.body.order.status).toBe('pending');
  });

  it('removing the LAST remaining item cancels the whole order instead of leaving a zero-item order', async () => {
    const { owner, table, category } = await setupTableWithCategory('GraceLastItem');
    const item = await createMenuItem(owner.token, owner.restaurantId, category.id);
    const { participantToken } = await quickJoin(table.qrToken);
    const order = await placePublicOrder(table.qrToken, participantToken, [{ menuItemId: item.id, quantity: 1 }]);

    const res = await request(app).delete(`/api/public/orders/${order.id}/items/${order.items[0].id}`);
    expect(res.status).toBe(200);
    expect(res.body.cancelled).toBe(true);
    expect(res.body.order.status).toBe('cancelled');
    expect(res.body.order.cancelReason).toMatch(/last item/i);
  });

  it('cancels a whole pending order outright', async () => {
    const { owner, table, category } = await setupTableWithCategory('GraceCancelWhole');
    const item = await createMenuItem(owner.token, owner.restaurantId, category.id);
    const { participantToken } = await quickJoin(table.qrToken);
    const order = await placePublicOrder(table.qrToken, participantToken, [{ menuItemId: item.id, quantity: 2 }]);

    const res = await request(app).post(`/api/public/orders/${order.id}/cancel`);
    expect(res.status).toBe(200);
    expect(res.body.order.status).toBe('cancelled');
    expect(res.body.order.cancelReason).toBe('Cancelled by customer');
  });

  it('rejects both actions once the grace window has passed', async () => {
    const { owner, table, category } = await setupTableWithCategory('GraceExpired');
    const item = await createMenuItem(owner.token, owner.restaurantId, category.id);
    const { participantToken } = await quickJoin(table.qrToken);
    const order = await placePublicOrder(table.qrToken, participantToken, [{ menuItemId: item.id, quantity: 1 }]);

    await backdateOrder(order.id, 10); // 10 minutes ago > GRACE_WINDOW_MINUTES (3)

    const cancelRes = await request(app).post(`/api/public/orders/${order.id}/cancel`);
    expect(cancelRes.status).toBe(409);

    const removeRes = await request(app).delete(`/api/public/orders/${order.id}/items/${order.items[0].id}`);
    expect(removeRes.status).toBe(409);
  });

  it('rejects both actions once the order is no longer pending', async () => {
    const { owner, table, category } = await setupTableWithCategory('GraceNotPending');
    const item = await createMenuItem(owner.token, owner.restaurantId, category.id);
    const { participantToken } = await quickJoin(table.qrToken);
    const order = await placePublicOrder(table.qrToken, participantToken, [{ menuItemId: item.id, quantity: 1 }]);

    await Order.update({ status: 'accepted' }, { where: { id: order.id } });

    const cancelRes = await request(app).post(`/api/public/orders/${order.id}/cancel`);
    expect(cancelRes.status).toBe(409);

    const removeRes = await request(app).delete(`/api/public/orders/${order.id}/items/${order.items[0].id}`);
    expect(removeRes.status).toBe(409);
  });
});
