'use strict';

/**
 * One invoice per order (unique on order_id - see billingService.ts, invoice
 * generation is idempotent: a second call returns the existing row instead
 * of creating a duplicate). subtotal/tax/discount/total are a SNAPSHOT taken
 * at generation time (the order's own totals can't drift after billing has
 * been generated against them). `gst_breakdown` is a JSONB array of per-rate
 * lines: [{ gstRate, taxableAmount, cgstAmount, sgstAmount, igstAmount }],
 * since GST requires CGST+SGST (intra-state) or IGST (inter-state) detail,
 * not one flat tax figure - see billingService.ts for the exact shape and
 * the "intra-state assumed, igst always 0 for now" limitation this pass
 * ships with (no restaurant/customer state data exists yet to decide
 * intra- vs inter-state).
 *
 * `discount_type` / `discount_value` are additive beyond the spec's minimum
 * invoice column list - they record HOW `discount_amount` was computed
 * (flat amount vs percentage) for audit/printing purposes; `discount_amount`
 * remains the authoritative, already-validated figure used in the total.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('invoices', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      order_id: {
        type: Sequelize.UUID,
        allowNull: false,
        unique: true,
        references: { model: 'orders', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      restaurant_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'restaurants', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      invoice_number: {
        type: Sequelize.STRING(20),
        allowNull: false,
      },
      subtotal: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
      },
      tax_amount: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
      },
      discount_amount: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
      },
      discount_type: {
        type: Sequelize.ENUM('amount', 'percentage'),
        allowNull: true,
      },
      discount_value: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: true,
      },
      total_amount: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
      },
      gst_breakdown: {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: [],
      },
      issued_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('now'),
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

    await queryInterface.addConstraint('invoices', {
      fields: ['restaurant_id', 'invoice_number'],
      type: 'unique',
      name: 'invoices_restaurant_id_invoice_number_unique',
    });

    await queryInterface.addIndex('invoices', ['restaurant_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('invoices');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_invoices_discount_type";');
  },
};
