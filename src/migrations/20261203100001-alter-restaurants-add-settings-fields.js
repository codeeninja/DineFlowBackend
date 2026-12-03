'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('restaurants', 'address', {
      type: Sequelize.TEXT,
      allowNull: true,
    });
    await queryInterface.addColumn('restaurants', 'logo_url', {
      type: Sequelize.STRING(500),
      allowNull: true,
    });
    // India-specific tax registration number (GST Identification Number).
    await queryInterface.addColumn('restaurants', 'gstin', {
      type: Sequelize.STRING(15),
      allowNull: true,
    });
    // Restaurant-wide default GST rate, nullable - a menu item's own
    // `gstRate` (see models/MenuItem.ts) always takes precedence when set;
    // this is only a fallback/informational default for new items.
    await queryInterface.addColumn('restaurants', 'default_gst_rate', {
      type: Sequelize.DECIMAL(5, 2),
      allowNull: true,
    });
    // Configurable service charge percentage. NOT NULL DEFAULT 0 so every
    // existing restaurant (and every new one) has a well-defined value and
    // no code ever has to branch on "is this null" - a restaurant with no
    // service charge simply has 0 here, same discipline as
    // Payment.refundedAmount's own NOT NULL DEFAULT 0.
    await queryInterface.addColumn('restaurants', 'service_charge_pct', {
      type: Sequelize.DECIMAL(5, 2),
      allowNull: false,
      defaultValue: 0,
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('restaurants', 'service_charge_pct');
    await queryInterface.removeColumn('restaurants', 'default_gst_rate');
    await queryInterface.removeColumn('restaurants', 'gstin');
    await queryInterface.removeColumn('restaurants', 'logo_url');
    await queryInterface.removeColumn('restaurants', 'address');
  },
};
