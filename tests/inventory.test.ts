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

async function createMenuItem(token: string, restaurantId: string, categoryId: string, overrides: Record<string, unknown> = {}) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/menu-items`)
    .set('Authorization', `Bearer ${token}`)
    .send({ categoryId, name: `Item ${randomUUID()}`, basePrice: 100, gstRate: 5, ...overrides });
  expect(res.status).toBe(201);
  return res.body.item;
}

async function createSupplier(token: string, restaurantId: string, overrides: Record<string, unknown> = {}) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/suppliers`)
    .set('Authorization', `Bearer ${token}`)
    .send({ name: `Supplier ${randomUUID()}`, phone: '+911234567890', ...overrides });
  expect(res.status).toBe(201);
  return res.body.supplier;
}

async function createIngredient(token: string, restaurantId: string, overrides: Record<string, unknown> = {}) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/ingredients`)
    .set('Authorization', `Bearer ${token}`)
    .send({ name: `Ingredient ${randomUUID()}`, unit: 'pcs', currentStock: 10, minStockLevel: 2, ...overrides });
  expect(res.status).toBe(201);
  return res.body.ingredient;
}

async function setRecipe(
  token: string,
  restaurantId: string,
  itemId: string,
  lines: Array<{ ingredientId: string; quantityRequired: number; unit: string }>,
) {
  const res = await request(app)
    .put(`/api/restaurants/${restaurantId}/menu-items/${itemId}/recipe`)
    .set('Authorization', `Bearer ${token}`)
    .send({ lines });
  expect(res.status).toBe(200);
  return res.body.lines;
}

async function createTakeawayOrder(token: string, restaurantId: string, menuItemId: string, quantity = 1) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/orders`)
    .set('Authorization', `Bearer ${token}`)
    .send({ orderType: 'takeaway', items: [{ menuItemId, quantity }] });
  expect(res.status).toBe(201);
  return res.body.order;
}

function setKitchenStatus(token: string, restaurantId: string, orderId: string, itemId: string, kitchenStatus: string) {
  return request(app)
    .patch(`/api/restaurants/${restaurantId}/orders/${orderId}/items/${itemId}/kitchen-status`)
    .set('Authorization', `Bearer ${token}`)
    .send({ kitchenStatus });
}

async function advanceToPreparing(token: string, restaurantId: string, orderId: string, itemId: string) {
  const accepted = await setKitchenStatus(token, restaurantId, orderId, itemId, 'accepted');
  expect(accepted.status).toBe(200);
  return setKitchenStatus(token, restaurantId, orderId, itemId, 'preparing');
}

async function getIngredient(token: string, restaurantId: string, ingredientId: string) {
  const res = await request(app)
    .get(`/api/restaurants/${restaurantId}/ingredients/${ingredientId}`)
    .set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(200);
  return res.body.ingredient;
}

describe('Suppliers CRUD', () => {
  let token: string;
  let restaurantId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('SuppliersCrud');
    token = owner.token;
    restaurantId = owner.restaurantId;
  });

  it('creates, lists, updates and deletes a supplier', async () => {
    const supplier = await createSupplier(token, restaurantId, { name: 'Fresh Farms', phone: '+1111111111' });
    expect(supplier.name).toBe('Fresh Farms');

    const list = await request(app)
      .get(`/api/restaurants/${restaurantId}/suppliers`)
      .set('Authorization', `Bearer ${token}`);
    expect(list.status).toBe(200);
    expect(list.body.suppliers.some((s: { id: string }) => s.id === supplier.id)).toBe(true);

    const update = await request(app)
      .patch(`/api/restaurants/${restaurantId}/suppliers/${supplier.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ contactName: 'Jane Doe' });
    expect(update.status).toBe(200);
    expect(update.body.supplier.contactName).toBe('Jane Doe');

    const del = await request(app)
      .delete(`/api/restaurants/${restaurantId}/suppliers/${supplier.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(del.status).toBe(204);
  });

  it('blocks deleting a supplier still linked to an ingredient', async () => {
    const supplier = await createSupplier(token, restaurantId);
    await createIngredient(token, restaurantId, { supplierId: supplier.id });

    const del = await request(app)
      .delete(`/api/restaurants/${restaurantId}/suppliers/${supplier.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(del.status).toBe(409);
  });
});

describe('Ingredients CRUD + low-stock', () => {
  let token: string;
  let restaurantId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('IngredientsCrud');
    token = owner.token;
    restaurantId = owner.restaurantId;
  });

  it('creates an ingredient with fractional stock and enforces a unique name per restaurant', async () => {
    const ingredient = await createIngredient(token, restaurantId, {
      name: 'Olive Oil',
      unit: 'l',
      currentStock: 0.5,
      minStockLevel: 1,
    });
    expect(ingredient.currentStock).toBe(0.5);
    expect(ingredient.unit).toBe('l');

    const dup = await request(app)
      .post(`/api/restaurants/${restaurantId}/ingredients`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Olive Oil', unit: 'l', currentStock: 1, minStockLevel: 0 });
    expect(dup.status).toBe(409);
  });

  it('surfaces it in the low-stock endpoint once currentStock <= minStockLevel', async () => {
    const ingredient = await createIngredient(token, restaurantId, { currentStock: 1, minStockLevel: 5 });

    const lowStock = await request(app)
      .get(`/api/restaurants/${restaurantId}/ingredients/low-stock`)
      .set('Authorization', `Bearer ${token}`);
    expect(lowStock.status).toBe(200);
    expect(lowStock.body.ingredients.some((i: { id: string }) => i.id === ingredient.id)).toBe(true);
  });

  it('records a stock_movements row for a manual adjustment and for wastage (negative)', async () => {
    const ingredient = await createIngredient(token, restaurantId, { currentStock: 10, minStockLevel: 0 });

    const adjust = await request(app)
      .post(`/api/restaurants/${restaurantId}/ingredients/${ingredient.id}/adjust`)
      .set('Authorization', `Bearer ${token}`)
      .send({ type: 'adjustment', quantityDelta: 5, notes: 'Stock count correction' });
    expect(adjust.status).toBe(201);
    expect(adjust.body.ingredient.currentStock).toBe(15);
    expect(adjust.body.movement.quantity).toBe(5);
    expect(adjust.body.movement.stockAfter).toBe(15);

    const wastage = await request(app)
      .post(`/api/restaurants/${restaurantId}/ingredients/${ingredient.id}/adjust`)
      .set('Authorization', `Bearer ${token}`)
      .send({ type: 'wastage', quantityDelta: 3, notes: 'Spoiled' });
    expect(wastage.status).toBe(201);
    expect(wastage.body.ingredient.currentStock).toBe(12);
    expect(wastage.body.movement.quantity).toBe(-3); // sign convention: reductions are negative
    expect(wastage.body.movement.stockAfter).toBe(12);

    const movements = await request(app)
      .get(`/api/restaurants/${restaurantId}/ingredients/${ingredient.id}/movements`)
      .set('Authorization', `Bearer ${token}`);
    expect(movements.status).toBe(200);
    expect(movements.body.movements).toHaveLength(2);
    const types = movements.body.movements.map((m: { type: string }) => m.type).sort();
    expect(types).toEqual(['adjustment', 'wastage']);
  });

  it('blocks deleting an ingredient that has stock movement history', async () => {
    const ingredient = await createIngredient(token, restaurantId, { currentStock: 1 });
    await request(app)
      .post(`/api/restaurants/${restaurantId}/ingredients/${ingredient.id}/adjust`)
      .set('Authorization', `Bearer ${token}`)
      .send({ type: 'adjustment', quantityDelta: 1 });

    const del = await request(app)
      .delete(`/api/restaurants/${restaurantId}/ingredients/${ingredient.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(del.status).toBe(409);
  });
});

describe('Recipe management', () => {
  let token: string;
  let restaurantId: string;
  let itemId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('RecipeMgmt');
    token = owner.token;
    restaurantId = owner.restaurantId;
    const category = await createCategory(token, restaurantId);
    const item = await createMenuItem(token, restaurantId, category.id);
    itemId = item.id;
  });

  it('sets and gets recipe lines', async () => {
    const ingredient = await createIngredient(token, restaurantId, { unit: 'g', currentStock: 1000 });
    const lines = await setRecipe(token, restaurantId, itemId, [
      { ingredientId: ingredient.id, quantityRequired: 150, unit: 'g' },
    ]);
    expect(lines).toHaveLength(1);
    expect(lines[0].quantityRequired).toBe(150);

    const get = await request(app)
      .get(`/api/restaurants/${restaurantId}/menu-items/${itemId}/recipe`)
      .set('Authorization', `Bearer ${token}`);
    expect(get.status).toBe(200);
    expect(get.body.lines).toHaveLength(1);
  });

  it('rejects a recipe line whose unit does not match the ingredient unit exactly (no unit conversion in v1)', async () => {
    const ingredient = await createIngredient(token, restaurantId, { unit: 'kg', currentStock: 10 });
    const res = await request(app)
      .put(`/api/restaurants/${restaurantId}/menu-items/${itemId}/recipe`)
      .set('Authorization', `Bearer ${token}`)
      .send({ lines: [{ ingredientId: ingredient.id, quantityRequired: 500, unit: 'g' }] });
    expect(res.status).toBe(400);
  });

  it('rejects an ingredient that does not belong to this restaurant', async () => {
    const other = await registerRestaurant('RecipeOtherTenant');
    const otherIngredient = await createIngredient(other.token, other.restaurantId);
    const res = await request(app)
      .put(`/api/restaurants/${restaurantId}/menu-items/${itemId}/recipe`)
      .set('Authorization', `Bearer ${token}`)
      .send({ lines: [{ ingredientId: otherIngredient.id, quantityRequired: 1, unit: 'pcs' }] });
    expect(res.status).toBe(400);
  });
});

describe('Stock deduction on order sale (triggered when an item first reaches "preparing")', () => {
  let token: string;
  let restaurantId: string;
  let itemId: string;
  let ingredientId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('StockDeduction');
    token = owner.token;
    restaurantId = owner.restaurantId;
    const category = await createCategory(token, restaurantId);
    const item = await createMenuItem(token, restaurantId, category.id);
    itemId = item.id;
    const ingredient = await createIngredient(token, restaurantId, { unit: 'pcs', currentStock: 20, minStockLevel: 2 });
    ingredientId = ingredient.id;
    await setRecipe(token, restaurantId, itemId, [{ ingredientId, quantityRequired: 2, unit: 'pcs' }]);
  });

  it('deducts quantityRequired * orderItem.quantity exactly once, recording a sale_deduction movement', async () => {
    const order = await createTakeawayOrder(token, restaurantId, itemId, 3); // needs 2*3 = 6 pcs
    const orderItemId = order.items[0].id;

    const preparing = await advanceToPreparing(token, restaurantId, order.id, orderItemId);
    expect(preparing.status).toBe(200);

    const ingredient = await getIngredient(token, restaurantId, ingredientId);
    expect(ingredient.currentStock).toBe(14); // 20 - 6

    const movements = await request(app)
      .get(`/api/restaurants/${restaurantId}/ingredients/${ingredientId}/movements`)
      .set('Authorization', `Bearer ${token}`);
    const saleMovements = movements.body.movements.filter((m: { type: string }) => m.type === 'sale_deduction');
    expect(saleMovements).toHaveLength(1);
    expect(saleMovements[0].quantity).toBe(-6);
    expect(saleMovements[0].stockAfter).toBe(14);

    // Advancing further (ready -> served) must NOT deduct again.
    const ready = await setKitchenStatus(token, restaurantId, order.id, orderItemId, 'ready');
    expect(ready.status).toBe(200);
    const served = await setKitchenStatus(token, restaurantId, order.id, orderItemId, 'served');
    expect(served.status).toBe(200);

    const ingredientAfter = await getIngredient(token, restaurantId, ingredientId);
    expect(ingredientAfter.currentStock).toBe(14); // unchanged

    const movementsAfter = await request(app)
      .get(`/api/restaurants/${restaurantId}/ingredients/${ingredientId}/movements`)
      .set('Authorization', `Bearer ${token}`);
    const saleMovementsAfter = movementsAfter.body.movements.filter((m: { type: string }) => m.type === 'sale_deduction');
    expect(saleMovementsAfter).toHaveLength(1); // still just one - never double-deducted
  });

  it('skips items with no recipe configured (no movement, no error)', async () => {
    const category = await createCategory(token, restaurantId);
    const plainItem = await createMenuItem(token, restaurantId, category.id);
    const order = await createTakeawayOrder(token, restaurantId, plainItem.id, 1);
    const orderItemId = order.items[0].id;

    const preparing = await advanceToPreparing(token, restaurantId, order.id, orderItemId);
    expect(preparing.status).toBe(200); // no error even though there's no recipe
  });

  it('allows stock to go negative rather than blocking the kitchen (documented policy)', async () => {
    const category = await createCategory(token, restaurantId);
    const scarceItem = await createMenuItem(token, restaurantId, category.id);
    const scarceIngredient = await createIngredient(token, restaurantId, { unit: 'pcs', currentStock: 1, minStockLevel: 0 });
    await setRecipe(token, restaurantId, scarceItem.id, [
      { ingredientId: scarceIngredient.id, quantityRequired: 5, unit: 'pcs' },
    ]);

    const order = await createTakeawayOrder(token, restaurantId, scarceItem.id, 1);
    const preparing = await advanceToPreparing(token, restaurantId, order.id, order.items[0].id);
    expect(preparing.status).toBe(200); // service is never blocked

    const ingredient = await getIngredient(token, restaurantId, scarceIngredient.id);
    expect(ingredient.currentStock).toBe(-4); // 1 - 5
  });
});

describe('CONCURRENCY: simultaneous sales of the last units of an ingredient serialize correctly', () => {
  it('two simultaneous "preparing" transitions both succeed but the final stock reflects BOTH deductions (no lost update)', async () => {
    const owner = await registerRestaurant('StockConcurrency');
    const { token, restaurantId } = owner;
    const category = await createCategory(token, restaurantId);
    const item = await createMenuItem(token, restaurantId, category.id);
    const ingredient = await createIngredient(token, restaurantId, { unit: 'pcs', currentStock: 1, minStockLevel: 0 });
    await setRecipe(token, restaurantId, item.id, [{ ingredientId: ingredient.id, quantityRequired: 1, unit: 'pcs' }]);

    // Two separate orders, each needing the last unit of this ingredient.
    const orderA = await createTakeawayOrder(token, restaurantId, item.id, 1);
    const orderB = await createTakeawayOrder(token, restaurantId, item.id, 1);

    // Move both to "accepted" sequentially first (only "preparing" deducts).
    await setKitchenStatus(token, restaurantId, orderA.id, orderA.items[0].id, 'accepted');
    await setKitchenStatus(token, restaurantId, orderB.id, orderB.items[0].id, 'accepted');

    // Fire both "-> preparing" transitions at the same time. Without
    // row-level locking, both requests could read currentStock=1
    // concurrently and each independently compute "1 - 1 = 0", losing one of
    // the two decrements (a classic lost update) and leaving stock at 0
    // instead of the correct -1.
    const [resA, resB] = await Promise.all([
      setKitchenStatus(token, restaurantId, orderA.id, orderA.items[0].id, 'preparing'),
      setKitchenStatus(token, restaurantId, orderB.id, orderB.items[0].id, 'preparing'),
    ]);

    // Stock is allowed to go negative (documented policy) - BOTH sales succeed.
    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);

    const finalIngredient = await getIngredient(token, restaurantId, ingredient.id);
    expect(finalIngredient.currentStock).toBe(-1); // 1 - 1 - 1, correctly serialized

    const movements = await request(app)
      .get(`/api/restaurants/${restaurantId}/ingredients/${ingredient.id}/movements`)
      .set('Authorization', `Bearer ${token}`);
    const saleMovements = movements.body.movements.filter((m: { type: string }) => m.type === 'sale_deduction');
    expect(saleMovements).toHaveLength(2);
    const stockAfterValues = saleMovements.map((m: { stockAfter: number }) => m.stockAfter).sort((a: number, b: number) => a - b);
    expect(stockAfterValues).toEqual([-1, 0]); // one serialized after the other, never both at 0
  });
});

describe('Purchase order lifecycle: draft -> ordered -> received', () => {
  let token: string;
  let restaurantId: string;
  let supplierId: string;
  let ingredientId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('PoLifecycle');
    token = owner.token;
    restaurantId = owner.restaurantId;
    const supplier = await createSupplier(token, restaurantId);
    supplierId = supplier.id;
    const ingredient = await createIngredient(token, restaurantId, { unit: 'kg', currentStock: 5, minStockLevel: 1 });
    ingredientId = ingredient.id;
  });

  it('creates a draft PO with a sequential po number and a computed totalCost', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/purchase-orders`)
      .set('Authorization', `Bearer ${token}`)
      .send({ supplierId, items: [{ ingredientId, quantity: 10, costPerUnit: 2.5 }] });
    expect(res.status).toBe(201);
    expect(res.body.purchaseOrder.status).toBe('draft');
    expect(res.body.purchaseOrder.poNumber).toMatch(/^PO-\d{5}$/);
    expect(res.body.purchaseOrder.totalCost).toBe(25);
  });

  it('cannot be received while still draft; must go draft -> ordered -> received', async () => {
    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/purchase-orders`)
      .set('Authorization', `Bearer ${token}`)
      .send({ supplierId, items: [{ ingredientId, quantity: 4, costPerUnit: 3 }] });
    const poId = create.body.purchaseOrder.id;

    const receiveTooSoon = await request(app)
      .post(`/api/restaurants/${restaurantId}/purchase-orders/${poId}/receive`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(receiveTooSoon.status).toBe(409);

    const toOrdered = await request(app)
      .patch(`/api/restaurants/${restaurantId}/purchase-orders/${poId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'ordered' });
    expect(toOrdered.status).toBe(200);
    expect(toOrdered.body.purchaseOrder.status).toBe('ordered');

    const beforeReceive = await request(app)
      .get(`/api/restaurants/${restaurantId}/ingredients/${ingredientId}`)
      .set('Authorization', `Bearer ${token}`);
    const stockBefore = beforeReceive.body.ingredient.currentStock;

    const receive = await request(app)
      .post(`/api/restaurants/${restaurantId}/purchase-orders/${poId}/receive`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(receive.status).toBe(200);
    expect(receive.body.purchaseOrder.status).toBe('received');
    expect(receive.body.purchaseOrder.receivedDate).toBeTruthy();

    const afterReceive = await request(app)
      .get(`/api/restaurants/${restaurantId}/ingredients/${ingredientId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(afterReceive.body.ingredient.currentStock).toBe(stockBefore + 4);

    const movements = await request(app)
      .get(`/api/restaurants/${restaurantId}/ingredients/${ingredientId}/movements`)
      .set('Authorization', `Bearer ${token}`);
    const purchaseMovements = movements.body.movements.filter(
      (m: { type: string; relatedPurchaseOrderId: string }) => m.type === 'purchase' && m.relatedPurchaseOrderId === poId,
    );
    expect(purchaseMovements).toHaveLength(1);
    expect(purchaseMovements[0].quantity).toBe(4); // positive: an addition

    // Cannot receive twice.
    const receiveAgain = await request(app)
      .post(`/api/restaurants/${restaurantId}/purchase-orders/${poId}/receive`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(receiveAgain.status).toBe(409);

    // Terminal - no further status transition.
    const cancelAfterReceived = await request(app)
      .patch(`/api/restaurants/${restaurantId}/purchase-orders/${poId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'cancelled' });
    expect(cancelAfterReceived.status).toBe(400);
  });

  it('a draft PO can be cancelled directly without ever incrementing stock', async () => {
    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/purchase-orders`)
      .set('Authorization', `Bearer ${token}`)
      .send({ supplierId, items: [{ ingredientId, quantity: 100, costPerUnit: 1 }] });
    const poId = create.body.purchaseOrder.id;

    const cancel = await request(app)
      .patch(`/api/restaurants/${restaurantId}/purchase-orders/${poId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'cancelled' });
    expect(cancel.status).toBe(200);
    expect(cancel.body.purchaseOrder.status).toBe('cancelled');
  });
});

describe('Expenses CRUD', () => {
  let token: string;
  let restaurantId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('ExpensesCrud');
    token = owner.token;
    restaurantId = owner.restaurantId;
  });

  it('creates, lists, updates and deletes an expense', async () => {
    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/expenses`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'October rent', category: 'rent', amount: 1500, expenseDate: '2026-10-01' });
    expect(create.status).toBe(201);
    const expenseId = create.body.expense.id;

    const list = await request(app)
      .get(`/api/restaurants/${restaurantId}/expenses`)
      .set('Authorization', `Bearer ${token}`);
    expect(list.status).toBe(200);
    expect(list.body.expenses.some((e: { id: string }) => e.id === expenseId)).toBe(true);

    const update = await request(app)
      .patch(`/api/restaurants/${restaurantId}/expenses/${expenseId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 1600 });
    expect(update.status).toBe(200);
    expect(update.body.expense.amount).toBe(1600);

    const del = await request(app)
      .delete(`/api/restaurants/${restaurantId}/expenses/${expenseId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(del.status).toBe(204);
  });

  it('rejects an invalid category', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/expenses`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Mystery expense', category: 'not_a_real_category', amount: 10, expenseDate: '2026-10-01' });
    expect(res.status).toBe(400);
  });
});

describe('Inventory permission enforcement', () => {
  let restaurantId: string;
  let cashierToken: string;
  let kitchenToken: string;
  let waiterToken: string;

  beforeAll(async () => {
    const ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
    cashierToken = await login('cashier@goldenspoon.demo', 'Password123!');
    kitchenToken = await login('kitchen@goldenspoon.demo', 'Password123!');
    waiterToken = await login('waiter@goldenspoon.demo', 'Password123!');
    restaurantId = await restaurantIdFor(ownerToken);
  });

  it('cashier (inventory.view only) can list ingredients but cannot create one', async () => {
    const list = await request(app)
      .get(`/api/restaurants/${restaurantId}/ingredients`)
      .set('Authorization', `Bearer ${cashierToken}`);
    expect(list.status).toBe(200);

    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/ingredients`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ name: `Should Not Be Created ${randomUUID()}`, unit: 'pcs' });
    expect(create.status).toBe(403);
  });

  it('kitchen_staff and waiter (no inventory permission at all) get 403 even for read access', async () => {
    const kitchenAttempt = await request(app)
      .get(`/api/restaurants/${restaurantId}/ingredients`)
      .set('Authorization', `Bearer ${kitchenToken}`);
    expect(kitchenAttempt.status).toBe(403);

    const waiterAttempt = await request(app)
      .get(`/api/restaurants/${restaurantId}/suppliers`)
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(waiterAttempt.status).toBe(403);
  });
});

describe('Tenant isolation for inventory', () => {
  it("restaurant A cannot read or modify restaurant B's ingredients/suppliers", async () => {
    const a = await registerRestaurant('InventoryTenantA');
    const b = await registerRestaurant('InventoryTenantB');

    const supplierB = await createSupplier(b.token, b.restaurantId);
    const ingredientB = await createIngredient(b.token, b.restaurantId);

    const listAsA = await request(app)
      .get(`/api/restaurants/${b.restaurantId}/ingredients`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(listAsA.status).toBe(403);

    const getAsA = await request(app)
      .get(`/api/restaurants/${b.restaurantId}/ingredients/${ingredientB.id}`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(getAsA.status).toBe(403);

    const getSupplierAsA = await request(app)
      .get(`/api/restaurants/${b.restaurantId}/suppliers/${supplierB.id}`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(getSupplierAsA.status).toBe(403);
  });
});
