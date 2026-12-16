'use strict';

const { v4: uuidv4 } = require('uuid');

const ROLES = [
  { name: 'owner', description: 'Restaurant owner - full control over their restaurant tenant' },
  { name: 'manager', description: 'Day-to-day operations manager' },
  { name: 'cashier', description: 'Front-of-house billing and payments' },
  { name: 'kitchen_staff', description: 'Kitchen order preparation' },
  { name: 'waiter', description: 'Table service and order taking' },
  { name: 'customer', description: 'End customer placing orders via QR / online ordering' },
];

const PERMISSIONS = [
  { key: 'restaurant.manage', description: 'Manage restaurant profile, branches and settings' },
  { key: 'staff.view', description: 'View staff members of a restaurant' },
  { key: 'staff.manage', description: 'Invite, edit and remove staff members' },
  { key: 'operations.manage', description: 'Manage daily operations (tables, reservations, shifts)' },
  { key: 'billing.manage', description: 'Generate bills and accept payments' },
  { key: 'orders.create', description: 'Create and update orders' },
  { key: 'kitchen.manage', description: 'View and update kitchen order preparation status' },
  { key: 'reports.view', description: 'View sales and operational reports' },
  { key: 'menu.manage', description: 'Manage menu categories and items' },
  { key: 'tables.manage', description: 'Manage floors, tables and reservations' },
];

// Which permission keys each role is granted.
const ROLE_PERMISSIONS = {
  owner: [
    'restaurant.manage',
    'staff.view',
    'staff.manage',
    'operations.manage',
    'billing.manage',
    'orders.create',
    'kitchen.manage',
    'reports.view',
    'menu.manage',
    'tables.manage',
  ],
  manager: [
    'staff.view',
    'operations.manage',
    'billing.manage',
    'orders.create',
    'kitchen.manage',
    'reports.view',
    'menu.manage',
    'tables.manage',
  ],
  cashier: ['orders.create', 'billing.manage'],
  kitchen_staff: ['kitchen.manage'],
  waiter: ['orders.create', 'tables.manage'],
  customer: [],
};

module.exports = {
  up: async (queryInterface) => {
    const now = new Date();

    // is_system_role: true marks these as the platform's shared baseline
    // roles (restaurant_id stays NULL, its column default) - see
    // migrations/20261216997001-add-restaurant-scope-to-roles.js and
    // services/customRoleService.ts. Without this, a fresh
    // migrate-then-seed run (e.g. the test suite) would leave these 6 rows
    // with is_system_role defaulting to false, since bulkInsert doesn't know
    // about columns added by a later migration unless told explicitly.
    const roleRows = ROLES.map((role) => ({
      id: uuidv4(),
      ...role,
      is_system_role: true,
      created_at: now,
      updated_at: now,
    }));
    const permissionRows = PERMISSIONS.map((perm) => ({ id: uuidv4(), ...perm, created_at: now, updated_at: now }));

    await queryInterface.bulkInsert('roles', roleRows);
    await queryInterface.bulkInsert('permissions', permissionRows);

    const roleIdByName = Object.fromEntries(roleRows.map((r) => [r.name, r.id]));
    const permissionIdByKey = Object.fromEntries(permissionRows.map((p) => [p.key, p.id]));

    const rolePermissionRows = [];
    for (const [roleName, permissionKeys] of Object.entries(ROLE_PERMISSIONS)) {
      for (const key of permissionKeys) {
        rolePermissionRows.push({
          id: uuidv4(),
          role_id: roleIdByName[roleName],
          permission_id: permissionIdByKey[key],
          created_at: now,
          updated_at: now,
        });
      }
    }

    if (rolePermissionRows.length > 0) {
      await queryInterface.bulkInsert('role_permissions', rolePermissionRows);
    }
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('role_permissions', null, {});
    await queryInterface.bulkDelete('permissions', null, {});
    await queryInterface.bulkDelete('roles', null, {});
  },
};
