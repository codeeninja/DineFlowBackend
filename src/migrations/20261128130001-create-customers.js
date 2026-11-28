'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('customers', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      restaurant_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'restaurants', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      phone: {
        type: Sequelize.STRING(20),
        allowNull: false,
      },
      name: {
        type: Sequelize.STRING(150),
        allowNull: false,
      },
      email: {
        type: Sequelize.STRING(255),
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

    // Repeat-customer lookup key, scoped per restaurant (see module spec - a
    // customer record may eventually be shared across a restaurant's repeat
    // visits; for now it's scoped to a single restaurant).
    await queryInterface.addConstraint('customers', {
      fields: ['restaurant_id', 'phone'],
      type: 'unique',
      name: 'customers_restaurant_id_phone_unique',
    });

    await queryInterface.addIndex('customers', ['restaurant_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('customers');
  },
};
