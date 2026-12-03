import { randomUUID } from 'crypto';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { Restaurant, RestaurantUser, User } from '../src/models';

const app = createApp();

function uniqueEmail(prefix: string) {
  return `${prefix}+${randomUUID()}@example.com`;
}

async function login(email: string, password: string) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.accessToken as string;
}

describe('POST /api/platform/restaurants (super-admin provisioning)', () => {
  let superAdminToken: string;
  let ownerToken: string;

  beforeAll(async () => {
    superAdminToken = await login('superadmin@dineflow.demo', 'Password123!');
    ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
  });

  it('rejects a non-super-admin (even a restaurant owner)', async () => {
    const res = await request(app)
      .post('/api/platform/restaurants')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        restaurantName: 'Should Not Exist',
        ownerName: 'Nope',
        email: uniqueEmail('blocked'),
        password: 'Str0ngPassword!',
      });
    expect(res.status).toBe(403);
  });

  it('rejects an unauthenticated request', async () => {
    const res = await request(app).post('/api/platform/restaurants').send({
      restaurantName: 'Should Not Exist Either',
      ownerName: 'Nope',
      email: uniqueEmail('blocked2'),
      password: 'Str0ngPassword!',
    });
    expect(res.status).toBe(401);
  });

  it('creates a restaurant, its owner user, and a RestaurantUser row in one transaction', async () => {
    const email = uniqueEmail('platform-owner');

    const res = await request(app)
      .post('/api/platform/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        restaurantName: 'Platform Bistro',
        ownerName: 'Priya Provisioned',
        email,
        password: 'Str0ngPassword!',
      });

    expect(res.status).toBe(201);
    expect(res.body.restaurant.name).toBe('Platform Bistro');
    expect(res.body.restaurant.isActive).toBe(true);
    expect(res.body.restaurant.owner.email).toBe(email);
    // The response never echoes back a password hash or any credential.
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|password_hash/i);

    const dbUser = await User.findOne({ where: { email } });
    expect(dbUser).not.toBeNull();
    expect(dbUser!.isSuperAdmin).toBe(false);

    const restaurant = await Restaurant.findOne({ where: { name: 'Platform Bistro' } });
    expect(restaurant).not.toBeNull();

    const membership = await RestaurantUser.findOne({
      where: { restaurantId: restaurant!.id, userId: dbUser!.id },
    });
    expect(membership).not.toBeNull();
    expect(membership!.isActive).toBe(true);

    // The newly provisioned owner can log in with the password the super
    // admin set, and lands with a clean slate (no pre-existing staff beyond
    // themselves).
    const ownerLoginToken = await login(email, 'Str0ngPassword!');
    const staffRes = await request(app)
      .get(`/api/restaurants/${restaurant!.id}/staff`)
      .set('Authorization', `Bearer ${ownerLoginToken}`);
    expect(staffRes.status).toBe(200);
    expect(staffRes.body.staff).toHaveLength(1);
    expect(staffRes.body.staff[0].role.name).toBe('owner');
  });

  it('rejects a duplicate email with 409, same as public registration', async () => {
    const email = uniqueEmail('dupe-platform');
    const payload = {
      restaurantName: 'First Platform Place',
      ownerName: 'First Owner',
      email,
      password: 'Str0ngPassword!',
    };

    const first = await request(app)
      .post('/api/platform/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send(payload);
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/api/platform/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ ...payload, restaurantName: 'Second Platform Place' });
    expect(second.status).toBe(409);
  });

  it('rejects an invalid payload (weak password)', async () => {
    const res = await request(app)
      .post('/api/platform/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        restaurantName: 'Weak Password Place',
        ownerName: 'Someone',
        email: uniqueEmail('weak'),
        password: 'weak',
      });
    expect(res.status).toBe(400);
  });
});

describe('GET /api/platform/restaurants (enriched list)', () => {
  it('returns owner info and staff count for each restaurant', async () => {
    const superAdminToken = await login('superadmin@dineflow.demo', 'Password123!');
    const res = await request(app)
      .get('/api/platform/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`);

    expect(res.status).toBe(200);
    const goldenSpoon = res.body.restaurants.find((r: { name: string }) => r.name === 'The Golden Spoon');
    expect(goldenSpoon).toBeDefined();
    expect(goldenSpoon.owner.email).toBe('owner@goldenspoon.demo');
    expect(goldenSpoon.staffCount).toBeGreaterThanOrEqual(5);
    expect(goldenSpoon.isActive).toBe(true);
  });
});

describe('PATCH /api/platform/restaurants/:id (activate/deactivate)', () => {
  let superAdminToken: string;
  let restaurantId: string;
  let ownerEmail: string;
  let ownerToken: string;

  beforeAll(async () => {
    superAdminToken = await login('superadmin@dineflow.demo', 'Password123!');

    ownerEmail = uniqueEmail('deactivate-owner');
    const create = await request(app)
      .post('/api/platform/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        restaurantName: 'Deactivation Target',
        ownerName: 'Dana Deactivated',
        email: ownerEmail,
        password: 'Str0ngPassword!',
      });
    expect(create.status).toBe(201);
    restaurantId = create.body.restaurant.id;

    ownerToken = await login(ownerEmail, 'Str0ngPassword!');
  });

  it('rejects a non-super-admin trying to toggle status', async () => {
    const res = await request(app)
      .patch(`/api/platform/restaurants/${restaurantId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ isActive: false });
    expect(res.status).toBe(403);
  });

  it("the owner can access their restaurant-scoped route before deactivation (sanity check)", async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);
  });

  it('deactivating the restaurant actually blocks the owner from using their existing valid token on a normal restaurant-scoped route', async () => {
    const deactivate = await request(app)
      .patch(`/api/platform/restaurants/${restaurantId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ isActive: false });
    expect(deactivate.status).toBe(200);
    expect(deactivate.body.restaurant.isActive).toBe(false);

    // Same token as before - never revoked, just the restaurant flipped
    // inactive. loadRestaurantContext rejects it (same convention as a
    // restaurant id that doesn't exist at all: 404 "Restaurant not found" -
    // see server/src/middleware/restaurantContext.ts).
    const blocked = await request(app)
      .get(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(blocked.status).toBe(404);
  });

  it('reactivating restores access', async () => {
    const reactivate = await request(app)
      .patch(`/api/platform/restaurants/${restaurantId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ isActive: true });
    expect(reactivate.status).toBe(200);
    expect(reactivate.body.restaurant.isActive).toBe(true);

    const restored = await request(app)
      .get(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(restored.status).toBe(200);
  });

  it('rejects an invalid payload (non-boolean isActive)', async () => {
    const res = await request(app)
      .patch(`/api/platform/restaurants/${restaurantId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ isActive: 'not-a-boolean' });
    expect(res.status).toBe(400);
  });

  it('returns 404 for a restaurant id that does not exist', async () => {
    const res = await request(app)
      .patch(`/api/platform/restaurants/${randomUUID()}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ isActive: false });
    expect(res.status).toBe(404);
  });
});
