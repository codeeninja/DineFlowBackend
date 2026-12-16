'use strict';

/**
 * Persistent server error log - see server/src/middleware/errorHandler.ts
 * (writes a row for every unhandled error and every 500-status ApiError) and
 * server/src/services/errorLogService.ts (list/stats/cleanup for the admin
 * Error Monitor page). `restaurant_id` is nullable with no FK constraint
 * (deliberately, unlike every other restaurant-scoped table here): plenty of
 * errors happen before a restaurant/tenant is ever resolved (auth failures,
 * malformed requests to routes that never reach `loadRestaurantContext`), and
 * we never want logging a bug to itself throw because of a bad/missing
 * restaurant id.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('server_error_logs', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      restaurant_id: {
        type: Sequelize.UUID,
        allowNull: true,
      },
      method: {
        type: Sequelize.STRING(10),
        allowNull: false,
      },
      path: {
        type: Sequelize.STRING(500),
        allowNull: false,
      },
      status_code: {
        type: Sequelize.INTEGER,
        allowNull: false,
      },
      error_type: {
        type: Sequelize.STRING(150),
        allowNull: false,
      },
      message: {
        type: Sequelize.TEXT,
        allowNull: false,
      },
      stack: {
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

    await queryInterface.addIndex('server_error_logs', ['created_at']);
    await queryInterface.addIndex('server_error_logs', ['restaurant_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('server_error_logs');
  },
};
