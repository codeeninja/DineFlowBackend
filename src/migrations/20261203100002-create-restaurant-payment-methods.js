'use strict';

const { v4: uuidv4 } = require('uuid');

// Mirrors Payment's own PAYMENT_METHODS enum (server/src/models/Payment.ts) -
// deliberately the SAME enum values, not a new invented list, so "this
// restaurant accepts X" and "this payment was made via X" always speak the
// same vocabulary.
const PAYMENT_METHODS = ['cash', 'card', 'upi', 'online'];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('restaurant_payment_methods', {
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
      method: {
        type: Sequelize.ENUM(...PAYMENT_METHODS),
        allowNull: false,
      },
      is_enabled: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      display_order: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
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

    await queryInterface.addIndex('restaurant_payment_methods', ['restaurant_id']);
    await queryInterface.addConstraint('restaurant_payment_methods', {
      fields: ['restaurant_id', 'method'],
      type: 'unique',
      name: 'restaurant_payment_methods_restaurant_id_method_unique',
    });

    // Backfill: every restaurant that already exists (demo data, anything
    // created before this migration) gets one row per payment method, all
    // enabled by default, so no restaurant is ever left with an empty
    // payment-methods list. New restaurants get these rows created directly
    // by authService.createRestaurantAndOwner at registration time instead
    // (see that file) - this backfill only covers restaurants that predate
    // this migration.
    const [restaurants] = await queryInterface.sequelize.query('SELECT id FROM restaurants');
    if (restaurants.length > 0) {
      const now = new Date();
      const rows = [];
      for (const restaurant of restaurants) {
        PAYMENT_METHODS.forEach((method, index) => {
          rows.push({
            id: uuidv4(),
            restaurant_id: restaurant.id,
            method,
            is_enabled: true,
            display_order: index,
            created_at: now,
            updated_at: now,
          });
        });
      }
      await queryInterface.bulkInsert('restaurant_payment_methods', rows);
    }
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('restaurant_payment_methods');
  },
};
