import { randomUUID } from 'crypto';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { OtpVerification } from '../src/models';
import { hashOpaqueToken } from '../src/utils/tokens';

const app = createApp();

// Unique-per-call phone numbers for the group-ordering OTP flow - distinct
// participants (and distinct resend/attempt windows) need distinct phone
// numbers, since OTP requests are scoped per (table, phone, purpose).
let phoneCounter = 9000000000;
function nextPhone(): string {
  phoneCounter += 1;
  return `+91${phoneCounter}`;
}

/**
 * Simulates "receiving the OTP SMS" the same way passwordReset.test.ts
 * simulates receiving the reset email: the raw code is one-way hashed in
 * the DB and can't be read back, so the test mints its own known code and
 * overwrites the stored hash directly - proving the real
 * hash-and-compare check works, with no debug backdoor in the service.
 */
async function plantKnownOtpCode(otpRequestId: string, code: string): Promise<void> {
  const row = await OtpVerification.findByPk(otpRequestId);
  if (!row) throw new Error(`No OtpVerification row for id ${otpRequestId}`);
  row.codeHash = hashOpaqueToken(code);
  await row.save();
}

async function createGroupOwner(qrToken: string, name = 'Asha', phone = nextPhone()) {
  const start = await request(app).post(`/api/public/tables/${qrToken}/group/create`).send({ name, phone });
  expect(start.status).toBe(201);
  const otpRequestId = start.body.otpRequestId as string;
  const code = '111222';
  await plantKnownOtpCode(otpRequestId, code);

  const verify = await request(app)
    .post(`/api/public/tables/${qrToken}/group/verify`)
    .send({ otpRequestId, code });
  expect(verify.status).toBe(200);
  return verify.body as {
    tableSessionId: string;
    groupCode: string;
    participantToken: string;
    participant: { id: string; name: string; isGroupOwner: boolean };
  };
}

async function joinGroup(qrToken: string, name: string, phone = nextPhone(), groupCode?: string) {
  const start = await request(app)
    .post(`/api/public/tables/${qrToken}/group/join`)
    .send({ name, phone, groupCode });
  expect(start.status).toBe(201);
  const otpRequestId = start.body.otpRequestId as string;
  const code = '333444';
  await plantKnownOtpCode(otpRequestId, code);

  const verify = await request(app)
    .post(`/api/public/tables/${qrToken}/group/verify-join`)
    .send({ otpRequestId, code });
  expect(verify.status).toBe(200);
  return verify.body as {
    tableSessionId: string;
    groupCode: string;
    participantToken: string;
    participant: { id: string; name: string; isGroupOwner: boolean };
  };
}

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

async function createFloor(token: string, restaurantId: string, name = `Floor ${randomUUID()}`) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/floors`)
    .set('Authorization', `Bearer ${token}`)
    .send({ name });
  expect(res.status).toBe(201);
  return res.body.floor;
}

async function createTable(token: string, restaurantId: string, floorId: string, tableNumber = `T-${randomUUID()}`, capacity = 4) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/tables`)
    .set('Authorization', `Bearer ${token}`)
    .send({ floorId, tableNumber, capacity });
  expect(res.status).toBe(201);
  return res.body.table;
}

async function openSession(token: string, restaurantId: string, tableId: string) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/tables/${tableId}/sessions`)
    .set('Authorization', `Bearer ${token}`)
    .send();
  expect(res.status).toBe(201);
  return res.body.session;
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

async function addVariant(token: string, restaurantId: string, itemId: string, name: string, priceDelta: number) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/menu-items/${itemId}/variants`)
    .set('Authorization', `Bearer ${token}`)
    .send({ name, priceDelta });
  expect(res.status).toBe(201);
  return res.body.variant;
}

async function addAddon(token: string, restaurantId: string, itemId: string, name: string, price: number) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/menu-items/${itemId}/addons`)
    .set('Authorization', `Bearer ${token}`)
    .send({ name, price });
  expect(res.status).toBe(201);
  return res.body.addon;
}

describe('Staff order creation: server-side pricing/tax snapshotting', () => {
  let ownerToken: string;
  let restaurantId: string;
  let tableId: string;
  let sessionId: string;
  let itemId: string;
  let variantId: string;
  let addonId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('OrdersPricing');
    ownerToken = owner.token;
    restaurantId = owner.restaurantId;

    const floor = await createFloor(ownerToken, restaurantId);
    const table = await createTable(ownerToken, restaurantId, floor.id);
    tableId = table.id;
    const session = await openSession(ownerToken, restaurantId, tableId);
    sessionId = session.id;

    const category = await createCategory(ownerToken, restaurantId);
    const item = await createMenuItem(ownerToken, restaurantId, category.id, { basePrice: 100, gstRate: 5 });
    itemId = item.id;
    const variant = await addVariant(ownerToken, restaurantId, itemId, 'Large', 20);
    variantId = variant.id;
    const addon = await addAddon(ownerToken, restaurantId, itemId, 'Extra Cheese', 15);
    addonId = addon.id;
  });

  it('TAMPER TEST: ignores client-supplied price/name and computes totals from the real, live menu data', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderType: 'dine_in',
        tableSessionId: sessionId,
        items: [
          {
            menuItemId: itemId,
            variantId,
            quantity: 2,
            addons: [{ addonId }],
            // Tamper attempt: none of these should ever be honored.
            name: 'HACKED FREE ITEM',
            unitPriceSnapshot: 0.01,
            gstRateSnapshot: 0,
            lineTotal: 0.02,
          },
        ],
      });

    expect(res.status).toBe(201);
    const order = res.body.order;

    // perUnit = 100 (base) + 20 (variant) + 15 (addon) = 135; x2 qty = 270
    expect(order.subtotal).toBe(270);
    expect(order.taxAmount).toBe(13.5); // 270 * 5%
    expect(order.totalAmount).toBe(283.5);
    expect(order.status).toBe('pending');
    expect(order.paymentStatus).toBe('unpaid');
    expect(order.orderNumber).toMatch(/^ORD-\d{5}$/);

    const line = order.items[0];
    expect(line.itemNameSnapshot).not.toBe('HACKED FREE ITEM');
    expect(line.unitPriceSnapshot).toBe(100);
    expect(line.gstRateSnapshot).toBe(5);
    expect(line.variantNameSnapshot).toBe('Large');
    expect(line.variantPriceDeltaSnapshot).toBe(20);
    expect(line.lineTotal).toBe(270);
    expect(line.addons[0].addonNameSnapshot).toBe('Extra Cheese');
    expect(line.addons[0].addonPriceSnapshot).toBe(15);
    expect(line.kitchenStatus).toBe('new');
  });

  it('rejects an order for a menu item that is not currently available', async () => {
    const category = await createCategory(ownerToken, restaurantId);
    const item = await createMenuItem(ownerToken, restaurantId, category.id);
    await request(app)
      .patch(`/api/restaurants/${restaurantId}/menu-items/${item.id}/availability`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ isAvailable: false });

    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderType: 'dine_in',
        tableSessionId: sessionId,
        items: [{ menuItemId: item.id, quantity: 1 }],
      });
    expect(res.status).toBe(400);
  });

  it('rejects a menuItemId that does not belong to this restaurant (tenant isolation on menu items)', async () => {
    const other = await registerRestaurant('OrdersOtherTenantMenu');
    const otherCategory = await createCategory(other.token, other.restaurantId);
    const otherItem = await createMenuItem(other.token, other.restaurantId, otherCategory.id);

    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderType: 'dine_in',
        tableSessionId: sessionId,
        items: [{ menuItemId: otherItem.id, quantity: 1 }],
      });
    expect(res.status).toBe(400);
  });

  it('requires an active tableSessionId for dine_in orders', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderType: 'dine_in', items: [{ menuItemId: itemId, quantity: 1 }] });
    expect(res.status).toBe(400);
  });

  it('allows a takeaway order with no table at all', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderType: 'takeaway', items: [{ menuItemId: itemId, quantity: 1 }] });
    expect(res.status).toBe(201);
    expect(res.body.order.tableId).toBeNull();
    expect(res.body.order.tableSessionId).toBeNull();
  });
});

describe('Idempotency key dedup', () => {
  let ownerToken: string;
  let restaurantId: string;
  let itemId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('OrdersIdempotency');
    ownerToken = owner.token;
    restaurantId = owner.restaurantId;
    const category = await createCategory(ownerToken, restaurantId);
    const item = await createMenuItem(ownerToken, restaurantId, category.id);
    itemId = item.id;
  });

  it('submitting the same idempotencyKey twice sequentially returns the SAME order, not a duplicate', async () => {
    const idempotencyKey = randomUUID();
    const body = { orderType: 'takeaway', items: [{ menuItemId: itemId, quantity: 1 }], idempotencyKey };

    const first = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(body);
    expect(first.status).toBe(201);

    const second = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(body);
    expect(second.status).toBe(201);

    expect(second.body.order.id).toBe(first.body.order.id);
    expect(second.body.order.orderNumber).toBe(first.body.order.orderNumber);

    const list = await request(app)
      .get(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`);
    const matching = list.body.orders.filter((o: { idempotencyKey: string | null }) => o.idempotencyKey === idempotencyKey);
    expect(matching).toHaveLength(1);
  });

  it('CONCURRENCY: the same idempotencyKey submitted simultaneously still creates exactly one order', async () => {
    const idempotencyKey = randomUUID();
    const body = { orderType: 'takeaway', items: [{ menuItemId: itemId, quantity: 1 }], idempotencyKey };

    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/api/restaurants/${restaurantId}/orders`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send(body),
      request(app)
        .post(`/api/restaurants/${restaurantId}/orders`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send(body),
    ]);

    expect(res1.status).toBe(201);
    expect(res2.status).toBe(201);
    expect(res1.body.order.id).toBe(res2.body.order.id);

    const list = await request(app)
      .get(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`);
    const matching = list.body.orders.filter((o: { idempotencyKey: string | null }) => o.idempotencyKey === idempotencyKey);
    expect(matching).toHaveLength(1);
  });
});

describe('CONCURRENCY: order number uniqueness', () => {
  it('fires several simultaneous order-creation requests and gets all-unique order numbers', async () => {
    const owner = await registerRestaurant('OrdersNumberConcurrency');
    const category = await createCategory(owner.token, owner.restaurantId);
    const item = await createMenuItem(owner.token, owner.restaurantId, category.id);

    const concurrency = 8;
    const responses = await Promise.all(
      Array.from({ length: concurrency }, () =>
        request(app)
          .post(`/api/restaurants/${owner.restaurantId}/orders`)
          .set('Authorization', `Bearer ${owner.token}`)
          .send({ orderType: 'takeaway', items: [{ menuItemId: item.id, quantity: 1 }] }),
      ),
    );

    for (const res of responses) {
      expect(res.status).toBe(201);
    }

    const orderNumbers = responses.map((r) => r.body.order.orderNumber as string);
    expect(new Set(orderNumbers).size).toBe(concurrency);
  });
});

describe('Public QR ordering flow (group-ordering + OTP verification)', () => {
  let restaurantId: string;
  let ownerToken: string;
  let tableId: string;
  let qrToken: string;
  let itemId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('PublicQrOrders');
    ownerToken = owner.token;
    restaurantId = owner.restaurantId;
    const floor = await createFloor(ownerToken, restaurantId);
    const table = await createTable(ownerToken, restaurantId, floor.id);
    tableId = table.id;
    qrToken = table.qrToken;

    const category = await createCategory(ownerToken, restaurantId);
    const item = await createMenuItem(ownerToken, restaurantId, category.id, { basePrice: 50, gstRate: 10 });
    itemId = item.id;
  });

  it('GET /api/public/tables/:qrToken resolves the restaurant + table, with no auth, and reports no active group yet', async () => {
    const res = await request(app).get(`/api/public/tables/${qrToken}`);
    expect(res.status).toBe(200);
    expect(res.body.restaurant.id).toBe(restaurantId);
    expect(res.body.table.id).toBe(tableId);
    expect(res.body.table.status).toBe('available');
    expect(res.body.activeSession).toBeNull();
    expect(res.body.yourParticipant).toBeNull();
  });

  it('404s for an unknown qrToken', async () => {
    const res = await request(app).get('/api/public/tables/not-a-real-token');
    expect(res.status).toBe(404);
  });

  it('rejects the wrong OTP code, then expired code, then accepts the correct code exactly once', async () => {
    const floor = await createFloor(ownerToken, restaurantId);
    const table = await createTable(ownerToken, restaurantId, floor.id);
    const phone = nextPhone();

    const start = await request(app)
      .post(`/api/public/tables/${table.qrToken}/group/create`)
      .send({ name: 'Rahul', phone });
    expect(start.status).toBe(201);
    const otpRequestId = start.body.otpRequestId as string;

    // Wrong code is rejected and does NOT consume the request.
    const wrong = await request(app)
      .post(`/api/public/tables/${table.qrToken}/group/verify`)
      .send({ otpRequestId, code: '000000' });
    expect(wrong.status).toBe(400);

    // Expired code is rejected even if it happens to be correct.
    const code = '555666';
    await plantKnownOtpCode(otpRequestId, code);
    const row = await OtpVerification.findByPk(otpRequestId);
    row!.expiresAt = new Date(Date.now() - 1000);
    await row!.save();
    const expired = await request(app)
      .post(`/api/public/tables/${table.qrToken}/group/verify`)
      .send({ otpRequestId, code });
    expect(expired.status).toBe(400);

    // Fix the expiry and the SAME correct code now succeeds...
    row!.expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    await row!.save();
    const correct = await request(app)
      .post(`/api/public/tables/${table.qrToken}/group/verify`)
      .send({ otpRequestId, code });
    expect(correct.status).toBe(200);
    expect(correct.body.participant.isGroupOwner).toBe(true);
    expect(correct.body.groupCode).toMatch(/^[A-Z0-9]{6}$/);

    // ...but a replay of the exact same (already-consumed) request fails.
    const replay = await request(app)
      .post(`/api/public/tables/${table.qrToken}/group/verify`)
      .send({ otpRequestId, code });
    expect(replay.status).toBe(400);
  });

  it('creates a group, places an order as the owner, and the bill is attributed to them', async () => {
    const owner = await createGroupOwner(qrToken);
    expect(owner.participant.isGroupOwner).toBe(true);

    const idempotencyKey = randomUUID();
    const res = await request(app)
      .post(`/api/public/tables/${qrToken}/orders`)
      .send({
        items: [{ menuItemId: itemId, quantity: 3 }],
        idempotencyKey,
        participantToken: owner.participantToken,
      });

    expect(res.status).toBe(201);
    const order = res.body.order;
    expect(order.orderType).toBe('dine_in');
    expect(order.tableId).toBe(tableId);
    expect(order.tableSessionId).toBe(owner.tableSessionId);
    expect(order.createdByUserId).toBeNull();
    expect(order.participantId).toBe(owner.participant.id);
    expect(order.participantName).toBe(owner.participant.name);
    expect(order.subtotal).toBe(150); // 50 * 3
    expect(order.taxAmount).toBe(15); // 10%
    expect(order.totalAmount).toBe(165);

    // Table now shows an active session, and it's the SAME session the order references.
    const tableRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/tables/${tableId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(tableRes.body.table.status).toBe('occupied');
    const activeSessions = tableRes.body.table.sessions.filter((s: { status: string }) => s.status === 'active');
    expect(activeSessions).toHaveLength(1);
    expect(activeSessions[0].id).toBe(order.tableSessionId);

    // The order is visible to staff too.
    const staffView = await request(app)
      .get(`/api/restaurants/${restaurantId}/orders/${order.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(staffView.status).toBe(200);
    expect(staffView.body.order.id).toBe(order.id);
  });

  it('public order-status lookup returns the order scoped only by its own id', async () => {
    // Fresh table of its own, since the shared describe-level `qrToken`
    // already has an active group order from the previous test.
    const floor = await createFloor(ownerToken, restaurantId);
    const freshTable = await createTable(ownerToken, restaurantId, floor.id);
    const groupOwner = await createGroupOwner(freshTable.qrToken);

    const createRes = await request(app)
      .post(`/api/public/tables/${freshTable.qrToken}/orders`)
      .send({ items: [{ menuItemId: itemId, quantity: 1 }], participantToken: groupOwner.participantToken });
    expect(createRes.status).toBe(201);
    const orderId = createRes.body.order.id;

    const statusRes = await request(app).get(`/api/public/orders/${orderId}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.order.id).toBe(orderId);
    expect(statusRes.body.order.status).toBe('pending');

    const unknown = await request(app).get(`/api/public/orders/${randomUUID()}`);
    expect(unknown.status).toBe(404);
  });

  it('rejects starting (or joining) a group on an out_of_service table', async () => {
    const floor = await createFloor(ownerToken, restaurantId);
    const table = await createTable(ownerToken, restaurantId, floor.id);
    await request(app)
      .patch(`/api/restaurants/${restaurantId}/tables/${table.id}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'out_of_service' });

    const res = await request(app)
      .post(`/api/public/tables/${table.qrToken}/group/create`)
      .send({ name: 'Priya', phone: nextPhone() });
    expect(res.status).toBe(409);
  });

  it('"table\'s occupied": a second "create group" attempt is rejected server-side once a group exists, with a join path offered instead', async () => {
    const floor = await createFloor(ownerToken, restaurantId);
    const table = await createTable(ownerToken, restaurantId, floor.id);
    await createGroupOwner(table.qrToken);

    const secondCreate = await request(app)
      .post(`/api/public/tables/${table.qrToken}/group/create`)
      .send({ name: 'Someone Else', phone: nextPhone() });
    expect(secondCreate.status).toBe(409);

    // GET now reports the table as occupied by a group, non-PII only.
    const info = await request(app).get(`/api/public/tables/${table.qrToken}`);
    expect(info.body.activeSession.participantCount).toBe(1);

    // The join path works instead.
    const joiner = await joinGroup(table.qrToken, 'Second Person');
    expect(joiner.participant.isGroupOwner).toBe(false);
  });

  it('joining an existing group requires an active session to exist (cannot "join" a free table)', async () => {
    const floor = await createFloor(ownerToken, restaurantId);
    const table = await createTable(ownerToken, restaurantId, floor.id);

    const res = await request(app)
      .post(`/api/public/tables/${table.qrToken}/group/join`)
      .send({ name: 'Nobody', phone: nextPhone() });
    expect(res.status).toBe(409);
  });

  it('TWO legitimate participants at the SAME table can both place orders, each attributed to their own name', async () => {
    const floor = await createFloor(ownerToken, restaurantId);
    const table = await createTable(ownerToken, restaurantId, floor.id);

    const owner = await createGroupOwner(table.qrToken, 'Owner Person');
    const joiner = await joinGroup(table.qrToken, 'Joiner Person');
    expect(joiner.tableSessionId).toBe(owner.tableSessionId);
    expect(joiner.groupCode).toBe(owner.groupCode);

    const ownerOrder = await request(app)
      .post(`/api/public/tables/${table.qrToken}/orders`)
      .send({ items: [{ menuItemId: itemId, quantity: 1 }], participantToken: owner.participantToken });
    expect(ownerOrder.status).toBe(201);
    expect(ownerOrder.body.order.participantName).toBe('Owner Person');

    const joinerOrder = await request(app)
      .post(`/api/public/tables/${table.qrToken}/orders`)
      .send({ items: [{ menuItemId: itemId, quantity: 2 }], participantToken: joiner.participantToken });
    expect(joinerOrder.status).toBe(201);
    expect(joinerOrder.body.order.participantName).toBe('Joiner Person');

    // Both orders share the same table session (the shared group bill).
    expect(joinerOrder.body.order.tableSessionId).toBe(ownerOrder.body.order.tableSessionId);
  });

  it('the participant roster shows names (not phone numbers) only to verified participants of the same group', async () => {
    const floor = await createFloor(ownerToken, restaurantId);
    const table = await createTable(ownerToken, restaurantId, floor.id);
    const owner = await createGroupOwner(table.qrToken, 'Roster Owner');
    const joiner = await joinGroup(table.qrToken, 'Roster Joiner');

    const roster = await request(app)
      .get(`/api/public/tables/${table.qrToken}/group/participants`)
      .query({ participantToken: owner.participantToken });
    expect(roster.status).toBe(200);
    const names = roster.body.participants.map((p: { name: string }) => p.name).sort();
    expect(names).toEqual(['Roster Joiner', 'Roster Owner']);
    expect(JSON.stringify(roster.body)).not.toContain('phone');

    const unauthorized = await request(app)
      .get(`/api/public/tables/${table.qrToken}/group/participants`)
      .query({ participantToken: 'not-a-real-token-1234567' });
    expect(unauthorized.status).toBe(401);

    expect(joiner.participant.name).toBe('Roster Joiner');
  });

  it('a THIRD device with no/invalid participantToken cannot place an order onto this table', async () => {
    const floor = await createFloor(ownerToken, restaurantId);
    const table = await createTable(ownerToken, restaurantId, floor.id);
    await createGroupOwner(table.qrToken);

    const noToken = await request(app)
      .post(`/api/public/tables/${table.qrToken}/orders`)
      .send({ items: [{ menuItemId: itemId, quantity: 1 }] });
    expect(noToken.status).toBe(400); // participantToken is required by the schema

    const wrongToken = await request(app)
      .post(`/api/public/tables/${table.qrToken}/orders`)
      .send({ items: [{ menuItemId: itemId, quantity: 1 }], participantToken: 'not-a-real-participant-token' });
    expect(wrongToken.status).toBe(401);
  });

  it("a participantToken valid for a DIFFERENT table's session cannot be reused on this table", async () => {
    const floorOne = await createFloor(ownerToken, restaurantId);
    const tableOne = await createTable(ownerToken, restaurantId, floorOne.id);
    const floorTwo = await createFloor(ownerToken, restaurantId);
    const tableTwo = await createTable(ownerToken, restaurantId, floorTwo.id);

    const ownerOne = await createGroupOwner(tableOne.qrToken);
    await createGroupOwner(tableTwo.qrToken);

    const res = await request(app)
      .post(`/api/public/tables/${tableTwo.qrToken}/orders`)
      .send({ items: [{ menuItemId: itemId, quantity: 1 }], participantToken: ownerOne.participantToken });
    expect(res.status).toBe(401);
  });

  describe('CONCURRENCY: group creation', () => {
    it('two near-simultaneous "create group" verifications on the same free table - exactly one becomes the group owner', async () => {
      const floor = await createFloor(ownerToken, restaurantId);
      const table = await createTable(ownerToken, restaurantId, floor.id);

      const phoneA = nextPhone();
      const phoneB = nextPhone();
      const startA = await request(app)
        .post(`/api/public/tables/${table.qrToken}/group/create`)
        .send({ name: 'Racer A', phone: phoneA });
      expect(startA.status).toBe(201);
      const startB = await request(app)
        .post(`/api/public/tables/${table.qrToken}/group/create`)
        .send({ name: 'Racer B', phone: phoneB });
      expect(startB.status).toBe(201);

      const codeA = '101010';
      const codeB = '202020';
      await plantKnownOtpCode(startA.body.otpRequestId, codeA);
      await plantKnownOtpCode(startB.body.otpRequestId, codeB);

      const [resA, resB] = await Promise.all([
        request(app)
          .post(`/api/public/tables/${table.qrToken}/group/verify`)
          .send({ otpRequestId: startA.body.otpRequestId, code: codeA }),
        request(app)
          .post(`/api/public/tables/${table.qrToken}/group/verify`)
          .send({ otpRequestId: startB.body.otpRequestId, code: codeB }),
      ]);

      const statuses = [resA.status, resB.status].sort();
      expect(statuses).toEqual([200, 409]);

      const winner = resA.status === 200 ? resA : resB;
      expect(winner.body.participant.isGroupOwner).toBe(true);

      // Exactly one active session/owner was created on this table.
      const tableRes = await request(app)
        .get(`/api/restaurants/${restaurantId}/tables/${table.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      const activeSessions = tableRes.body.table.sessions.filter((s: { status: string }) => s.status === 'active');
      expect(activeSessions).toHaveLength(1);
    });
  });
});

describe('Quick order: default frictionless path (no name/phone/OTP)', () => {
  let restaurantId: string;
  let ownerToken: string;
  let itemId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('QuickOrder');
    ownerToken = owner.token;
    restaurantId = owner.restaurantId;
    const category = await createCategory(ownerToken, restaurantId);
    const item = await createMenuItem(ownerToken, restaurantId, category.id, { basePrice: 80, gstRate: 5 });
    itemId = item.id;
  });

  it('a bare scan with no body instantly opens a session and returns a usable participantToken', async () => {
    const floor = await createFloor(ownerToken, restaurantId);
    const table = await createTable(ownerToken, restaurantId, floor.id);

    const res = await request(app).post(`/api/public/tables/${table.qrToken}/group/quick`).send({});
    expect(res.status).toBe(201);
    expect(res.body.isNewSession).toBe(true);
    expect(res.body.participant.name).toBe('Guest');
    expect(res.body.participant.isGroupOwner).toBe(true);
    expect(res.body.participantToken).toBeTruthy();

    const order = await request(app)
      .post(`/api/public/tables/${table.qrToken}/orders`)
      .send({ items: [{ menuItemId: itemId, quantity: 1 }], participantToken: res.body.participantToken });
    expect(order.status).toBe(201);
    expect(order.body.order.participantName).toBe('Guest');
  });

  it('a second scan of the SAME table joins the existing session instantly, with their own token', async () => {
    const floor = await createFloor(ownerToken, restaurantId);
    const table = await createTable(ownerToken, restaurantId, floor.id);

    const first = await request(app)
      .post(`/api/public/tables/${table.qrToken}/group/quick`)
      .send({ name: 'Asha' });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post(`/api/public/tables/${table.qrToken}/group/quick`)
      .send({ name: 'Rahul' });
    expect(second.status).toBe(201);
    expect(second.body.isNewSession).toBe(false);
    expect(second.body.tableSessionId).toBe(first.body.tableSessionId);
    expect(second.body.participantToken).not.toBe(first.body.participantToken);

    const orderA = await request(app)
      .post(`/api/public/tables/${table.qrToken}/orders`)
      .send({ items: [{ menuItemId: itemId, quantity: 1 }], participantToken: first.body.participantToken });
    const orderB = await request(app)
      .post(`/api/public/tables/${table.qrToken}/orders`)
      .send({ items: [{ menuItemId: itemId, quantity: 1 }], participantToken: second.body.participantToken });
    expect(orderA.status).toBe(201);
    expect(orderB.status).toBe(201);
    expect(orderA.body.order.participantName).toBe('Asha');
    expect(orderB.body.order.participantName).toBe('Rahul');
    expect(orderA.body.order.tableSessionId).toBe(orderB.body.order.tableSessionId);
  });

  it('rejects quick-order on an out_of_service table', async () => {
    const floor = await createFloor(ownerToken, restaurantId);
    const table = await createTable(ownerToken, restaurantId, floor.id);
    await request(app)
      .patch(`/api/restaurants/${restaurantId}/tables/${table.id}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'out_of_service' });

    const res = await request(app).post(`/api/public/tables/${table.qrToken}/group/quick`).send({});
    expect(res.status).toBe(409);
  });

  it('CONCURRENCY: two simultaneous first-scans of the same free table - exactly one becomes the session owner', async () => {
    const floor = await createFloor(ownerToken, restaurantId);
    const table = await createTable(ownerToken, restaurantId, floor.id);

    const [a, b] = await Promise.all([
      request(app).post(`/api/public/tables/${table.qrToken}/group/quick`).send({ name: 'A' }),
      request(app).post(`/api/public/tables/${table.qrToken}/group/quick`).send({ name: 'B' }),
    ]);

    // Both succeed (quick-order never rejects a concurrent scan - the second
    // one just joins instead of opening), but only one is the session owner,
    // and they land on the same session.
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.body.tableSessionId).toBe(b.body.tableSessionId);
    const owners = [a.body.isNewSession, b.body.isNewSession].filter(Boolean);
    expect(owners).toHaveLength(1);
  });
});

describe('Order status state machine + permission split (kitchen.manage vs orders.manage)', () => {
  let restaurantId: string;
  let ownerToken: string;
  let managerToken: string;
  let cashierToken: string;
  let kitchenToken: string;
  let waiterToken: string;
  let floorId: string;
  let itemId: string;

  beforeAll(async () => {
    ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
    managerToken = await login('manager@goldenspoon.demo', 'Password123!');
    cashierToken = await login('cashier@goldenspoon.demo', 'Password123!');
    kitchenToken = await login('kitchen@goldenspoon.demo', 'Password123!');
    waiterToken = await login('waiter@goldenspoon.demo', 'Password123!');
    restaurantId = await restaurantIdFor(ownerToken);

    const floor = await createFloor(ownerToken, restaurantId, `Status Floor ${randomUUID()}`);
    floorId = floor.id;
    const category = await createCategory(ownerToken, restaurantId);
    const item = await createMenuItem(ownerToken, restaurantId, category.id);
    itemId = item.id;
  });

  async function createDineInOrder(creatorToken: string) {
    const table = await createTable(ownerToken, restaurantId, floorId);
    const session = await openSession(ownerToken, restaurantId, table.id);
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({ orderType: 'dine_in', tableSessionId: session.id, items: [{ menuItemId: itemId, quantity: 1 }] });
    expect(res.status).toBe(201);
    return res.body.order;
  }

  it('kitchen_staff cannot create orders (lacks orders.create)', async () => {
    const table = await createTable(ownerToken, restaurantId, floorId);
    const session = await openSession(ownerToken, restaurantId, table.id);
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send({ orderType: 'dine_in', tableSessionId: session.id, items: [{ menuItemId: itemId, quantity: 1 }] });
    expect(res.status).toBe(403);
  });

  it('rejects an invalid status jump (pending -> served, skipping kitchen states)', async () => {
    const order = await createDineInOrder(waiterToken);
    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'served' });
    expect(res.status).toBe(400);
  });

  it('kitchen_staff can advance accepted -> preparing -> ready, but NOT served/completed', async () => {
    const order = await createDineInOrder(waiterToken);

    const accepted = await request(app)
      .patch(`/api/restaurants/${restaurantId}/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send({ status: 'accepted' });
    expect(accepted.status).toBe(200);
    expect(accepted.body.order.status).toBe('accepted');

    const preparing = await request(app)
      .patch(`/api/restaurants/${restaurantId}/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send({ status: 'preparing' });
    expect(preparing.status).toBe(200);

    const ready = await request(app)
      .patch(`/api/restaurants/${restaurantId}/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send({ status: 'ready' });
    expect(ready.status).toBe(200);
    expect(ready.body.order.status).toBe('ready');

    const servedByKitchen = await request(app)
      .patch(`/api/restaurants/${restaurantId}/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send({ status: 'served' });
    expect(servedByKitchen.status).toBe(403);

    // cashier (orders.manage) CAN close it out.
    const served = await request(app)
      .patch(`/api/restaurants/${restaurantId}/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ status: 'served' });
    expect(served.status).toBe(200);

    const completed = await request(app)
      .patch(`/api/restaurants/${restaurantId}/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ status: 'completed' });
    expect(completed.status).toBe(200);
    expect(completed.body.order.status).toBe('completed');

    // Terminal - no further transition allowed.
    const afterTerminal = await request(app)
      .patch(`/api/restaurants/${restaurantId}/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ status: 'cancelled', cancelReason: 'too late' });
    expect(afterTerminal.status).toBe(400);
  });

  it('waiter can create orders but cannot advance kitchen status', async () => {
    const order = await createDineInOrder(waiterToken);
    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${waiterToken}`)
      .send({ status: 'accepted' });
    expect(res.status).toBe(403);
  });

  it('per-item kitchen status requires kitchen.manage, waiter is rejected', async () => {
    const order = await createDineInOrder(waiterToken);
    const itemOnOrder = order.items[0];

    const waiterAttempt = await request(app)
      .patch(`/api/restaurants/${restaurantId}/orders/${order.id}/items/${itemOnOrder.id}/kitchen-status`)
      .set('Authorization', `Bearer ${waiterToken}`)
      .send({ kitchenStatus: 'accepted' });
    expect(waiterAttempt.status).toBe(403);

    const kitchenAttempt = await request(app)
      .patch(`/api/restaurants/${restaurantId}/orders/${order.id}/items/${itemOnOrder.id}/kitchen-status`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send({ kitchenStatus: 'accepted' });
    expect(kitchenAttempt.status).toBe(200);
    expect(kitchenAttempt.body.item.kitchenStatus).toBe('accepted');

    const invalidJump = await request(app)
      .patch(`/api/restaurants/${restaurantId}/orders/${order.id}/items/${itemOnOrder.id}/kitchen-status`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send({ kitchenStatus: 'served' });
    expect(invalidJump.status).toBe(400);
  });

  it('cancel requires orders.manage - kitchen_staff is rejected, cashier can cancel with a reason', async () => {
    const order = await createDineInOrder(waiterToken);

    const kitchenAttempt = await request(app)
      .patch(`/api/restaurants/${restaurantId}/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send({ status: 'cancelled', cancelReason: 'customer left' });
    expect(kitchenAttempt.status).toBe(403);

    const noReason = await request(app)
      .patch(`/api/restaurants/${restaurantId}/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ status: 'cancelled' });
    expect(noReason.status).toBe(400);

    const cancelled = await request(app)
      .patch(`/api/restaurants/${restaurantId}/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ status: 'cancelled', cancelReason: 'customer left' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.order.status).toBe('cancelled');
    expect(cancelled.body.order.cancelReason).toBe('customer left');
  });
});

describe('Tenant isolation for orders', () => {
  it("restaurant A's staff cannot create, list, or view orders against restaurant B", async () => {
    const a = await registerRestaurant('OrdersTenantA');
    const b = await registerRestaurant('OrdersTenantB');

    const categoryB = await createCategory(b.token, b.restaurantId);
    const itemB = await createMenuItem(b.token, b.restaurantId, categoryB.id);

    const createAsA = await request(app)
      .post(`/api/restaurants/${b.restaurantId}/orders`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ orderType: 'takeaway', items: [{ menuItemId: itemB.id, quantity: 1 }] });
    expect(createAsA.status).toBe(403);

    const listAsA = await request(app)
      .get(`/api/restaurants/${b.restaurantId}/orders`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(listAsA.status).toBe(403);

    // B creates its own order; A still can't view it even by direct id.
    const bOrder = await request(app)
      .post(`/api/restaurants/${b.restaurantId}/orders`)
      .set('Authorization', `Bearer ${b.token}`)
      .send({ orderType: 'takeaway', items: [{ menuItemId: itemB.id, quantity: 1 }] });
    expect(bOrder.status).toBe(201);

    const viewAsA = await request(app)
      .get(`/api/restaurants/${b.restaurantId}/orders/${bOrder.body.order.id}`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(viewAsA.status).toBe(403);
  });

  it("A's QR token can never place an order against restaurant B", async () => {
    const a = await registerRestaurant('OrdersTenantQrA');
    const floorA = await createFloor(a.token, a.restaurantId);
    const tableA = await createTable(a.token, a.restaurantId, floorA.id);
    const categoryA = await createCategory(a.token, a.restaurantId);
    const itemA = await createMenuItem(a.token, a.restaurantId, categoryA.id);

    const groupOwner = await createGroupOwner(tableA.qrToken);
    const res = await request(app)
      .post(`/api/public/tables/${tableA.qrToken}/orders`)
      .send({ items: [{ menuItemId: itemA.id, quantity: 1 }], participantToken: groupOwner.participantToken });
    expect(res.status).toBe(201);
    expect(res.body.order.restaurantId).toBe(a.restaurantId);
  });

  it("restaurant B's table OTP/group endpoints are scoped entirely to B's own table - A's qrToken can't affect B", async () => {
    const a = await registerRestaurant('OrdersTenantQrTableA');
    const b = await registerRestaurant('OrdersTenantQrTableB');
    const floorA = await createFloor(a.token, a.restaurantId);
    const tableA = await createTable(a.token, a.restaurantId, floorA.id);
    const floorB = await createFloor(b.token, b.restaurantId);
    const tableB = await createTable(b.token, b.restaurantId, floorB.id);

    const ownerA = await createGroupOwner(tableA.qrToken);

    // B's table is completely unaffected - still free, no active session.
    const infoB = await request(app).get(`/api/public/tables/${tableB.qrToken}`);
    expect(infoB.body.activeSession).toBeNull();

    // A's participantToken is meaningless against B's (nonexistent) session.
    const categoryB = await createCategory(b.token, b.restaurantId);
    const itemB = await createMenuItem(b.token, b.restaurantId, categoryB.id);
    const res = await request(app)
      .post(`/api/public/tables/${tableB.qrToken}/orders`)
      .send({ items: [{ menuItemId: itemB.id, quantity: 1 }], participantToken: ownerA.participantToken });
    expect(res.status).toBe(409); // B's table has no active session at all yet
  });
});
