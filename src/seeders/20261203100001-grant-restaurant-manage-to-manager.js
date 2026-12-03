'use strict';

const { v4: uuidv4 } = require('uuid');

// Settings module permission choice (documented here, the one place this
// decision is made): the Settings module (restaurant profile, branches,
// payment methods) reuses the EXISTING `restaurant.manage` permission - see
// server/src/seeders/20260101000001-seed-roles-and-permissions.js, which
// already seeded `restaurant.manage` with the description "Manage restaurant
// profile, branches and settings" but only granted it to `owner`. No new
// permission key is introduced (a `settings.manage` key would just be a
// synonym for a permission that already exists and already means exactly
// this). This migration grants the SAME permission to `manager` as well,
// since restaurant-wide settings (branches, payment methods, tax/service
// charge defaults) are a day-to-day operations-manager concern, same split
// as every other "owner + manager, not cashier/kitchen/waiter" module
// (inventory.manage, tables.manage, menu.manage, etc).
const PERMISSION_KEY = 'restaurant.manage';
const ROLE_NAME = 'manager';

module.exports = {
  up: async (queryInterface) => {
    const now = new Date();

    const [permissions] = await queryInterface.sequelize.query(
      'SELECT id FROM permissions WHERE key = :key',
      { replacements: { key: PERMISSION_KEY } },
    );
    const permission = permissions[0];
    if (!permission) return;

    const [roles] = await queryInterface.sequelize.query(
      'SELECT id FROM roles WHERE name = :name',
      { replacements: { name: ROLE_NAME } },
    );
    const role = roles[0];
    if (!role) return;

    const [already] = await queryInterface.sequelize.query(
      'SELECT id FROM role_permissions WHERE role_id = :roleId AND permission_id = :permissionId',
      { replacements: { roleId: role.id, permissionId: permission.id } },
    );
    if (already.length > 0) return;

    await queryInterface.bulkInsert('role_permissions', [
      { id: uuidv4(), role_id: role.id, permission_id: permission.id, created_at: now, updated_at: now },
    ]);
  },

  down: async (queryInterface) => {
    const [permissions] = await queryInterface.sequelize.query(
      'SELECT id FROM permissions WHERE key = :key',
      { replacements: { key: PERMISSION_KEY } },
    );
    const permission = permissions[0];
    const [roles] = await queryInterface.sequelize.query(
      'SELECT id FROM roles WHERE name = :name',
      { replacements: { name: ROLE_NAME } },
    );
    const role = roles[0];
    if (!permission || !role) return;

    await queryInterface.bulkDelete('role_permissions', {
      role_id: role.id,
      permission_id: permission.id,
    });
  },
};
