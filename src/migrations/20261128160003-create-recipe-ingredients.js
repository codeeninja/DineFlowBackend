'use strict';

/**
 * A menu item's "recipe" is modeled as one-or-more rows here (one per
 * ingredient line), not a separate `recipes` header table - a menu item has
 * at most one implicit recipe, so `(menu_item_id, ingredient_id)` unique is
 * enough bookkeeping; no need for a redundant header row.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('recipe_ingredients', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      menu_item_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'menu_items', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      ingredient_id: {
        type: Sequelize.UUID,
        allowNull: false,
        // RESTRICT (not CASCADE): an ingredient still used by a recipe can't
        // be silently deleted out from under it - the caller must remove the
        // recipe line first. Matches the `role_id` RESTRICT precedent noted
        // in docs/erd.md.
        references: { model: 'ingredients', key: 'id' },
        onDelete: 'RESTRICT',
        onUpdate: 'CASCADE',
      },
      // v1: no unit-conversion system. This must match the ingredient's own
      // `unit` exactly (validated in recipeService.ts) - it is stored
      // redundantly here only for a readable audit trail / display purposes.
      quantity_required: {
        type: Sequelize.DECIMAL(12, 3),
        allowNull: false,
      },
      unit: {
        type: Sequelize.ENUM('g', 'kg', 'ml', 'l', 'pcs', 'other'),
        allowNull: false,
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

    await queryInterface.addConstraint('recipe_ingredients', {
      fields: ['menu_item_id', 'ingredient_id'],
      type: 'unique',
      name: 'recipe_ingredients_menu_item_id_ingredient_id_unique',
    });

    await queryInterface.addIndex('recipe_ingredients', ['menu_item_id']);
    await queryInterface.addIndex('recipe_ingredients', ['ingredient_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('recipe_ingredients');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_recipe_ingredients_unit";');
  },
};
