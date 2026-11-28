'use strict';

/**
 * Same pattern as `order_number_counters` (see
 * 20261128130002-create-order-number-counters.js), but a dedicated table for
 * invoice numbers rather than a single generic (restaurant_id, type) counters
 * table. Rationale: the codebase already established "one counter table per
 * numbered entity" for orders, so this stays consistent with that precedent
 * instead of introducing a second, more-generic pattern alongside it. One row
 * per restaurant, locked `FOR UPDATE` inside the invoice-creation transaction
 * - see billingService.ts's `nextInvoiceNumber`.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('invoice_number_counters', {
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
    await queryInterface.dropTable('invoice_number_counters');
  },
};
