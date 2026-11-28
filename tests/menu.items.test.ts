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

describe('Menu item CRUD + variants + addons (menu.manage)', () => {
  let ownerToken: string;
  let restaurantId: string;
  let categoryId: string;

  beforeAll(async () => {
    ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
    restaurantId = await restaurantIdFor(ownerToken);

    const category = await request(app)
      .post(`/api/restaurants/${restaurantId}/categories`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: `Mains for items ${randomUUID()}` });
    categoryId = category.body.category.id;
  });

  function auth(req: request.Test) {
    return req.set('Authorization', `Bearer ${ownerToken}`);
  }

  it('creates a menu item with correct decimal handling (returned as JS numbers)', async () => {
    const res = await auth(request(app).post(`/api/restaurants/${restaurantId}/menu-items`)).send({
      categoryId,
      name: `Butter Chicken ${randomUUID()}`,
      description: 'Creamy tomato curry',
      basePrice: 12.5,
      gstRate: 5,
      isVegetarian: false,
      allergens: ['dairy', 'nuts'],
      prepTimeMinutes: 20,
    });

    expect(res.status).toBe(201);
    expect(res.body.item.basePrice).toBe(12.5);
    expect(typeof res.body.item.basePrice).toBe('number');
    expect(res.body.item.gstRate).toBe(5);
    expect(res.body.item.allergens).toEqual(['dairy', 'nuts']);
    expect(res.body.item.isAvailable).toBe(true);
    expect(res.body.item.variants).toEqual([]);
    expect(res.body.item.addons).toEqual([]);
  });

  it('rejects a menu item whose categoryId belongs to a different restaurant', async () => {
    const other = await request(app).post('/api/auth/register').send({
      restaurantName: `Other Place ${randomUUID()}`,
      ownerName: 'Other Owner',
      email: `other-${randomUUID()}@example.com`,
      password: 'Str0ngPassword!',
    });
    const otherToken = other.body.accessToken as string;
    const otherRestaurantId = await restaurantIdFor(otherToken);
    const otherCategory = await request(app)
      .post(`/api/restaurants/${otherRestaurantId}/categories`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ name: 'Other category' });

    const res = await auth(request(app).post(`/api/restaurants/${restaurantId}/menu-items`)).send({
      categoryId: otherCategory.body.category.id,
      name: 'Should fail',
      basePrice: 5,
    });
    expect(res.status).toBe(400);
  });

  it('rejects invalid payloads (negative price, bad url)', async () => {
    const res = await auth(request(app).post(`/api/restaurants/${restaurantId}/menu-items`)).send({
      categoryId,
      name: 'Bad item',
      basePrice: -1,
      imageUrl: 'not-a-url',
    });
    expect(res.status).toBe(400);
  });

  it('updates a menu item', async () => {
    const created = await auth(request(app).post(`/api/restaurants/${restaurantId}/menu-items`)).send({
      categoryId,
      name: `Updatable ${randomUUID()}`,
      basePrice: 8,
    });
    const itemId = created.body.item.id;

    const res = await auth(request(app).patch(`/api/restaurants/${restaurantId}/menu-items/${itemId}`)).send({
      basePrice: 9.25,
      isBestseller: true,
    });
    expect(res.status).toBe(200);
    expect(res.body.item.basePrice).toBe(9.25);
    expect(res.body.item.isBestseller).toBe(true);
  });

  it('toggles availability via the dedicated endpoint', async () => {
    const created = await auth(request(app).post(`/api/restaurants/${restaurantId}/menu-items`)).send({
      categoryId,
      name: `Toggleable ${randomUUID()}`,
      basePrice: 6,
    });
    const itemId = created.body.item.id;

    const res = await auth(request(app).patch(`/api/restaurants/${restaurantId}/menu-items/${itemId}/availability`)).send({
      isAvailable: false,
    });
    expect(res.status).toBe(200);
    expect(res.body.item.isAvailable).toBe(false);
  });

  it('adds, updates and removes a variant', async () => {
    const created = await auth(request(app).post(`/api/restaurants/${restaurantId}/menu-items`)).send({
      categoryId,
      name: `WithVariant ${randomUUID()}`,
      basePrice: 10,
    });
    const itemId = created.body.item.id;

    const variant = await auth(request(app).post(`/api/restaurants/${restaurantId}/menu-items/${itemId}/variants`)).send(
      { name: 'Large', priceDelta: 3.5 },
    );
    expect(variant.status).toBe(201);
    expect(variant.body.variant.priceDelta).toBe(3.5);

    const updated = await auth(
      request(app).patch(`/api/restaurants/${restaurantId}/menu-items/${itemId}/variants/${variant.body.variant.id}`),
    ).send({ isDefault: true });
    expect(updated.status).toBe(200);
    expect(updated.body.variant.isDefault).toBe(true);

    const removed = await auth(
      request(app).delete(`/api/restaurants/${restaurantId}/menu-items/${itemId}/variants/${variant.body.variant.id}`),
    );
    expect(removed.status).toBe(204);

    const refetched = await auth(request(app).get(`/api/restaurants/${restaurantId}/menu-items/${itemId}`));
    expect(refetched.body.item.variants).toEqual([]);
  });

  it('adds, updates and removes an addon', async () => {
    const created = await auth(request(app).post(`/api/restaurants/${restaurantId}/menu-items`)).send({
      categoryId,
      name: `WithAddon ${randomUUID()}`,
      basePrice: 10,
    });
    const itemId = created.body.item.id;

    const addon = await auth(request(app).post(`/api/restaurants/${restaurantId}/menu-items/${itemId}/addons`)).send({
      name: 'Extra cheese',
      price: 1.5,
    });
    expect(addon.status).toBe(201);
    expect(addon.body.addon.price).toBe(1.5);

    const updated = await auth(
      request(app).patch(`/api/restaurants/${restaurantId}/menu-items/${itemId}/addons/${addon.body.addon.id}`),
    ).send({ isAvailable: false });
    expect(updated.status).toBe(200);
    expect(updated.body.addon.isAvailable).toBe(false);

    const removed = await auth(
      request(app).delete(`/api/restaurants/${restaurantId}/menu-items/${itemId}/addons/${addon.body.addon.id}`),
    );
    expect(removed.status).toBe(204);
  });

  it('deletes a menu item (cascades its variants/addons)', async () => {
    const created = await auth(request(app).post(`/api/restaurants/${restaurantId}/menu-items`)).send({
      categoryId,
      name: `Deletable ${randomUUID()}`,
      basePrice: 4,
    });
    const itemId = created.body.item.id;
    await auth(request(app).post(`/api/restaurants/${restaurantId}/menu-items/${itemId}/variants`)).send({
      name: 'Regular',
      priceDelta: 0,
    });

    const res = await auth(request(app).delete(`/api/restaurants/${restaurantId}/menu-items/${itemId}`));
    expect(res.status).toBe(204);

    const refetch = await auth(request(app).get(`/api/restaurants/${restaurantId}/menu-items/${itemId}`));
    expect(refetch.status).toBe(404);
  });

  it('lists menu items filtered by category and search', async () => {
    const uniqueName = `SearchableBiryani-${randomUUID()}`;
    await auth(request(app).post(`/api/restaurants/${restaurantId}/menu-items`)).send({
      categoryId,
      name: uniqueName,
      basePrice: 15,
    });

    const byCategory = await auth(request(app).get(`/api/restaurants/${restaurantId}/menu-items`).query({ categoryId }));
    expect(byCategory.status).toBe(200);
    expect(byCategory.body.items.length).toBeGreaterThan(0);

    const bySearch = await auth(
      request(app).get(`/api/restaurants/${restaurantId}/menu-items`).query({ search: 'SearchableBiryani' }),
    );
    expect(bySearch.status).toBe(200);
    expect(bySearch.body.items.some((i: { name: string }) => i.name === uniqueName)).toBe(true);
  });
});
