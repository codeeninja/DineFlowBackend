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

describe('RBAC on GET /api/restaurants/:id/staff (owner/manager only)', () => {
  let restaurantId: string;
  let ownerToken: string;
  let managerToken: string;
  let waiterToken: string;

  beforeAll(async () => {
    ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
    managerToken = await login('manager@goldenspoon.demo', 'Password123!');
    waiterToken = await login('waiter@goldenspoon.demo', 'Password123!');
    restaurantId = await restaurantIdFor(ownerToken);
  });

  it('rejects an unauthenticated request', async () => {
    const res = await request(app).get(`/api/restaurants/${restaurantId}/staff`);
    expect(res.status).toBe(401);
  });

  it('rejects a request with a malformed token', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', 'Bearer not-a-real-token');
    expect(res.status).toBe(401);
  });

  it('rejects a user whose role does not grant staff.view (waiter)', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(res.status).toBe(403);
  });

  it('allows the owner (staff.view granted) and returns all staff members', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.staff)).toBe(true);
    expect(res.body.staff.length).toBeGreaterThanOrEqual(5);
    const roleNames = res.body.staff.map((s: { role: { name: string } }) => s.role.name);
    expect(roleNames).toEqual(expect.arrayContaining(['owner', 'manager', 'cashier', 'kitchen_staff', 'waiter']));
  });

  it('allows the manager (staff.view also granted)', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${managerToken}`);
    expect(res.status).toBe(200);
  });
});

describe('Super admin platform route', () => {
  it('rejects a regular (non-super-admin) user', async () => {
    const ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
    const res = await request(app).get('/api/platform/restaurants').set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(403);
  });

  it('allows the platform super admin', async () => {
    const token = await login('superadmin@dineflow.demo', 'Password123!');
    const res = await request(app).get('/api/platform/restaurants').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.restaurants)).toBe(true);
    expect(res.body.restaurants.length).toBeGreaterThanOrEqual(1);
  });
});
