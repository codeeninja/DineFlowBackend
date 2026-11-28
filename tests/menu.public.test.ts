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
      restaurantName: `${label} ${randomUUID()}`,
      ownerName: `${label} Owner`,
      email,
      password: 'Str0ngPassword!',
    });
  expect(res.status).toBe(201);
  const token = res.body.accessToken as string;

  const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  const restaurantId = me.body.memberships[0].restaurant.id as string;
  const slug = me.body.memberships[0].restaurant.slug as string;

  return { token, restaurantId, slug };
}

describe('Public menu endpoint (no auth)', () => {
  let restaurant: { token: string; restaurantId: string; slug: string };
  let visibleItemName: string;
  let hiddenItemName: string;
  let inactiveCategoryName: string;

  beforeAll(async () => {
    restaurant = await registerRestaurant('PublicMenuPlace');

    const category = await request(app)
      .post(`/api/restaurants/${restaurant.restaurantId}/categories`)
      .set('Authorization', `Bearer ${restaurant.token}`)
      .send({ name: `Public Mains ${randomUUID()}` });
    const categoryId = category.body.category.id;

    visibleItemName = `VisibleItem-${randomUUID()}`;
    hiddenItemName = `HiddenItem-${randomUUID()}`;

    await request(app)
      .post(`/api/restaurants/${restaurant.restaurantId}/menu-items`)
      .set('Authorization', `Bearer ${restaurant.token}`)
      .send({ categoryId, name: visibleItemName, basePrice: 11, isAvailable: true });

    const hidden = await request(app)
      .post(`/api/restaurants/${restaurant.restaurantId}/menu-items`)
      .set('Authorization', `Bearer ${restaurant.token}`)
      .send({ categoryId, name: hiddenItemName, basePrice: 11, isAvailable: true });

    // Make it unavailable via the dedicated endpoint.
    await request(app)
      .patch(`/api/restaurants/${restaurant.restaurantId}/menu-items/${hidden.body.item.id}/availability`)
      .set('Authorization', `Bearer ${restaurant.token}`)
      .send({ isAvailable: false });

    inactiveCategoryName = `InactiveCategory-${randomUUID()}`;
    const inactiveCategory = await request(app)
      .post(`/api/restaurants/${restaurant.restaurantId}/categories`)
      .set('Authorization', `Bearer ${restaurant.token}`)
      .send({ name: inactiveCategoryName });
    await request(app)
      .patch(`/api/restaurants/${restaurant.restaurantId}/categories/${inactiveCategory.body.category.id}`)
      .set('Authorization', `Bearer ${restaurant.token}`)
      .send({ isActive: false });
  });

  it('returns the menu by slug with no Authorization header', async () => {
    const res = await request(app).get(`/api/public/restaurants/${restaurant.slug}/menu`);
    expect(res.status).toBe(200);
    expect(res.body.restaurant.slug).toBe(restaurant.slug);
    expect(Array.isArray(res.body.categories)).toBe(true);
  });

  it('returns the menu by restaurant id too', async () => {
    const res = await request(app).get(`/api/public/restaurants/${restaurant.restaurantId}/menu`);
    expect(res.status).toBe(200);
    expect(res.body.restaurant.id).toBe(restaurant.restaurantId);
  });

  it('includes only available items', async () => {
    const res = await request(app).get(`/api/public/restaurants/${restaurant.slug}/menu`);
    const allItemNames = res.body.categories.flatMap((c: { items: Array<{ name: string }> }) =>
      c.items.map((i) => i.name),
    );
    expect(allItemNames).toContain(visibleItemName);
    expect(allItemNames).not.toContain(hiddenItemName);
  });

  it('excludes inactive categories entirely', async () => {
    const res = await request(app).get(`/api/public/restaurants/${restaurant.slug}/menu`);
    const categoryNames = res.body.categories.map((c: { name: string }) => c.name);
    expect(categoryNames).not.toContain(inactiveCategoryName);
  });

  it('returns 404 for an unknown restaurant slug', async () => {
    const res = await request(app).get(`/api/public/restaurants/no-such-restaurant-${randomUUID()}/menu`);
    expect(res.status).toBe(404);
  });

  it('returns 404 for an unknown restaurant id', async () => {
    const res = await request(app).get(`/api/public/restaurants/${randomUUID()}/menu`);
    expect(res.status).toBe(404);
  });
});
