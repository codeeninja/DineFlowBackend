import { randomUUID } from 'crypto';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { RestaurantUser, User } from '../src/models';

const app = createApp();

function uniqueEmail(prefix: string) {
  return `${prefix}+${randomUUID()}@example.com`;
}

async function login(email: string, password: string) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.accessToken as string;
}

async function registerRestaurant(label: string) {
  const email = uniqueEmail(label);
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

  return { token, restaurantId, ownerEmail: email };
}

describe('POST /api/restaurants/:id/staff (add staff)', () => {
  let ownerToken: string;
  let restaurantId: string;
  let waiterToken: string;

  beforeAll(async () => {
    ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${ownerToken}`);
    restaurantId = me.body.memberships[0].restaurant.id as string;
    waiterToken = await login('waiter@goldenspoon.demo', 'Password123!');
  });

  it('owner can add a staff member, and the new password actually works for login afterward', async () => {
    const email = uniqueEmail('new-waiter');
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Nina New', email, password: 'Str0ngPassword!', roleName: 'waiter' });

    expect(res.status).toBe(201);
    expect(res.body.staff.user.email).toBe(email);
    expect(res.body.staff.role.name).toBe('waiter');
    expect(res.body.staff.isActive).toBe(true);
    // The response never echoes back a password hash or any credential.
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|password_hash/i);

    const dbUser = await User.findOne({ where: { email } });
    expect(dbUser).not.toBeNull();

    const membership = await RestaurantUser.findOne({ where: { restaurantId, userId: dbUser!.id } });
    expect(membership).not.toBeNull();
    expect(membership!.isActive).toBe(true);

    // The password actually works - transactional correctness end-to-end -
    // and the new waiter lands with real, role-scoped access (waiter holds
    // orders.create, which also gates GET /orders).
    const newStaffToken = await login(email, 'Str0ngPassword!');
    const staffRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${newStaffToken}`);
    expect(staffRes.status).toBe(200);
  });

  it('rejects a duplicate email (an account with this email already exists) with 409', async () => {
    const email = uniqueEmail('dupe-staff');
    const payload = { name: 'First Try', email, password: 'Str0ngPassword!', roleName: 'cashier' };

    const first = await request(app)
      .post(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(payload);
    expect(first.status).toBe(201);

    const second = await request(app)
      .post(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ ...payload, name: 'Second Try' });
    expect(second.status).toBe(409);
    expect(second.body.error.message).toMatch(/already exists/i);
  });

  it('rejects an existing demo account email too (platform-wide uniqueness, not just this restaurant)', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Clash',
        email: 'manager@goldenspoon.demo',
        password: 'Str0ngPassword!',
        roleName: 'waiter',
      });
    expect(res.status).toBe(409);
  });

  it('cannot create a second "owner" via this endpoint - rejected as an invalid role', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Wannabe Owner', email: uniqueEmail('wannabe-owner'), password: 'Str0ngPassword!', roleName: 'owner' });
    expect(res.status).toBe(400);
  });

  it('a non-owner/manager (waiter) gets 403 trying to add staff', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${waiterToken}`)
      .send({ name: 'Should Fail', email: uniqueEmail('blocked-add'), password: 'Str0ngPassword!', roleName: 'waiter' });
    expect(res.status).toBe(403);
  });

  it('rejects an invalid payload (weak password)', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Weak', email: uniqueEmail('weak-staff'), password: 'weak', roleName: 'waiter' });
    expect(res.status).toBe(400);
  });
});

describe('PATCH /api/restaurants/:id/staff/:userId (update staff)', () => {
  let ownerToken: string;
  let restaurantId: string;
  let waiterToken: string;
  let staffUserId: string;
  let staffEmail: string;

  beforeAll(async () => {
    ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${ownerToken}`);
    restaurantId = me.body.memberships[0].restaurant.id as string;

    staffEmail = uniqueEmail('lockout-target');
    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Lockout Target', email: staffEmail, password: 'Str0ngPassword!', roleName: 'waiter' });
    expect(create.status).toBe(201);
    staffUserId = create.body.staff.user.id as string;

    waiterToken = await login(staffEmail, 'Str0ngPassword!');
  });

  it('the new staff member can access a restaurant-scoped route their role grants, before deactivation (sanity check)', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(res.status).toBe(200);
  });

  it('a non-owner/manager (waiter) gets 403 trying to deactivate another staff member', async () => {
    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/staff/${staffUserId}`)
      .set('Authorization', `Bearer ${waiterToken}`)
      .send({ isActive: false });
    expect(res.status).toBe(403);
  });

  it('owner can change a staff member\'s role, and it takes effect', async () => {
    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/staff/${staffUserId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ roleName: 'cashier' });
    expect(res.status).toBe(200);
    expect(res.body.staff.role.name).toBe('cashier');

    const list = await request(app)
      .get(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`);
    const row = list.body.staff.find((s: { user: { id: string } }) => s.user.id === staffUserId);
    expect(row.role.name).toBe('cashier');
  });

  it('deactivating a staff member actually blocks their existing valid token on a real restaurant-scoped route', async () => {
    const deactivate = await request(app)
      .patch(`/api/restaurants/${restaurantId}/staff/${staffUserId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ isActive: false });
    expect(deactivate.status).toBe(200);
    expect(deactivate.body.staff.isActive).toBe(false);

    // Same token as before - never revoked, just the membership flipped
    // inactive. loadRestaurantContext only resolves memberships with
    // isActive: true, so any restaurant-scoped route now rejects it with the
    // same "no access to this restaurant" signature as a non-member - 403.
    const blocked = await request(app)
      .get(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(blocked.status).toBe(403);
  });

  it('reactivating restores access', async () => {
    const reactivate = await request(app)
      .patch(`/api/restaurants/${restaurantId}/staff/${staffUserId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ isActive: true });
    expect(reactivate.status).toBe(200);
    expect(reactivate.body.staff.isActive).toBe(true);

    const restored = await request(app)
      .get(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(restored.status).not.toBe(403);
  });

  it('cannot deactivate the owner', async () => {
    const meRes = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${ownerToken}`);
    const ownerUserId = meRes.body.user.id as string;

    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/staff/${ownerUserId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ isActive: false });
    expect(res.status).toBe(403);
  });

  it('cannot promote a staff member to owner via a role change', async () => {
    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/staff/${staffUserId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ roleName: 'owner' });
    expect(res.status).toBe(400);
  });

  it('returns 404 for a staff member that does not belong to this restaurant', async () => {
    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/staff/${randomUUID()}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ isActive: false });
    expect(res.status).toBe(404);
  });
});

describe('Staff management tenant isolation', () => {
  it("restaurant A's owner cannot add staff to restaurant B", async () => {
    const a = await registerRestaurant('StaffTenantA');
    const b = await registerRestaurant('StaffTenantB');

    const res = await request(app)
      .post(`/api/restaurants/${b.restaurantId}/staff`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ name: 'Cross Tenant', email: uniqueEmail('cross-tenant'), password: 'Str0ngPassword!', roleName: 'waiter' });

    expect(res.status).toBe(403);
  });

  it("restaurant A's owner cannot manage restaurant B's staff", async () => {
    const a = await registerRestaurant('StaffTenantC');
    const b = await registerRestaurant('StaffTenantD');

    const addToB = await request(app)
      .post(`/api/restaurants/${b.restaurantId}/staff`)
      .set('Authorization', `Bearer ${b.token}`)
      .send({ name: 'B Staffer', email: uniqueEmail('b-staffer'), password: 'Str0ngPassword!', roleName: 'waiter' });
    expect(addToB.status).toBe(201);
    const bStaffUserId = addToB.body.staff.user.id as string;

    const res = await request(app)
      .patch(`/api/restaurants/${b.restaurantId}/staff/${bStaffUserId}`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ isActive: false });

    expect(res.status).toBe(403);
  });
});
