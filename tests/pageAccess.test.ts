import { randomUUID } from 'crypto';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { PAGE_KEYS } from '../src/constants/pageAccess';

const app = createApp();

function uniqueEmail(prefix: string) {
  return `${prefix}+${randomUUID()}@example.com`;
}

async function login(email: string, password: string) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.accessToken as string;
}

async function registerOwner() {
  const email = uniqueEmail('pageaccess-owner');
  const res = await request(app)
    .post('/api/auth/register')
    .send({
      restaurantName: `Page Access Test ${randomUUID()}`,
      ownerName: 'PA Owner',
      email,
      password: 'Str0ngPassword!',
    });
  expect(res.status).toBe(201);
  return { token: res.body.accessToken as string, userId: res.body.user.id as string };
}

async function addStaff(ownerToken: string, restaurantId: string, roleName: string) {
  const email = uniqueEmail(`pageaccess-${roleName}`);
  const create = await request(app)
    .post(`/api/restaurants/${restaurantId}/staff`)
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ name: `PA ${roleName}`, email, password: 'Str0ngPassword!', roleName });
  expect(create.status).toBe(201);
  const userId = create.body.staff.user.id as string;
  const roleId = create.body.staff.role.id as string;
  const token = await login(email, 'Str0ngPassword!');
  return { userId, roleId, token };
}

// Mirrors client/src/components/layout/navConfig.ts's `navItems` `roles`
// arrays EXACTLY (independently of server/src/constants/pageAccess.ts), so
// these tests catch drift BETWEEN the two files rather than just checking
// pageAccess.ts is internally consistent with itself.
const NAV_CONFIG_DEFAULT_ROLES: Record<string, string[] | null> = {
  dashboard: null,
  menu: null,
  tables: null,
  reservations: null,
  orders: null,
  kitchen: null,
  billing: null,
  inventory: null,
  customers: ['owner', 'manager', 'cashier', 'waiter'],
  reports: ['owner', 'manager'],
  staff: ['owner', 'manager'],
  roles: ['owner'],
  attendance: ['owner', 'manager'],
  settings: ['owner', 'manager'],
  error_monitor: ['owner', 'manager'],
  link_manager: ['owner', 'manager'],
};

function expectedDefault(pageKey: string, roleName: string): boolean {
  const roles = NAV_CONFIG_DEFAULT_ROLES[pageKey];
  return roles === null ? true : roles.includes(roleName);
}

describe('Page Access - default resolution (no overrides at all)', () => {
  let restaurantId: string;
  const tokenByRole: Record<string, string> = {};

  beforeAll(async () => {
    const owner = await registerOwner();
    tokenByRole.owner = owner.token;

    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${owner.token}`);
    restaurantId = me.body.memberships[0].restaurant.id as string;

    for (const roleName of ['manager', 'cashier', 'kitchen_staff', 'waiter']) {
      const staff = await addStaff(owner.token, restaurantId, roleName);
      tokenByRole[roleName] = staff.token;
    }
  });

  it('every known page key is present in the /me response, for every role', async () => {
    for (const roleName of Object.keys(tokenByRole)) {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/page-access/me`)
        .set('Authorization', `Bearer ${tokenByRole[roleName]}`);
      expect(res.status).toBe(200);
      expect(Object.keys(res.body.pageAccess).sort()).toEqual([...PAGE_KEYS].sort());
    }
  });

  it('resolution matches navConfig.ts\'s static defaults exactly, for every role x page combination', async () => {
    for (const roleName of Object.keys(tokenByRole)) {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/page-access/me`)
        .set('Authorization', `Bearer ${tokenByRole[roleName]}`);
      expect(res.status).toBe(200);

      for (const pageKey of Object.keys(NAV_CONFIG_DEFAULT_ROLES)) {
        expect(
          res.body.pageAccess[pageKey],
          `role=${roleName} page=${pageKey}`,
        ).toBe(expectedDefault(pageKey, roleName));
      }
    }
  });
});

describe('Page Access - role matrix GET/PATCH (staff.manage only)', () => {
  let restaurantId: string;
  let ownerToken: string;
  let waiterToken: string;
  let waiterRoleId: string;

  beforeAll(async () => {
    const owner = await registerOwner();
    ownerToken = owner.token;

    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${ownerToken}`);
    restaurantId = me.body.memberships[0].restaurant.id as string;

    const waiter = await addStaff(ownerToken, restaurantId, 'waiter');
    waiterToken = waiter.token;
    waiterRoleId = waiter.roleId;
  });

  it('a non-owner (waiter) cannot read the matrix (403 - lacks staff.manage)', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/page-access/roles`)
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(res.status).toBe(403);
  });

  it('a non-owner (waiter) cannot patch the matrix (403 - lacks staff.manage)', async () => {
    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/page-access/roles/${waiterRoleId}`)
      .set('Authorization', `Bearer ${waiterToken}`)
      .send({ pageKey: 'reports', isAllowed: true });
    expect(res.status).toBe(403);
  });

  it('the owner can read the full matrix, with every page unoverridden by default', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/page-access/roles`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.pages)).toBe(true);
    expect(Array.isArray(res.body.roles)).toBe(true);

    const waiterRow = res.body.roles.find((r: { roleId: string }) => r.roleId === waiterRoleId);
    expect(waiterRow).toBeDefined();
    expect(waiterRow.pages.reports).toEqual({ isAllowed: false, isOverridden: false });
    expect(waiterRow.pages.menu).toEqual({ isAllowed: true, isOverridden: false });
  });

  it('waiters cannot see Reports by default (confirms the baseline before overriding it)', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/page-access/me`)
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(res.body.pageAccess.reports).toBe(false);
  });

  it('owner grants the waiter ROLE access to Reports via PATCH, and it changes the resolution for every waiter', async () => {
    const patch = await request(app)
      .patch(`/api/restaurants/${restaurantId}/page-access/roles/${waiterRoleId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ pageKey: 'reports', isAllowed: true });
    expect(patch.status).toBe(200);
    expect(patch.body.rolePageAccess.isAllowed).toBe(true);

    const firstWaiterRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/page-access/me`)
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(firstWaiterRes.body.pageAccess.reports).toBe(true);

    // A SECOND, brand-new waiter (never touched individually) also gets it -
    // this is a role-level change, not a one-off.
    const secondWaiter = await addStaff(ownerToken, restaurantId, 'waiter');
    const secondWaiterRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/page-access/me`)
      .set('Authorization', `Bearer ${secondWaiter.token}`);
    expect(secondWaiterRes.body.pageAccess.reports).toBe(true);

    // The matrix GET reflects the override as explicit, and leaves other
    // roles (e.g. owner) alone.
    const matrix = await request(app)
      .get(`/api/restaurants/${restaurantId}/page-access/roles`)
      .set('Authorization', `Bearer ${ownerToken}`);
    const waiterRow = matrix.body.roles.find((r: { roleId: string }) => r.roleId === waiterRoleId);
    expect(waiterRow.pages.reports).toEqual({ isAllowed: true, isOverridden: true });
    const ownerRow = matrix.body.roles.find((r: { roleName: string }) => r.roleName === 'owner');
    expect(ownerRow.pages.reports).toEqual({ isAllowed: true, isOverridden: false });
  });

  it('rejects an unknown pageKey with 400', async () => {
    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/page-access/roles/${waiterRoleId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ pageKey: 'not_a_real_page', isAllowed: true });
    expect(res.status).toBe(400);
  });

  it('404s when patching a role id that does not exist', async () => {
    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/page-access/roles/${randomUUID()}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ pageKey: 'reports', isAllowed: true });
    expect(res.status).toBe(404);
  });
});

describe('Page Access - per-user override takes priority over role default AND role override', () => {
  let restaurantId: string;
  let ownerToken: string;
  let waiterToken: string;
  let waiterUserId: string;
  let waiterRoleId: string;

  beforeAll(async () => {
    const owner = await registerOwner();
    ownerToken = owner.token;

    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${ownerToken}`);
    restaurantId = me.body.memberships[0].restaurant.id as string;

    const waiter = await addStaff(ownerToken, restaurantId, 'waiter');
    waiterToken = waiter.token;
    waiterUserId = waiter.userId;
    waiterRoleId = waiter.roleId;
  });

  it('a user override beats the static default (waiter denied Reports by default, personally granted it)', async () => {
    const before = await request(app)
      .get(`/api/restaurants/${restaurantId}/page-access/me`)
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(before.body.pageAccess.reports).toBe(false);

    const patch = await request(app)
      .patch(`/api/restaurants/${restaurantId}/page-access/users/${waiterUserId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ pageKey: 'reports', isAllowed: true });
    expect(patch.status).toBe(200);
    expect(patch.body.userPageAccess.isAllowed).toBe(true);

    const after = await request(app)
      .get(`/api/restaurants/${restaurantId}/page-access/me`)
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(after.body.pageAccess.reports).toBe(true);
  });

  it('a user override beats a role-level override for the SAME page, for that user only', async () => {
    // Role-level: allow Settings for every waiter.
    const roleGrant = await request(app)
      .patch(`/api/restaurants/${restaurantId}/page-access/roles/${waiterRoleId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ pageKey: 'settings', isAllowed: true });
    expect(roleGrant.status).toBe(200);

    // But THIS waiter is explicitly denied Settings personally.
    const userDeny = await request(app)
      .patch(`/api/restaurants/${restaurantId}/page-access/users/${waiterUserId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ pageKey: 'settings', isAllowed: false });
    expect(userDeny.status).toBe(200);

    const thisWaiterRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/page-access/me`)
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(thisWaiterRes.body.pageAccess.settings).toBe(false); // personal override wins

    // A different waiter, with no personal override, still gets the role-level grant.
    const otherWaiter = await addStaff(ownerToken, restaurantId, 'waiter');
    const otherWaiterRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/page-access/me`)
      .set('Authorization', `Bearer ${otherWaiter.token}`);
    expect(otherWaiterRes.body.pageAccess.settings).toBe(true);
  });

  it('GET user page-access distinguishes personal overrides from role-inherited values', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/page-access/users/${waiterUserId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);

    const reportsRow = res.body.pageAccess.find((r: { pageKey: string }) => r.pageKey === 'reports');
    expect(reportsRow.isAllowed).toBe(true);
    expect(reportsRow.isPersonalOverride).toBe(true);

    const settingsRow = res.body.pageAccess.find((r: { pageKey: string }) => r.pageKey === 'settings');
    expect(settingsRow.isAllowed).toBe(false);
    expect(settingsRow.isPersonalOverride).toBe(true);

    const menuRow = res.body.pageAccess.find((r: { pageKey: string }) => r.pageKey === 'menu');
    expect(menuRow.isAllowed).toBe(true);
    expect(menuRow.isPersonalOverride).toBe(false);
  });

  it('a non-owner/manager (waiter) cannot read or patch another user\'s page access (403)', async () => {
    const getRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/page-access/users/${waiterUserId}`)
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(getRes.status).toBe(403);

    const patchRes = await request(app)
      .patch(`/api/restaurants/${restaurantId}/page-access/users/${waiterUserId}`)
      .set('Authorization', `Bearer ${waiterToken}`)
      .send({ pageKey: 'reports', isAllowed: false });
    expect(patchRes.status).toBe(403);
  });

  it('404s for a userId with no membership in this restaurant', async () => {
    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/page-access/users/${randomUUID()}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ pageKey: 'reports', isAllowed: true });
    expect(res.status).toBe(404);
  });
});

describe('Page Access - tenant isolation', () => {
  it("restaurant A's owner cannot read or patch restaurant B's page access", async () => {
    const a = await registerOwner();
    const b = await registerOwner();

    const meB = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${b.token}`);
    const restaurantBId = meB.body.memberships[0].restaurant.id as string;
    const bRoleId = meB.body.memberships[0].role.id as string;
    const bUserId = meB.body.user.id as string;

    const meRes = await request(app)
      .get(`/api/restaurants/${restaurantBId}/page-access/me`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(meRes.status).toBe(403);

    const matrixRes = await request(app)
      .get(`/api/restaurants/${restaurantBId}/page-access/roles`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(matrixRes.status).toBe(403);

    const patchRoleRes = await request(app)
      .patch(`/api/restaurants/${restaurantBId}/page-access/roles/${bRoleId}`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ pageKey: 'reports', isAllowed: true });
    expect(patchRoleRes.status).toBe(403);

    const patchUserRes = await request(app)
      .patch(`/api/restaurants/${restaurantBId}/page-access/users/${bUserId}`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ pageKey: 'reports', isAllowed: true });
    expect(patchUserRes.status).toBe(403);
  });
});
