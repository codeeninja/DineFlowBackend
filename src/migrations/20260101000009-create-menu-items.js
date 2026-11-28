'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('menu_items', {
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
      category_id: {
        type: Sequelize.UUID,
        allowNull: false,
        // RESTRICT (not CASCADE): the service layer enforces that a category
        // with menu items can't be deleted without an explicit force/reassign
        // param - the FK backs that up so an item can never be silently
        // orphaned-and-deleted by a category deletion.
        references: { model: 'categories', key: 'id' },
        onDelete: 'RESTRICT',
        onUpdate: 'CASCADE',
      },
      name: {
        type: Sequelize.STRING(150),
        allowNull: false,
      },
      description: {
        type: Sequelize.STRING(2000),
        allowNull: true,
      },
      base_price: {
        // DECIMAL, not FLOAT: money must never be stored as a binary float.
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
      },
      image_url: {
        // No image upload service is configured yet - just a URL string.
        type: Sequelize.STRING(2048),
        allowNull: true,
      },
      gst_rate: {
        // e.g. 5.00 for 5%.
        type: Sequelize.DECIMAL(5, 2),
        allowNull: false,
        defaultValue: 0,
      },
      is_vegetarian: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      is_vegan: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      is_available: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      // JSON is used here deliberately: allergens is a simple list of strings
      // ("gluten", "peanuts", ...), not an important relationship to another
      // entity, so this does not violate the "no important relationships as
      // JSON" rule - it's the same kind of use as a tags/labels field.
      allergens: {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: [],
      },
      prep_time_minutes: {
        type: Sequelize.INTEGER,
        allowNull: true,
      },
      is_bestseller: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      dine_in_available: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      takeaway_available: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      delivery_available: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      display_order: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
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

    await queryInterface.addIndex('menu_items', ['restaurant_id']);
    await queryInterface.addIndex('menu_items', ['category_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('menu_items');
  },
};
