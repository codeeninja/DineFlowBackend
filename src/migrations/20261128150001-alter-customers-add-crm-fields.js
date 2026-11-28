'use strict';

/** @type {import('sequelize-cli').Migration} */
// Extends the existing `customers` table (created by the Orders module -
// 20261128130001-create-customers.js, repeat-customer lookup by phone) with
// the fields the Customer CRM module needs. Deliberately does NOT add a
// denormalized `total_spend` column - see docs/erd.md / customerService.ts
// (`getCustomerProfile`) for why total spend is instead computed live via an
// aggregate query over completed+paid orders: correctness over premature
// optimization at this volume.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('customers', 'loyalty_points', {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 0,
    });
    await queryInterface.addColumn('customers', 'preferences', {
      type: Sequelize.JSONB,
      allowNull: true,
    });
    await queryInterface.addColumn('customers', 'notes', {
      type: Sequelize.TEXT,
      allowNull: true,
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('customers', 'notes');
    await queryInterface.removeColumn('customers', 'preferences');
    await queryInterface.removeColumn('customers', 'loyalty_points');
  },
};
