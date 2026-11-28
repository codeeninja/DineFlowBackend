'use strict';

/**
 * The audit trail the spec requires for every stock change. Sign convention
 * (documented here AND in stockService.ts): `quantity` is POSITIVE for
 * additions (purchase receiving, a positive manual adjustment) and NEGATIVE
 * for reductions (sale_deduction, wastage, a negative manual adjustment).
 * `stock_after` is a snapshot of the resulting ingredient.current_stock
 * immediately after this movement, so the audit trail is readable without
 * replaying every prior row.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('stock_movements', {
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
      ingredient_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'ingredients', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      type: {
        type: Sequelize.ENUM('purchase', 'sale_deduction', 'adjustment', 'wastage'),
        allowNull: false,
      },
      quantity: {
        type: Sequelize.DECIMAL(12, 3),
        allowNull: false,
      },
      stock_after: {
        type: Sequelize.DECIMAL(12, 3),
        allowNull: false,
      },
      related_order_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'orders', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      // Not in the original spec list, but needed to make "deduct at most
      // once per order item" an enforceable DB-level check rather than just
      // an application-level promise - see stockService.ts
      // (`deductStockForOrderItem`).
      related_order_item_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'order_items', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      related_purchase_order_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'purchase_orders', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      performed_by_user_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      notes: {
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

    await queryInterface.addIndex('stock_movements', ['restaurant_id']);
    await queryInterface.addIndex('stock_movements', ['ingredient_id']);
    await queryInterface.addIndex('stock_movements', ['related_order_item_id']);
    await queryInterface.addIndex('stock_movements', ['related_purchase_order_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('stock_movements');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_stock_movements_type";');
  },
};
