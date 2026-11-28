'use strict';

/** @type {import('sequelize-cli').Migration} */
// One row per order that has ever triggered a loyalty-points award. This is
// NOT in the original spec's literal column list, but is required to make
// "awarded exactly once per order, never duplicated" a real DB-level
// guarantee (a UNIQUE constraint on order_id) rather than an in-memory/race-
// prone flag - see services/loyaltyService.ts for the full accrual rule and
// why this table is the idempotency key for both the Sequelize hook and the
// lazy reconciliation pass.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('loyalty_ledger', {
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
      customer_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'customers', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      order_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'orders', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      points: {
        type: Sequelize.INTEGER,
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

    await queryInterface.addConstraint('loyalty_ledger', {
      fields: ['order_id'],
      type: 'unique',
      name: 'loyalty_ledger_order_id_unique',
    });

    await queryInterface.addIndex('loyalty_ledger', ['restaurant_id']);
    await queryInterface.addIndex('loyalty_ledger', ['customer_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('loyalty_ledger');
  },
};
