import { randomUUID } from 'crypto';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { Organization, Restaurant } from '../src/models';

const app = createApp();

function uniqueEmail(prefix: string) {
  return `${prefix}+${randomUUID()}@example.com`;
}

function uniqueCode(prefix: string) {
  return `${prefix}${randomUUID().slice(0, 6).toUpperCase()}`;
}

async function login(email: string, password: string) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.accessToken as string;
}

describe('Organization backfill (pre-existing restaurants)', () => {
  it('every restaurant that predates the Organization feature has a non-null organizationId', async () => {
    const restaurants = await Restaurant.findAll();
    expect(restaurants.length).toBeGreaterThan(0);
    for (const restaurant of restaurants) {
      expect(restaurant.organizationId).not.toBeNull();
    }
  });

  it('the demo restaurant ("The Golden Spoon") has its own backfilled/seeded Organization', async () => {
    const restaurant = await Restaurant.findOne({ where: { name: 'The Golden Spoon' } });
    expect(restaurant).not.toBeNull();
    expect(restaurant!.organizationId).not.toBeNull();

    const organization = await Organization.findByPk(restaurant!.organizationId!);
    expect(organization).not.toBeNull();
    expect(organization!.isActive).toBe(true);
  });
});

describe('POST /api/platform/organizations', () => {
  let superAdminToken: string;
  let ownerToken: string;

  beforeAll(async () => {
    superAdminToken = await login('superadmin@dineflow.demo', 'Password123!');
    ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
  });

  it('rejects a non-super-admin (even a restaurant owner)', async () => {
    const res = await request(app)
      .post('/api/platform/organizations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Should Not Exist Group', code: uniqueCode('NOPE') });
    expect(res.status).toBe(403);
  });

  it('rejects an unauthenticated request', async () => {
    const res = await request(app)
      .post('/api/platform/organizations')
      .send({ name: 'Should Not Exist Either Group', code: uniqueCode('NOPE2') });
    expect(res.status).toBe(401);
  });

  it('creates an organization with the given details', async () => {
    const code = uniqueCode('PFH');
    const res = await request(app)
      .post('/api/platform/organizations')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: 'Prime Foods Hospitality',
        code,
        contactEmail: 'ops@primefoods.demo',
        contactPhone: '+91-98765-43210',
        country: 'India',
      });

    expect(res.status).toBe(201);
    expect(res.body.organization.name).toBe('Prime Foods Hospitality');
    expect(res.body.organization.code).toBe(code.toUpperCase());
    expect(res.body.organization.isActive).toBe(true);
    expect(res.body.organization.restaurantCount).toBe(0);
    expect(res.body.organization.activeRestaurantCount).toBe(0);

    const dbOrg = await Organization.findOne({ where: { code: code.toUpperCase() } });
    expect(dbOrg).not.toBeNull();
  });

  it('rejects a duplicate code with 409', async () => {
    const code = uniqueCode('DUP');
    const first = await request(app)
      .post('/api/platform/organizations')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ name: 'First Group', code });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/api/platform/organizations')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ name: 'Second Group', code });
    expect(second.status).toBe(409);
  });

  it('rejects an invalid payload (missing name)', async () => {
    const res = await request(app)
      .post('/api/platform/organizations')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ code: uniqueCode('BAD') });
    expect(res.status).toBe(400);
  });
});

describe('GET /api/platform/organizations (list with restaurant counts)', () => {
  let superAdminToken: string;

  beforeAll(async () => {
    superAdminToken = await login('superadmin@dineflow.demo', 'Password123!');
  });

  it('rejects a non-super-admin', async () => {
    const ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
    const res = await request(app)
      .get('/api/platform/organizations')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(403);
  });

  it('lists organizations with correct total/active restaurant counts', async () => {
    const orgCode = uniqueCode('GRP');
    const createOrg = await request(app)
      .post('/api/platform/organizations')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ name: 'Counting Group', code: orgCode });
    expect(createOrg.status).toBe(201);
    const organizationId = createOrg.body.organization.id;

    const createRestaurant1 = await request(app)
      .post('/api/platform/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        restaurantName: 'Counting Group Branch One',
        ownerName: 'Owner One',
        email: uniqueEmail('counting-one'),
        password: 'Str0ngPassword!',
        organizationId,
      });
    expect(createRestaurant1.status).toBe(201);

    const createRestaurant2 = await request(app)
      .post('/api/platform/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        restaurantName: 'Counting Group Branch Two',
        ownerName: 'Owner Two',
        email: uniqueEmail('counting-two'),
        password: 'Str0ngPassword!',
        organizationId,
      });
    expect(createRestaurant2.status).toBe(201);

    // Deactivate one of the two restaurants to verify active vs. total counts
    // diverge correctly.
    const deactivate = await request(app)
      .patch(`/api/platform/restaurants/${createRestaurant2.body.restaurant.id}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ isActive: false });
    expect(deactivate.status).toBe(200);

    const listRes = await request(app)
      .get('/api/platform/organizations')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(listRes.status).toBe(200);

    const org = listRes.body.organizations.find((o: { id: string }) => o.id === organizationId);
    expect(org).toBeDefined();
    expect(org.restaurantCount).toBe(2);
    expect(org.activeRestaurantCount).toBe(1);
  });
});

describe('GET /api/platform/organizations/:id (detail with restaurant list)', () => {
  it('returns the organization and its restaurants', async () => {
    const superAdminToken = await login('superadmin@dineflow.demo', 'Password123!');

    const createOrg = await request(app)
      .post('/api/platform/organizations')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ name: 'Detail View Group', code: uniqueCode('DET') });
    expect(createOrg.status).toBe(201);
    const organizationId = createOrg.body.organization.id;

    const createRestaurant = await request(app)
      .post('/api/platform/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        restaurantName: 'Detail View Branch',
        ownerName: 'Owner Detail',
        email: uniqueEmail('detail-view'),
        password: 'Str0ngPassword!',
        organizationId,
      });
    expect(createRestaurant.status).toBe(201);

    const detail = await request(app)
      .get(`/api/platform/organizations/${organizationId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.organization.id).toBe(organizationId);
    expect(detail.body.organization.restaurants).toHaveLength(1);
    expect(detail.body.organization.restaurants[0].name).toBe('Detail View Branch');
  });

  it('returns 404 for an organization id that does not exist', async () => {
    const superAdminToken = await login('superadmin@dineflow.demo', 'Password123!');
    const res = await request(app)
      .get(`/api/platform/organizations/${randomUUID()}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(404);
  });
});

describe('PATCH /api/platform/organizations/:id (update/deactivate)', () => {
  it('updates contact details and deactivates/reactivates', async () => {
    const superAdminToken = await login('superadmin@dineflow.demo', 'Password123!');

    const createOrg = await request(app)
      .post('/api/platform/organizations')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ name: 'Update Target Group', code: uniqueCode('UPD') });
    expect(createOrg.status).toBe(201);
    const organizationId = createOrg.body.organization.id;

    const update = await request(app)
      .patch(`/api/platform/organizations/${organizationId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ contactEmail: 'new-contact@example.com', isActive: false });
    expect(update.status).toBe(200);
    expect(update.body.organization.contactEmail).toBe('new-contact@example.com');
    expect(update.body.organization.isActive).toBe(false);

    const reactivate = await request(app)
      .patch(`/api/platform/organizations/${organizationId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ isActive: true });
    expect(reactivate.status).toBe(200);
    expect(reactivate.body.organization.isActive).toBe(true);
  });

  it('rejects a non-super-admin', async () => {
    const superAdminToken = await login('superadmin@dineflow.demo', 'Password123!');
    const ownerToken = await login('owner@goldenspoon.demo', 'Password123!');

    const createOrg = await request(app)
      .post('/api/platform/organizations')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ name: 'Blocked Update Group', code: uniqueCode('BLK') });
    expect(createOrg.status).toBe(201);

    const res = await request(app)
      .patch(`/api/platform/organizations/${createOrg.body.organization.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ isActive: false });
    expect(res.status).toBe(403);
  });
});

describe('POST /api/platform/restaurants with organizationId (attach vs. auto-create)', () => {
  let superAdminToken: string;

  beforeAll(async () => {
    superAdminToken = await login('superadmin@dineflow.demo', 'Password123!');
  });

  it('attaches the new restaurant to an existing organization when organizationId is provided', async () => {
    const createOrg = await request(app)
      .post('/api/platform/organizations')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ name: 'Multi-Brand Group', code: uniqueCode('MBG') });
    expect(createOrg.status).toBe(201);
    const organizationId = createOrg.body.organization.id;

    const createRestaurant = await request(app)
      .post('/api/platform/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        restaurantName: 'Multi-Brand Branch',
        ownerName: 'Owner Multi',
        email: uniqueEmail('multi-brand'),
        password: 'Str0ngPassword!',
        organizationId,
      });
    expect(createRestaurant.status).toBe(201);
    expect(createRestaurant.body.restaurant.organizationId).toBe(organizationId);

    const restaurant = await Restaurant.findByPk(createRestaurant.body.restaurant.id);
    expect(restaurant!.organizationId).toBe(organizationId);
  });

  it('rejects provisioning with an organizationId that does not exist', async () => {
    const res = await request(app)
      .post('/api/platform/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        restaurantName: 'Orphan Branch',
        ownerName: 'Owner Orphan',
        email: uniqueEmail('orphan-branch'),
        password: 'Str0ngPassword!',
        organizationId: randomUUID(),
      });
    expect(res.status).toBe(404);
  });

  it('auto-creates a new single-restaurant organization when organizationId is omitted', async () => {
    const res = await request(app)
      .post('/api/platform/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        restaurantName: 'Standalone Auto-Org Branch',
        ownerName: 'Owner Standalone',
        email: uniqueEmail('standalone-auto-org'),
        password: 'Str0ngPassword!',
      });
    expect(res.status).toBe(201);
    expect(res.body.restaurant.organizationId).toBeTruthy();

    const restaurant = await Restaurant.findByPk(res.body.restaurant.id);
    expect(restaurant!.organizationId).not.toBeNull();

    const organization = await Organization.findByPk(restaurant!.organizationId!);
    expect(organization).not.toBeNull();
    expect(organization!.name).toBe('Standalone Auto-Org Branch');

    // That new organization is single-restaurant: nothing else points at it.
    const siblingCount = await Restaurant.count({ where: { organizationId: organization!.id } });
    expect(siblingCount).toBe(1);
  });

  it('GET /api/platform/restaurants includes organizationId and organization name (additive fields)', async () => {
    const res = await request(app)
      .get('/api/platform/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);

    const goldenSpoon = res.body.restaurants.find((r: { name: string }) => r.name === 'The Golden Spoon');
    expect(goldenSpoon).toBeDefined();
    expect(goldenSpoon.organizationId).toBeTruthy();
    expect(goldenSpoon.organization).toBeDefined();
    expect(goldenSpoon.organization.name).toBe('The Golden Spoon');
    // Pre-existing fields are still present/unchanged (non-breaking).
    expect(goldenSpoon.owner.email).toBe('owner@goldenspoon.demo');
    expect(goldenSpoon.staffCount).toBeGreaterThanOrEqual(5);
  });
});

describe('Public self-registration (/api/auth/register) is unaffected by Organizations', () => {
  it('still accepts the same payload shape and response shape as before, with no organizationId field', async () => {
    const email = uniqueEmail('register-unaffected');
    const res = await request(app).post('/api/auth/register').send({
      restaurantName: 'Register Flow Bistro',
      ownerName: 'Reg Owner',
      email,
      password: 'Str0ngPassword!',
    });

    expect(res.status).toBe(201);
    expect(res.body.accessToken).toBeTypeOf('string');
    expect(res.body.user.email).toBe(email);
    // The public registration response never mentions organizations at all.
    expect(res.body).not.toHaveProperty('organization');
    expect(res.body).not.toHaveProperty('organizationId');

    // Internally, it still always gets its own single-restaurant Organization
    // (the invariant "every restaurant has an organization" holds for
    // self-signup too), even though that's invisible to this endpoint's
    // contract.
    const restaurant = await Restaurant.findOne({ where: { name: 'Register Flow Bistro' } });
    expect(restaurant).not.toBeNull();
    expect(restaurant!.organizationId).not.toBeNull();
  });
});
