import { randomUUID } from 'crypto';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { sequelize, Ingredient, StockMovement } from '../src/models';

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

async function createCategory(token: string, restaurantId: string, name: string) {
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

async function cancelOrder(token: string, restaurantId: string, orderId: string, cancelReason: string) {
  const res = await request(app)
    .patch(`/api/restaurants/${restaurantId}/orders/${orderId}/status`)
    .set('Authorization', `Bearer ${token}`)
    .send({ status: 'cancelled', cancelReason });
  expect(res.status).toBe(200);
  return res.body.order;
}

async function advanceToServed(token: string, restaurantId: string, orderId: string) {
  for (const status of ['accepted', 'preparing', 'ready', 'served']) {
    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status });
    expect(res.status).toBe(200);
  }
}

async function recordPayment(token: string, restaurantId: string, orderId: string, amount: number, method: string) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/payments`)
    .set('Authorization', `Bearer ${token}`)
    .send({ orderId, amount, method });
  expect(res.status).toBe(201);
  return res.body.payment;
}

/** Directly rewrites an order's created_at (no API supports backdating - the
 * server always stamps "now" at creation, by design). Used ONLY to simulate
 * "an order placed N days ago" so the date-range presets (last7days vs
 * last30days) can be tested deterministically against known data, exactly
 * the kind of direct-DB setup auth.register.test.ts already does via the
 * `User`/`Restaurant` models. */
async function backdateOrder(orderId: string, daysAgo: number) {
  await sequelize.query('UPDATE orders SET created_at = now() - make_interval(days => :daysAgo) WHERE id = :orderId', {
    replacements: { orderId, daysAgo },
  });
}

describe('Reports & Analytics', () => {
  let ownerToken: string;
  let restaurantId: string;
  let categoryMains: { id: string };
  let categoryDrinks: { id: string };
  let itemA: { id: string }; // price 100, gst 5%
  let itemB: { id: string }; // price 50, gst 10%
  let orderToday1: { id: string; totalAmount: number }; // itemA x2 -> 210
  let orderToday2: { id: string; totalAmount: number }; // itemB x3 -> 165
  let orderCancelled: { id: string }; // itemA x1, cancelled
  let orderOld: { id: string }; // itemA x1, backdated 8 days ago

  beforeAll(async () => {
    const owner = await registerRestaurant('ReportsCo');
    ownerToken = owner.token;
    restaurantId = owner.restaurantId;

    categoryMains = await createCategory(ownerToken, restaurantId, `Mains ${randomUUID()}`);
    categoryDrinks = await createCategory(ownerToken, restaurantId, `Drinks ${randomUUID()}`);
    itemA = await createMenuItem(ownerToken, restaurantId, categoryMains.id, { basePrice: 100, gstRate: 5 });
    itemB = await createMenuItem(ownerToken, restaurantId, categoryDrinks.id, { basePrice: 50, gstRate: 10 });

    orderToday1 = await createTakeawayOrder(ownerToken, restaurantId, itemA.id, 2); // 200 + 10 tax = 210
    orderToday2 = await createTakeawayOrder(ownerToken, restaurantId, itemB.id, 3); // 150 + 15 tax = 165

    const toCancel = await createTakeawayOrder(ownerToken, restaurantId, itemA.id, 1); // 100 + 5 = 105
    orderCancelled = await cancelOrder(ownerToken, restaurantId, toCancel.id, 'Customer changed mind');

    const old = await createTakeawayOrder(ownerToken, restaurantId, itemA.id, 1); // 100 + 5 = 105
    orderOld = old;
    await backdateOrder(old.id, 8);

    // Billing: get both "today" orders paid, one per method, so
    // payment-method-breakdown has real, known data.
    await advanceToServed(ownerToken, restaurantId, orderToday1.id);
    await recordPayment(ownerToken, restaurantId, orderToday1.id, orderToday1.totalAmount, 'cash');
    await advanceToServed(ownerToken, restaurantId, orderToday2.id);
    await recordPayment(ownerToken, restaurantId, orderToday2.id, orderToday2.totalAmount, 'card');

    // Inventory: fabricate a stock movement directly against the real
    // Ingredient/StockMovement models (StockMovement/Ingredient are owned by
    // the Inventory module; this bypasses its recipe/order wiring on purpose
    // - this test only verifies THIS module's aggregation over
    // stock_movements, not the Inventory module's own business logic).
    const ingredient = await Ingredient.create({
      restaurantId,
      name: `Cheese ${randomUUID()}`,
      unit: 'kg',
      currentStock: 95,
      costPerUnit: 10,
    });
    await StockMovement.create({
      restaurantId,
      ingredientId: ingredient.id,
      type: 'sale_deduction',
      quantity: -5,
      stockAfter: 95,
    });
  });

  describe('daily-sales', () => {
    it('computes total revenue / order count / average order value for "today", excluding cancelled and older orders', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/daily-sales`)
        .query({ range: 'today' })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      const { report } = res.body;
      expect(report.totalRevenue).toBe(375); // 210 + 165, cancelled (105) and 8-days-ago (105) excluded
      expect(report.totalOrders).toBe(2);
      expect(report.averageOrderValue).toBe(187.5);
      expect(report.breakdown).toHaveLength(1); // "today" is a single day
      expect(report.breakdown[0].revenue).toBe(375);
      expect(report.breakdown[0].orderCount).toBe(2);
    });

    it('last7days excludes the order backdated 8 days ago; last30days includes it', async () => {
      const last7 = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/daily-sales`)
        .query({ range: 'last7days' })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(last7.status).toBe(200);
      expect(last7.body.report.totalRevenue).toBe(375);
      expect(last7.body.report.totalOrders).toBe(2);
      expect(last7.body.report.breakdown).toHaveLength(7);

      const last30 = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/daily-sales`)
        .query({ range: 'last30days' })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(last30.status).toBe(200);
      expect(last30.body.report.totalRevenue).toBe(480); // + 105 from the 8-days-ago order
      expect(last30.body.report.totalOrders).toBe(3);
      expect(last30.body.report.breakdown).toHaveLength(30);
    });

    it('supports an explicit custom range', async () => {
      const today = new Date().toISOString().slice(0, 10);
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/daily-sales`)
        .query({ range: 'custom', start: today, end: today })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      expect(res.body.report.totalRevenue).toBe(375);
    });

    it('rejects range=custom with no start/end', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/daily-sales`)
        .query({ range: 'custom' })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(400);
    });

    it('rejects an unknown range value', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/daily-sales`)
        .query({ range: 'this-month' })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(400);
    });
  });

  describe('sales-by-category', () => {
    it('groups revenue by the menu item\'s category, with correct shares', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/sales-by-category`)
        .query({ range: 'today' })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      const { report } = res.body;
      expect(report.totalRevenue).toBe(350); // 200 (Mains) + 150 (Drinks), excludes cancelled/old

      const mains = report.categories.find((c: { categoryId: string }) => c.categoryId === categoryMains.id);
      const drinks = report.categories.find((c: { categoryId: string }) => c.categoryId === categoryDrinks.id);
      expect(mains.revenue).toBe(200);
      expect(mains.quantity).toBe(2);
      expect(mains.sharePct).toBeCloseTo(57.14, 1);
      expect(drinks.revenue).toBe(150);
      expect(drinks.quantity).toBe(3);
      expect(drinks.sharePct).toBeCloseTo(42.86, 1);
    });
  });

  describe('best-sellers / worst-sellers', () => {
    it('ranks by quantity sold by default', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/best-sellers`)
        .query({ range: 'today' })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      const { report } = res.body;
      expect(report.bestSellers[0].menuItemId).toBe(itemB.id); // qty 3
      expect(report.bestSellers[0].quantitySold).toBe(3);
      expect(report.bestSellers[1].menuItemId).toBe(itemA.id); // qty 2 (today only)
      expect(report.bestSellers[1].quantitySold).toBe(2);
      expect(report.worstSellers[0].menuItemId).toBe(itemA.id);
    });

    it('ranks by revenue when sortBy=revenue', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/best-sellers`)
        .query({ range: 'today', sortBy: 'revenue' })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      expect(res.body.report.bestSellers[0].menuItemId).toBe(itemA.id); // 200 > 150
      expect(res.body.report.bestSellers[0].revenue).toBe(200);
    });

    it('respects the limit parameter', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/best-sellers`)
        .query({ range: 'today', limit: 1 })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      expect(res.body.report.bestSellers).toHaveLength(1);
      expect(res.body.report.worstSellers).toHaveLength(1);
    });
  });

  describe('payment-method-breakdown', () => {
    it('groups completed payments by method with correct totals', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/payment-method-breakdown`)
        .query({ range: 'today' })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      const { report } = res.body;
      expect(report.totalNetRevenue).toBe(375);
      const cash = report.methods.find((m: { method: string }) => m.method === 'cash');
      const card = report.methods.find((m: { method: string }) => m.method === 'card');
      expect(cash.grossAmount).toBe(210);
      expect(cash.paymentCount).toBe(1);
      expect(card.grossAmount).toBe(165);
      expect(card.paymentCount).toBe(1);
    });
  });

  describe('payment-method-breakdown sharePct', () => {
    it('adds a count-based % split alongside the existing amount fields', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/payment-method-breakdown`)
        .query({ range: 'today' })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      const { report } = res.body;
      expect(report.totalPaymentCount).toBe(2);
      const cash = report.methods.find((m: { method: string }) => m.method === 'cash');
      const card = report.methods.find((m: { method: string }) => m.method === 'card');
      expect(cash.sharePct).toBeCloseTo(50, 1);
      expect(card.sharePct).toBeCloseTo(50, 1);
    });
  });

  describe('payment-status / order-channel / order-type breakdowns, and item-wise sales', () => {
    let breakdownRestaurantId: string;
    let breakdownOwnerToken: string;
    let itemAlpha: { id: string; name: string };
    let itemBeta: { id: string; name: string };

    async function createFloorHelper(token: string, restId: string) {
      const res = await request(app)
        .post(`/api/restaurants/${restId}/floors`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: `Floor ${randomUUID()}` });
      expect(res.status).toBe(201);
      return res.body.floor;
    }

    async function createTableHelper(token: string, restId: string, floorId: string) {
      const res = await request(app)
        .post(`/api/restaurants/${restId}/tables`)
        .set('Authorization', `Bearer ${token}`)
        .send({ floorId, tableNumber: `T-${randomUUID()}`, capacity: 4 });
      expect(res.status).toBe(201);
      return res.body.table;
    }

    async function openSession(token: string, restId: string, tableId: string) {
      const res = await request(app)
        .post(`/api/restaurants/${restId}/tables/${tableId}/sessions`)
        .set('Authorization', `Bearer ${token}`)
        .send();
      expect(res.status).toBe(201);
      return res.body.session;
    }

    async function createDineInOrder(token: string, restId: string, tableSessionId: string, itemId: string, quantity = 1) {
      const res = await request(app)
        .post(`/api/restaurants/${restId}/orders`)
        .set('Authorization', `Bearer ${token}`)
        .send({ orderType: 'dine_in', tableSessionId, items: [{ menuItemId: itemId, quantity }] });
      expect(res.status).toBe(201);
      return res.body.order;
    }

    async function quickJoin(qrToken: string) {
      const res = await request(app).post(`/api/public/tables/${qrToken}/group/quick`).send({});
      expect(res.status).toBe(201);
      return res.body as { participantToken: string };
    }

    async function placePublicOrder(qrToken: string, participantToken: string, itemId: string, quantity: number) {
      const res = await request(app)
        .post(`/api/public/tables/${qrToken}/orders`)
        .send({ items: [{ menuItemId: itemId, quantity }], participantToken });
      expect(res.status).toBe(201);
      return res.body.order;
    }

    async function refund(token: string, restId: string, paymentId: string, amount: number) {
      const res = await request(app)
        .post(`/api/restaurants/${restId}/payments/${paymentId}/refund`)
        .set('Authorization', `Bearer ${token}`)
        .send({ amount, reason: 'Test refund' });
      expect(res.status).toBe(201);
      return res.body;
    }

    beforeAll(async () => {
      const owner = await registerRestaurant('ReportsBreakdownCo');
      breakdownOwnerToken = owner.token;
      breakdownRestaurantId = owner.restaurantId;

      const category = await createCategory(breakdownOwnerToken, breakdownRestaurantId, `Cat ${randomUUID()}`);
      itemAlpha = await createMenuItem(breakdownOwnerToken, breakdownRestaurantId, category.id, {
        name: `AlphaBurger ${randomUUID()}`,
        basePrice: 100,
        gstRate: 0,
      });
      itemBeta = await createMenuItem(breakdownOwnerToken, breakdownRestaurantId, category.id, {
        name: `BetaPizza ${randomUUID()}`,
        basePrice: 50,
        gstRate: 0,
      });

      // Order 1: takeaway, staff-placed, itemAlpha x1 = 100, paid in full (cash).
      const order1 = await createTakeawayOrder(breakdownOwnerToken, breakdownRestaurantId, itemAlpha.id, 1);
      await advanceToServed(breakdownOwnerToken, breakdownRestaurantId, order1.id);
      await recordPayment(breakdownOwnerToken, breakdownRestaurantId, order1.id, 100, 'cash');

      // Order 2: takeaway, staff-placed, itemAlpha x1 = 100, paid (card) then fully refunded -> paymentStatus 'refunded'.
      const order2 = await createTakeawayOrder(breakdownOwnerToken, breakdownRestaurantId, itemAlpha.id, 1);
      await advanceToServed(breakdownOwnerToken, breakdownRestaurantId, order2.id);
      const payment2 = await recordPayment(breakdownOwnerToken, breakdownRestaurantId, order2.id, 100, 'card');
      await refund(breakdownOwnerToken, breakdownRestaurantId, payment2.id, 100);

      // Order 3: takeaway, staff-placed, itemBeta x1 = 50, left unpaid.
      await createTakeawayOrder(breakdownOwnerToken, breakdownRestaurantId, itemBeta.id, 1);

      // Order 4: dine-in, staff-placed, itemAlpha x1 = 100, left unpaid.
      const floor = await createFloorHelper(breakdownOwnerToken, breakdownRestaurantId);
      const table = await createTableHelper(breakdownOwnerToken, breakdownRestaurantId, floor.id);
      const session = await openSession(breakdownOwnerToken, breakdownRestaurantId, table.id);
      await createDineInOrder(breakdownOwnerToken, breakdownRestaurantId, session.id, itemAlpha.id, 1);

      // Order 5: dine-in, public QR self-order (createdByUserId null), itemBeta x2 = 100, left unpaid.
      const qrTable = await createTableHelper(breakdownOwnerToken, breakdownRestaurantId, floor.id);
      const { participantToken } = await quickJoin(qrTable.qrToken);
      await placePublicOrder(qrTable.qrToken, participantToken, itemBeta.id, 2);
    });

    describe('payment-status-breakdown', () => {
      it('splits the 5 known orders by payment status with correct counts/revenue/%', async () => {
        const res = await request(app)
          .get(`/api/restaurants/${breakdownRestaurantId}/reports/payment-status-breakdown`)
          .query({ range: 'today' })
          .set('Authorization', `Bearer ${breakdownOwnerToken}`);
        expect(res.status).toBe(200);
        const { report } = res.body;
        expect(report.totalOrders).toBe(5);

        const paid = report.statuses.find((s: { paymentStatus: string }) => s.paymentStatus === 'paid');
        const refunded = report.statuses.find((s: { paymentStatus: string }) => s.paymentStatus === 'refunded');
        const unpaid = report.statuses.find((s: { paymentStatus: string }) => s.paymentStatus === 'unpaid');

        expect(paid.orderCount).toBe(1);
        expect(paid.revenue).toBe(100);
        expect(paid.sharePct).toBeCloseTo(20, 1);

        expect(refunded.orderCount).toBe(1);
        expect(refunded.revenue).toBe(100);
        expect(refunded.sharePct).toBeCloseTo(20, 1);

        expect(unpaid.orderCount).toBe(3);
        expect(unpaid.revenue).toBe(250); // 50 (order3) + 100 (order4) + 100 (order5)
        expect(unpaid.sharePct).toBeCloseTo(60, 1);
      });
    });

    describe('order-channel-breakdown', () => {
      it('splits staff-placed vs. public QR self-orders using createdByUserId', async () => {
        const res = await request(app)
          .get(`/api/restaurants/${breakdownRestaurantId}/reports/order-channel-breakdown`)
          .query({ range: 'today' })
          .set('Authorization', `Bearer ${breakdownOwnerToken}`);
        expect(res.status).toBe(200);
        const { report } = res.body;
        expect(report.totalOrders).toBe(5);

        const staff = report.channels.find((c: { channel: string }) => c.channel === 'staff_placed');
        const qr = report.channels.find((c: { channel: string }) => c.channel === 'qr_self_order');
        expect(staff.orderCount).toBe(4);
        expect(staff.sharePct).toBeCloseTo(80, 1);
        expect(qr.orderCount).toBe(1);
        expect(qr.sharePct).toBeCloseTo(20, 1);
      });
    });

    describe('order-type-split', () => {
      it('splits dine-in vs. takeaway orders', async () => {
        const res = await request(app)
          .get(`/api/restaurants/${breakdownRestaurantId}/reports/order-type-split`)
          .query({ range: 'today' })
          .set('Authorization', `Bearer ${breakdownOwnerToken}`);
        expect(res.status).toBe(200);
        const { report } = res.body;
        expect(report.totalOrders).toBe(5);

        const takeaway = report.orderTypes.find((t: { orderType: string }) => t.orderType === 'takeaway');
        const dineIn = report.orderTypes.find((t: { orderType: string }) => t.orderType === 'dine_in');
        expect(takeaway.orderCount).toBe(3);
        expect(takeaway.sharePct).toBeCloseTo(60, 1);
        expect(dineIn.orderCount).toBe(2);
        expect(dineIn.sharePct).toBeCloseTo(40, 1);
      });
    });

    describe('item-wise-sales', () => {
      it('aggregates quantity/order-count/revenue per item, ranked by revenue', async () => {
        const res = await request(app)
          .get(`/api/restaurants/${breakdownRestaurantId}/reports/item-wise-sales`)
          .query({ range: 'today' })
          .set('Authorization', `Bearer ${breakdownOwnerToken}`);
        expect(res.status).toBe(200);
        const { report } = res.body;
        expect(report.pagination.total).toBe(2);
        expect(report.items[0].itemName).toBe(itemAlpha.name); // 300 revenue > 150
        expect(report.items[0].quantitySold).toBe(3);
        expect(report.items[0].orderCount).toBe(3);
        expect(report.items[0].revenue).toBe(300);
        expect(report.items[1].itemName).toBe(itemBeta.name);
        expect(report.items[1].quantitySold).toBe(3);
        expect(report.items[1].orderCount).toBe(2);
        expect(report.items[1].revenue).toBe(150);
      });

      it('searches by item name (case-insensitive, partial match)', async () => {
        const res = await request(app)
          .get(`/api/restaurants/${breakdownRestaurantId}/reports/item-wise-sales`)
          .query({ range: 'today', search: 'alphaburger' })
          .set('Authorization', `Bearer ${breakdownOwnerToken}`);
        expect(res.status).toBe(200);
        const { report } = res.body;
        expect(report.items).toHaveLength(1);
        expect(report.items[0].itemName).toBe(itemAlpha.name);
      });

      it('paginates with pageSize', async () => {
        const res = await request(app)
          .get(`/api/restaurants/${breakdownRestaurantId}/reports/item-wise-sales`)
          .query({ range: 'today', pageSize: 1, page: 2 })
          .set('Authorization', `Bearer ${breakdownOwnerToken}`);
        expect(res.status).toBe(200);
        const { report } = res.body;
        expect(report.pagination).toEqual({ page: 2, pageSize: 1, total: 2, totalPages: 2 });
        expect(report.items).toHaveLength(1);
        expect(report.items[0].itemName).toBe(itemBeta.name);
      });

      it('CSV export returns every matching row for the range', async () => {
        const res = await request(app)
          .get(`/api/restaurants/${breakdownRestaurantId}/reports/item-wise-sales/export`)
          .query({ range: 'today' })
          .set('Authorization', `Bearer ${breakdownOwnerToken}`);
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toMatch(/text\/csv/);
        expect(res.headers['content-disposition']).toMatch(/attachment; filename="item-wise-sales-.*\.csv"/);
        const lines = res.text.trim().split('\r\n');
        expect(lines[0]).toBe('Item,Quantity Sold,Order Count,Revenue');
        expect(lines).toHaveLength(3); // header + 2 items
        expect(res.text).toContain(itemAlpha.name);
        expect(res.text).toContain(itemBeta.name);
      });

      it('Excel export returns a real SpreadsheetML workbook with every matching row', async () => {
        const res = await request(app)
          .get(`/api/restaurants/${breakdownRestaurantId}/reports/item-wise-sales/export-excel`)
          .query({ range: 'today' })
          .set('Authorization', `Bearer ${breakdownOwnerToken}`);
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toMatch(/application\/vnd\.ms-excel/);
        expect(res.headers['content-disposition']).toMatch(/attachment; filename="item-wise-sales-.*\.xls"/);
        expect(res.text).toContain('<?mso-application progid="Excel.Sheet"?>');
        expect(res.text).toContain(itemAlpha.name);
        expect(res.text).toContain(itemBeta.name);
      });
    });
  });

  describe('order-cancellation-analysis', () => {
    it('reports the cancelled count/rate and reason breakdown for "today"', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/order-cancellation-analysis`)
        .query({ range: 'today' })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      const { report } = res.body;
      expect(report.totalOrders).toBe(3); // the 2 paid + the 1 cancelled, NOT the 8-days-ago order
      expect(report.cancelledCount).toBe(1);
      expect(report.cancellationRatePct).toBeCloseTo(33.33, 1);
      expect(report.reasonBreakdown).toEqual([{ reason: 'Customer changed mind', count: 1 }]);
    });
  });

  describe('inventory-consumption', () => {
    it('aggregates sale_deduction stock movements over the range', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/inventory-consumption`)
        .query({ range: 'today' })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      const { report } = res.body;
      expect(report.ingredients).toHaveLength(1);
      expect(report.ingredients[0].quantityUsed).toBe(5);
      expect(report.ingredients[0].unit).toBe('kg');
      expect(report.ingredients[0].estimatedCost).toBe(50);
    });
  });

  describe('table-occupancy', () => {
    it('counts sessions per table and ranks busiest tables', async () => {
      const floorRes = await request(app)
        .post(`/api/restaurants/${restaurantId}/floors`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: `Floor ${randomUUID()}` });
      expect(floorRes.status).toBe(201);
      const floorId = floorRes.body.floor.id;

      const busyTableRes = await request(app)
        .post(`/api/restaurants/${restaurantId}/tables`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ floorId, tableNumber: `BUSY-${randomUUID()}`, capacity: 4 });
      const busyTableId = busyTableRes.body.table.id;

      const quietTableRes = await request(app)
        .post(`/api/restaurants/${restaurantId}/tables`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ floorId, tableNumber: `QUIET-${randomUUID()}`, capacity: 4 });
      const quietTableId = quietTableRes.body.table.id;

      for (let i = 0; i < 2; i++) {
        const session = await request(app)
          .post(`/api/restaurants/${restaurantId}/tables/${busyTableId}/sessions`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send();
        expect(session.status).toBe(201);
        const close = await request(app)
          .patch(`/api/restaurants/${restaurantId}/tables/${busyTableId}/sessions/${session.body.session.id}/close`)
          .set('Authorization', `Bearer ${ownerToken}`);
        expect(close.status).toBe(200);

        // closeSession leaves the table "awaiting_cleaning" (see
        // tableService.ts) - reset it to "available" so the next loop
        // iteration can open a fresh session on the same table.
        const reset = await request(app)
          .patch(`/api/restaurants/${restaurantId}/tables/${busyTableId}/status`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ status: 'available' });
        expect(reset.status).toBe(200);
      }

      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/table-occupancy`)
        .query({ range: 'today' })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      const { report } = res.body;

      const busy = report.tables.find((t: { tableId: string }) => t.tableId === busyTableId);
      const quiet = report.tables.find((t: { tableId: string }) => t.tableId === quietTableId);
      expect(busy.sessionCount).toBe(2);
      expect(quiet.sessionCount).toBe(0);
      expect(report.busiestTables[0].tableId).toBe(busyTableId);
    });
  });

  describe('CSV export', () => {
    it('daily-sales/export returns a real, parseable CSV file', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/daily-sales/export`)
        .query({ range: 'today' })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
      expect(res.headers['content-disposition']).toMatch(/attachment; filename="daily-sales-.*\.csv"/);
      const lines = res.text.trim().split('\r\n');
      expect(lines[0]).toBe('Date,Order Count,Revenue');
      expect(lines).toHaveLength(2); // header + 1 day of data
      expect(lines[1]).toContain('375');
    });

    it('sales-by-category/export returns a real, parseable CSV file', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/sales-by-category/export`)
        .query({ range: 'today' })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
      expect(res.headers['content-disposition']).toMatch(/attachment; filename="sales-by-category-.*\.csv"/);
      const lines = res.text.trim().split('\r\n');
      expect(lines[0]).toBe('Category,Quantity Sold,Revenue,Share %');
      expect(lines).toHaveLength(3); // header + Mains + Drinks
    });
  });

  describe('Permission enforcement (reports.view required)', () => {
    it('owner and manager (reports.view) can view reports; cashier/kitchen_staff/waiter cannot', async () => {
      const ownerDemo = await login('owner@goldenspoon.demo', 'Password123!');
      const managerDemo = await login('manager@goldenspoon.demo', 'Password123!');
      const cashierDemo = await login('cashier@goldenspoon.demo', 'Password123!');
      const kitchenDemo = await login('kitchen@goldenspoon.demo', 'Password123!');
      const waiterDemo = await login('waiter@goldenspoon.demo', 'Password123!');
      const demoRestaurantId = await restaurantIdFor(ownerDemo);

      for (const token of [ownerDemo, managerDemo]) {
        const res = await request(app)
          .get(`/api/restaurants/${demoRestaurantId}/reports/daily-sales`)
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(200);
      }

      for (const token of [cashierDemo, kitchenDemo, waiterDemo]) {
        const res = await request(app)
          .get(`/api/restaurants/${demoRestaurantId}/reports/daily-sales`)
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(403);
      }
    });

    it('rejects an unauthenticated request', async () => {
      const res = await request(app).get(`/api/restaurants/${restaurantId}/reports/daily-sales`);
      expect(res.status).toBe(401);
    });
  });

  describe('Tenant isolation', () => {
    it("restaurant B's owner cannot view restaurant A's reports", async () => {
      const b = await registerRestaurant('ReportsTenantB');
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/reports/daily-sales`)
        .set('Authorization', `Bearer ${b.token}`);
      expect(res.status).toBe(403);
    });

    it("restaurant B's own (empty) reports never include restaurant A's data", async () => {
      const b = await registerRestaurant('ReportsTenantIsolationB');
      const res = await request(app)
        .get(`/api/restaurants/${b.restaurantId}/reports/daily-sales`)
        .query({ range: 'last30days' })
        .set('Authorization', `Bearer ${b.token}`);
      expect(res.status).toBe(200);
      expect(res.body.report.totalRevenue).toBe(0);
      expect(res.body.report.totalOrders).toBe(0);
    });
  });
});
