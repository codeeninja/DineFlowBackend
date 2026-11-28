import { randomUUID } from 'crypto';
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { User, Restaurant, RestaurantUser, Role } from '../src/models';

const app = createApp();

function uniqueEmail(prefix: string) {
  return `${prefix}+${randomUUID()}@example.com`;
}

describe('POST /api/auth/register', () => {
  it('creates a restaurant, its owner user, and a RestaurantUser row in one transaction', async () => {
    const email = uniqueEmail('owner');

    const res = await request(app)
      .post('/api/auth/register')
      .send({
        restaurantName: 'Test Bistro',
        ownerName: 'Taylor Tester',
        email,
        password: 'Str0ngPassword!',
      });

    expect(res.status).toBe(201);
    expect(res.body.accessToken).toBeTypeOf('string');
    expect(res.body.user.email).toBe(email);
    expect(res.body.user).not.toHaveProperty('passwordHash');

    // Refresh token cookie should be set (HttpOnly).
    const setCookie = res.headers['set-cookie'];
    expect(setCookie).toBeDefined();
    expect(setCookie?.some((c: string) => c.includes('dineflow_refresh_token='))).toBe(true);
    expect(setCookie?.some((c: string) => /httponly/i.test(c))).toBe(true);

    const dbUser = await User.findOne({ where: { email } });
    expect(dbUser).not.toBeNull();
    expect(dbUser!.isSuperAdmin).toBe(false);

    const restaurant = await Restaurant.findOne({ where: { name: 'Test Bistro' } });
    expect(restaurant).not.toBeNull();

    const membership = await RestaurantUser.findOne({
      where: { restaurantId: restaurant!.id, userId: dbUser!.id },
    });
    expect(membership).not.toBeNull();
    expect(membership!.isActive).toBe(true);

    const role = await Role.findByPk(membership!.roleId);
    expect(role!.name).toBe('owner');
  });

  it('rejects registration with an invalid payload', async () => {
    const res = await request(app).post('/api/auth/register').send({
      restaurantName: 'X',
      ownerName: '',
      email: 'not-an-email',
      password: 'weak',
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
  });

  it('rejects registration with an email that already has an account', async () => {
    const email = uniqueEmail('dupe');
    const payload = {
      restaurantName: 'First Place',
      ownerName: 'First Owner',
      email,
      password: 'Str0ngPassword!',
    };

    const first = await request(app).post('/api/auth/register').send(payload);
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/api/auth/register')
      .send({ ...payload, restaurantName: 'Second Place' });

    expect(second.status).toBe(409);
  });
});
