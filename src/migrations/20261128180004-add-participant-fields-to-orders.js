'use strict';

/**
 * Tags each dine-in order with WHICH group-order participant placed it, so
 * the final bill can show "who ordered what" (per-person breakdown). Like
 * every other *_snapshot field on orders, `participant_name` is captured at
 * order time rather than always joined live, consistent with this table's
 * existing "never trust/rejoin mutable data for a historical order" style.
 */

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('orders', 'participant_id', {
      type: Sequelize.UUID,
      allowNull: true,
      references: { model: 'table_session_participants', key: 'id' },
      onDelete: 'SET NULL',
      onUpdate: 'CASCADE',
    });

    await queryInterface.addColumn('orders', 'participant_name', {
      type: Sequelize.STRING(150),
      allowNull: true,
    });

    await queryInterface.addIndex('orders', ['participant_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('orders', 'participant_id');
    await queryInterface.removeColumn('orders', 'participant_name');
  },
};
