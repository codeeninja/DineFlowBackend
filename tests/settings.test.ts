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

describe('Settings module', () => {
  let ownerToken: string;
  let restaurantId: string;

  beforeAll(async () => {
    const reg = await registerRestaurant('SettingsTest');
    ownerToken = reg.token;
    restaurantId = reg.restaurantId;
  });

  // -------------------------------------------------------------------------
  // Restaurant profile
  // -------------------------------------------------------------------------

  describe('Restaurant profile', () => {
    it('returns sensible defaults for a freshly registered restaurant', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/settings/profile`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.restaurant.address).toBeNull();
      expect(res.body.restaurant.logoUrl).toBeNull();
      expect(res.body.restaurant.gstin).toBeNull();
      expect(res.body.restaurant.defaultGstRate).toBeNull();
      expect(res.body.restaurant.serviceChargePct).toBe(0);
    });

    it('updates profile fields and persists them on refetch', async () => {
      const patch = await request(app)
        .patch(`/api/restaurants/${restaurantId}/settings/profile`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          address: '221B Baker Street',
          phone: '+91-9876543210',
          email: 'contact@settingstest.example',
          logoUrl: 'https://example.com/logo.png',
          gstin: '27abcde1234f1z5',
          defaultGstRate: 5,
          serviceChargePct: 10,
        });

      expect(patch.status).toBe(200);
      expect(patch.body.restaurant.address).toBe('221B Baker Street');
      expect(patch.body.restaurant.logoUrl).toBe('https://example.com/logo.png');
      expect(patch.body.restaurant.gstin).toBe('27ABCDE1234F1Z5'); // normalized uppercase
      expect(patch.body.restaurant.defaultGstRate).toBe(5);
      expect(patch.body.restaurant.serviceChargePct).toBe(10);

      const refetch = await request(app)
        .get(`/api/restaurants/${restaurantId}/settings/profile`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(refetch.status).toBe(200);
      expect(refetch.body.restaurant.address).toBe('221B Baker Street');
      expect(refetch.body.restaurant.serviceChargePct).toBe(10);
    });

    it('ignores a client-sent slug rather than applying it', async () => {
      const before = await request(app)
        .get(`/api/restaurants/${restaurantId}/settings/profile`)
        .set('Authorization', `Bearer ${ownerToken}`);
      const originalSlug = before.body.restaurant.slug;

      const patch = await request(app)
        .patch(`/api/restaurants/${restaurantId}/settings/profile`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ slug: 'some-hijacked-slug', name: 'SettingsTest Restaurant Renamed' });

      expect(patch.status).toBe(200);
      expect(patch.body.restaurant.slug).toBe(originalSlug);
      expect(patch.body.restaurant.name).toBe('SettingsTest Restaurant Renamed');

      const refetch = await request(app)
        .get(`/api/restaurants/${restaurantId}/settings/profile`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(refetch.body.restaurant.slug).toBe(originalSlug);
    });

    it('rejects an invalid logoUrl', async () => {
      const res = await request(app)
        .patch(`/api/restaurants/${restaurantId}/settings/profile`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ logoUrl: 'not-a-url' });
      expect(res.status).toBe(400);
    });
  });

  // -------------------------------------------------------------------------
  // Payment methods
  // -------------------------------------------------------------------------

  describe('Payment methods', () => {
    it('seeds one enabled row per payment method for a new restaurant', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/settings/payment-methods`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.paymentMethods).toHaveLength(4);
      const methods = res.body.paymentMethods.map((m: { method: string }) => m.method).sort();
      expect(methods).toEqual(['card', 'cash', 'online', 'upi']);
      expect(res.body.paymentMethods.every((m: { isEnabled: boolean }) => m.isEnabled)).toBe(true);
    });

    it('toggles a payment method off and reflects the change', async () => {
      const list = await request(app)
        .get(`/api/restaurants/${restaurantId}/settings/payment-methods`)
        .set('Authorization', `Bearer ${ownerToken}`);
      const upi = list.body.paymentMethods.find((m: { method: string }) => m.method === 'upi');

      const patch = await request(app)
        .patch(`/api/restaurants/${restaurantId}/settings/payment-methods/${upi.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ isEnabled: false });
      expect(patch.status).toBe(200);
      expect(patch.body.paymentMethod.isEnabled).toBe(false);

      const refetch = await request(app)
        .get(`/api/restaurants/${restaurantId}/settings/payment-methods`)
        .set('Authorization', `Bearer ${ownerToken}`);
      const upiAfter = refetch.body.paymentMethods.find((m: { method: string }) => m.method === 'upi');
      expect(upiAfter.isEnabled).toBe(false);
    });

    it('reorders via displayOrder', async () => {
      const list = await request(app)
        .get(`/api/restaurants/${restaurantId}/settings/payment-methods`)
        .set('Authorization', `Bearer ${ownerToken}`);
      const cash = list.body.paymentMethods.find((m: { method: string }) => m.method === 'cash');

      const patch = await request(app)
        .patch(`/api/restaurants/${restaurantId}/settings/payment-methods/${cash.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ displayOrder: 99 });
      expect(patch.status).toBe(200);
      expect(patch.body.paymentMethod.displayOrder).toBe(99);
    });
  });

  // -------------------------------------------------------------------------
  // Branches
  // -------------------------------------------------------------------------

  describe('Branches', () => {
    let mainBranchId: string;
    let secondBranchId: string;

    it('starts with exactly one (main) branch', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/branches`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      expect(res.body.branches).toHaveLength(1);
      expect(res.body.branches[0].isMain).toBe(true);
      mainBranchId = res.body.branches[0].id;
    });

    it('cannot delete the only branch', async () => {
      const res = await request(app)
        .delete(`/api/restaurants/${restaurantId}/branches/${mainBranchId}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(409);
    });

    it('creates a second branch (not main by default)', async () => {
      const res = await request(app)
        .post(`/api/restaurants/${restaurantId}/branches`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Downtown Branch', address: '500 Market Ave' });
      expect(res.status).toBe(201);
      expect(res.body.branch.isMain).toBe(false);
      secondBranchId = res.body.branch.id;
    });

    it('cannot delete the main branch while another branch exists', async () => {
      const res = await request(app)
        .delete(`/api/restaurants/${restaurantId}/branches/${mainBranchId}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(409);
    });

    it('can delete the non-main branch', async () => {
      const res = await request(app)
        .delete(`/api/restaurants/${restaurantId}/branches/${secondBranchId}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(204);

      const list = await request(app)
        .get(`/api/restaurants/${restaurantId}/branches`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(list.body.branches).toHaveLength(1);
    });

    it('promotes a new branch to main, demoting the old one', async () => {
      const created = await request(app)
        .post(`/api/restaurants/${restaurantId}/branches`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Uptown Branch', isMain: true });
      expect(created.status).toBe(201);
      expect(created.body.branch.isMain).toBe(true);
      const newMainId = created.body.branch.id;

      const list = await request(app)
        .get(`/api/restaurants/${restaurantId}/branches`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(list.body.branches).toHaveLength(2);
      const mains = list.body.branches.filter((b: { isMain: boolean }) => b.isMain);
      expect(mains).toHaveLength(1);
      expect(mains[0].id).toBe(newMainId);
    });

    it('rejects unsetting isMain directly on the current main branch', async () => {
      const list = await request(app)
        .get(`/api/restaurants/${restaurantId}/branches`)
        .set('Authorization', `Bearer ${ownerToken}`);
      const currentMain = list.body.branches.find((b: { isMain: boolean }) => b.isMain);

      const res = await request(app)
        .patch(`/api/restaurants/${restaurantId}/branches/${currentMain.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ isMain: false });
      expect(res.status).toBe(400);
    });
  });

  // -------------------------------------------------------------------------
  // Permission enforcement (restaurant.manage: owner/manager only) and tenant
  // isolation - uses the seeded demo restaurant's fixed staff accounts
  // (read-only checks against it, never mutating its data).
  // -------------------------------------------------------------------------

  describe('Permission enforcement', () => {
    let demoRestaurantId: string;

    beforeAll(async () => {
      const ownerDemoToken = await login('owner@goldenspoon.demo', 'Password123!');
      demoRestaurantId = await restaurantIdFor(ownerDemoToken);
    });

    it('rejects an unauthenticated request', async () => {
      const res = await request(app).get(`/api/restaurants/${demoRestaurantId}/settings/profile`);
      expect(res.status).toBe(401);
    });

    const nonManageRoles = {
      cashier: 'cashier@goldenspoon.demo',
      kitchen_staff: 'kitchen@goldenspoon.demo',
      waiter: 'waiter@goldenspoon.demo',
    };

    for (const [role, email] of Object.entries(nonManageRoles)) {
      it(`rejects ${role} (no restaurant.manage) reading the profile`, async () => {
        const token = await login(email, 'Password123!');
        const res = await request(app)
          .get(`/api/restaurants/${demoRestaurantId}/settings/profile`)
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(403);
      });

      it(`rejects ${role} (no restaurant.manage) reading branches`, async () => {
        const token = await login(email, 'Password123!');
        const res = await request(app)
          .get(`/api/restaurants/${demoRestaurantId}/branches`)
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(403);
      });
    }

    it('allows the manager (restaurant.manage) to read the profile', async () => {
      const token = await login('manager@goldenspoon.demo', 'Password123!');
      const res = await request(app)
        .get(`/api/restaurants/${demoRestaurantId}/settings/profile`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
    });

    it('allows the owner (restaurant.manage) to read branches', async () => {
      const token = await login('owner@goldenspoon.demo', 'Password123!');
      const res = await request(app)
        .get(`/api/restaurants/${demoRestaurantId}/branches`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
    });

    it('enforces tenant isolation: a different restaurant owner cannot read this restaurant settings', async () => {
      const other = await registerRestaurant('OtherTenant');
      const res = await request(app)
        .get(`/api/restaurants/${demoRestaurantId}/settings/profile`)
        .set('Authorization', `Bearer ${other.token}`);
      expect(res.status).toBe(403);
    });
  });
});
