'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('table_sessions', {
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
      status: {
        type: Sequelize.ENUM('active', 'closed'),
        allowNull: false,
        defaultValue: 'active',
      },
      opened_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('now'),
      },
      closed_at: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      opened_by: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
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

    await queryInterface.addIndex('table_sessions', ['table_id']);
    await queryInterface.addIndex('table_sessions', ['opened_by']);

    // Backstop against the application-level transaction/lock: a table can
    // only ever have one ACTIVE session at a time, enforced by the database
    // itself via a partial unique index (Postgres-specific).
    await queryInterface.sequelize.query(
      'CREATE UNIQUE INDEX table_sessions_one_active_per_table ON table_sessions (table_id) WHERE status = \'active\';',
    );
  },

  down: async (queryInterface) => {
    await queryInterface.sequelize.query('DROP INDEX IF EXISTS table_sessions_one_active_per_table;');
    await queryInterface.dropTable('table_sessions');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_table_sessions_status";');
  },
};
