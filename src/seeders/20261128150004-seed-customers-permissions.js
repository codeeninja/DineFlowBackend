'use strict';

const { v4: uuidv4 } = require('uuid');

// Net-new permissions for the Customer CRM module (neither `customers.view`
// nor `customers.manage` existed before this - checked against
// 20260101000001-seed-roles-and-permissions.js, 20260101000003, and
// 20261128120001/20261128130010 first).
//
// Front-of-house roles (owner/manager/cashier/waiter) all plausibly need to
// look up a regular's profile and update staff notes/preferences, so both
// keys are granted to the same role set - there's no useful view/manage
// split *between* these roles for this module.
//
// `kitchen_staff` (and the `customer` role) are deliberately granted
// NEITHER key: this is the enforcement point for the spec's "do not expose
// customer information to unauthorized staff" requirement - kitchen staff
// only need to know what to cook, never who's eating it, so they get zero
// access to the customers API (phone/email/notes/feedback/order history/
// spend/loyalty are all gated behind these two keys). See
// server/src/services/loyaltyService.ts header comment for the fuller
// writeup, including the one known gap this migration can't close (existing
// order endpoints, owned by the Orders module, still echo
// customerName/customerPhone directly on every Order object to anyone
// holding kitchen.manage/orders.create/orders.manage - out of scope for this
// change since it would mean editing orderService.ts/Order.ts, which the
// Customer CRM build pass was explicitly told not to touch).
const NEW_PERMISSIONS = [
  { key: 'customers.view', description: 'View customer profiles, order history, feedback and loyalty balance' },
  { key: 'customers.manage', description: 'Create/edit customer profiles, staff notes, preferences and feedback' },
];
const GRANTED_ROLES = ['owner', 'manager', 'cashier', 'waiter'];

module.exports = {
  up: async (queryInterface) => {
    const now = new Date();

    const keysList = NEW_PERMISSIONS.map((p) => `'${p.key}'`).join(', ');
    const [existing] = await queryInterface.sequelize.query(
      `SELECT key FROM permissions WHERE key IN (${keysList})`,
    );
    const existingKeySet = new Set(existing.map((r) => r.key));
    const toInsert = NEW_PERMISSIONS.filter((p) => !existingKeySet.has(p.key));
    if (toInsert.length === 0) {
      return; // already seeded (e.g. re-running seeders locally)
    }

    const permissionRows = toInsert.map((p) => ({ id: uuidv4(), ...p, created_at: now, updated_at: now }));
    await queryInterface.bulkInsert('permissions', permissionRows);

    const [roles] = await queryInterface.sequelize.query(
      `SELECT id, name FROM roles WHERE name IN (${GRANTED_ROLES.map((n) => `'${n}'`).join(', ')})`,
    );

    const rolePermissionRows = [];
    for (const perm of permissionRows) {
      for (const role of roles) {
        rolePermissionRows.push({
          id: uuidv4(),
          role_id: role.id,
          permission_id: perm.id,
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
    const keysList = NEW_PERMISSIONS.map((p) => `'${p.key}'`).join(', ');
    const [existing] = await queryInterface.sequelize.query(
      `SELECT id FROM permissions WHERE key IN (${keysList})`,
    );
    if (existing.length === 0) return;

    const ids = existing.map((r) => r.id);
    await queryInterface.bulkDelete('role_permissions', { permission_id: ids });
    await queryInterface.bulkDelete('permissions', { id: ids });
  },
};
