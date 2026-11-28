'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('purchase_orders', {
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
      supplier_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'suppliers', key: 'id' },
        onDelete: 'RESTRICT',
        onUpdate: 'CASCADE',
      },
      po_number: {
        type: Sequelize.STRING(20),
        allowNull: false,
      },
      status: {
        type: Sequelize.ENUM('draft', 'ordered', 'received', 'cancelled'),
        allowNull: false,
        defaultValue: 'draft',
      },
      expected_date: {
        type: Sequelize.DATEONLY,
        allowNull: true,
      },
      received_date: {
        type: Sequelize.DATEONLY,
        allowNull: true,
      },
      total_cost: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: true,
      },
      created_by_user_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'users', key: 'id' },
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

    await queryInterface.addConstraint('purchase_orders', {
      fields: ['restaurant_id', 'po_number'],
      type: 'unique',
      name: 'purchase_orders_restaurant_id_po_number_unique',
    });

    await queryInterface.addIndex('purchase_orders', ['restaurant_id']);
    await queryInterface.addIndex('purchase_orders', ['supplier_id']);
    await queryInterface.addIndex('purchase_orders', ['status']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('purchase_orders');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_purchase_orders_status";');
  },
};
