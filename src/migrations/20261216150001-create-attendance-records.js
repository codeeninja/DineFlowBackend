'use strict';

/**
 * Staff Attendance module - one row per (restaurant, staff user, calendar
 * day), enforced by the unique index below. `method` + `marked_by_user_id`
 * record whether the row was written by the staff member clocking
 * themselves in/out, or by a manager's override via POST .../attendance/mark.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('attendance_records', {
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
      user_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      date: {
        type: Sequelize.DATEONLY,
        allowNull: false,
      },
      clock_in_at: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      clock_out_at: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      method: {
        type: Sequelize.ENUM('self', 'manager_override'),
        allowNull: false,
        defaultValue: 'self',
      },
      marked_by_user_id: {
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

    await queryInterface.addIndex('attendance_records', ['restaurant_id', 'user_id', 'date'], {
      unique: true,
      name: 'attendance_records_restaurant_user_date_unique',
    });
    await queryInterface.addIndex('attendance_records', ['restaurant_id', 'date']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('attendance_records');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_attendance_records_method";');
  },
};
