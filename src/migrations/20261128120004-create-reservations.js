'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('reservations', {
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
      table_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'restaurant_tables', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      customer_name: {
        type: Sequelize.STRING(150),
        allowNull: false,
      },
      customer_phone: {
        type: Sequelize.STRING(30),
        allowNull: false,
      },
      party_size: {
        type: Sequelize.INTEGER,
        allowNull: false,
      },
      reservation_time: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      duration_minutes: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 90,
      },
      status: {
        type: Sequelize.ENUM('pending', 'confirmed', 'seated', 'completed', 'cancelled', 'no_show'),
        allowNull: false,
        defaultValue: 'pending',
      },
      special_requests: {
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

    await queryInterface.addIndex('reservations', ['restaurant_id']);
    await queryInterface.addIndex('reservations', ['table_id']);
    await queryInterface.addIndex('reservations', ['reservation_time']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('reservations');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_reservations_status";');
  },
};
