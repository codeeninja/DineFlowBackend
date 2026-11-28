'use strict';

/**
 * Short, human-typeable "group code" for a table's active group order (e.g.
 * "7F2KQD") - generated when a session is first opened via the
 * group-ordering flow (see groupOrderService.ts's `verifyCreateGroup`).
 * Unique only while a session is ACTIVE: the same 6-char code can be reused
 * by a later, unrelated session (on any table) once this one closes -
 * mirrors the "one active session per table" partial-unique-index pattern
 * already used by `table_sessions_one_active_per_table`.
 */

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('table_sessions', 'group_code', {
      type: Sequelize.STRING(6),
      allowNull: true,
    });

    await queryInterface.sequelize.query(
      "CREATE UNIQUE INDEX table_sessions_active_group_code ON table_sessions (group_code) WHERE status = 'active' AND group_code IS NOT NULL;",
    );
  },

  down: async (queryInterface) => {
    await queryInterface.sequelize.query('DROP INDEX IF EXISTS table_sessions_active_group_code;');
    await queryInterface.removeColumn('table_sessions', 'group_code');
  },
};
