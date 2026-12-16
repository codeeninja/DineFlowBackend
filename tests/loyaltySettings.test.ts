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

describe('Loyalty settings (Settings module - "Loyalty" tab)', () => {
  let ownerToken: string;
  let restaurantId: string;

  beforeAll(async () => {
    const reg = await registerRestaurant('LoyaltySettingsTest');
    ownerToken = reg.token;
    restaurantId = reg.restaurantId;
  });

  it('GET upserts and returns the documented defaults for a restaurant that has never opened the Loyalty tab', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.loyaltySettings).toMatchObject({
      restaurantId,
      pointsEarningEnabled: true,
      pointsPerRupee: 1,
      minOrderAmountToEarn: 0,
      pointsRedemptionEnabled: true,
      pointValueInRupees: 0.1,
      minPointsToRedeem: 100,
      maxRedemptionPercentOfBill: 20,
      pointsExpiryEnabled: false,
      pointsExpiryDays: 365,
    });
  });

  it('GET is idempotent - a second call returns the SAME row, not a second one', async () => {
    const first = await request(app)
      .get(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`);
    const second = await request(app)
      .get(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(first.body.loyaltySettings.id).toBe(second.body.loyaltySettings.id);
  });

  it('PATCH updates only the fields sent and persists them on refetch', async () => {
    const patch = await request(app)
      .patch(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        pointsPerRupee: 2,
        minOrderAmountToEarn: 50,
        pointValueInRupees: 0.25,
        minPointsToRedeem: 200,
        maxRedemptionPercentOfBill: 30,
        pointsExpiryEnabled: true,
        pointsExpiryDays: 180,
      });

    expect(patch.status).toBe(200);
    expect(patch.body.loyaltySettings).toMatchObject({
      pointsPerRupee: 2,
      minOrderAmountToEarn: 50,
      pointValueInRupees: 0.25,
      minPointsToRedeem: 200,
      maxRedemptionPercentOfBill: 30,
      pointsExpiryEnabled: true,
      pointsExpiryDays: 180,
      // Untouched fields keep their previous values.
      pointsEarningEnabled: true,
      pointsRedemptionEnabled: true,
    });

    const refetch = await request(app)
      .get(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(refetch.body.loyaltySettings.pointsPerRupee).toBe(2);
    expect(refetch.body.loyaltySettings.pointsExpiryDays).toBe(180);

    // Reset to defaults for any other test that might share this restaurant.
    await request(app)
      .patch(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        pointsPerRupee: 1,
        minOrderAmountToEarn: 0,
        pointValueInRupees: 0.1,
        minPointsToRedeem: 100,
        maxRedemptionPercentOfBill: 20,
        pointsExpiryEnabled: false,
        pointsExpiryDays: 365,
      });
  });

  it('PATCH toggles pointsEarningEnabled independently of the numeric fields', async () => {
    const patch = await request(app)
      .patch(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ pointsEarningEnabled: false });
    expect(patch.status).toBe(200);
    expect(patch.body.loyaltySettings.pointsEarningEnabled).toBe(false);
    expect(patch.body.loyaltySettings.pointsPerRupee).toBe(1); // untouched

    await request(app)
      .patch(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ pointsEarningEnabled: true });
  });

  it('rejects a negative pointsPerRupee', async () => {
    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ pointsPerRupee: -1 });
    expect(res.status).toBe(400);
  });

  it('rejects a maxRedemptionPercentOfBill over 100', async () => {
    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ maxRedemptionPercentOfBill: 150 });
    expect(res.status).toBe(400);
  });

  it('rejects a non-integer minPointsToRedeem', async () => {
    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ minPointsToRedeem: 10.5 });
    expect(res.status).toBe(400);
  });

  it('rejects pointsExpiryDays of 0 (must be at least 1 day)', async () => {
    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/loyalty-settings`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ pointsExpiryDays: 0 });
    expect(res.status).toBe(400);
  });

  describe('Permission enforcement (restaurant.manage) and tenant isolation', () => {
    let demoRestaurantId: string;

    beforeAll(async () => {
      const ownerDemoToken = await login('owner@goldenspoon.demo', 'Password123!');
      demoRestaurantId = await restaurantIdFor(ownerDemoToken);
    });

    it('rejects an unauthenticated request', async () => {
      const res = await request(app).get(`/api/restaurants/${demoRestaurantId}/loyalty-settings`);
      expect(res.status).toBe(401);
    });

    const nonManageRoles = {
      cashier: 'cashier@goldenspoon.demo',
      kitchen_staff: 'kitchen@goldenspoon.demo',
      waiter: 'waiter@goldenspoon.demo',
    };

    for (const [role, email] of Object.entries(nonManageRoles)) {
      it(`rejects ${role} (no restaurant.manage) reading loyalty settings`, async () => {
        const token = await login(email, 'Password123!');
        const res = await request(app)
          .get(`/api/restaurants/${demoRestaurantId}/loyalty-settings`)
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(403);
      });

      it(`rejects ${role} (no restaurant.manage) updating loyalty settings`, async () => {
        const token = await login(email, 'Password123!');
        const res = await request(app)
          .patch(`/api/restaurants/${demoRestaurantId}/loyalty-settings`)
          .set('Authorization', `Bearer ${token}`)
          .send({ pointsPerRupee: 5 });
        expect(res.status).toBe(403);
      });
    }

    it('allows the manager (restaurant.manage) to read loyalty settings', async () => {
      const token = await login('manager@goldenspoon.demo', 'Password123!');
      const res = await request(app)
        .get(`/api/restaurants/${demoRestaurantId}/loyalty-settings`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
    });

    it('enforces tenant isolation: a different restaurant owner cannot read or update this restaurant\'s loyalty settings', async () => {
      const other = await registerRestaurant('OtherLoyaltyTenant');
      const getRes = await request(app)
        .get(`/api/restaurants/${demoRestaurantId}/loyalty-settings`)
        .set('Authorization', `Bearer ${other.token}`);
      expect(getRes.status).toBe(403);

      const patchRes = await request(app)
        .patch(`/api/restaurants/${demoRestaurantId}/loyalty-settings`)
        .set('Authorization', `Bearer ${other.token}`)
        .send({ pointsPerRupee: 5 });
      expect(patchRes.status).toBe(403);
    });
  });
});
