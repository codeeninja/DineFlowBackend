import { randomUUID } from 'crypto';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';

const app = createApp();

async function registerRestaurant(label: string) {
  const email = `${label}-${randomUUID()}@example.com`;
  const res = await request(app)
    .post('/api/auth/register')
    .send({
      restaurantName: `${label} Restaurant`,
      ownerName: `${label} Owner`,
      email,
      password: 'Str0ngPassword!',
    });
  expect(res.status).toBe(201);
  const token = res.body.accessToken as string;

  const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  const restaurantId = me.body.memberships[0].restaurant.id as string;

  return { token, restaurantId };
}

describe('Menu tenant isolation', () => {
  let restaurantA: { token: string; restaurantId: string };
  let restaurantB: { token: string; restaurantId: string };
  let categoryA: string;
  let itemA: string;

  beforeAll(async () => {
    restaurantA = await registerRestaurant('MenuTenantA');
    restaurantB = await registerRestaurant('MenuTenantB');

    const category = await request(app)
      .post(`/api/restaurants/${restaurantA.restaurantId}/categories`)
      .set('Authorization', `Bearer ${restaurantA.token}`)
      .send({ name: `A-Category ${randomUUID()}` });
    categoryA = category.body.category.id;

    const item = await request(app)
      .post(`/api/restaurants/${restaurantA.restaurantId}/menu-items`)
      .set('Authorization', `Bearer ${restaurantA.token}`)
      .send({ categoryId: categoryA, name: `A-Item ${randomUUID()}`, basePrice: 10 });
    itemA = item.body.item.id;
  });

  it("owner of restaurant B cannot view restaurant A's categories, even with a valid token", async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantA.restaurantId}/categories`)
      .set('Authorization', `Bearer ${restaurantB.token}`);
    expect(res.status).toBe(403);
  });

  it("owner of restaurant B cannot create a category under restaurant A's id", async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantA.restaurantId}/categories`)
      .set('Authorization', `Bearer ${restaurantB.token}`)
      .send({ name: 'Intruder category' });
    expect(res.status).toBe(403);
  });

  it("owner of restaurant B cannot read restaurant A's menu item via B's own restaurant id", async () => {
    // Even if B somehow learned A's item id, requesting it scoped to B's own
    // restaurantId must 404 (the item does not belong to restaurant B).
    const res = await request(app)
      .get(`/api/restaurants/${restaurantB.restaurantId}/menu-items/${itemA}`)
      .set('Authorization', `Bearer ${restaurantB.token}`);
    expect(res.status).toBe(404);
  });

  it("owner of restaurant B cannot delete restaurant A's menu item", async () => {
    const res = await request(app)
      .delete(`/api/restaurants/${restaurantA.restaurantId}/menu-items/${itemA}`)
      .set('Authorization', `Bearer ${restaurantB.token}`);
    expect(res.status).toBe(403);
  });

  it('owner A CAN manage their own restaurant menu (sanity check)', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantA.restaurantId}/categories`)
      .set('Authorization', `Bearer ${restaurantA.token}`);
    expect(res.status).toBe(200);
    expect(res.body.categories.some((c: { id: string }) => c.id === categoryA)).toBe(true);
  });
});
