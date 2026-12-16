'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('short_links', {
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
      // Globally unique (not scoped per restaurant) - a short link only works
      // as a "short" link if it lives in one global namespace (/l/:slug), the
      // same way any URL shortener's slugs are global.
      slug: {
        type: Sequelize.STRING(50),
        allowNull: false,
      },
      type: {
        type: Sequelize.ENUM('menu', 'payment', 'portal', 'custom'),
        allowNull: false,
      },
      destination_url: {
        type: Sequelize.TEXT,
        allowNull: false,
      },
      label: {
        type: Sequelize.STRING(150),
        allowNull: false,
      },
      is_active: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      click_count: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      created_by_user_id: {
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

    await queryInterface.addConstraint('short_links', {
      fields: ['slug'],
      type: 'unique',
      name: 'short_links_slug_unique',
    });

    await queryInterface.addIndex('short_links', ['restaurant_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('short_links');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_short_links_type";');
  },
};
