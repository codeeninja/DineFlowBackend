'use strict';

const { v4: uuidv4 } = require('uuid');

// Adds the read-only `menu.view` permission (the original seeder only added
// `menu.manage`, full CRUD, for owner/manager). Every staff role needs to be
// able to *read* the menu (waiter/cashier for ordering, kitchen for prep),
// even though only owner/manager can edit it - so owner/manager are granted
// both keys, and the remaining staff roles get `menu.view` only. `customer`
// isn't a real backend role for auth purposes (see docs/erd.md) and isn't
// granted anything here - unauthenticated customers read the menu via the
// separate public endpoint instead.
const ROLES_GRANTED_MENU_VIEW = ['owner', 'manager', 'cashier', 'kitchen_staff', 'waiter'];

module.exports = {
  up: async (queryInterface) => {
    const now = new Date();

    const [existing] = await queryInterface.sequelize.query(
      "SELECT id FROM permissions WHERE key = 'menu.view'",
    );
    if (existing.length > 0) {
      return; // already seeded (e.g. re-running seeders locally)
    }

    const permissionId = uuidv4();
    await queryInterface.bulkInsert('permissions', [
      {
        id: permissionId,
        key: 'menu.view',
        description: 'View menu categories and items (read-only)',
        created_at: now,
        updated_at: now,
      },
    ]);

    const [roles] = await queryInterface.sequelize.query(
      `SELECT id, name FROM roles WHERE name IN (${ROLES_GRANTED_MENU_VIEW.map((n) => `'${n}'`).join(', ')})`,
    );

    const rolePermissionRows = roles.map((role) => ({
      id: uuidv4(),
      role_id: role.id,
      permission_id: permissionId,
      created_at: now,
      updated_at: now,
    }));

    if (rolePermissionRows.length > 0) {
      await queryInterface.bulkInsert('role_permissions', rolePermissionRows);
    }
  },

  down: async (queryInterface) => {
    const [existing] = await queryInterface.sequelize.query(
      "SELECT id FROM permissions WHERE key = 'menu.view'",
    );
    if (existing.length === 0) return;

    const permissionId = existing[0].id;
    await queryInterface.bulkDelete('role_permissions', { permission_id: permissionId });
    await queryInterface.bulkDelete('permissions', { id: permissionId });
  },
};
