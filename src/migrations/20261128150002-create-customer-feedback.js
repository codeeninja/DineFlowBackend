'use strict';

/** @type {import('sequelize-cli').Migration} */
// Simple feedback/ratings per customer (and optionally per order), per the
// Customer CRM module's "feedback and ratings" requirement.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('customer_feedback', {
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
        allowNull: true,
        references: { model: 'customers', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      order_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'orders', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      rating: {
        type: Sequelize.INTEGER,
        allowNull: false,
      },
      comment: {
        type: Sequelize.TEXT,
        allowNull: true,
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

    // DB-level guarantee that a rating is always 1-5, independent of any
    // application-level Zod validation.
    await queryInterface.sequelize.query(
      'ALTER TABLE customer_feedback ADD CONSTRAINT customer_feedback_rating_range CHECK (rating >= 1 AND rating <= 5)',
    );

    await queryInterface.addIndex('customer_feedback', ['restaurant_id']);
    await queryInterface.addIndex('customer_feedback', ['customer_id']);
    await queryInterface.addIndex('customer_feedback', ['order_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('customer_feedback');
  },
};
