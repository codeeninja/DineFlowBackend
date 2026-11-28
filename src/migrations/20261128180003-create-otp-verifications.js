'use strict';

/**
 * Pending phone-OTP verification requests for the group-ordering flow
 * (`create_group` / `join_group`). A row exists from the moment a code is
 * sent until it is either consumed (verified) or expires - no
 * TableSession/participant row is created until verification succeeds, so a
 * never-completed OTP request leaves no other trace. See
 * groupOrderService.ts.
 */

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('otp_verifications', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      table_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'restaurant_tables', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      // Set only for `join_group` requests - pins exactly which active
      // session this join is for, re-checked at verify-join time in case it
      // closed in the meantime.
      table_session_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'table_sessions', key: 'id' },
        onDelete: 'SET NULL',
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
      purpose: {
        type: Sequelize.ENUM('create_group', 'join_group'),
        allowNull: false,
      },
      code_hash: {
        type: Sequelize.STRING(64),
        allowNull: false,
      },
      expires_at: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      attempts: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      last_sent_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('now'),
      },
      consumed_at: {
        type: Sequelize.DATE,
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

    await queryInterface.addIndex('otp_verifications', ['table_id', 'phone', 'purpose']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('otp_verifications');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_otp_verifications_purpose";');
  },
};
