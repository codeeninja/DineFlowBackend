'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('order_item_addons', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      order_item_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'order_items', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      addon_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'menu_item_addons', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      addon_name_snapshot: {
        type: Sequelize.STRING(100),
        allowNull: false,
      },
      addon_price_snapshot: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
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

    await queryInterface.addIndex('order_item_addons', ['order_item_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('order_item_addons');
  },
};
