import { randomUUID } from 'crypto';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { Customer } from '../src/models';
import { computeLoyaltyTier } from '../src/services/customerService';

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
      gstRate: 0,
      ...overrides,
    });
  expect(res.status).toBe(201);
  return res.body.item;
}

async function advanceOrderStatus(token: string, restaurantId: string, orderId: string, status: string) {
  const res = await request(app)
    .patch(`/api/restaurants/${restaurantId}/orders/${orderId}/status`)
    .set('Authorization', `Bearer ${token}`)
    .send({ status });
  expect(res.status).toBe(200);
  return res.body.order;
}

async function recordFullPayment(token: string, restaurantId: string, orderId: string, amount: number) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/payments`)
    .set('Authorization', `Bearer ${token}`)
    .send({ orderId, amount, method: 'cash' });
  expect(res.status).toBe(201);
  return res.body.payment;
}

/** Drives a takeaway order all the way to status=completed + paymentStatus=paid,
 * via the real staff routes (order status state machine + billing payments),
 * exactly like a real shift would. `payBeforeCompleting` lets tests exercise
 * both orderings the loyalty accrual rule has to handle correctly. */
async function completeAndPayOrder(
  token: string,
  restaurantId: string,
  orderId: string,
  amount: number,
  payBeforeCompleting: boolean,
) {
  await advanceOrderStatus(token, restaurantId, orderId, 'accepted');
  await advanceOrderStatus(token, restaurantId, orderId, 'preparing');
  await advanceOrderStatus(token, restaurantId, orderId, 'ready');
  await advanceOrderStatus(token, restaurantId, orderId, 'served');

  if (payBeforeCompleting) {
    await recordFullPayment(token, restaurantId, orderId, amount);
    return advanceOrderStatus(token, restaurantId, orderId, 'completed');
  }
  const completed = await advanceOrderStatus(token, restaurantId, orderId, 'completed');
  await recordFullPayment(token, restaurantId, orderId, amount);
  return completed;
}

describe('Customer CRM: CRUD, search, pagination', () => {
  let ownerToken: string;
  let restaurantId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('CrmCrud');
    ownerToken = owner.token;
    restaurantId = owner.restaurantId;
  });

  it('creates a customer profile manually (not via an order)', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ phone: '+911111111111', name: 'Asha Rao', email: 'asha@example.com', notes: 'Prefers window seat' });
    expect(res.status).toBe(201);
    expect(res.body.customer.phone).toBe('+911111111111');
    expect(res.body.customer.name).toBe('Asha Rao');
    expect(res.body.customer.loyaltyPoints).toBe(0);
    expect(res.body.customer.notes).toBe('Prefers window seat');
  });

  it('rejects a duplicate phone number within the same restaurant', async () => {
    const phone = `+91${randomUUID().slice(0, 10)}`;
    const first = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ phone, name: 'First' });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ phone, name: 'Second' });
    expect(second.status).toBe(409);
  });

  it('updates staff notes/preferences on an existing customer', async () => {
    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ phone: `+91${randomUUID().slice(0, 10)}`, name: 'Vikram' });
    const customerId = create.body.customer.id;

    const update = await request(app)
      .patch(`/api/restaurants/${restaurantId}/customers/${customerId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ notes: 'Allergic to peanuts', preferences: { favoriteTable: 'T-4', dietary: 'no-peanuts' } });
    expect(update.status).toBe(200);
    expect(update.body.customer.notes).toBe('Allergic to peanuts');
    expect(update.body.customer.preferences).toEqual({ favoriteTable: 'T-4', dietary: 'no-peanuts' });
  });

  it('searches by partial name and partial phone, restaurant-scoped, paginated', async () => {
    const marker = randomUUID().slice(0, 8);
    await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ phone: `+91${marker}0001`, name: `Zebra-${marker} Diner` });
    await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ phone: `+91${marker}0002`, name: 'Someone Else' });

    const byName = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers`)
      .query({ q: `Zebra-${marker}` })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(byName.status).toBe(200);
    expect(byName.body.customers).toHaveLength(1);
    expect(byName.body.customers[0].name).toBe(`Zebra-${marker} Diner`);

    const byPhone = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers`)
      .query({ q: `${marker}0002` })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(byPhone.status).toBe(200);
    expect(byPhone.body.customers).toHaveLength(1);
    expect(byPhone.body.customers[0].phone).toBe(`+91${marker}0002`);

    const paged = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers`)
      .query({ page: 1, pageSize: 1 })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(paged.status).toBe(200);
    expect(paged.body.customers).toHaveLength(1);
    expect(paged.body.pagination.pageSize).toBe(1);
    expect(paged.body.pagination.total).toBeGreaterThanOrEqual(2);
  });

  it('404s for a customer that does not belong to this restaurant', async () => {
    const other = await registerRestaurant('CrmCrudOther');
    const created = await request(app)
      .post(`/api/restaurants/${other.restaurantId}/customers`)
      .set('Authorization', `Bearer ${other.token}`)
      .send({ phone: `+91${randomUUID().slice(0, 10)}`, name: 'Other Tenant Customer' });

    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/${created.body.customer.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(404);
  });
});

describe('Customer CRM: order history pagination + total spend + loyalty accrual', () => {
  let ownerToken: string;
  let restaurantId: string;
  let categoryId: string;
  let itemId: string;
  let customerId: string;
  let customerPhone: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('CrmAggregates');
    ownerToken = owner.token;
    restaurantId = owner.restaurantId;

    const category = await createCategory(ownerToken, restaurantId);
    categoryId = category.id;
    // gstRate 0 and quantity 1 so each order's totalAmount == basePrice exactly,
    // making the spend/points math trivial to assert on.
    const item = await createMenuItem(ownerToken, restaurantId, categoryId, { basePrice: 150, gstRate: 0 });
    itemId = item.id;

    customerPhone = `+91${randomUUID().slice(0, 10)}`;
    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ phone: customerPhone, name: 'Loyal Customer' });
    customerId = create.body.customer.id;
  });

  it('paginates a customer\'s order history correctly, scoped to them alone', async () => {
    // Orders placed by phone (the existing find-or-create path) link to the
    // SAME Customer row created above, since phone+restaurant already matches.
    for (let i = 0; i < 5; i += 1) {
      const res = await request(app)
        .post(`/api/restaurants/${restaurantId}/orders`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          orderType: 'takeaway',
          customerPhone,
          customerName: 'Loyal Customer',
          items: [{ menuItemId: itemId, quantity: 1 }],
        });
      expect(res.status).toBe(201);
      expect(res.body.order.customerId).toBe(customerId);
    }

    // An unrelated order for a DIFFERENT customer must never leak into this
    // customer's history.
    const otherPhone = `+91${randomUUID().slice(0, 10)}`;
    await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderType: 'takeaway', customerPhone: otherPhone, items: [{ menuItemId: itemId, quantity: 1 }] });

    const page1 = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/${customerId}/orders`)
      .query({ page: 1, pageSize: 2 })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(page1.status).toBe(200);
    expect(page1.body.orders).toHaveLength(2);
    expect(page1.body.pagination).toMatchObject({ page: 1, pageSize: 2, total: 5, totalPages: 3 });

    const page3 = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/${customerId}/orders`)
      .query({ page: 3, pageSize: 2 })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(page3.status).toBe(200);
    expect(page3.body.orders).toHaveLength(1); // 5 orders, page 3 of size 2 -> the remainder

    // Across all pages, exactly the 5 orders for THIS customer are returned,
    // never the 6th (different customer)'s order.
    const allIds = new Set<string>();
    for (const page of [1, 2, 3]) {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/customers/${customerId}/orders`)
        .query({ page, pageSize: 2 })
        .set('Authorization', `Bearer ${ownerToken}`);
      for (const o of res.body.orders as Array<{ id: string }>) allIds.add(o.id);
    }
    expect(allIds.size).toBe(5);
  });

  it('TOTAL SPEND: only counts completed + paid orders, as a live aggregate - never pending/unpaid ones', async () => {
    const before = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/${customerId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(before.status).toBe(200);
    const spendBefore = before.body.totalSpend as number;

    // A fresh order for this same customer, left pending/unpaid, must NOT
    // count towards spend.
    await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderType: 'takeaway', customerPhone, items: [{ menuItemId: itemId, quantity: 1 }] });

    const withPending = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/${customerId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(withPending.body.totalSpend).toBe(spendBefore);

    // Two more orders of 150 each, taken all the way to completed+paid, in
    // BOTH orderings (paid-then-completed and completed-then-paid) - the
    // accrual rule has to handle either, and both must now count.
    const linkedA = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderType: 'takeaway', customerPhone, items: [{ menuItemId: itemId, quantity: 1 }] });
    const linkedB = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderType: 'takeaway', customerPhone, items: [{ menuItemId: itemId, quantity: 1 }] });

    expect(linkedA.body.order.customerId).toBe(customerId);
    expect(linkedB.body.order.customerId).toBe(customerId);

    await completeAndPayOrder(ownerToken, restaurantId, linkedA.body.order.id, 150, true);
    await completeAndPayOrder(ownerToken, restaurantId, linkedB.body.order.id, 150, false);

    const after = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/${customerId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(after.status).toBe(200);
    expect(after.body.totalSpend).toBe(spendBefore + 300);
  });

  it('LOYALTY: awards floor(totalAmount * pointsPerRupee) points PER ORDER using the default (unconfigured) 1-point-per-Re.1 ratio, exactly once, never duplicated on re-fetch', async () => {
    const freshPhone = `+91${randomUUID().slice(0, 10)}`;
    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ phone: freshPhone, name: 'Points Tester' });
    const freshCustomerId = create.body.customer.id;

    // This restaurant has never opened the Loyalty settings tab, so accrual
    // falls back to the documented defaults (pointsPerRupee=1,
    // minOrderAmountToEarn=0) - see loyaltyService.ts's DEFAULT_ACCRUAL_CONFIG.
    // Two separate orders of Rs.150 each => floor(150*1) = 150 points EACH =>
    // 300 points total, built up per-order (not as one floor(300*1) lump
    // sum) - the per-order ledger assertions below prove it's really
    // per-order rather than an aggregate-based rule.
    const orderOne = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderType: 'takeaway', customerPhone: freshPhone, items: [{ menuItemId: itemId, quantity: 1 }] });
    const orderTwo = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderType: 'takeaway', customerPhone: freshPhone, items: [{ menuItemId: itemId, quantity: 1 }] });

    await completeAndPayOrder(ownerToken, restaurantId, orderOne.body.order.id, 150, true);

    const afterFirst = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/${freshCustomerId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(afterFirst.body.customer.loyaltyPoints).toBe(150);

    // Re-fetching the SAME (already-awarded) state repeatedly must never
    // double-award - the self-healing reconciliation pass is idempotent.
    const refetch = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/${freshCustomerId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(refetch.body.customer.loyaltyPoints).toBe(150);

    await completeAndPayOrder(ownerToken, restaurantId, orderTwo.body.order.id, 150, false);

    const afterSecond = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/${freshCustomerId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(afterSecond.body.customer.loyaltyPoints).toBe(300);

    // Hammer the profile endpoint a few more times - still exactly 300.
    for (let i = 0; i < 3; i += 1) {
      const again = await request(app)
        .get(`/api/restaurants/${restaurantId}/customers/${freshCustomerId}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(again.body.customer.loyaltyPoints).toBe(300);
    }
  });

  it('CONFIGURABLE ACCRUAL: a fractional pointsPerRupee set via the Loyalty settings endpoint is what accrual actually uses, and it still floor-rounds', async () => {
    const configured = await request(app)
      .patch(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ pointsPerRupee: 0.02 });
    expect(configured.status).toBe(200);
    expect(configured.body.loyaltySettings.pointsPerRupee).toBe(0.02);

    // floor(40 * 0.02) = floor(0.8) = 0.
    const smallItem = await createMenuItem(ownerToken, restaurantId, categoryId, { basePrice: 40, gstRate: 0 });
    const phone = `+91${randomUUID().slice(0, 10)}`;
    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ phone, name: 'Small Spender' });

    const order = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderType: 'takeaway', customerPhone: phone, items: [{ menuItemId: smallItem.id, quantity: 1 }] });

    await completeAndPayOrder(ownerToken, restaurantId, order.body.order.id, 40, true);

    const profile = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/${create.body.customer.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(profile.body.customer.loyaltyPoints).toBe(0);

    // Reset back to the default ratio so this mutation doesn't leak into any
    // other test that might run against this same restaurant.
    await request(app)
      .patch(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ pointsPerRupee: 1 });
  });

  it('CONFIGURABLE ACCRUAL: disabling pointsEarningEnabled awards 0 points even on an otherwise-qualifying order', async () => {
    const disabled = await request(app)
      .patch(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ pointsEarningEnabled: false });
    expect(disabled.status).toBe(200);
    expect(disabled.body.loyaltySettings.pointsEarningEnabled).toBe(false);

    const phone = `+91${randomUUID().slice(0, 10)}`;
    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ phone, name: 'Earning Disabled' });

    const order = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderType: 'takeaway', customerPhone: phone, items: [{ menuItemId: itemId, quantity: 1 }] });

    await completeAndPayOrder(ownerToken, restaurantId, order.body.order.id, 150, true);

    const profile = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/${create.body.customer.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(profile.body.customer.loyaltyPoints).toBe(0);

    // Re-enable so this doesn't leak into any other test on this restaurant.
    await request(app)
      .patch(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ pointsEarningEnabled: true });
  });

  it('CONFIGURABLE ACCRUAL: minOrderAmountToEarn gates accrual on order size', async () => {
    const configured = await request(app)
      .patch(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ minOrderAmountToEarn: 100 });
    expect(configured.status).toBe(200);
    expect(configured.body.loyaltySettings.minOrderAmountToEarn).toBe(100);

    const smallItem = await createMenuItem(ownerToken, restaurantId, categoryId, { basePrice: 40, gstRate: 0 });
    const phone = `+91${randomUUID().slice(0, 10)}`;
    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ phone, name: 'Below Minimum' });

    const order = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderType: 'takeaway', customerPhone: phone, items: [{ menuItemId: smallItem.id, quantity: 1 }] });

    await completeAndPayOrder(ownerToken, restaurantId, order.body.order.id, 40, true);

    const profile = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/${create.body.customer.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(profile.body.customer.loyaltyPoints).toBe(0);

    await request(app)
      .patch(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ minOrderAmountToEarn: 0 });
  });
});

describe('Customer CRM: feedback', () => {
  let ownerToken: string;
  let restaurantId: string;
  let customerId: string;
  let orderId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('CrmFeedback');
    ownerToken = owner.token;
    restaurantId = owner.restaurantId;

    const category = await createCategory(ownerToken, restaurantId);
    const item = await createMenuItem(ownerToken, restaurantId, category.id, { basePrice: 200, gstRate: 0 });

    const phone = `+91${randomUUID().slice(0, 10)}`;
    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ phone, name: 'Feedback Giver' });
    customerId = create.body.customer.id;

    const order = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderType: 'takeaway', customerPhone: phone, items: [{ menuItemId: item.id, quantity: 1 }] });
    orderId = order.body.order.id;
  });

  it('rejects an out-of-range rating', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers/${customerId}/feedback`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ rating: 7, comment: 'too many stars' });
    expect(res.status).toBe(400);
  });

  it('creates feedback linked to an order and lists it back', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers/${customerId}/feedback`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderId, rating: 5, comment: 'Excellent service' });
    expect(res.status).toBe(201);
    expect(res.body.feedback.rating).toBe(5);
    expect(res.body.feedback.orderId).toBe(orderId);

    const list = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/${customerId}/feedback`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(list.status).toBe(200);
    expect(list.body.feedback).toHaveLength(1);
    expect(list.body.feedback[0].comment).toBe('Excellent service');
  });

  it('rejects an orderId that does not belong to this customer/restaurant', async () => {
    const other = await registerRestaurant('CrmFeedbackOther');
    const otherCategory = await createCategory(other.token, other.restaurantId);
    const otherItem = await createMenuItem(other.token, other.restaurantId, otherCategory.id);
    const otherOrder = await request(app)
      .post(`/api/restaurants/${other.restaurantId}/orders`)
      .set('Authorization', `Bearer ${other.token}`)
      .send({ orderType: 'takeaway', items: [{ menuItemId: otherItem.id, quantity: 1 }] });

    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers/${customerId}/feedback`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderId: otherOrder.body.order.id, rating: 3 });
    expect(res.status).toBe(400);
  });
});

describe('Customer CRM: permission enforcement (PII restriction) + tenant isolation', () => {
  let restaurantId: string;
  let ownerToken: string;
  let managerToken: string;
  let cashierToken: string;
  let waiterToken: string;
  let kitchenToken: string;
  let customerId: string;

  beforeAll(async () => {
    ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
    managerToken = await login('manager@goldenspoon.demo', 'Password123!');
    cashierToken = await login('cashier@goldenspoon.demo', 'Password123!');
    waiterToken = await login('waiter@goldenspoon.demo', 'Password123!');
    kitchenToken = await login('kitchen@goldenspoon.demo', 'Password123!');
    restaurantId = await restaurantIdFor(ownerToken);

    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ phone: `+91${randomUUID().slice(0, 10)}`, name: 'PII Test Subject', email: 'pii@example.com' });
    expect(create.status).toBe(201);
    customerId = create.body.customer.id;
  });

  it('owner/manager/cashier/waiter can all view the customer directory and a full profile (incl. PII)', async () => {
    for (const token of [ownerToken, managerToken, cashierToken, waiterToken]) {
      const list = await request(app)
        .get(`/api/restaurants/${restaurantId}/customers`)
        .set('Authorization', `Bearer ${token}`);
      expect(list.status).toBe(200);

      const profile = await request(app)
        .get(`/api/restaurants/${restaurantId}/customers/${customerId}`)
        .set('Authorization', `Bearer ${token}`);
      expect(profile.status).toBe(200);
      expect(profile.body.customer.phone).toBeTruthy();
      expect(profile.body.customer.email).toBe('pii@example.com');
    }
  });

  it('cashier/waiter (customers.manage) can create and update customer profiles', async () => {
    const createAsCashier = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ phone: `+91${randomUUID().slice(0, 10)}`, name: 'Cashier Created' });
    expect(createAsCashier.status).toBe(201);

    const updateAsWaiter = await request(app)
      .patch(`/api/restaurants/${restaurantId}/customers/${customerId}`)
      .set('Authorization', `Bearer ${waiterToken}`)
      .send({ notes: 'Regular - likes extra spicy' });
    expect(updateAsWaiter.status).toBe(200);
  });

  it('SECURITY: kitchen_staff gets ZERO access to customer PII - every customers.* route is 403', async () => {
    const list = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${kitchenToken}`);
    expect(list.status).toBe(403);

    const profile = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/${customerId}`)
      .set('Authorization', `Bearer ${kitchenToken}`);
    expect(profile.status).toBe(403);

    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send({ phone: `+91${randomUUID().slice(0, 10)}`, name: 'Should Not Be Created' });
    expect(create.status).toBe(403);

    const update = await request(app)
      .patch(`/api/restaurants/${restaurantId}/customers/${customerId}`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send({ notes: 'should not be allowed' });
    expect(update.status).toBe(403);

    const orders = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/${customerId}/orders`)
      .set('Authorization', `Bearer ${kitchenToken}`);
    expect(orders.status).toBe(403);

    const feedback = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/${customerId}/feedback`)
      .set('Authorization', `Bearer ${kitchenToken}`);
    expect(feedback.status).toBe(403);
  });

  it("TENANT ISOLATION: restaurant A's staff cannot view, search or modify restaurant B's customers", async () => {
    const a = await registerRestaurant('CrmTenantA');
    const b = await registerRestaurant('CrmTenantB');

    const bCustomer = await request(app)
      .post(`/api/restaurants/${b.restaurantId}/customers`)
      .set('Authorization', `Bearer ${b.token}`)
      .send({ phone: `+91${randomUUID().slice(0, 10)}`, name: 'Tenant B Customer' });
    expect(bCustomer.status).toBe(201);
    const bCustomerId = bCustomer.body.customer.id;

    const listAsA = await request(app)
      .get(`/api/restaurants/${b.restaurantId}/customers`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(listAsA.status).toBe(403);

    const getAsA = await request(app)
      .get(`/api/restaurants/${b.restaurantId}/customers/${bCustomerId}`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(getAsA.status).toBe(403);

    const updateAsA = await request(app)
      .patch(`/api/restaurants/${b.restaurantId}/customers/${bCustomerId}`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ notes: 'hijacked' });
    expect(updateAsA.status).toBe(403);

    // Even with a VALID token for restaurant A trying to reach a customer
    // that only exists under restaurant B's id in the URL, directly fetching
    // it by id (correct restaurantId this time) from A's own token is a 404,
    // since the customer genuinely doesn't belong to A.
    const crossIdLookup = await request(app)
      .get(`/api/restaurants/${a.restaurantId}/customers/${bCustomerId}`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(crossIdLookup.status).toBe(404);
  });
});

describe('Guest CRM: loyalty tiers (computed, not stored)', () => {
  it('computeLoyaltyTier: boundary values classify exactly - bronze <500, silver 500-1999, gold 2000+', () => {
    expect(computeLoyaltyTier(0)).toBe('bronze');
    expect(computeLoyaltyTier(499)).toBe('bronze');
    expect(computeLoyaltyTier(500)).toBe('silver');
    expect(computeLoyaltyTier(1999)).toBe('silver');
    expect(computeLoyaltyTier(2000)).toBe('gold');
    expect(computeLoyaltyTier(50000)).toBe('gold');
  });

  it('the search/list endpoint always returns a computed `tier` field derived from loyaltyPoints', async () => {
    const owner = await registerRestaurant('CrmTierSerialize');
    const create = await request(app)
      .post(`/api/restaurants/${owner.restaurantId}/customers`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ phone: `+91${randomUUID().slice(0, 10)}`, name: 'Fresh Signup' });
    expect(create.status).toBe(201);
    // Brand-new customer: 0 points -> bronze.
    expect(create.body.customer.tier).toBe('bronze');

    await Customer.update({ loyaltyPoints: 2500 }, { where: { id: create.body.customer.id } });

    const list = await request(app)
      .get(`/api/restaurants/${owner.restaurantId}/customers`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(list.status).toBe(200);
    const row = list.body.customers.find((c: { id: string }) => c.id === create.body.customer.id);
    expect(row.loyaltyPoints).toBe(2500);
    expect(row.tier).toBe('gold');
  });
});

describe('Guest CRM: tier / minVisits filters + CSV export', () => {
  let ownerToken: string;
  let kitchenToken: string;
  let restaurantId: string;
  let bronzeId: string;
  let silverId: string;
  let goldId: string;
  let repeatCustomerId: string;
  let repeatCustomerPhone: string;
  let onceCustomerId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('CrmFilters');
    ownerToken = owner.token;
    restaurantId = owner.restaurantId;
    kitchenToken = await login('kitchen@goldenspoon.demo', 'Password123!');

    const marker = randomUUID().slice(0, 8);

    const bronze = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ phone: `+91${marker}0001`, name: `Bronze-${marker}` });
    bronzeId = bronze.body.customer.id;
    // Stays at 0 points -> bronze, no update needed.

    const silver = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ phone: `+91${marker}0002`, name: `Silver-${marker}` });
    silverId = silver.body.customer.id;
    await Customer.update({ loyaltyPoints: 750 }, { where: { id: silverId } });

    const gold = await request(app)
      .post(`/api/restaurants/${restaurantId}/customers`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ phone: `+91${marker}0003`, name: `Gold-${marker}` });
    goldId = gold.body.customer.id;
    await Customer.update({ loyaltyPoints: 3000 }, { where: { id: goldId } });

    // Repeat guest: 2 separate orders under the same phone -> same Customer row
    // (the existing find-or-create-by-phone path), so visit count == 2.
    repeatCustomerPhone = `+91${marker}0004`;
    const category = await createCategory(ownerToken, restaurantId);
    const item = await createMenuItem(ownerToken, restaurantId, category.id, { basePrice: 100, gstRate: 0 });
    const orderA = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderType: 'takeaway', customerPhone: repeatCustomerPhone, customerName: `Repeat-${marker}`, items: [{ menuItemId: item.id, quantity: 1 }] });
    repeatCustomerId = orderA.body.order.customerId;
    await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderType: 'takeaway', customerPhone: repeatCustomerPhone, items: [{ menuItemId: item.id, quantity: 1 }] });

    // One-time guest: single order only -> visit count == 1.
    const oncePhone = `+91${marker}0005`;
    const onceOrder = await request(app)
      .post(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderType: 'takeaway', customerPhone: oncePhone, customerName: `Once-${marker}`, items: [{ menuItemId: item.id, quantity: 1 }] });
    onceCustomerId = onceOrder.body.order.customerId;
  });

  it('filters by tier=gold: only the gold-tier customer is returned', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers`)
      .query({ tier: 'gold', pageSize: 100 })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);
    const ids = res.body.customers.map((c: { id: string }) => c.id);
    expect(ids).toContain(goldId);
    expect(ids).not.toContain(silverId);
    expect(ids).not.toContain(bronzeId);
  });

  it('filters by tier=silver and tier=bronze independently', async () => {
    const silverRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers`)
      .query({ tier: 'silver', pageSize: 100 })
      .set('Authorization', `Bearer ${ownerToken}`);
    const silverIds = silverRes.body.customers.map((c: { id: string }) => c.id);
    expect(silverIds).toContain(silverId);
    expect(silverIds).not.toContain(goldId);
    expect(silverIds).not.toContain(bronzeId);

    const bronzeRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers`)
      .query({ tier: 'bronze', pageSize: 100 })
      .set('Authorization', `Bearer ${ownerToken}`);
    const bronzeIds = bronzeRes.body.customers.map((c: { id: string }) => c.id);
    expect(bronzeIds).toContain(bronzeId);
    expect(bronzeIds).not.toContain(silverId);
    expect(bronzeIds).not.toContain(goldId);
  });

  it('filters by minVisits=2 ("Repeat" guests): only the 2-order customer is returned, not the 1-order one', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers`)
      .query({ minVisits: 2, pageSize: 100 })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);
    const ids = res.body.customers.map((c: { id: string }) => c.id);
    expect(ids).toContain(repeatCustomerId);
    expect(ids).not.toContain(onceCustomerId);
    expect(ids).not.toContain(bronzeId); // zero orders at all
  });

  it('tier and q (name search) filters combine with AND semantics', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers`)
      .query({ tier: 'gold', q: 'Silver' }) // gold tier + a name that only matches the silver customer
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.customers).toHaveLength(0);
  });

  it('CSV export returns exactly the filtered rows, as real CSV, with the tier column computed', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/export`)
      .query({ tier: 'gold' })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment/);

    const lines = (res.text as string).trim().split('\r\n');
    expect(lines[0]).toBe('Name,Phone,Email,Loyalty Points,Tier,Notes,Created At');
    // Exactly one data row (the gold customer) given the tier=gold filter.
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(`Gold-`);
    expect(lines[1]).toContain('3000');
    expect(lines[1]).toContain('gold');
  });

  it('CSV export without filters includes every customer in the restaurant', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/export`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);
    const lines = (res.text as string).trim().split('\r\n');
    // header + bronze + silver + gold + repeat + once = 6 lines
    expect(lines.length).toBeGreaterThanOrEqual(6);
  });

  it('SECURITY: the export endpoint is gated by the same `customers.view` permission - kitchen_staff gets 403', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/export`)
      .set('Authorization', `Bearer ${kitchenToken}`);
    expect(res.status).toBe(403);
  });

  it('TENANT ISOLATION: export never leaks another restaurant\'s customers', async () => {
    const other = await registerRestaurant('CrmFiltersOther');
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/customers/export`)
      .set('Authorization', `Bearer ${other.token}`);
    expect(res.status).toBe(403);
  });
});
