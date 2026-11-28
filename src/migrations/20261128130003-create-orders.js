'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('orders', {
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
      // Schema-only for now - no branch UI/selection yet (single-branch
      // restaurants today), but the column exists so multi-branch ordering
      // doesn't require another migration later.
      branch_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'restaurant_branches', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      order_number: {
        type: Sequelize.STRING(20),
        allowNull: false,
      },
      order_type: {
        type: Sequelize.ENUM('dine_in', 'takeaway'),
        allowNull: false,
      },
      table_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'restaurant_tables', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      table_session_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'table_sessions', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      customer_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'customers', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      customer_name: {
        type: Sequelize.STRING(150),
        allowNull: true,
      },
      customer_phone: {
        type: Sequelize.STRING(20),
        allowNull: true,
      },
      status: {
        type: Sequelize.ENUM('pending', 'accepted', 'preparing', 'ready', 'served', 'completed', 'cancelled'),
        allowNull: false,
        defaultValue: 'pending',
      },
      subtotal: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
      },
      tax_amount: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
      },
      discount_amount: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
      },
      total_amount: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
      },
      payment_status: {
        type: Sequelize.ENUM('unpaid', 'paid', 'refunded'),
        allowNull: false,
        defaultValue: 'unpaid',
      },
      idempotency_key: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      created_by_user_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      cancel_reason: {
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

    await queryInterface.addConstraint('orders', {
      fields: ['restaurant_id', 'order_number'],
      type: 'unique',
      name: 'orders_restaurant_id_order_number_unique',
    });

    // NULLs are not considered equal by a Postgres unique constraint, so
    // multiple orders with no idempotencyKey never collide - only a genuine
    // repeat of the SAME key within the SAME restaurant does.
    await queryInterface.addConstraint('orders', {
      fields: ['restaurant_id', 'idempotency_key'],
      type: 'unique',
      name: 'orders_restaurant_id_idempotency_key_unique',
    });

    await queryInterface.addIndex('orders', ['restaurant_id']);
    await queryInterface.addIndex('orders', ['status']);
    await queryInterface.addIndex('orders', ['table_id']);
    await queryInterface.addIndex('orders', ['table_session_id']);
    await queryInterface.addIndex('orders', ['customer_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('orders');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_orders_order_type";');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_orders_status";');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_orders_payment_status";');
  },
};
