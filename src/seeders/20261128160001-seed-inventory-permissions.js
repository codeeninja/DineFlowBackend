'use strict';

const { v4: uuidv4 } = require('uuid');

// New permissions for the Inventory module:
//   - inventory.manage: owner/manager - full CRUD over suppliers, ingredients,
//     recipes, purchase orders (including transitions/receiving) and expenses.
//   - inventory.view: owner/manager/cashier - read-only, including low-stock
//     warnings, so a cashier can see "we're out of X" without being able to
//     edit stock levels or suppliers.
const NEW_PERMISSIONS = [
  { key: 'inventory.manage', description: 'Manage ingredients, suppliers, recipes, purchase orders and expenses' },
  { key: 'inventory.view', description: 'View ingredients, stock levels, low-stock warnings and purchase orders' },
];

const GRANTS = {
  owner: ['inventory.manage', 'inventory.view'],
  manager: ['inventory.manage', 'inventory.view'],
  cashier: ['inventory.view'],
};

module.exports = {
  up: async (queryInterface) => {
    const now = new Date();

    const [existing] = await queryInterface.sequelize.query(
      `SELECT key FROM permissions WHERE key IN (${NEW_PERMISSIONS.map((p) => `'${p.key}'`).join(',')})`,
    );
    const existingKeys = new Set(existing.map((p) => p.key));
    const toInsert = NEW_PERMISSIONS.filter((p) => !existingKeys.has(p.key));

    const permissionRows = toInsert.map((perm) => ({ id: uuidv4(), ...perm, created_at: now, updated_at: now }));
    if (permissionRows.length > 0) {
      await queryInterface.bulkInsert('permissions', permissionRows);
    }

    const [allPermissions] = await queryInterface.sequelize.query(
      `SELECT id, key FROM permissions WHERE key IN (${NEW_PERMISSIONS.map((p) => `'${p.key}'`).join(',')})`,
    );
    const permissionIdByKey = Object.fromEntries(allPermissions.map((p) => [p.key, p.id]));

    const [roles] = await queryInterface.sequelize.query('SELECT id, name FROM roles');
    const roleIdByName = Object.fromEntries(roles.map((r) => [r.name, r.id]));

    const rolePermissionRows = [];
    for (const [roleName, keys] of Object.entries(GRANTS)) {
      for (const key of keys) {
        const roleId = roleIdByName[roleName];
        const permissionId = permissionIdByKey[key];
        if (!roleId || !permissionId) continue;

        const [already] = await queryInterface.sequelize.query(
          'SELECT id FROM role_permissions WHERE role_id = :roleId AND permission_id = :permissionId',
          { replacements: { roleId, permissionId } },
        );
        if (already.length > 0) continue;

        rolePermissionRows.push({ id: uuidv4(), role_id: roleId, permission_id: permissionId, created_at: now, updated_at: now });
      }
    }
    if (rolePermissionRows.length > 0) {
      await queryInterface.bulkInsert('role_permissions', rolePermissionRows);
    }
  },

  down: async (queryInterface) => {
    const [permissions] = await queryInterface.sequelize.query(
      `SELECT id FROM permissions WHERE key IN (${NEW_PERMISSIONS.map((p) => `'${p.key}'`).join(',')})`,
    );
    const permissionIds = permissions.map((p) => p.id);
    if (permissionIds.length > 0) {
      await queryInterface.bulkDelete('role_permissions', { permission_id: permissionIds });
      await queryInterface.bulkDelete('permissions', { id: permissionIds });
    }
  },
};
