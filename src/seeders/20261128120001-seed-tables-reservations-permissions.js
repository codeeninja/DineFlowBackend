'use strict';

const { v4: uuidv4 } = require('uuid');

// Extends the foundation's seed data with the finer-grained permissions
// needed by the Tables/Floors/Reservations module. `tables.manage` already
// exists (seeded by 20260101000001-seed-roles-and-permissions.js) and is
// kept as-is; this migration only adds the net-new keys below and adjusts
// role grants so that:
//   - owner / manager: full manage + view for both tables and reservations
//   - waiter / cashier: view only (which also covers the day-to-day actions
//     they perform - opening/closing table sessions, updating table status,
//     seating a reservation - see server/src/services/tableService.ts and
//     reservationService.ts for exactly which permission key each route
//     checks)
//   - kitchen_staff: neither (unchanged)
const NEW_PERMISSIONS = [
  { key: 'tables.view', description: 'View floors, tables and table sessions' },
  { key: 'reservations.manage', description: 'Create, edit, cancel and assign reservations' },
  { key: 'reservations.view', description: 'View reservations and seat walk-in/reserved guests' },
];

// role name -> list of the NEW permission keys above it should be granted.
const GRANTS = {
  owner: ['tables.view', 'reservations.manage', 'reservations.view'],
  manager: ['tables.view', 'reservations.manage', 'reservations.view'],
  waiter: ['tables.view', 'reservations.view'],
  cashier: ['tables.view', 'reservations.view'],
};

module.exports = {
  up: async (queryInterface) => {
    const now = new Date();

    const permissionRows = NEW_PERMISSIONS.map((perm) => ({
      id: uuidv4(),
      ...perm,
      created_at: now,
      updated_at: now,
    }));
    await queryInterface.bulkInsert('permissions', permissionRows);
    const permissionIdByKey = Object.fromEntries(permissionRows.map((p) => [p.key, p.id]));

    const [roles] = await queryInterface.sequelize.query('SELECT id, name FROM roles');
    const roleIdByName = Object.fromEntries(roles.map((r) => [r.name, r.id]));

    const rolePermissionRows = [];
    for (const [roleName, keys] of Object.entries(GRANTS)) {
      for (const key of keys) {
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

    // The original seed data granted the coarse `tables.manage` permission
    // to `waiter`. Per this module's spec, waiter should only get the finer
    // `tables.view` (granted above) - not full manage over floors/tables.
    const [[tablesManage]] = await queryInterface.sequelize.query(
      "SELECT id FROM permissions WHERE key = 'tables.manage'",
    );
    if (tablesManage && roleIdByName.waiter) {
      await queryInterface.bulkDelete('role_permissions', {
        role_id: roleIdByName.waiter,
        permission_id: tablesManage.id,
      });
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

    // Best-effort restore of the waiter -> tables.manage grant this
    // migration removed.
    const now = new Date();
    const [[tablesManage]] = await queryInterface.sequelize.query(
      "SELECT id FROM permissions WHERE key = 'tables.manage'",
    );
    const [[waiterRole]] = await queryInterface.sequelize.query("SELECT id FROM roles WHERE name = 'waiter'");
    if (tablesManage && waiterRole) {
      await queryInterface.bulkInsert('role_permissions', [
        {
          id: uuidv4(),
          role_id: waiterRole.id,
          permission_id: tablesManage.id,
          created_at: now,
          updated_at: now,
        },
      ]);
    }
  },
};
