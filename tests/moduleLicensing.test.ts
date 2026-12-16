import { randomUUID } from 'crypto';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { isModuleEnabled } from '../src/services/moduleLicensingService';
import { MODULE_KEYS } from '../src/constants/moduleLicensing';

const app = createApp();

function uniqueEmail(prefix: string) {
  return `${prefix}+${randomUUID()}@example.com`;
}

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
  const email = uniqueEmail(label);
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

describe('Module Licensing (platform superadmin feature toggles)', () => {
  let superAdminToken: string;

  beforeAll(async () => {
    superAdminToken = await login('superadmin@dineflow.demo', 'Password123!');
  });

  describe('isModuleEnabled (service helper, "absence = enabled" default)', () => {
    it('defaults to true when no license row exists for a brand-new restaurant', async () => {
      const { restaurantId } = await registerRestaurant('IsEnabledDefault');
      const enabled = await isModuleEnabled(restaurantId, 'attendance');
      expect(enabled).toBe(true);
    });

    it('flips to false once the superadmin explicitly disables the module, and back to true on re-enable', async () => {
      const { restaurantId } = await registerRestaurant('IsEnabledToggle');

      expect(await isModuleEnabled(restaurantId, 'inventory')).toBe(true);

      const disable = await request(app)
        .patch(`/api/platform/restaurants/${restaurantId}/licenses`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send([{ moduleKey: 'inventory', isEnabled: false }]);
      expect(disable.status).toBe(200);
      expect(await isModuleEnabled(restaurantId, 'inventory')).toBe(false);

      const enable = await request(app)
        .patch(`/api/platform/restaurants/${restaurantId}/licenses`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send([{ moduleKey: 'inventory', isEnabled: true }]);
      expect(enable.status).toBe(200);
      expect(await isModuleEnabled(restaurantId, 'inventory')).toBe(true);
    });
  });

  describe('GET /api/platform/restaurants/:id/licenses', () => {
    it('rejects an unauthenticated request', async () => {
      const { restaurantId } = await registerRestaurant('LicensesListAuth');
      const res = await request(app).get(`/api/platform/restaurants/${restaurantId}/licenses`);
      expect(res.status).toBe(401);
    });

    it('rejects a non-super-admin (even the restaurant`s own owner)', async () => {
      const { token, restaurantId } = await registerRestaurant('LicensesListForbidden');
      const res = await request(app)
        .get(`/api/platform/restaurants/${restaurantId}/licenses`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
    });

    it('returns every module key, all enabled by default, for a fresh restaurant', async () => {
      const { restaurantId } = await registerRestaurant('LicensesListFresh');
      const res = await request(app)
        .get(`/api/platform/restaurants/${restaurantId}/licenses`)
        .set('Authorization', `Bearer ${superAdminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.restaurantId).toBe(restaurantId);
      expect(res.body.modules).toHaveLength(MODULE_KEYS.length);
      for (const moduleKey of MODULE_KEYS) {
        const entry = res.body.modules.find((m: { moduleKey: string }) => m.moduleKey === moduleKey);
        expect(entry).toBeDefined();
        expect(entry.isEnabled).toBe(true);
        expect(typeof entry.label).toBe('string');
        expect(entry.label.length).toBeGreaterThan(0);
        expect(typeof entry.description).toBe('string');
      }
    });

    it('returns 404 for a restaurant id that does not exist', async () => {
      const res = await request(app)
        .get(`/api/platform/restaurants/${randomUUID()}/licenses`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(res.status).toBe(404);
    });
  });

  describe('PATCH /api/platform/restaurants/:id/licenses (bulk update)', () => {
    it('rejects a non-super-admin', async () => {
      const { token, restaurantId } = await registerRestaurant('LicensesPatchForbidden');
      const res = await request(app)
        .patch(`/api/platform/restaurants/${restaurantId}/licenses`)
        .set('Authorization', `Bearer ${token}`)
        .send([{ moduleKey: 'loyalty', isEnabled: false }]);
      expect(res.status).toBe(403);
    });

    it('applies multiple module updates in one call and returns the full, current list', async () => {
      const { restaurantId } = await registerRestaurant('LicensesPatchBulk');

      const res = await request(app)
        .patch(`/api/platform/restaurants/${restaurantId}/licenses`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send([
          { moduleKey: 'attendance', isEnabled: false },
          { moduleKey: 'link_manager', isEnabled: false },
          { moduleKey: 'loyalty', isEnabled: true },
        ]);

      expect(res.status).toBe(200);
      expect(res.body.modules).toHaveLength(MODULE_KEYS.length);
      const byKey = Object.fromEntries(
        res.body.modules.map((m: { moduleKey: string; isEnabled: boolean }) => [m.moduleKey, m.isEnabled]),
      );
      expect(byKey.attendance).toBe(false);
      expect(byKey.link_manager).toBe(false);
      expect(byKey.loyalty).toBe(true);
      // Untouched modules remain enabled by default.
      expect(byKey.menu).toBe(true);

      expect(await isModuleEnabled(restaurantId, 'attendance')).toBe(false);
      expect(await isModuleEnabled(restaurantId, 'link_manager')).toBe(false);
    });

    it('rejects an unknown module key with 400', async () => {
      const { restaurantId } = await registerRestaurant('LicensesPatchInvalidKey');
      const res = await request(app)
        .patch(`/api/platform/restaurants/${restaurantId}/licenses`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send([{ moduleKey: 'not_a_real_module', isEnabled: false }]);
      expect(res.status).toBe(400);
    });

    it('rejects an empty array with 400', async () => {
      const { restaurantId } = await registerRestaurant('LicensesPatchEmpty');
      const res = await request(app)
        .patch(`/api/platform/restaurants/${restaurantId}/licenses`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send([]);
      expect(res.status).toBe(400);
    });

    it('rejects a duplicate moduleKey in the same payload with 400', async () => {
      const { restaurantId } = await registerRestaurant('LicensesPatchDuplicate');
      const res = await request(app)
        .patch(`/api/platform/restaurants/${restaurantId}/licenses`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send([
          { moduleKey: 'reports', isEnabled: false },
          { moduleKey: 'reports', isEnabled: true },
        ]);
      expect(res.status).toBe(400);
    });

    it('returns 404 for a restaurant id that does not exist', async () => {
      const res = await request(app)
        .patch(`/api/platform/restaurants/${randomUUID()}/licenses`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send([{ moduleKey: 'reports', isEnabled: false }]);
      expect(res.status).toBe(404);
    });
  });

  describe('Proof-of-concept gate: System Error Monitor behind the `error_monitor` module license', () => {
    it('works normally while the module is enabled (the default)', async () => {
      const { token, restaurantId } = await registerRestaurant('ErrorMonitorGateEnabled');
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/error-logs`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
    });

    it('returns 403 with a clear message on every error-logs route once the module is disabled, and restores access when re-enabled', async () => {
      const { token, restaurantId } = await registerRestaurant('ErrorMonitorGateDisabled');

      const disable = await request(app)
        .patch(`/api/platform/restaurants/${restaurantId}/licenses`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send([{ moduleKey: 'error_monitor', isEnabled: false }]);
      expect(disable.status).toBe(200);

      const list = await request(app)
        .get(`/api/restaurants/${restaurantId}/error-logs`)
        .set('Authorization', `Bearer ${token}`);
      expect(list.status).toBe(403);
      expect(list.body.error.message).toMatch(/not enabled/i);
      expect(list.body.error.message).toMatch(/contact your administrator/i);

      const stats = await request(app)
        .get(`/api/restaurants/${restaurantId}/error-logs/stats`)
        .set('Authorization', `Bearer ${token}`);
      expect(stats.status).toBe(403);

      const del = await request(app)
        .delete(`/api/restaurants/${restaurantId}/error-logs`)
        .set('Authorization', `Bearer ${token}`);
      expect(del.status).toBe(403);

      const enable = await request(app)
        .patch(`/api/platform/restaurants/${restaurantId}/licenses`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send([{ moduleKey: 'error_monitor', isEnabled: true }]);
      expect(enable.status).toBe(200);

      const restored = await request(app)
        .get(`/api/restaurants/${restaurantId}/error-logs`)
        .set('Authorization', `Bearer ${token}`);
      expect(restored.status).toBe(200);
    });

    it('a disabled module still rejects a restaurant.manage-lacking user with 403 for the right reason (module gate runs before the permission check)', async () => {
      const { token: ownerToken, restaurantId } = await registerRestaurant('ErrorMonitorGateOrdering');

      const waiterEmail = uniqueEmail('error-monitor-waiter');
      const addWaiter = await request(app)
        .post(`/api/restaurants/${restaurantId}/staff`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Gate Waiter', email: waiterEmail, password: 'Str0ngPassword!', roleName: 'waiter' });
      expect(addWaiter.status).toBe(201);
      const waiterToken = await login(waiterEmail, 'Str0ngPassword!');

      await request(app)
        .patch(`/api/platform/restaurants/${restaurantId}/licenses`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send([{ moduleKey: 'error_monitor', isEnabled: false }]);

      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/error-logs`)
        .set('Authorization', `Bearer ${waiterToken}`);
      expect(res.status).toBe(403);
      expect(res.body.error.message).toMatch(/not enabled/i);
    });
  });
});
