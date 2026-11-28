'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('order_items', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      order_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'orders', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      // RESTRICT (not CASCADE/SET NULL): a menu item can never be hard-deleted
      // out from under an order that historically referenced it. Every price-
      // relevant field below is snapshotted at order time specifically so a
      // later menu change (or even the item becoming unavailable) never
      // alters a historical order.
      menu_item_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'menu_items', key: 'id' },
        onDelete: 'RESTRICT',
        onUpdate: 'CASCADE',
      },
      item_name_snapshot: {
        type: Sequelize.STRING(150),
        allowNull: false,
      },
      unit_price_snapshot: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
      },
      gst_rate_snapshot: {
        type: Sequelize.DECIMAL(5, 2),
        allowNull: false,
        defaultValue: 0,
      },
      quantity: {
        type: Sequelize.INTEGER,
        allowNull: false,
      },
      variant_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'menu_item_variants', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      variant_name_snapshot: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      variant_price_delta_snapshot: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: true,
      },
      special_instructions: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      line_total: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
      },
      // Per-item kitchen prep status, independent of the order's overall
      // status, so the KDS can show partial preparation within one order.
      kitchen_status: {
        type: Sequelize.ENUM('new', 'accepted', 'preparing', 'ready', 'served'),
        allowNull: false,
        defaultValue: 'new',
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

    await queryInterface.addIndex('order_items', ['order_id']);
    await queryInterface.addIndex('order_items', ['menu_item_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('order_items');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_order_items_kitchen_status";');
  },
};
