'use strict';

const { v4: uuidv4 } = require('uuid');

// `orders.create` and `kitchen.manage` already exist and are already granted
// correctly by the original seed (20260101000001-seed-roles-and-permissions.js):
//   - orders.create -> owner, manager, cashier, waiter
//   - kitchen.manage -> owner, manager, kitchen_staff
// This migration only adds the net-new `orders.manage` permission, used for
// the billing-adjacent/order-management actions (advancing an order to
// served/completed, cancelling, discounts) that are deliberately NOT granted
// to waiter or kitchen_staff - see orderService.ts's status state machine
// comment for the exact split.
const NEW_PERMISSION = { key: 'orders.manage', description: 'Cancel orders, apply discounts, and close out orders (served/completed)' };
const GRANTED_ROLES = ['owner', 'manager', 'cashier'];

module.exports = {
  up: async (queryInterface) => {
    const now = new Date();

    const [existing] = await queryInterface.sequelize.query(
      "SELECT id FROM permissions WHERE key = 'orders.manage'",
    );
    if (existing.length > 0) {
      return; // already seeded (e.g. re-running seeders locally)
    }

    const permissionId = uuidv4();
    await queryInterface.bulkInsert('permissions', [
      { id: permissionId, ...NEW_PERMISSION, created_at: now, updated_at: now },
    ]);

    const [roles] = await queryInterface.sequelize.query(
      `SELECT id, name FROM roles WHERE name IN (${GRANTED_ROLES.map((n) => `'${n}'`).join(', ')})`,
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
      "SELECT id FROM permissions WHERE key = 'orders.manage'",
    );
    if (existing.length === 0) return;

    const permissionId = existing[0].id;
    await queryInterface.bulkDelete('role_permissions', { permission_id: permissionId });
    await queryInterface.bulkDelete('permissions', { id: permissionId });
  },
};
