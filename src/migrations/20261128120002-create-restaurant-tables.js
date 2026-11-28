'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('restaurant_tables', {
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
      floor_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'floors', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      table_number: {
        type: Sequelize.STRING(50),
        allowNull: false,
      },
      capacity: {
        type: Sequelize.INTEGER,
        allowNull: false,
      },
      status: {
        type: Sequelize.ENUM('available', 'reserved', 'occupied', 'awaiting_cleaning', 'out_of_service'),
        allowNull: false,
        defaultValue: 'available',
      },
      qr_token: {
        type: Sequelize.STRING(128),
        allowNull: false,
        unique: true,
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

    await queryInterface.addConstraint('restaurant_tables', {
      fields: ['restaurant_id', 'table_number'],
      type: 'unique',
      name: 'restaurant_tables_restaurant_id_table_number_unique',
    });

    await queryInterface.addIndex('restaurant_tables', ['restaurant_id']);
    await queryInterface.addIndex('restaurant_tables', ['floor_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('restaurant_tables');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_restaurant_tables_status";');
  },
};
