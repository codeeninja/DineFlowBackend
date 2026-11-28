'use strict';

/**
 * One row per restaurant, holding the next sequential purchase-order number.
 * Same discipline as `order_number_counters` (see
 * server/src/services/orderService.ts's `nextOrderNumber`): locked with
 * `SELECT ... FOR UPDATE` inside the same transaction that creates the PO,
 * deliberately not a naive `count(*) + 1`. See purchaseOrderService.ts
 * (`nextPoNumber`).
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('po_number_counters', {
      restaurant_id: {
        type: Sequelize.UUID,
        primaryKey: true,
        allowNull: false,
        references: { model: 'restaurants', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      next_number: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 1,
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
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('po_number_counters');
  },
};
