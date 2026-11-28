'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('ingredients', {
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
      name: {
        type: Sequelize.STRING(150),
        allowNull: false,
      },
      unit: {
        type: Sequelize.ENUM('g', 'kg', 'ml', 'l', 'pcs', 'other'),
        allowNull: false,
      },
      // DECIMAL(12,3) so fractional units (e.g. 0.5 kg, 0.125 l) are exact -
      // never FLOAT for a quantity that drives financial/audit calculations.
      current_stock: {
        type: Sequelize.DECIMAL(12, 3),
        allowNull: false,
        defaultValue: 0,
      },
      min_stock_level: {
        type: Sequelize.DECIMAL(12, 3),
        allowNull: false,
        defaultValue: 0,
      },
      cost_per_unit: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: true,
      },
      supplier_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'suppliers', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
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

    await queryInterface.addConstraint('ingredients', {
      fields: ['restaurant_id', 'name'],
      type: 'unique',
      name: 'ingredients_restaurant_id_name_unique',
    });

    await queryInterface.addIndex('ingredients', ['restaurant_id']);
    await queryInterface.addIndex('ingredients', ['supplier_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('ingredients');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_ingredients_unit";');
  },
};
