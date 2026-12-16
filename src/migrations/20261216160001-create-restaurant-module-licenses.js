'use strict';

/**
 * Per-restaurant module licensing (platform superadmin feature toggles) - see
 * server/src/constants/moduleLicensing.ts for the fixed list of valid
 * `module_key` values.
 *
 * Convention: absence of a row means the module is enabled, so this table
 * only ever holds rows for modules explicitly disabled for a restaurant - no
 * backfill of "enabled" rows for existing restaurants is needed (see
 * server/src/models/RestaurantModuleLicense.ts for the full reasoning).
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('restaurant_module_licenses', {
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
      module_key: {
        type: Sequelize.STRING(50),
        allowNull: false,
      },
      is_enabled: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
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

    await queryInterface.addIndex('restaurant_module_licenses', ['restaurant_id', 'module_key'], {
      unique: true,
      name: 'restaurant_module_licenses_restaurant_module_unique',
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('restaurant_module_licenses');
  },
};
