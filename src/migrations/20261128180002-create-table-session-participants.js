'use strict';

/**
 * One row per verified person at a table's active group order. Replaces the
 * single per-session `guestToken` concept: every participant gets their OWN
 * random secret token (`participant_token`), so a second legitimate person
 * at the SAME table can order from their own phone, instead of only the
 * single device that opened the session. See groupOrderService.ts.
 */

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('table_session_participants', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      table_session_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'table_sessions', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      name: {
        type: Sequelize.STRING(150),
        allowNull: false,
      },
      phone: {
        type: Sequelize.STRING(20),
        allowNull: false,
      },
      phone_verified_at: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      // Returned only to this participant's own device. Deliberately stored
      // in plaintext (same trade-off the guestToken precedent made) rather
      // than hashed like refresh/password-reset tokens - it's a
      // session-scoped device-binding credential, not a long-lived account
      // credential, and comparing it needs a direct lookup on every order
      // placement + socket subscription.
      participant_token: {
        type: Sequelize.STRING(64),
        allowNull: false,
        unique: true,
      },
      is_group_owner: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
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

    await queryInterface.addIndex('table_session_participants', ['table_session_id']);
    await queryInterface.addIndex('table_session_participants', ['table_session_id', 'phone']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('table_session_participants');
  },
};
