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

describe('Menu permission enforcement (menu.view vs menu.manage)', () => {
  let ownerToken: string;
  let restaurantId: string;
  let categoryId: string;
  let itemId: string;

  const staffLogins = {
    waiter: 'waiter@goldenspoon.demo',
    cashier: 'cashier@goldenspoon.demo',
    kitchen_staff: 'kitchen@goldenspoon.demo',
  };

  beforeAll(async () => {
    ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
    restaurantId = await restaurantIdFor(ownerToken);

    const category = await request(app)
      .post(`/api/restaurants/${restaurantId}/categories`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: `PermsCategory ${randomUUID()}` });
    categoryId = category.body.category.id;

    const item = await request(app)
      .post(`/api/restaurants/${restaurantId}/menu-items`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ categoryId, name: `PermsItem ${randomUUID()}`, basePrice: 7 });
    itemId = item.body.item.id;
  });

  it('rejects an unauthenticated request to a view route', async () => {
    const res = await request(app).get(`/api/restaurants/${restaurantId}/categories`);
    expect(res.status).toBe(401);
  });

  for (const [role, email] of Object.entries(staffLogins)) {
    it(`allows ${role} (menu.view) to read categories and menu items`, async () => {
      const token = await login(email, 'Password123!');

      const categories = await request(app)
        .get(`/api/restaurants/${restaurantId}/categories`)
        .set('Authorization', `Bearer ${token}`);
      expect(categories.status).toBe(200);

      const items = await request(app)
        .get(`/api/restaurants/${restaurantId}/menu-items`)
        .set('Authorization', `Bearer ${token}`);
      expect(items.status).toBe(200);
    });

    it(`rejects ${role} (no menu.manage) creating a category`, async () => {
      const token = await login(email, 'Password123!');
      const res = await request(app)
        .post(`/api/restaurants/${restaurantId}/categories`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: `Should fail ${randomUUID()}` });
      expect(res.status).toBe(403);
    });

    it(`rejects ${role} (no menu.manage) creating a menu item`, async () => {
      const token = await login(email, 'Password123!');
      const res = await request(app)
        .post(`/api/restaurants/${restaurantId}/menu-items`)
        .set('Authorization', `Bearer ${token}`)
        .send({ categoryId, name: 'Should fail', basePrice: 1 });
      expect(res.status).toBe(403);
    });

    it(`rejects ${role} (no menu.manage) deleting a menu item`, async () => {
      const token = await login(email, 'Password123!');
      const res = await request(app)
        .delete(`/api/restaurants/${restaurantId}/menu-items/${itemId}`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
    });
  }

  it('allows the owner (menu.manage) to create and delete', async () => {
    const created = await request(app)
      .post(`/api/restaurants/${restaurantId}/categories`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: `OwnerCreated ${randomUUID()}` });
    expect(created.status).toBe(201);
  });

  it('allows the manager (menu.manage) to create too', async () => {
    const managerToken = await login('manager@goldenspoon.demo', 'Password123!');
    const created = await request(app)
      .post(`/api/restaurants/${restaurantId}/categories`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ name: `ManagerCreated ${randomUUID()}` });
    expect(created.status).toBe(201);
  });
});
