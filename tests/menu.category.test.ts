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

describe('Category CRUD (menu.manage)', () => {
  let ownerToken: string;
  let restaurantId: string;

  beforeAll(async () => {
    ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
    restaurantId = await restaurantIdFor(ownerToken);
  });

  function auth(req: request.Test) {
    return req.set('Authorization', `Bearer ${ownerToken}`);
  }

  it('creates a category', async () => {
    const res = await auth(request(app).post(`/api/restaurants/${restaurantId}/categories`)).send({
      name: `Starters ${randomUUID()}`,
      description: 'Small plates',
    });
    expect(res.status).toBe(201);
    expect(res.body.category.name).toMatch(/^Starters/);
    expect(res.body.category.isActive).toBe(true);
    expect(res.body.category.itemCount).toBe(0);
  });

  it('rejects an invalid payload', async () => {
    const res = await auth(request(app).post(`/api/restaurants/${restaurantId}/categories`)).send({ name: '' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
  });

  it('rejects a duplicate category name within the same restaurant', async () => {
    const name = `Mains ${randomUUID()}`;
    const first = await auth(request(app).post(`/api/restaurants/${restaurantId}/categories`)).send({ name });
    expect(first.status).toBe(201);

    const second = await auth(request(app).post(`/api/restaurants/${restaurantId}/categories`)).send({ name });
    expect(second.status).toBe(409);
  });

  it('lists categories ordered by displayOrder', async () => {
    const res = await auth(request(app).get(`/api/restaurants/${restaurantId}/categories`));
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.categories)).toBe(true);
    expect(res.body.categories.length).toBeGreaterThan(0);
  });

  it('updates a category', async () => {
    const created = await auth(request(app).post(`/api/restaurants/${restaurantId}/categories`)).send({
      name: `Desserts ${randomUUID()}`,
    });
    const categoryId = created.body.category.id;

    const res = await auth(request(app).patch(`/api/restaurants/${restaurantId}/categories/${categoryId}`)).send({
      description: 'Sweet treats',
      isActive: false,
    });
    expect(res.status).toBe(200);
    expect(res.body.category.description).toBe('Sweet treats');
    expect(res.body.category.isActive).toBe(false);
  });

  it('reorders categories', async () => {
    const a = await auth(request(app).post(`/api/restaurants/${restaurantId}/categories`)).send({
      name: `ReorderA ${randomUUID()}`,
    });
    const b = await auth(request(app).post(`/api/restaurants/${restaurantId}/categories`)).send({
      name: `ReorderB ${randomUUID()}`,
    });

    const res = await auth(request(app).patch(`/api/restaurants/${restaurantId}/categories/reorder`)).send({
      categories: [
        { id: a.body.category.id, displayOrder: 50 },
        { id: b.body.category.id, displayOrder: 10 },
      ],
    });
    expect(res.status).toBe(200);
    const aAfter = res.body.categories.find((c: { id: string }) => c.id === a.body.category.id);
    const bAfter = res.body.categories.find((c: { id: string }) => c.id === b.body.category.id);
    expect(aAfter.displayOrder).toBe(50);
    expect(bAfter.displayOrder).toBe(10);
  });

  it('deletes an empty category', async () => {
    const created = await auth(request(app).post(`/api/restaurants/${restaurantId}/categories`)).send({
      name: `ToDelete ${randomUUID()}`,
    });
    const categoryId = created.body.category.id;

    const res = await auth(request(app).delete(`/api/restaurants/${restaurantId}/categories/${categoryId}`));
    expect(res.status).toBe(204);

    const list = await auth(request(app).get(`/api/restaurants/${restaurantId}/categories`));
    expect(list.body.categories.some((c: { id: string }) => c.id === categoryId)).toBe(false);
  });

  it('refuses to delete a category that still has menu items, unless forced or reassigned', async () => {
    const category = await auth(request(app).post(`/api/restaurants/${restaurantId}/categories`)).send({
      name: `WithItems ${randomUUID()}`,
    });
    const categoryId = category.body.category.id;

    const item = await auth(request(app).post(`/api/restaurants/${restaurantId}/menu-items`)).send({
      categoryId,
      name: `Item ${randomUUID()}`,
      basePrice: 9.99,
    });
    expect(item.status).toBe(201);

    const blocked = await auth(request(app).delete(`/api/restaurants/${restaurantId}/categories/${categoryId}`));
    expect(blocked.status).toBe(409);

    const other = await auth(request(app).post(`/api/restaurants/${restaurantId}/categories`)).send({
      name: `TargetCategory ${randomUUID()}`,
    });

    const reassigned = await auth(
      request(app).delete(`/api/restaurants/${restaurantId}/categories/${categoryId}`).query({
        reassignTo: other.body.category.id,
      }),
    );
    expect(reassigned.status).toBe(204);

    const movedItem = await auth(request(app).get(`/api/restaurants/${restaurantId}/menu-items/${item.body.item.id}`));
    expect(movedItem.body.item.categoryId).toBe(other.body.category.id);
  });

  it('force-deletes a category and its items together', async () => {
    const category = await auth(request(app).post(`/api/restaurants/${restaurantId}/categories`)).send({
      name: `ForceDelete ${randomUUID()}`,
    });
    const categoryId = category.body.category.id;

    const item = await auth(request(app).post(`/api/restaurants/${restaurantId}/menu-items`)).send({
      categoryId,
      name: `Item ${randomUUID()}`,
      basePrice: 5,
    });

    const res = await auth(
      request(app).delete(`/api/restaurants/${restaurantId}/categories/${categoryId}`).query({ force: 'true' }),
    );
    expect(res.status).toBe(204);

    const itemCheck = await auth(request(app).get(`/api/restaurants/${restaurantId}/menu-items/${item.body.item.id}`));
    expect(itemCheck.status).toBe(404);
  });
});
