'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('loyalty_settings', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      restaurant_id: {
        type: Sequelize.UUID,
        allowNull: false,
        unique: true,
        references: { model: 'restaurants', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      points_earning_enabled: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      points_per_rupee: {
        type: Sequelize.DECIMAL(10, 4),
        allowNull: false,
        defaultValue: 1,
      },
      min_order_amount_to_earn: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
      },
      points_redemption_enabled: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      point_value_in_rupees: {
        type: Sequelize.DECIMAL(10, 4),
        allowNull: false,
        defaultValue: 0.1,
      },
      min_points_to_redeem: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 100,
      },
      max_redemption_percent_of_bill: {
        type: Sequelize.DECIMAL(5, 2),
        allowNull: false,
        defaultValue: 20,
      },
      points_expiry_enabled: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      points_expiry_days: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 365,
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
    await queryInterface.dropTable('loyalty_settings');
  },
};
