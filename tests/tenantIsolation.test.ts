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

describe('Tenant isolation', () => {
  let restaurantA: { token: string; restaurantId: string };
  let restaurantB: { token: string; restaurantId: string };

  beforeAll(async () => {
    restaurantA = await registerRestaurant('TenantA');
    restaurantB = await registerRestaurant('TenantB');
  });

  it("owner of restaurant A cannot access restaurant B's staff route, even with a valid access token", async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantB.restaurantId}/staff`)
      .set('Authorization', `Bearer ${restaurantA.token}`);

    expect(res.status).toBe(403);
  });

  it("owner of restaurant B cannot access restaurant A's staff route either (symmetric check)", async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantA.restaurantId}/staff`)
      .set('Authorization', `Bearer ${restaurantB.token}`);

    expect(res.status).toBe(403);
  });

  it('owner A CAN access their own restaurant staff route (sanity check)', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantA.restaurantId}/staff`)
      .set('Authorization', `Bearer ${restaurantA.token}`);

    expect(res.status).toBe(200);
    expect(res.body.staff).toHaveLength(1);
    expect(res.body.staff[0].role.name).toBe('owner');
  });

  it('returns 404 for a restaurant id that does not exist', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${randomUUID()}/staff`)
      .set('Authorization', `Bearer ${restaurantA.token}`);

    expect(res.status).toBe(404);
  });
});
