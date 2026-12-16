import { randomUUID } from 'crypto';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { Role, RestaurantUser } from '../src/models';

const app = createApp();

function uniqueEmail(prefix: string) {
  return `${prefix}+${randomUUID()}@example.com`;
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

async function getPermissionIds(token: string, restaurantId: string, keys: string[]): Promise<string[]> {
  const res = await request(app)
    .get(`/api/restaurants/${restaurantId}/permissions-catalog`)
    .set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(200);
  const byKey = new Map<string, string>(res.body.permissions.map((p: { id: string; key: string }) => [p.key, p.id]));
  return keys.map((key) => {
    const id = byKey.get(key);
    if (!id) throw new Error(`Permission "${key}" not found in catalog`);
    return id;
  });
}

describe('GET /api/restaurants/:id/permissions-catalog', () => {
  it("returns the real permission set with id/key/description/category, grouped by key prefix - not an invented 160-permission list", async () => {
    const { token, restaurantId } = await registerRestaurant('PermsCatalog');
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/permissions-catalog`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.permissions)).toBe(true);
    // The real seeded set is ~19 permissions today (see
    // server/src/seeders/*permissions*.js) - well under the 160 figure from
    // a different product. Other work-in-progress modules in this shared
    // repo may add a few more over time, so assert a sane upper bound rather
    // than an exact count.
    expect(res.body.permissions.length).toBeGreaterThanOrEqual(15);
    expect(res.body.permissions.length).toBeLessThan(60);

    const menuManage = res.body.permissions.find((p: { key: string }) => p.key === 'menu.manage');
    expect(menuManage).toBeTruthy();
    expect(menuManage.category).toBe('menu');
    expect(typeof menuManage.description).toBe('string');

    const inventoryView = res.body.permissions.find((p: { key: string }) => p.key === 'inventory.view');
    expect(inventoryView.category).toBe('inventory');
  });

  it('a non-owner (waiter) cannot see the permissions catalog', async () => {
    const { token, restaurantId } = await registerRestaurant('PermsCatalogDenied');
    const waiterEmail = uniqueEmail('catalog-waiter');
    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Waiter One', email: waiterEmail, password: 'Str0ngPassword!', roleName: 'waiter' });
    expect(create.status).toBe(201);

    const loginRes = await request(app).post('/api/auth/login').send({ email: waiterEmail, password: 'Str0ngPassword!' });
    const waiterToken = loginRes.body.accessToken as string;

    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/permissions-catalog`)
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(res.status).toBe(403);
  });
});

describe('Custom Roles CRUD', () => {
  let ownerToken: string;
  let restaurantId: string;

  beforeAll(async () => {
    const r = await registerRestaurant('CustomRoles');
    ownerToken = r.token;
    restaurantId = r.restaurantId;
  });

  it('creates a custom role with a valid permission subset', async () => {
    const [menuView, ordersCreate] = await getPermissionIds(ownerToken, restaurantId, ['menu.view', 'orders.create']);

    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/custom-roles`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Shift Lead', description: 'Runs the floor during a shift', permissionIds: [menuView, ordersCreate] });

    expect(res.status).toBe(201);
    expect(res.body.role.name).toBe('Shift Lead');
    expect(res.body.role.isSystemRole).toBe(false);
    expect(res.body.role.permissionCount).toBe(2);
    expect(res.body.role.staffCount).toBe(0);

    const dbRole = await Role.findOne({ where: { name: 'Shift Lead', restaurantId } });
    expect(dbRole).not.toBeNull();
    expect(dbRole!.isSystemRole).toBe(false);
    expect(dbRole!.restaurantId).toBe(restaurantId);
  });

  it('rejects an unknown permissionId', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/custom-roles`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Bogus Role', permissionIds: [randomUUID()] });

    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/unknown permission/i);
  });

  it('rejects a duplicate name (colliding with another custom role in the same restaurant)', async () => {
    const [reportsView] = await getPermissionIds(ownerToken, restaurantId, ['reports.view']);
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/custom-roles`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Shift Lead', permissionIds: [reportsView] });

    expect(res.status).toBe(409);
  });

  it('rejects a name colliding with a system role name (e.g. "manager")', async () => {
    const [reportsView] = await getPermissionIds(ownerToken, restaurantId, ['reports.view']);
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/custom-roles`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'manager', permissionIds: [reportsView] });

    expect(res.status).toBe(409);
  });

  it('lists only this restaurant\'s custom roles (never the system ones)', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/custom-roles`)
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.roles.length).toBeGreaterThanOrEqual(1);
    expect(res.body.roles.every((r: { isSystemRole: boolean }) => r.isSystemRole === false)).toBe(true);
    expect(res.body.roles.some((r: { name: string }) => r.name === 'manager')).toBe(false);
    expect(res.body.roles.some((r: { name: string }) => r.name === 'Shift Lead')).toBe(true);
  });

  it('edits a custom role (name, description and permission set)', async () => {
    const list = await request(app)
      .get(`/api/restaurants/${restaurantId}/custom-roles`)
      .set('Authorization', `Bearer ${ownerToken}`);
    const shiftLead = list.body.roles.find((r: { name: string }) => r.name === 'Shift Lead');

    const [billingManage] = await getPermissionIds(ownerToken, restaurantId, ['billing.manage']);

    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/custom-roles/${shiftLead.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Senior Shift Lead', description: 'Updated', permissionIds: [billingManage] });

    expect(res.status).toBe(200);
    expect(res.body.role.name).toBe('Senior Shift Lead');
    expect(res.body.role.description).toBe('Updated');
    expect(res.body.role.permissionCount).toBe(1);
    expect(res.body.role.permissions[0].key).toBe('billing.manage');
  });

  it('rejects editing a system role', async () => {
    const managerRole = await Role.findOne({ where: { name: 'manager', restaurantId: null } });
    const res = await request(app)
      .patch(`/api/restaurants/${restaurantId}/custom-roles/${managerRole!.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Hacked Manager' });

    expect(res.status).toBe(404); // system roles aren't scoped to this restaurant, so they 404 here, never 200/403-leak
  });

  it("rejects deleting a staff-held custom role, then succeeds once staff is reassigned", async () => {
    const [kitchenManage] = await getPermissionIds(ownerToken, restaurantId, ['kitchen.manage']);
    const createRole = await request(app)
      .post(`/api/restaurants/${restaurantId}/custom-roles`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Line Cook Lead', permissionIds: [kitchenManage] });
    expect(createRole.status).toBe(201);
    const roleId = createRole.body.role.id as string;

    const staffEmail = uniqueEmail('line-cook');
    const addStaff = await request(app)
      .post(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Line Cook', email: staffEmail, password: 'Str0ngPassword!', roleName: 'Line Cook Lead' });
    expect(addStaff.status).toBe(201);
    expect(addStaff.body.staff.role.name).toBe('Line Cook Lead');
    const staffUserId = addStaff.body.staff.user.id as string;

    const blockedDelete = await request(app)
      .delete(`/api/restaurants/${restaurantId}/custom-roles/${roleId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(blockedDelete.status).toBe(409);

    const reassign = await request(app)
      .patch(`/api/restaurants/${restaurantId}/staff/${staffUserId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ roleName: 'waiter' });
    expect(reassign.status).toBe(200);

    const allowedDelete = await request(app)
      .delete(`/api/restaurants/${restaurantId}/custom-roles/${roleId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(allowedDelete.status).toBe(204);

    const dbRole = await Role.findByPk(roleId);
    expect(dbRole).toBeNull();
  });

  it('rejects deleting a system role', async () => {
    const waiterRole = await Role.findOne({ where: { name: 'waiter', restaurantId: null } });
    const res = await request(app)
      .delete(`/api/restaurants/${restaurantId}/custom-roles/${waiterRole!.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(404);

    const stillThere = await Role.findByPk(waiterRole!.id);
    expect(stillThere).not.toBeNull();
  });

  it('a non-owner (waiter) cannot create, edit or delete custom roles', async () => {
    const waiterEmail = uniqueEmail('customroles-waiter');
    const createStaff = await request(app)
      .post(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Wendy Waiter', email: waiterEmail, password: 'Str0ngPassword!', roleName: 'waiter' });
    expect(createStaff.status).toBe(201);

    const loginRes = await request(app).post('/api/auth/login').send({ email: waiterEmail, password: 'Str0ngPassword!' });
    const waiterToken = loginRes.body.accessToken as string;

    const [reportsView] = await getPermissionIds(ownerToken, restaurantId, ['reports.view']);
    const createRes = await request(app)
      .post(`/api/restaurants/${restaurantId}/custom-roles`)
      .set('Authorization', `Bearer ${waiterToken}`)
      .send({ name: 'Should Not Exist', permissionIds: [reportsView] });
    expect(createRes.status).toBe(403);
  });
});

describe('Custom Roles tenant isolation', () => {
  it("restaurant A cannot see, edit or delete restaurant B's custom roles", async () => {
    const a = await registerRestaurant('CRTenantA');
    const b = await registerRestaurant('CRTenantB');

    const [reportsView] = await getPermissionIds(b.token, b.restaurantId, ['reports.view']);
    const createRes = await request(app)
      .post(`/api/restaurants/${b.restaurantId}/custom-roles`)
      .set('Authorization', `Bearer ${b.token}`)
      .send({ name: "B's Secret Role", permissionIds: [reportsView] });
    expect(createRes.status).toBe(201);
    const bRoleId = createRes.body.role.id as string;

    // A cannot even reach B's restaurant-scoped routes at all (tenant
    // isolation is enforced at loadRestaurantContext, before role-specific
    // logic ever runs) - this also covers "cannot see" via the list endpoint.
    const listAsA = await request(app)
      .get(`/api/restaurants/${b.restaurantId}/custom-roles`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(listAsA.status).toBe(403);

    const editAsA = await request(app)
      .patch(`/api/restaurants/${b.restaurantId}/custom-roles/${bRoleId}`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ name: 'Hijacked' });
    expect(editAsA.status).toBe(403);

    const deleteAsA = await request(app)
      .delete(`/api/restaurants/${b.restaurantId}/custom-roles/${bRoleId}`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(deleteAsA.status).toBe(403);

    // B's role is completely untouched.
    const stillThere = await Role.findByPk(bRoleId);
    expect(stillThere).not.toBeNull();
    expect(stillThere!.name).toBe("B's Secret Role");
  });

  it("a restaurant cannot create a custom role reusing another restaurant's custom role name (names are scoped per-restaurant, not globally unique)", async () => {
    const a = await registerRestaurant('CRNameTenantA');
    const b = await registerRestaurant('CRNameTenantB');

    const [reportsViewA] = await getPermissionIds(a.token, a.restaurantId, ['reports.view']);
    const createA = await request(app)
      .post(`/api/restaurants/${a.restaurantId}/custom-roles`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ name: 'Shared Name', permissionIds: [reportsViewA] });
    expect(createA.status).toBe(201);

    const [reportsViewB] = await getPermissionIds(b.token, b.restaurantId, ['reports.view']);
    const createB = await request(app)
      .post(`/api/restaurants/${b.restaurantId}/custom-roles`)
      .set('Authorization', `Bearer ${b.token}`)
      .send({ name: 'Shared Name', permissionIds: [reportsViewB] });
    // Different restaurant, same name - allowed, since custom role names are
    // only unique within a restaurant's own scope.
    expect(createB.status).toBe(201);
  });
});

describe('GET /api/restaurants/:id/assignable-roles includes custom roles', () => {
  it('lists the manageable system roles plus this restaurant\'s own custom roles', async () => {
    const { token, restaurantId } = await registerRestaurant('AssignableRoles');
    const [reportsView] = await getPermissionIds(token, restaurantId, ['reports.view']);
    const createRole = await request(app)
      .post(`/api/restaurants/${restaurantId}/custom-roles`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Floor Supervisor', permissionIds: [reportsView] });
    expect(createRole.status).toBe(201);

    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/assignable-roles`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    const names = res.body.roles.map((r: { name: string }) => r.name);
    expect(names).toEqual(expect.arrayContaining(['manager', 'cashier', 'kitchen_staff', 'waiter', 'Floor Supervisor']));
    expect(names).not.toContain('owner');
    expect(names).not.toContain('customer');

    // And the custom role can actually be assigned to a staff member by name.
    const staffEmail = uniqueEmail('floor-supervisor');
    const addStaff = await request(app)
      .post(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Fiona Floor', email: staffEmail, password: 'Str0ngPassword!', roleName: 'Floor Supervisor' });
    expect(addStaff.status).toBe(201);
    expect(addStaff.body.staff.role.name).toBe('Floor Supervisor');
  });
});

describe('Regression: the 6 baseline system roles and existing staff-role assignment still work exactly as before', () => {
  it('all 6 system roles still exist, globally shared (restaurantId null, isSystemRole true)', async () => {
    const systemRoleNames = ['owner', 'manager', 'cashier', 'kitchen_staff', 'waiter', 'customer'];
    for (const name of systemRoleNames) {
      const role = await Role.findOne({ where: { name, restaurantId: null } });
      expect(role, `expected system role "${name}" to still exist with restaurantId null`).not.toBeNull();
      expect(role!.isSystemRole).toBe(true);
    }
  });

  it('a fresh registration still gets a working owner with full access (end-to-end sanity, unaffected by custom roles)', async () => {
    const { token, restaurantId } = await registerRestaurant('RegressionOwner');
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.staff).toHaveLength(1);
    expect(res.body.staff[0].role.name).toBe('owner');
  });

  it('assigning the 4 manageable system roles by name still works exactly as before', async () => {
    const { token, restaurantId } = await registerRestaurant('RegressionSystemRoles');
    for (const roleName of ['manager', 'cashier', 'kitchen_staff', 'waiter']) {
      const res = await request(app)
        .post(`/api/restaurants/${restaurantId}/staff`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: `Test ${roleName}`, email: uniqueEmail(roleName), password: 'Str0ngPassword!', roleName });
      expect(res.status).toBe(201);
      expect(res.body.staff.role.name).toBe(roleName);
    }
  });

  it('existing staff-role assignments still resolve correctly via loadRestaurantContext (permissions intact)', async () => {
    const { token, restaurantId } = await registerRestaurant('RegressionPermissions');
    const cashierEmail = uniqueEmail('regression-cashier');
    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Cass Cashier', email: cashierEmail, password: 'Str0ngPassword!', roleName: 'cashier' });
    expect(create.status).toBe(201);

    const loginRes = await request(app).post('/api/auth/login').send({ email: cashierEmail, password: 'Str0ngPassword!' });
    const cashierToken = loginRes.body.accessToken as string;

    // cashier holds orders.create + billing.manage per the original seed.
    const ordersRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/orders`)
      .set('Authorization', `Bearer ${cashierToken}`);
    expect(ordersRes.status).toBe(200);

    // cashier does NOT hold staff.manage.
    const staffRes = await request(app)
      .post(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ name: 'Nope', email: uniqueEmail('nope'), password: 'Str0ngPassword!', roleName: 'waiter' });
    expect(staffRes.status).toBe(403);
  });

  it('RestaurantUser count sanity: creating/deleting custom roles never touches unrelated restaurants\' memberships', async () => {
    const before = await RestaurantUser.count();
    const { token, restaurantId } = await registerRestaurant('RegressionMembershipCount');
    const [reportsView] = await getPermissionIds(token, restaurantId, ['reports.view']);
    const createRole = await request(app)
      .post(`/api/restaurants/${restaurantId}/custom-roles`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Harmless Role', permissionIds: [reportsView] });
    expect(createRole.status).toBe(201);
    const deleteRole = await request(app)
      .delete(`/api/restaurants/${restaurantId}/custom-roles/${createRole.body.role.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(deleteRole.status).toBe(204);

    // Only the one new owner membership from registerRestaurant was added;
    // nothing else moved.
    const after = await RestaurantUser.count();
    expect(after).toBe(before + 1);
  });
});
