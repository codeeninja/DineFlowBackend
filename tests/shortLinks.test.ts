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

function uniqueSlug(prefix: string) {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

async function createLink(
  token: string,
  restaurantId: string,
  overrides: Partial<{ label: string; type: string; slug: string; destinationUrl: string }> = {},
) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/links`)
    .set('Authorization', `Bearer ${token}`)
    .send({
      label: overrides.label ?? 'Our Menu',
      type: overrides.type ?? 'menu',
      slug: overrides.slug ?? uniqueSlug('menu'),
      destinationUrl: overrides.destinationUrl ?? 'https://example.com/menu',
    });
  expect(res.status).toBe(201);
  return res.body.link;
}

describe('Link Manager (short links)', () => {
  let ownerToken: string;
  let restaurantId: string;

  beforeAll(async () => {
    const reg = await registerRestaurant('LinkTest');
    ownerToken = reg.token;
    restaurantId = reg.restaurantId;
  });

  // -------------------------------------------------------------------------
  // CRUD
  // -------------------------------------------------------------------------

  describe('CRUD', () => {
    it('starts with an empty list and zeroed stats', async () => {
      const list = await request(app)
        .get(`/api/restaurants/${restaurantId}/links`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(list.status).toBe(200);
      expect(list.body.links).toEqual([]);

      const stats = await request(app)
        .get(`/api/restaurants/${restaurantId}/links/stats`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(stats.status).toBe(200);
      expect(stats.body).toEqual({ totalLinks: 0, activeLinks: 0, totalClicks: 0, topLink: null });
    });

    it('creates a link with sensible defaults', async () => {
      const slug = uniqueSlug('menu');
      const link = await createLink(ownerToken, restaurantId, { slug, label: 'Our Menu', type: 'menu' });

      expect(link.slug).toBe(slug);
      expect(link.label).toBe('Our Menu');
      expect(link.type).toBe('menu');
      expect(link.isActive).toBe(true);
      expect(link.clickCount).toBe(0);
    });

    it('lists created links', async () => {
      const list = await request(app)
        .get(`/api/restaurants/${restaurantId}/links`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(list.status).toBe(200);
      expect(list.body.links.length).toBeGreaterThan(0);
    });

    it('rejects a duplicate slug with a clear 409', async () => {
      const slug = uniqueSlug('dup');
      await createLink(ownerToken, restaurantId, { slug });

      const res = await request(app)
        .post(`/api/restaurants/${restaurantId}/links`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ label: 'Another link', type: 'custom', slug, destinationUrl: 'https://example.com/other' });

      expect(res.status).toBe(409);
      expect(res.body.error.message).toMatch(/already taken/i);
    });

    it('rejects an invalid slug format', async () => {
      const res = await request(app)
        .post(`/api/restaurants/${restaurantId}/links`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ label: 'Bad slug', type: 'custom', slug: 'Not A Valid Slug!', destinationUrl: 'https://example.com' });
      expect(res.status).toBe(400);
    });

    it('rejects an invalid destination URL', async () => {
      const res = await request(app)
        .post(`/api/restaurants/${restaurantId}/links`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ label: 'Bad url', type: 'custom', slug: uniqueSlug('bad'), destinationUrl: 'not-a-url' });
      expect(res.status).toBe(400);
    });

    it('updates label, destinationUrl and isActive but not slug', async () => {
      const link = await createLink(ownerToken, restaurantId, { slug: uniqueSlug('update') });

      const patch = await request(app)
        .patch(`/api/restaurants/${restaurantId}/links/${link.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ label: 'Renamed', destinationUrl: 'https://example.com/new-dest', isActive: false, slug: 'hijacked' });

      expect(patch.status).toBe(200);
      expect(patch.body.link.label).toBe('Renamed');
      expect(patch.body.link.destinationUrl).toBe('https://example.com/new-dest');
      expect(patch.body.link.isActive).toBe(false);
      expect(patch.body.link.slug).toBe(link.slug); // slug ignored/unchanged
    });

    it('404s updating a link that does not exist', async () => {
      const res = await request(app)
        .patch(`/api/restaurants/${restaurantId}/links/${randomUUID()}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ label: 'Nope' });
      expect(res.status).toBe(404);
    });

    it('deletes a link', async () => {
      const link = await createLink(ownerToken, restaurantId, { slug: uniqueSlug('delete') });

      const del = await request(app)
        .delete(`/api/restaurants/${restaurantId}/links/${link.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(del.status).toBe(204);

      const list = await request(app)
        .get(`/api/restaurants/${restaurantId}/links`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(list.body.links.find((l: { id: string }) => l.id === link.id)).toBeUndefined();

      const redel = await request(app)
        .delete(`/api/restaurants/${restaurantId}/links/${link.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(redel.status).toBe(404);
    });
  });

  // -------------------------------------------------------------------------
  // Slug uniqueness is GLOBAL, not per-restaurant
  // -------------------------------------------------------------------------

  describe('Global slug uniqueness', () => {
    it('rejects a slug already used by a different restaurant', async () => {
      const slug = uniqueSlug('global');
      await createLink(ownerToken, restaurantId, { slug });

      const other = await registerRestaurant('LinkTestOtherTenant');
      const res = await request(app)
        .post(`/api/restaurants/${other.restaurantId}/links`)
        .set('Authorization', `Bearer ${other.token}`)
        .send({ label: 'Same slug, other tenant', type: 'custom', slug, destinationUrl: 'https://example.com/x' });

      expect(res.status).toBe(409);
    });
  });

  // -------------------------------------------------------------------------
  // Public redirect (GET /l/:slug - deliberately NOT under /api)
  // -------------------------------------------------------------------------

  describe('Public redirect', () => {
    it('redirects to the destination URL and increments the click counter', async () => {
      const slug = uniqueSlug('redirect');
      const link = await createLink(ownerToken, restaurantId, {
        slug,
        destinationUrl: 'https://example.com/landing-page',
      });

      const redirect = await request(app).get(`/l/${slug}`);
      expect(redirect.status).toBe(302);
      expect(redirect.headers.location).toBe('https://example.com/landing-page');

      const list = await request(app)
        .get(`/api/restaurants/${restaurantId}/links`)
        .set('Authorization', `Bearer ${ownerToken}`);
      const updated = list.body.links.find((l: { id: string }) => l.id === link.id);
      expect(updated.clickCount).toBe(1);

      // A second hit increments again.
      await request(app).get(`/l/${slug}`);
      const list2 = await request(app)
        .get(`/api/restaurants/${restaurantId}/links`)
        .set('Authorization', `Bearer ${ownerToken}`);
      const updated2 = list2.body.links.find((l: { id: string }) => l.id === link.id);
      expect(updated2.clickCount).toBe(2);
    });

    it('404s for an unknown slug', async () => {
      const res = await request(app).get(`/l/${uniqueSlug('unknown')}`);
      expect(res.status).toBe(404);
    });

    it('404s for a deactivated slug', async () => {
      const slug = uniqueSlug('inactive');
      const link = await createLink(ownerToken, restaurantId, { slug });

      await request(app)
        .patch(`/api/restaurants/${restaurantId}/links/${link.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ isActive: false });

      const redirect = await request(app).get(`/l/${slug}`);
      expect(redirect.status).toBe(404);
    });
  });

  // -------------------------------------------------------------------------
  // Stats
  // -------------------------------------------------------------------------

  describe('Stats', () => {
    it('computes totals, active count and the top link by clicks', async () => {
      const reg = await registerRestaurant('LinkStatsTest');

      const low = await createLink(reg.token, reg.restaurantId, { slug: uniqueSlug('low') });
      const high = await createLink(reg.token, reg.restaurantId, { slug: uniqueSlug('high') });
      await createLink(reg.token, reg.restaurantId, { slug: uniqueSlug('inactive') });

      // Deactivate the third link.
      const list = await request(app)
        .get(`/api/restaurants/${reg.restaurantId}/links`)
        .set('Authorization', `Bearer ${reg.token}`);
      const inactiveLink = list.body.links.find((l: { id: string }) => l.id !== low.id && l.id !== high.id);
      await request(app)
        .patch(`/api/restaurants/${reg.restaurantId}/links/${inactiveLink.id}`)
        .set('Authorization', `Bearer ${reg.token}`)
        .send({ isActive: false });

      // 1 click on `low`, 3 clicks on `high`.
      await request(app).get(`/l/${low.slug}`);
      await request(app).get(`/l/${high.slug}`);
      await request(app).get(`/l/${high.slug}`);
      await request(app).get(`/l/${high.slug}`);

      const stats = await request(app)
        .get(`/api/restaurants/${reg.restaurantId}/links/stats`)
        .set('Authorization', `Bearer ${reg.token}`);

      expect(stats.status).toBe(200);
      expect(stats.body.totalLinks).toBe(3);
      expect(stats.body.activeLinks).toBe(2);
      expect(stats.body.totalClicks).toBe(4);
      expect(stats.body.topLink).toEqual({ label: high.label, clickCount: 3 });
    });
  });

  // -------------------------------------------------------------------------
  // Permission enforcement (restaurant.manage: owner/manager only) and
  // tenant isolation - uses the seeded demo restaurant's fixed staff accounts
  // (read-only checks against it, never mutating its data).
  // -------------------------------------------------------------------------

  describe('Permission enforcement', () => {
    let demoRestaurantId: string;

    beforeAll(async () => {
      const ownerDemoToken = await login('owner@goldenspoon.demo', 'Password123!');
      demoRestaurantId = await restaurantIdFor(ownerDemoToken);
    });

    it('rejects an unauthenticated request', async () => {
      const res = await request(app).get(`/api/restaurants/${demoRestaurantId}/links`);
      expect(res.status).toBe(401);
    });

    const nonManageRoles = {
      cashier: 'cashier@goldenspoon.demo',
      kitchen_staff: 'kitchen@goldenspoon.demo',
      waiter: 'waiter@goldenspoon.demo',
    };

    for (const [role, email] of Object.entries(nonManageRoles)) {
      it(`rejects ${role} (no restaurant.manage) listing links`, async () => {
        const token = await login(email, 'Password123!');
        const res = await request(app)
          .get(`/api/restaurants/${demoRestaurantId}/links`)
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(403);
      });

      it(`rejects ${role} (no restaurant.manage) reading stats`, async () => {
        const token = await login(email, 'Password123!');
        const res = await request(app)
          .get(`/api/restaurants/${demoRestaurantId}/links/stats`)
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(403);
      });
    }

    it('allows the manager (restaurant.manage) to list links', async () => {
      const token = await login('manager@goldenspoon.demo', 'Password123!');
      const res = await request(app)
        .get(`/api/restaurants/${demoRestaurantId}/links`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
    });

    it('allows the owner (restaurant.manage) to read stats', async () => {
      const token = await login('owner@goldenspoon.demo', 'Password123!');
      const res = await request(app)
        .get(`/api/restaurants/${demoRestaurantId}/links/stats`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
    });

    it('enforces tenant isolation: a different restaurant owner cannot read this restaurant links', async () => {
      const other = await registerRestaurant('LinkOtherTenant');
      const res = await request(app)
        .get(`/api/restaurants/${demoRestaurantId}/links`)
        .set('Authorization', `Bearer ${other.token}`);
      expect(res.status).toBe(403);
    });
  });
});
