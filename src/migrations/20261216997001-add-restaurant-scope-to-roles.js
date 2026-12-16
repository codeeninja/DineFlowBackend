'use strict';

/** @type {import('sequelize-cli').Migration} */
// Adds restaurant-scoping to `roles` so an owner can create CUSTOM roles
// private to their own restaurant, alongside the platform's existing
// baseline/"system" roles (owner/manager/cashier/kitchen_staff/waiter/
// customer - all seeded with `restaurant_id IS NULL`, see
// server/src/seeders/20260101000001-seed-roles-and-permissions.js).
//
//   - restaurant_id NULL  -> system/baseline role, visible to every restaurant,
//     untouched by this change (still shared, still immutable via the new
//     custom-roles endpoints - see server/src/services/customRoleService.ts).
//   - restaurant_id set   -> a custom role created by and scoped to exactly
//     that one restaurant.
//
// `is_system_role` is a redundant-but-convenient boolean mirror of
// `restaurant_id IS NULL`, set once here for the existing 6 rows and then
// maintained by application code (customRoleService.ts never sets it to
// true) - reading `is_system_role` in queries/code is clearer than `restaurant_id
// IS NULL` everywhere a check is needed (e.g. "is this role editable?").
//
// The original `roles.name` column was globally UNIQUE (`roles_name_key`).
// That no longer holds once restaurants can mint their own roles - two
// different restaurants must be able to each have a custom role named e.g.
// "Shift Lead" without colliding. We replace the global unique constraint
// with a composite UNIQUE(restaurant_id, name) index instead. Note: Postgres
// treats NULLs as distinct in a unique index, so this index does NOT by
// itself stop two system rows from sharing a name - that's fine, since
// system roles are only ever created by seeders (never through the API) and
// the seed data is already distinct; app-level validation
// (customRoleService.ts) is what enforces "no collision with a system role
// name" for custom roles.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('roles', 'restaurant_id', {
      type: Sequelize.UUID,
      allowNull: true,
      references: { model: 'restaurants', key: 'id' },
      onDelete: 'CASCADE',
      onUpdate: 'CASCADE',
    });

    await queryInterface.addColumn('roles', 'is_system_role', {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    });

    // Every pre-existing role (all 6 of them) is a system/baseline role.
    await queryInterface.sequelize.query(
      'UPDATE roles SET is_system_role = true WHERE restaurant_id IS NULL',
    );

    await queryInterface.removeConstraint('roles', 'roles_name_key');

    await queryInterface.addIndex('roles', ['restaurant_id', 'name'], {
      unique: true,
      name: 'roles_restaurant_id_name_unique',
    });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.removeIndex('roles', 'roles_restaurant_id_name_unique');

    await queryInterface.addConstraint('roles', {
      fields: ['name'],
      type: 'unique',
      name: 'roles_name_key',
    });

    await queryInterface.removeColumn('roles', 'is_system_role');
    await queryInterface.removeColumn('roles', 'restaurant_id');
  },
};
