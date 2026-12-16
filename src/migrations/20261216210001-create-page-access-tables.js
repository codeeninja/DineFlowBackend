'use strict';

/**
 * Page-level access control (see server/src/constants/pageAccess.ts):
 *
 * - `role_page_access`: an explicit override of a page's visibility for
 *   every member of a given role, within a given restaurant. No row for a
 *   (restaurant, role, page) combination means "use the static default
 *   encoded in navConfig.ts / pageAccess.ts" - so this migration needs no
 *   backfill, it's purely additive.
 * - `user_page_access_overrides`: an explicit per-user exception, checked
 *   with the highest priority (ahead of role_page_access and the static
 *   default) - see server/src/services/pageAccessService.ts.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('role_page_access', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      restaurant_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'restaurants', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      role_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'roles', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      page_key: {
        type: Sequelize.STRING(50),
        allowNull: false,
      },
      is_allowed: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('now'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('now'),
      },
    });

    await queryInterface.addIndex('role_page_access', ['restaurant_id', 'role_id', 'page_key'], {
      unique: true,
      name: 'role_page_access_restaurant_role_page_unique',
    });

    await queryInterface.createTable('user_page_access_overrides', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      restaurant_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'restaurants', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      user_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      page_key: {
        type: Sequelize.STRING(50),
        allowNull: false,
      },
      is_allowed: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('now'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('now'),
      },
    });

    await queryInterface.addIndex('user_page_access_overrides', ['restaurant_id', 'user_id', 'page_key'], {
      unique: true,
      name: 'user_page_access_overrides_restaurant_user_page_unique',
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('user_page_access_overrides');
    await queryInterface.dropTable('role_page_access');
  },
};
